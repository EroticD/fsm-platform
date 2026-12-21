import { describe, expect, it } from "vitest";
import { parseDocumentSnapshot } from "./invoice-snapshot";
import { renderInvoicePdf } from "./invoice-pdf";
import { renderCreditNotePdf } from "./credit-note-pdf";
import type { DocumentSnapshot } from "./invoice-snapshot";

function snapshot(overrides: Partial<DocumentSnapshot> = {}): DocumentSnapshot {
  return {
    version: 1,
    kind: "invoice",
    documentNumber: "F-2026-00001",
    issueDate: "2026-11-09",
    dueDate: "2026-11-23",
    currency: "NOK",
    exchangeRate: "1.00000000",
    seller: {
      name: "Selger AS",
      orgNumber: "999888777",
      address: "Gate 1",
      postalCode: "0150",
      city: "Oslo",
      country: "NO",
      email: "post@selger.test",
      bankAccount: "12345678901",
    },
    buyer: {
      name: "Kunde AS",
      orgNumber: "987654321",
      address: "Vei 2",
      postalCode: "5003",
      city: "Bergen",
    },
    contactName: "Kari",
    lines: [
      {
        description: "Arbeid",
        quantity: "2.00",
        unit: "time",
        unitPrice: "500.00",
        discountPercent: "0.00",
        discountAmount: "0.00",
        lineDiscount: "0.00",
        vatRate: "25.00",
        vatCode: "S",
        taxRateCode: "NO25",
        lineTotal: "1000.00",
        lineVat: "250.00",
      },
    ],
    subtotal: "1000.00",
    discountTotal: "0.00",
    vatTotal: "250.00",
    total: "1250.00",
    totalNok: "1250.00",
    vatBreakdown: [
      { vatRate: "25.00", vatCode: "S", taxableAmount: "1000.00", vatAmount: "250.00" },
    ],
    kid: "1234567890123",
    notes: "Takk for oppdraget",
    references: {
      quoteNumber: "T-1",
      orderNumber: "SO-1",
      workOrderReference: "O-1",
      reportNumber: "R-1",
    },
    generatedAt: "2026-11-09T10:00:00.000Z",
    ...overrides,
  };
}

describe("invoice snapshot og PDF", () => {
  it("tolker gyldig snapshot og avviser ugyldig JSON", () => {
    expect(parseDocumentSnapshot(JSON.stringify(snapshot()))).toMatchObject({
      documentNumber: "F-2026-00001",
      kind: "invoice",
    });
    expect(parseDocumentSnapshot("{}")).toBeNull();
    expect(parseDocumentSnapshot("ikke json")).toBeNull();
  });

  it("rendrer faktura-PDF fra snapshot", async () => {
    const buffer = await renderInvoicePdf(snapshot(), "nb");
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buffer.length).toBeGreaterThan(500);
  });

  it("rendrer kreditnota-PDF med referanse til originalfaktura", async () => {
    const credit = snapshot({
      kind: "credit_note",
      documentNumber: "K-2026-00001",
      creditNote: {
        number: "K-2026-00001",
        invoiceNumber: "F-2026-00001",
        invoiceDate: "2026-11-09",
        reason: "Feil mengde",
      },
    });
    const buffer = await renderCreditNotePdf(credit, "en");
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
  });
});
