import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

const mocks = vi.hoisted(() => {
  const tx = {
    priceBook: {
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    priceBookItem: {
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  return {
    tx,
    prisma: {
      priceBook: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: tx.priceBook.create,
        update: tx.priceBook.update,
        delete: tx.priceBook.delete,
      },
      priceBookItem: {
        findFirst: vi.fn(),
        create: tx.priceBookItem.create,
        update: tx.priceBookItem.update,
        delete: tx.priceBookItem.delete,
      },
      inventoryItem: { findFirst: vi.fn() },
      $transaction: vi.fn(),
    },
    audit: vi.fn(async () => undefined),
    loadFieldPolicyMatrix: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("./field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));

import {
  addPriceBookItem,
  calculatePriceBookTierSummary,
  canManagePriceBooks,
  canReadPriceBooks,
  createPriceBook,
  deletePriceBook,
  deletePriceBookItem,
  getPriceBook,
  itemMargin,
  listPriceBooks,
  loadPriceBookForQuote,
  priceBookScopeFor,
  setPriceBookActive,
  summarizePriceBook,
  updatePriceBookItem,
} from "./price-books";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: ["contracts.view", "contracts.manage"],
    permissionsCustomized: true,
    roleDefinition: null,
    ...overrides,
  };
}

function bookRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "pb1",
    name: "Standard",
    description: "Priser",
    currency: "NOK",
    isActive: true,
    validFrom: null,
    validTo: null,
    createdById: "u1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    items: [],
    ...overrides,
  };
}

function itemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "item-1",
    priceBookId: "pb1",
    tier: "GOOD",
    label: "Pumpe",
    description: "Energiklasse A",
    inventoryItemId: null,
    inventoryItem: null,
    unit: "stk",
    costPrice: new Prisma.Decimal("500"),
    salesPrice: new Prisma.Decimal("800"),
    quantity: new Prisma.Decimal("2"),
    included: true,
    sortOrder: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadFieldPolicyMatrix.mockResolvedValue(DEFAULT_FIELD_POLICY_MATRIX);
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.tx) => unknown) => callback(mocks.tx),
  );
  mocks.prisma.priceBook.findFirst.mockResolvedValue(
    bookRow({ isActive: true, currency: "NOK" }),
  );
});

describe("margin og tier-oppsummering med Decimal", () => {
  it("regner margin uten flyttallsfeil", () => {
    expect(itemMargin({ salesPrice: "10.00", costPrice: "7.35" })).toBe("2.65");
    const summary = calculatePriceBookTierSummary(
      [
        { tier: "GOOD", salesPrice: "0.10", costPrice: "0.05", quantity: "1", included: true },
        { tier: "GOOD", salesPrice: "0.20", costPrice: "0.10", quantity: "1", included: true },
        { tier: "GOOD", salesPrice: "99.00", costPrice: "1.00", quantity: "1", included: false },
      ],
      "GOOD",
    );
    expect(summary.totalSales).toBe("0.30");
    expect(summary.totalCost).toBe("0.15");
    expect(summary.totalMargin).toBe("0.15");
    expect(summary.marginPercent).toBe("50.0");
    expect(summary.itemCount).toBe(3);
    expect(summary.includedCount).toBe(2);
  });

  it("gir én oppsummering per tier og summerer mengde ganger pris", () => {
    const summaries = summarizePriceBook([
      { tier: "GOOD", salesPrice: "3.00", costPrice: "1.00", quantity: "0.1", included: true },
      { tier: "BETTER", salesPrice: "200.00", costPrice: "150.00", quantity: "2", included: true },
      { tier: "BEST", salesPrice: "500.00", costPrice: "300.00", quantity: "1", included: true },
    ]);
    expect(summaries.map((entry) => entry.tier)).toEqual([
      "GOOD",
      "BETTER",
      "BEST",
    ]);
    expect(summaries[0].totalSales).toBe("0.30");
    expect(summaries[1].totalMargin).toBe("100.00");
    expect(summaries[2].marginPercent).toBe("40.0");
  });
});

