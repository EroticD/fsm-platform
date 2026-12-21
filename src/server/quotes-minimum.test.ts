import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";
import {
  effectiveQuoteStatus,
  parseQuoteSnapshot,
  reviseQuote,
  createQuote,
} from "./quotes";
import { vatBreakdownFromLines } from "@/lib/quote-utils";

const mocks = vi.hoisted(() => {
  const tx = {
    quote: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    quoteLine: { deleteMany: vi.fn(), createMany: vi.fn() },
    quoteVersion: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    branding: { findFirst: vi.fn() },
  };
  return {
    tx,
    prisma: {
      quote: { findFirst: vi.fn() },
      customer: { findFirst: vi.fn() },
      department: { findFirst: vi.fn() },
      billingSettings: { findUnique: vi.fn(), upsert: vi.fn() },
      taxRate: { findMany: vi.fn() },
      currency: { findMany: vi.fn() },
      $transaction: vi.fn(),
    },
    audit: vi.fn(async () => undefined),
    assertModule: vi.fn(async () => undefined),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("./modules", () => ({
  assertModule: mocks.assertModule,
  moduleEnabled: vi.fn(async () => true),
}));
vi.mock("./email-outbox", () => ({
  enqueueQuoteSentEmail: vi.fn(async () => undefined),
}));
vi.mock("./field-policy", () => ({
  loadFieldPolicyMatrix: vi.fn(async () => ({})),
}));

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: ["customers.manage", "customers.view"],
    permissionsCustomized: true,
    roleDefinition: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.tx) => unknown) => callback(mocks.tx),
  );
  mocks.prisma.billingSettings.findUnique.mockResolvedValue({
    id: "default",
    vatRate: new Prisma.Decimal("25"),
    quoteValidityDays: 30,
    approvalTokenTtlHours: 72,
  });
  mocks.prisma.taxRate.findMany.mockResolvedValue([
    {
      id: "tax-15",
      code: "NO15",
      name: "MVA 15 %",
      rate: new Prisma.Decimal("15"),
      vatCode: "S",
    },
  ]);
  mocks.prisma.currency.findMany.mockResolvedValue([
    {
      code: "NOK",
      name: "Norske kroner",
      symbol: "kr",
      decimals: 2,
      exchangeRateToNok: new Prisma.Decimal("1"),
    },
    {
      code: "EUR",
      name: "Euro",
      symbol: "€",
      decimals: 2,
      exchangeRateToNok: new Prisma.Decimal("11.5"),
    },
  ]);
  mocks.prisma.customer.findFirst.mockResolvedValue({
    id: "c1",
    name: "Kunde AS",
    departmentId: "dep-a",
  });
  mocks.prisma.department.findFirst.mockResolvedValue({ id: "dep-a" });
  mocks.tx.quote.create.mockResolvedValue({ id: "q1", quoteNumber: "T-1" });
});

describe("tilbudsberegning med rabatt, MVA-satser og valuta", () => {
  it("beregner linje- og dokumentrabatt før MVA og lagrer valuta/kurs", async () => {
    const result = await createQuote(actor(), {
      title: "Tilbud",
      customerId: "c1",
      validUntil: "2027-12-31",
      currency: "EUR",
      exchangeRate: "11.5",
      discountPercent: "10",
      taxRateId: "tax-15",
      lines: [
        {
          description: "Arbeid",
          quantity: "2",
          unitPrice: "100",
          taxRateId: "tax-15",
          discountPercent: "5",
        },
      ],
    });
    expect(result.ok).toBe(true);
    const created = mocks.tx.quote.create.mock.calls[0][0].data;
    // 2 × 100 = 200; 5 % linjerabatt = 10; netto 190; 10 % dokumentrabatt = 19; netto 171; MVA 15 % = 25.65
    expect(created.currency).toBe("EUR");
    expect(created.exchangeRate.toString()).toBe("11.5");
    expect(created.subtotal.toString()).toBe("171");
    expect(created.discountTotal.toString()).toBe("29");
    expect(created.vatTotal.toString()).toBe("25.65");
    expect(created.total.toString()).toBe("196.65");
    expect(created.vatRate.toString()).toBe("15");
    const lines = mocks.tx.quoteLine.createMany.mock.calls[0][0].data;
    expect(lines[0].taxRateId).toBe("tax-15");
    expect(lines[0].discountPercent.toString()).toBe("5");
    expect(lines[0].lineTotal.toString()).toBe("171");
    expect(lines[0].lineVat.toString()).toBe("25.65");
  });
});

