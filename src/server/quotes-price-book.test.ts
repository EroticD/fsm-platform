import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

const mocks = vi.hoisted(() => {
  const tx = {
    quote: { updateMany: vi.fn() },
    quoteLine: { deleteMany: vi.fn(), createMany: vi.fn() },
  };
  return {
    tx,
    prisma: {
      quote: { findFirst: vi.fn(), updateMany: tx.quote.updateMany },
      quoteLine: {
        deleteMany: tx.quoteLine.deleteMany,
        createMany: tx.quoteLine.createMany,
      },
      priceBook: { findFirst: vi.fn() },
      $transaction: vi.fn(),
    },
    audit: vi.fn(async () => undefined),
    assertModule: vi.fn(async () => undefined),
    enqueueQuoteSentEmail: vi.fn(async () => undefined),
    loadFieldPolicyMatrix: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("./modules", () => ({
  assertModule: mocks.assertModule,
  moduleEnabled: vi.fn(async () => true),
}));
vi.mock("./email-outbox", () => ({
  enqueueQuoteSentEmail: mocks.enqueueQuoteSentEmail,
}));
vi.mock("./field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));

import { applyPriceBookToQuote } from "./quotes";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: ["customers.manage", "contracts.view", "contracts.manage"],
    permissionsCustomized: true,
    roleDefinition: null,
    ...overrides,
  };
}

function quoteRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "q1",
    status: "DRAFT",
    title: "Tilbud",
    currency: "NOK",
    vatRate: new Prisma.Decimal("25"),
    lines: [
      {
        id: "line-1",
        description: "Montering",
        quantity: new Prisma.Decimal("1"),
        unit: "stk",
        unitPrice: new Prisma.Decimal("100"),
        vatRate: new Prisma.Decimal("25"),
        sortOrder: 0,
      },
    ],
    ...overrides,
  };
}

function priceBookRow(
  overrides: Record<string, unknown> = {},
  items: Record<string, unknown>[] = [],
) {
  return {
    id: "pb1",
    name: "Standard",
    currency: "NOK",
    isActive: true,
    validFrom: null,
    validTo: null,
    items: items.length
      ? items
      : [
          {
            id: "item-1",
            tier: "GOOD",
            label: "Pumpe",
            description: "Energiklasse A",
            unit: "stk",
            salesPrice: new Prisma.Decimal("1500"),
            costPrice: new Prisma.Decimal("900"),
            quantity: new Prisma.Decimal("2"),
            included: true,
            sortOrder: 0,
          },
        ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadFieldPolicyMatrix.mockResolvedValue(DEFAULT_FIELD_POLICY_MATRIX);
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.tx) => unknown) => callback(mocks.tx),
  );
  mocks.prisma.quote.findFirst.mockResolvedValue(quoteRow());
  mocks.prisma.quote.updateMany.mockResolvedValue({ count: 1 });
  mocks.prisma.priceBook.findFirst.mockResolvedValue(priceBookRow());
});