describe("tilgang og avdelingssikkerhet", () => {
  it("krever contracts.view eller contracts.manage for lesing", () => {
    expect(canReadPriceBooks(actor({ permissions: ["contracts.view"] }))).toBe(true);
    expect(canReadPriceBooks(actor({ permissions: ["customers.view"] }))).toBe(false);
    expect(canManagePriceBooks(actor({ permissions: ["contracts.view"] }))).toBe(false);
    expect(canManagePriceBooks(actor({ permissions: ["contracts.manage"] }))).toBe(true);
    expect(
      canReadPriceBooks(actor({ role: "TECHNICIAN", isActive: false })),
    ).toBe(false);
  });

  it("stenger ute inaktive kontoer og roller uten rettighet i scopet", async () => {
    expect(priceBookScopeFor(actor({ isActive: false }))).toEqual({
      id: { in: [] },
    });
    expect(priceBookScopeFor(actor({ permissions: ["customers.view"] }))).toEqual({
      id: { in: [] },
    });
    expect(priceBookScopeFor(actor({ permissions: ["contracts.view"] }))).toEqual({});

    const denied = await listPriceBooks(actor({ permissions: ["customers.view"] }));
    expect(denied).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.priceBook.findMany).not.toHaveBeenCalled();
  });

  it("lar tekniker lese listen med contracts.view", async () => {
    mocks.prisma.priceBook.findMany.mockResolvedValue([
      { ...bookRow(), _count: { items: 2 } },
    ]);
    const result = await listPriceBooks(
      actor({ role: "TECHNICIAN", permissions: ["contracts.view"] }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.priceBooks[0].itemCount).toBe(2);
      expect(result.data.priceBooks[0].isCurrent).toBe(true);
    }
  });
});

describe("felt-RBAC på kostpris og margin", () => {
  it("lar OFFICE se kostpris og margin", async () => {
    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      bookRow({ items: [itemRow()] }),
    );
    const result = await getPriceBook(actor(), "pb1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items[0].costPrice).toBe("500.00");
    expect(result.data.items[0].margin).toBe("300.00");
    expect(result.data.summaries[0].totalCost).toBe("1000.00");
    expect(result.data.summaries[0].totalMargin).toBe("600.00");
    expect(result.data.redactedFields).toEqual([]);
  });

  it("maskerer kostpris og margin for TECHNICIAN uten billingAmounts", async () => {
    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      bookRow({ items: [itemRow()] }),
    );
    const result = await getPriceBook(
      actor({ role: "TECHNICIAN", permissions: ["contracts.view"] }),
      "pb1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items[0].salesPrice).toBe("800.00");
    expect(result.data.items[0].costPrice).toBeNull();
    expect(result.data.items[0].margin).toBeNull();
    expect(result.data.summaries[0].totalSales).toBe("1600.00");
    expect(result.data.summaries[0].totalCost).toBeNull();
    expect(result.data.summaries[0].totalMargin).toBeNull();
    expect(result.data.summaries[0].marginPercent).toBeNull();
    expect(result.data.redactedFields).toContain("costPrice");
    expect(result.data.redactedFields).toContain("margin");
  });

  it("lar en eksplisitt fields.billingAmounts overstyre rollen", async () => {
    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      bookRow({ items: [itemRow()] }),
    );
    const result = await getPriceBook(
      actor({
        role: "TECHNICIAN",
        permissions: ["contracts.view", "fields.billingAmounts"],
      }),
      "pb1",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.items[0].costPrice).toBe("500.00");
    expect(result.data.items[0].margin).toBe("300.00");
  });
});

