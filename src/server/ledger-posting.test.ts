import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { createLedgerFake, type LedgerFake } from "./ledger-test-fake";

vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => undefined),
  auditStandalone: vi.fn(async () => undefined),
  auditRequestContext: vi.fn(async () => ({})),
}));
vi.mock("./modules", () => ({
  assertModule: vi.fn(async () => undefined),
  moduleEnabled: vi.fn(async () => true),
}));

import { ensureLedgerDefaults } from "./accounting-ledger";
import {
  postClosingEntries,
  postCreditNoteIssued,
  postInvoiceIssued,
  postPaymentReceived,
  postPaymentReversed,
  postRefundPaid,
  postStockAdjustment,
  postVatSettlement,
} from "./ledger-posting";

let fake: LedgerFake;

function dec(value: string | number) {
  return new Prisma.Decimal(value);
}

beforeEach(async () => {
  fake = createLedgerFake();
  await ensureLedgerDefaults(fake.client as never);
});

function seedInvoice(overrides: Record<string, unknown> = {}) {
  const invoice = {
    id: "inv-1",
    invoiceNumber: "F-2026-00001",
    status: "SENT",
    issueDate: new Date("2026-05-01T00:00:00Z"),
    createdAt: new Date("2026-05-01T08:00:00Z"),
    currency: "NOK",
    exchangeRate: dec(1),
    subtotal: dec(1000),
    vatTotal: dec(250),
    total: dec(1250),
    vatRate: dec(25),
    kid: null,
    ...overrides,
  };
  fake.state.invoices.push(invoice);
  if (!overrides.skipLines) {
    fake.state.invoiceLines.push({
      id: "il-1",
      invoiceId: invoice.id,
      sortOrder: 0,
      description: "Tjeneste",
      quantity: dec(1),
      unit: "stk",
      unitPrice: dec(1000),
      vatRate: dec(25),
      taxRateId: null,
      lineTotal: dec(1000),
      lineVat: dec(250),
    });
  }
  return invoice;
}

function entryBySource(
  sourceType: string,
  sourceId: string,
): { entry: Record<string, any>; lines: Array<Record<string, any>> } | null {
  const entry = fake.state.entries.find(
    (row) => row.sourceType === sourceType && row.sourceId === sourceId,
  );
  if (!entry) return null;
  const lines = fake.state.entryLines
    .filter((line) => line.entryId === entry.id)
    .map((line) => ({
      ...(line as Record<string, any>),
      accountNumber: fake.state.accounts.find((account) => account.id === line.accountId)
        ?.accountNumber,
    }));
  return { entry, lines };
}

function sumSide(lines: Array<Record<string, any>>, side: "debit" | "credit") {
  return lines
    .reduce((sum, line) => sum.add(dec(line[side] as string | number)), dec(0))
    .toFixed(2);
}

describe("postInvoiceIssued", () => {
  it("bokfører faktura med fordring, salgsinntekt og utgående MVA", async () => {
    const invoice = seedInvoice();
    const result = await postInvoiceIssued("inv-1", fake.client as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.created).toBe(true);
    expect(result.data.entry?.entryNumber).toBe("B-2026-00001");
    expect(result.data.entry?.type).toBe("INVOICE");

    const posted = entryBySource("Invoice", "inv-1");
    expect(posted).not.toBeNull();
    expect(sumSide(posted!.lines, "debit")).toBe("1250.00");
    expect(sumSide(posted!.lines, "credit")).toBe("1250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "1500")?.debit.toFixed(2)).toBe("1250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "3000")?.credit.toFixed(2)).toBe("1000.00");
    expect(posted!.lines.find((line) => line.accountNumber === "2600")?.credit.toFixed(2)).toBe("250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "3000")?.vatRate.toFixed(2)).toBe("25.00");

    // KID settes på fakturaen når den mangler.
    expect(invoice.kid).toMatch(/^\d{15}$/);
  });

  it("er idempotent ved gjentatt bokføring", async () => {
    seedInvoice();
    const first = await postInvoiceIssued("inv-1", fake.client as never);
    const second = await postInvoiceIssued("inv-1", fake.client as never);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.data.created).toBe(true);
    expect(second.data.created).toBe(false);
    expect(second.data.entry?.id).toBe(first.data.entry?.id);
    expect(fake.state.entries).toHaveLength(1);
  });

  it("bokfører ulike MVA-satser per linje", async () => {
    seedInvoice({
      subtotal: dec(1200),
      vatTotal: dec(280),
      total: dec(1480),
      skipLines: true,
    });
    fake.state.invoiceLines.push(
      {
        id: "il-1",
        invoiceId: "inv-1",
        sortOrder: 0,
        description: "Høy sats",
        vatRate: dec(25),
        taxRateId: null,
        lineTotal: dec(1000),
        lineVat: dec(250),
      },
      {
        id: "il-2",
        invoiceId: "inv-1",
        sortOrder: 1,
        description: "Lav sats",
        vatRate: dec(12),
        taxRateId: null,
        lineTotal: dec(200),
        lineVat: dec(24),
      },
    );
    const result = await postInvoiceIssued("inv-1", fake.client as never);
    expect(result.ok).toBe(true);
    const posted = entryBySource("Invoice", "inv-1");
    expect(posted).not.toBeNull();
    const incomeLines = posted!.lines.filter((line) => line.accountNumber === "3000");
    expect(incomeLines).toHaveLength(2);
    expect(incomeLines.map((line) => line.vatRate.toFixed(0)).sort()).toEqual(["12", "25"]);
    expect(sumSide(posted!.lines, "debit")).toBe("1480.00");
    expect(sumSide(posted!.lines, "credit")).toBe("1480.00");
  });

  it("avviser faktura uten fakturanummer", async () => {
    seedInvoice({ invoiceNumber: null });
    const result = await postInvoiceIssued("inv-1", fake.client as never);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.details).toMatchObject({ ledgerError: "invoiceNotIssued" });
  });
});