describe("applyPriceBookToQuote – gjenbruk av prisbok i tilbud", () => {
  it("legger til linjer med riktig pris, mengde og MVA og bevarer eksisterende linjer", async () => {
    const result = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
      tier: "GOOD",
    });
    expect(result).toEqual({
      ok: true,
      data: {
        quoteId: "q1",
        addedLines: 1,
        updatedLines: 0,
        skippedLines: 0,
        totalLines: 2,
        total: "3875.00",
      },
    });

    expect(mocks.prisma.quote.updateMany).toHaveBeenCalledWith({
      where: { id: "q1", status: "DRAFT" },
      data: expect.objectContaining({
        subtotal: expect.anything(),
        vatTotal: expect.anything(),
        total: expect.anything(),
      }),
    });
    const updateData = mocks.prisma.quote.updateMany.mock.calls[0][0].data;
    expect(updateData.subtotal.toString()).toBe("3100");
    expect(updateData.vatTotal.toString()).toBe("775");
    expect(updateData.total.toString()).toBe("3875");

    expect(mocks.tx.quoteLine.deleteMany).toHaveBeenCalledWith({
      where: { quoteId: "q1" },
    });
    const created = mocks.tx.quoteLine.createMany.mock.calls[0][0].data;
    expect(created).toHaveLength(2);
    expect(created[0].description).toBe("Montering");
    expect(created[0].lineTotal.toString()).toBe("100");
    expect(created[1].description).toBe("Pumpe – Energiklasse A");
    expect(created[1].quantity.toFixed(2)).toBe("2.00");
    expect(created[1].unitPrice.toFixed(2)).toBe("1500.00");
    expect(created[1].vatRate.toFixed(2)).toBe("25.00");
    expect(created[1].lineTotal.toString()).toBe("3000");
    expect(created[1].lineVat.toString()).toBe("750");

    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        entityType: "Quote",
        entityId: "q1",
        actionCode: "quote.pricebook.applied",
        metadata: expect.objectContaining({
          priceBookId: "pb1",
          tier: "GOOD",
          addedLines: 1,
          updatedLines: 0,
          total: "3875.00",
        }),
      }),
    );
  });

  it("bevarer manuelle linjer med samme beskrivelse som standard (skip)", async () => {
    mocks.prisma.quote.findFirst.mockResolvedValue(
      quoteRow({
        lines: [
          {
            id: "line-1",
            description: "Pumpe – Energiklasse A",
            quantity: new Prisma.Decimal("1"),
            unit: "stk",
            unitPrice: new Prisma.Decimal("1000"),
            vatRate: new Prisma.Decimal("15"),
            sortOrder: 0,
          },
        ],
      }),
    );
    const result = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
      tier: "GOOD",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.addedLines).toBe(0);
      expect(result.data.updatedLines).toBe(0);
      expect(result.data.skippedLines).toBe(1);
      expect(result.data.totalLines).toBe(1);
    }
    const created = mocks.tx.quoteLine.createMany.mock.calls[0][0].data;
    expect(created).toHaveLength(1);
    expect(created[0].unitPrice.toFixed(2)).toBe("1000.00");
    expect(created[0].quantity.toFixed(2)).toBe("1.00");
    expect(created[0].vatRate.toFixed(2)).toBe("15.00");
  });

  it("overskriver eksisterende linje bare når mode er overwrite", async () => {
    mocks.prisma.quote.findFirst.mockResolvedValue(
      quoteRow({
        lines: [
          {
            id: "line-1",
            description: "Pumpe – Energiklasse A",
            quantity: new Prisma.Decimal("1"),
            unit: "stk",
            unitPrice: new Prisma.Decimal("1000"),
            vatRate: new Prisma.Decimal("15"),
            sortOrder: 0,
          },
        ],
      }),
    );
    const result = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
      tier: "GOOD",
      mode: "overwrite",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.addedLines).toBe(0);
      expect(result.data.updatedLines).toBe(1);
      expect(result.data.skippedLines).toBe(0);
      expect(result.data.totalLines).toBe(1);
    }
    const created = mocks.tx.quoteLine.createMany.mock.calls[0][0].data;
    expect(created).toHaveLength(1);
    expect(created[0].unitPrice.toFixed(2)).toBe("1500.00");
    expect(created[0].quantity.toFixed(2)).toBe("2.00");
    expect(created[0].vatRate.toFixed(2)).toBe("15.00");
  });

  it("avviser låste tilbud uten å skrive linjer", async () => {
    mocks.prisma.quote.findFirst.mockResolvedValue(
      quoteRow({ status: "SENT" }),
    );
    const result = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
      tier: "GOOD",
    });
    expect(result).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "quote.locked" },
    });
    expect(mocks.prisma.quote.updateMany).not.toHaveBeenCalled();
    expect(mocks.tx.quoteLine.createMany).not.toHaveBeenCalled();
  });

  it("krever customers.manage og tilgang til prisboken", async () => {
    const denied = await applyPriceBookToQuote(
      actor({
        role: "TECHNICIAN",
        permissions: ["contracts.view"],
      }),
      "q1",
      { priceBookId: "pb1", tier: "GOOD" },
    );
    expect(denied).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.quote.findFirst).not.toHaveBeenCalled();

    const otherDepartment = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
      tier: "GOOD",
    });
    expect(otherDepartment.ok).toBe(true);
    expect(mocks.prisma.quote.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "q1",
          AND: [{ departmentId: "dep-a", department: { isActive: true } }],
        },
      }),
    );
  });

  it("avviser valutamismatch mellom prisbok og tilbud", async () => {
    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      priceBookRow({ currency: "EUR" }),
    );
    const result = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
      tier: "GOOD",
    });
    expect(result).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "pricebook.currency" },
    });
    expect(mocks.prisma.quote.updateMany).not.toHaveBeenCalled();
  });

  it("videresender inaktiv prisbok som konflikt", async () => {
    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      priceBookRow({ isActive: false }),
    );
    const result = await applyPriceBookToQuote(actor(), "q1", {
      priceBookId: "pb1",
    });
    expect(result).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "pricebook.inactive" },
    });
    expect(mocks.prisma.quote.updateMany).not.toHaveBeenCalled();
  });
});