describe("CRUD for prisbok og linjer", () => {
  it("oppretter prisbok med normalisert valuta og revisjonsrad", async () => {
    mocks.prisma.priceBook.create.mockResolvedValue({ id: "pb1" });
    const result = await createPriceBook(actor(), {
      name: "Standard",
      description: "Tilhørende priser",
      currency: "nok",
      isActive: "true",
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });
    expect(result).toEqual({ ok: true, data: { id: "pb1" } });
    expect(mocks.prisma.priceBook.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Standard",
        currency: "NOK",
        isActive: true,
        createdById: "u1",
      }),
      select: { id: true },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        entityType: "PriceBook",
        entityId: "pb1",
        action: "Opprettet prisbok: Standard",
        actionCode: "pricebook.created",
      }),
    );
  });

  it("avviser ugyldig gyldighetsperiode og manglende rettighet", async () => {
    const invalid = await createPriceBook(actor(), {
      name: "Standard",
      validFrom: "2026-12-31",
      validTo: "2026-01-01",
    });
    expect(invalid).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.priceBook.create).not.toHaveBeenCalled();

    const forbidden = await createPriceBook(
      actor({ role: "TECHNICIAN", permissions: ["contracts.view"] }),
      { name: "Standard" },
    );
    expect(forbidden).toEqual({ ok: false, reason: "forbidden" });
  });

  it("publiserer og avpubliserer med egne handlingstyper", async () => {
    const result = await setPriceBookActive(actor(), "pb1", "false");
    expect(result).toEqual({
      ok: true,
      data: { id: "pb1", isActive: false },
    });
    expect(mocks.prisma.priceBook.update).toHaveBeenCalledWith({
      where: { id: "pb1" },
      data: { isActive: false },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        action: "Avpubliserte prisbok: Standard",
        actionCode: "pricebook.unpublished",
      }),
    );
  });

  it("forbeholder sletting av hele prisboken for administrator", async () => {
    const denied = await deletePriceBook(actor(), "pb1");
    expect(denied).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.priceBook.delete).not.toHaveBeenCalled();

    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      bookRow({ isActive: true }),
    );
    const allowed = await deletePriceBook(
      actor({ role: "ADMIN", permissions: [] }),
      "pb1",
    );
    expect(allowed).toEqual({ ok: true, data: { id: "pb1" } });
    expect(mocks.prisma.priceBook.delete).toHaveBeenCalledWith({
      where: { id: "pb1" },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        action: "Slettet prisbok: Standard",
        actionCode: "pricebook.deleted",
      }),
    );
  });

  it("validerer tier og tall når en linje legges til", async () => {
    const invalidTier = await addPriceBookItem(actor(), {
      priceBookId: "pb1",
      tier: "PREMIUM",
      label: "Pumpe",
      salesPrice: "800.00",
    });
    expect(invalidTier).toEqual({ ok: false, reason: "invalid" });

    const negative = await addPriceBookItem(actor(), {
      priceBookId: "pb1",
      tier: "GOOD",
      label: "Pumpe",
      salesPrice: "-1",
    });
    expect(negative).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.priceBookItem.create).not.toHaveBeenCalled();
  });

  it("oppdaterer linje og beholder kostpris når feltet ikke sendes med", async () => {
    mocks.prisma.priceBookItem.findFirst.mockResolvedValue(
      itemRow({ id: "item-1", tier: "GOOD", label: "Pumpe" }),
    );
    mocks.prisma.priceBookItem.update.mockResolvedValue({ id: "item-1" });
    const result = await updatePriceBookItem(actor(), {
      id: "item-1",
      priceBookId: "pb1",
      tier: "BEST",
      label: "Pumpe+",
      salesPrice: "900.50",
      quantity: "3",
      included: false,
    });
    expect(result).toEqual({ ok: true, data: { id: "item-1" } });
    const data = mocks.prisma.priceBookItem.update.mock.calls[0][0].data;
    expect(data.tier).toBe("BEST");
    expect(data.label).toBe("Pumpe+");
    expect(data.costPrice.toString()).toBe("500");
    expect(data.salesPrice.toString()).toBe("900.5");
    expect(data.quantity.toString()).toBe("3");
    expect(data.included).toBe(false);
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        actionCode: "pricebook.item.updated",
        action: "Oppdaterte prisboklinje Pumpe+ (BEST) i Standard",
      }),
    );
  });

  it("fjerner linje og logger hvilken linje som forsvant", async () => {
    mocks.prisma.priceBookItem.findFirst.mockResolvedValue({
      id: "item-1",
      label: "Pumpe",
      tier: "GOOD",
    });
    mocks.prisma.priceBookItem.delete.mockResolvedValue({ id: "item-1" });
    const result = await deletePriceBookItem(actor(), {
      id: "item-1",
      priceBookId: "pb1",
    });
    expect(result).toEqual({ ok: true, data: { id: "item-1" } });
    expect(mocks.prisma.priceBookItem.delete).toHaveBeenCalledWith({
      where: { id: "item-1" },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        action: "Fjernet prisboklinje Pumpe (GOOD) fra Standard",
        actionCode: "pricebook.item.removed",
      }),
    );
  });

  it("legger til linje med Decimal-verdier og revisjon", async () => {
    mocks.prisma.priceBookItem.create.mockResolvedValue({ id: "item-1" });
    const result = await addPriceBookItem(actor(), {
      priceBookId: "pb1",
      tier: "BETTER",
      label: "Pumpe",
      description: "Energiklasse A",
      unit: "stk",
      costPrice: "500.10",
      salesPrice: "800.20",
      quantity: "2.500",
      included: true,
      sortOrder: "3",
    });
    expect(result).toEqual({ ok: true, data: { id: "item-1" } });
    const data = mocks.prisma.priceBookItem.create.mock.calls[0][0].data;
    expect(data.tier).toBe("BETTER");
    expect(data.costPrice.toString()).toBe("500.1");
    expect(data.salesPrice.toString()).toBe("800.2");
    expect(data.quantity.toString()).toBe("2.5");
    expect(data.sortOrder).toBe(3);
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({
        action: "La til prisboklinje Pumpe (BETTER) i Standard",
        actionCode: "pricebook.item.added",
      }),
    );
  });
});