describe("postCreditNoteIssued", () => {
  beforeEach(() => {
    seedInvoice();
    fake.state.creditNotes.push({
      id: "cn-1",
      creditNoteNumber: "K-2026-0001",
      invoiceId: "inv-1",
      amount: dec(1000),
      vatAmount: dec(250),
      total: dec(1250),
      reason: "Retur",
      issuedAt: new Date("2026-05-10T00:00:00Z"),
      createdAt: new Date("2026-05-10T08:00:00Z"),
      currency: "NOK",
      exchangeRate: dec(1),
    });
    fake.state.creditNoteLines.push({
      id: "cnl-1",
      creditNoteId: "cn-1",
      sortOrder: 0,
      description: "Retur",
      vatRate: dec(25),
      taxRateId: null,
      lineTotal: dec(1000),
      lineVat: dec(250),
    });
  });

  it("reverserer inntekt og MVA og krediterer kundefordringen", async () => {
    const result = await postCreditNoteIssued("cn-1", fake.client as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.entry?.type).toBe("CREDIT_NOTE");
    const posted = entryBySource("CreditNote", "cn-1");
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "3000")?.debit.toFixed(2)).toBe("1000.00");
    expect(posted!.lines.find((line) => line.accountNumber === "2600")?.debit.toFixed(2)).toBe("250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "1500")?.credit.toFixed(2)).toBe("1250.00");
    expect(sumSide(posted!.lines, "debit")).toBe("1250.00");
    expect(sumSide(posted!.lines, "credit")).toBe("1250.00");

    const again = await postCreditNoteIssued("cn-1", fake.client as never);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data.created).toBe(false);
    expect(fake.state.entries).toHaveLength(1);
  });
});

describe("betalinger og refusjon", () => {
  beforeEach(() => {
    seedInvoice();
  });

  it("bokfører mottatt betaling idempotent mot bank og fordringer", async () => {
    fake.state.payments.push({
      id: "pay-1",
      invoiceId: "inv-1",
      amount: dec(1250),
      paidAt: new Date("2026-05-05T00:00:00Z"),
      method: "BANK_TRANSFER",
      reference: "F-2026-00001",
      createdAt: new Date("2026-05-05T08:00:00Z"),
    });
    const first = await postPaymentReceived("pay-1", fake.client as never);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.created).toBe(true);
    const posted = entryBySource("Payment", "pay-1");
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "1920")?.debit.toFixed(2)).toBe("1250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "1500")?.credit.toFixed(2)).toBe("1250.00");

    const second = await postPaymentReceived("pay-1", fake.client as never);
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.data.created).toBe(false);
    expect(fake.state.entries).toHaveLength(1);
  });

  it("bokfører reversering av betaling og hopper over ikke-reverserte", async () => {
    fake.state.payments.push({
      id: "pay-1",
      invoiceId: "inv-1",
      amount: dec(1250),
      paidAt: new Date("2026-05-05T00:00:00Z"),
      createdAt: new Date("2026-05-05T08:00:00Z"),
      reversedAt: null,
    });
    const notReversed = await postPaymentReversed("pay-1", fake.client as never);
    expect(notReversed.ok).toBe(true);
    if (notReversed.ok) expect(notReversed.data.skipped).toBe("notReversed");
    expect(fake.state.entries).toHaveLength(0);

    fake.state.payments[0].reversedAt = new Date("2026-05-06T00:00:00Z");
    fake.state.payments[0].reversalReason = "Feilbetaling";
    const reversed = await postPaymentReversed("pay-1", fake.client as never);
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    expect(reversed.data.created).toBe(true);
    const posted = entryBySource("PaymentReversal", "pay-1");
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "1500")?.debit.toFixed(2)).toBe("1250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "1920")?.credit.toFixed(2)).toBe("1250.00");

    const again = await postPaymentReversed("pay-1", fake.client as never);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data.created).toBe(false);
  });

  it("bokfører refusjon først når den er betalt", async () => {
    fake.state.creditNotes.push({
      id: "cn-1",
      creditNoteNumber: "K-2026-0001",
      invoiceId: "inv-1",
      amount: dec(1250),
      vatAmount: dec(250),
      total: dec(1250),
    });
    fake.state.refunds.push({
      id: "ref-1",
      creditNoteId: "cn-1",
      invoiceId: "inv-1",
      amount: dec(1250),
      method: "BANK_TRANSFER",
      status: "PENDING",
      paidAt: null,
      createdAt: new Date("2026-05-12T00:00:00Z"),
      updatedAt: new Date("2026-05-12T00:00:00Z"),
    });
    const pending = await postRefundPaid("ref-1", fake.client as never);
    expect(pending.ok).toBe(true);
    if (pending.ok) expect(pending.data.skipped).toBe("notPaid");
    expect(fake.state.entries).toHaveLength(0);

    fake.state.refunds[0].status = "PAID";
    fake.state.refunds[0].paidAt = new Date("2026-05-13T00:00:00Z");
    const paid = await postRefundPaid("ref-1", fake.client as never);
    expect(paid.ok).toBe(true);
    if (!paid.ok) return;
    expect(paid.data.created).toBe(true);
    const posted = entryBySource("Refund", "ref-1");
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "1500")?.debit.toFixed(2)).toBe("1250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "1920")?.credit.toFixed(2)).toBe("1250.00");
  });
});