describe("versjonsflyt og utløp", () => {
  it("beregner EXPIRED konsistent for sendte tilbud", () => {
    expect(
      effectiveQuoteStatus("SENT", new Date("2020-01-01T00:00:00.000Z"), new Date("2026-01-01T00:00:00.000Z")),
    ).toBe("EXPIRED");
    expect(
      effectiveQuoteStatus("SENT", new Date("2030-01-01T00:00:00.000Z"), new Date("2026-01-01T00:00:00.000Z")),
    ).toBe("SENT");
    expect(
      effectiveQuoteStatus("ACCEPTED", new Date("2020-01-01T00:00:00.000Z"), new Date("2026-01-01T00:00:00.000Z")),
    ).toBe("ACCEPTED");
  });

  it("oppsummerer MVA per sats og leser snapshot trygt", () => {
    expect(
      vatBreakdownFromLines([
        { vatRate: "25", lineTotal: "100", lineVat: "25" },
        { vatRate: "15", lineTotal: "100", lineVat: "15" },
        { vatRate: "25", lineTotal: "200", lineVat: "50" },
      ]),
    ).toEqual([
      { vatRate: "25.00", taxableAmount: "300.00", vatAmount: "75.00" },
      { vatRate: "15.00", taxableAmount: "100.00", vatAmount: "15.00" },
    ]);
    expect(parseQuoteSnapshot("{bad")).toBeNull();
    expect(parseQuoteSnapshot(JSON.stringify({ title: "T" }))?.title).toBe("T");
  });

  it("reviseQuote lagrer snapshot, lager utkast med økt versjon og ugyldiggjør token", async () => {
    mocks.prisma.quote.findFirst.mockResolvedValue({
      id: "q1",
      status: "SENT",
      version: 2,
      title: "Tilbud",
      validUntil: new Date("2030-01-01T00:00:00.000Z"),
    });
    const quoteRow = {
      id: "q1",
      quoteNumber: "T-1",
      title: "Tilbud",
      status: "SENT",
      version: 2,
      customerId: "c1",
      customerName: "Kunde AS",
      contactId: null,
      workOrderId: null,
      contractId: null,
      productId: null,
      departmentId: "dep-a",
      currency: "NOK",
      exchangeRate: new Prisma.Decimal("1"),
      subtotal: new Prisma.Decimal("100"),
      discountPercent: new Prisma.Decimal("0"),
      discountAmount: new Prisma.Decimal("0"),
      discountTotal: new Prisma.Decimal("0"),
      vatTotal: new Prisma.Decimal("25"),
      total: new Prisma.Decimal("125"),
      vatRate: new Prisma.Decimal("25"),
      validUntil: new Date("2030-01-01T00:00:00.000Z"),
      notes: null,
      acceptedBy: null,
      acceptedComment: null,
      acceptedAt: null,
      rejectedBy: null,
      rejectedReason: null,
      rejectedAt: null,
      lines: [
        {
          description: "Arbeid",
          quantity: new Prisma.Decimal("1"),
          unit: "stk",
          unitPrice: new Prisma.Decimal("100"),
          vatRate: new Prisma.Decimal("25"),
          discountPercent: new Prisma.Decimal("0"),
          discountAmount: new Prisma.Decimal("0"),
          taxRateId: null,
          lineTotal: new Prisma.Decimal("100"),
          lineVat: new Prisma.Decimal("25"),
          taxRate: null,
        },
      ],
      customer: { id: "c1", name: "Kunde AS" },
      contact: null,
      workOrder: null,
      contract: null,
      product: null,
      department: { id: "dep-a", name: "Oslo" },
    };
    mocks.tx.quote.findUnique.mockResolvedValue(quoteRow);
    mocks.tx.quoteVersion.findUnique.mockResolvedValue(null);
    mocks.tx.branding.findFirst.mockResolvedValue({ companyName: "Selger AS" });
    mocks.tx.quote.update.mockResolvedValue({ version: 3 });

    const result = await reviseQuote(actor(), "q1");
    expect(result).toEqual({ ok: true, data: { id: "q1", version: 3 } });

    const versionCreate = mocks.tx.quoteVersion.create.mock.calls[0][0].data;
    expect(versionCreate.version).toBe(2);
    expect(versionCreate.status).toBe("SENT");
    const snapshot = JSON.parse(versionCreate.snapshotJson);
    expect(snapshot).toMatchObject({
      version: 2,
      status: "SENT",
      customerName: "Kunde AS",
      currency: "NOK",
      exchangeRate: "1.00000000",
      total: "125.00",
      totalNok: "125.00",
    });
    expect(snapshot.lines).toHaveLength(1);
    expect(snapshot.vatBreakdown).toEqual([
      { vatRate: "25.00", taxableAmount: "100.00", vatAmount: "25.00" },
    ]);

    const update = mocks.tx.quote.update.mock.calls[0][0].data;
    expect(update.status).toBe("DRAFT");
    expect(update.version).toEqual({ increment: 1 });
    expect(update.tokenHash).toBeNull();
    expect(update.tokenExpiresAt).toBeNull();
    expect(update.tokenUsedAt).toBeNull();
    expect(update.acceptedBy).toBeNull();
    expect(update.rejectedBy).toBeNull();
    expect(update.sentAt).toBeNull();
  });
});