describe("gjenbruk i tilbud – lasting av prisbok", () => {
  function bookWithItems(items: Record<string, unknown>[]) {
    return {
      id: "pb1",
      name: "Standard",
      currency: "NOK",
      isActive: true,
      validFrom: null as Date | null,
      validTo: null as Date | null,
      items: items.map((item) => ({
        id: "item",
        tier: "GOOD",
        label: "Pumpe",
        description: "Energiklasse A",
        unit: "stk",
        salesPrice: new Prisma.Decimal("800"),
        costPrice: new Prisma.Decimal("500"),
        quantity: new Prisma.Decimal("2"),
        included: true,
        sortOrder: 0,
        ...item,
      })),
    };
  }

  it("returnerer bare inkluderte linjer for valgt tier og aldri kostpris", async () => {
    mocks.prisma.priceBook.findFirst.mockResolvedValue(
      bookWithItems([
        { id: "good", tier: "GOOD", included: true },
        { id: "excluded", tier: "GOOD", included: false },
        { id: "best", tier: "BEST", included: true },
      ]),
    );
    const result = await loadPriceBookForQuote(
      actor({ permissions: ["customers.manage"] }),
      "pb1",
      "GOOD",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.book.tier).toBe("GOOD");
    expect(result.data.items).toHaveLength(1);
    expect(result.data.items[0]).toEqual({
      id: "good",
      tier: "GOOD",
      label: "Pumpe",
      description: "Energiklasse A",
      unit: "stk",
      salesPrice: "800.00",
      quantity: "2",
    });
    expect("costPrice" in result.data.items[0]).toBe(false);
  });

  it("avviser inaktiv, utløpt og tom prisbok med presise koder", async () => {
    const inactiveBook = bookWithItems([{ id: "good" }]);
    inactiveBook.isActive = false;
    mocks.prisma.priceBook.findFirst.mockResolvedValueOnce(inactiveBook);
    const inactive = await loadPriceBookForQuote(actor(), "pb1");
    expect(inactive).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "pricebook.inactive" },
    });

    const expiredBook = bookWithItems([{ id: "good" }]);
    expiredBook.validTo = new Date("2020-01-01T00:00:00.000Z");
    mocks.prisma.priceBook.findFirst.mockResolvedValueOnce(expiredBook);
    const expired = await loadPriceBookForQuote(actor(), "pb1");
    expect(expired).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "pricebook.expired" },
    });

    mocks.prisma.priceBook.findFirst.mockResolvedValueOnce(
      bookWithItems([{ id: "best", tier: "BEST" }]),
    );
    const empty = await loadPriceBookForQuote(actor(), "pb1", "GOOD");
    expect(empty).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "pricebook.empty" },
    });
  });

  it("avviser ukjent tier", async () => {
    const result = await loadPriceBookForQuote(actor(), "pb1", "PREMIUM");
    expect(result).toEqual({ ok: false, reason: "invalid" });
  });
});