describe("postStockAdjustment", () => {
  it("bokfører positiv og negativ lagerjustering idempotent", async () => {
    const increase = await postStockAdjustment(
      { sourceId: "sc-1", date: "2026-05-20", amount: "500", reason: "Varetelling" },
      fake.client as never,
    );
    expect(increase.ok).toBe(true);
    if (!increase.ok) return;
    expect(increase.data.entry?.type).toBe("STOCK_ADJUSTMENT");
    const posted = entryBySource("StockAdjustment", "sc-1");
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "1460")?.debit.toFixed(2)).toBe("500.00");
    expect(posted!.lines.find((line) => line.accountNumber === "4400")?.credit.toFixed(2)).toBe("500.00");

    const again = await postStockAdjustment(
      { sourceId: "sc-1", date: "2026-05-20", amount: "500" },
      fake.client as never,
    );
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data.created).toBe(false);

    const decrease = await postStockAdjustment(
      { sourceId: "sc-2", date: "2026-05-21", amount: "-200", direction: "DECREASE" },
      fake.client as never,
    );
    expect(decrease.ok).toBe(true);
    const negative = entryBySource("StockAdjustment", "sc-2");
    expect(negative!.lines.find((line) => line.accountNumber === "4400")?.debit.toFixed(2)).toBe("200.00");
    expect(negative!.lines.find((line) => line.accountNumber === "1460")?.credit.toFixed(2)).toBe("200.00");
  });
});

describe("postClosingEntries", () => {
  it("nulstiller inntekter og kostnader mot 8800 og er idempotent", async () => {
    seedInvoice();
    await postInvoiceIssued("inv-1", fake.client as never);
    // Kostnad 400 kr
    const expense = await postStockAdjustment(
      { sourceId: "exp-1", date: "2026-06-01", amount: "-400", direction: "DECREASE", counterAccount: "6300" },
      fake.client as never,
    );
    expect(expense.ok).toBe(true);

    const fy = fake.state.fiscalYears[0];
    const result = await postClosingEntries(fy.id, fake.client as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.created).toBe(true);
    expect(result.data.entry?.type).toBe("CLOSING");
    const posted = entryBySource("Closing", fy.id);
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "3000")?.debit.toFixed(2)).toBe("1000.00");
    expect(posted!.lines.find((line) => line.accountNumber === "6300")?.credit.toFixed(2)).toBe("400.00");
    expect(posted!.lines.find((line) => line.accountNumber === "8800")?.credit.toFixed(2)).toBe("600.00");
    expect(sumSide(posted!.lines, "debit")).toBe("1000.00");
    expect(sumSide(posted!.lines, "credit")).toBe("1000.00");

    const again = await postClosingEntries(fy.id, fake.client as never);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data.created).toBe(false);
  });
});

describe("postVatSettlement", () => {
  it("bokfører MVA-oppgjør mot 2600, 2700 og 2740 idempotent", async () => {
    seedInvoice();
    await postInvoiceIssued("inv-1", fake.client as never);
    const result = await postVatSettlement({ year: 2026, term: 3, date: "2026-06-30" }, fake.client as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.created).toBe(true);
    expect(result.data.entry?.type).toBe("VAT_SETTLEMENT");
    const posted = entryBySource("VatSettlement", "2026-3");
    expect(posted).not.toBeNull();
    expect(posted!.lines.find((line) => line.accountNumber === "2600")?.debit.toFixed(2)).toBe("250.00");
    expect(posted!.lines.find((line) => line.accountNumber === "2740")?.credit.toFixed(2)).toBe("250.00");
    expect(sumSide(posted!.lines, "debit")).toBe("250.00");
    expect(sumSide(posted!.lines, "credit")).toBe("250.00");

    const again = await postVatSettlement({ year: 2026, term: 3, date: "2026-06-30" }, fake.client as never);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.data.created).toBe(false);
  });
});
