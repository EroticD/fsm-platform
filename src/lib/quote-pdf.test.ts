import { describe, expect, it } from "vitest";
import { PDFParse } from "pdf-parse";
import {
  quotePdfLabels,
  renderQuotePdf,
  type QuotePdfData,
} from "./quote-pdf";

const data: QuotePdfData = {
  quoteNumber: "T-261211-ABC123",
  title: "Service av varmepumpe",
  status: "SENT",
  version: 2,
  seller: {
    name: "Eksempel Service AS",
    orgNumber: "912345678",
    address: "Gate 1",
    postalCode: "0150",
    city: "Oslo",
    email: "post@example.test",
    phone: "90000000",
  },
  buyer: {
    name: "Kunde AS",
    orgNumber: "987654321",
    address: "Kundegate 2",
    postalCode: "5000",
    city: "Bergen",
    email: "kunde@example.test",
  },
  contactName: "Kari Kunde",
  contactEmail: "kari@example.test",
  departmentName: "Oslo",
  currency: "EUR",
  exchangeRate: "11.50000000",
  subtotal: "1700.00",
  discountPercent: "10.00",
  discountAmount: "0.00",
  discountTotal: "200.00",
  vatTotal: "425.00",
  total: "2125.00",
  totalNok: "24437.50",
  vatRate: "25.00",
  validUntil: "2027-12-31",
  notes: "Monteres etter avtale.",
  termsFooter: "Betalingsbetingelser: 14 dager netto.",
  lines: [
    {
      description: "Arbeid",
      quantity: "2.00",
      unit: "time",
      unitPrice: "950.00",
      vatRate: "25.00",
      discountPercent: "0.00",
      discountAmount: "0.00",
      lineTotal: "1900.00",
      lineVat: "475.00",
    },
    {
      description: "Materiell",
      quantity: "1.00",
      unit: "stk",
      unitPrice: "200.00",
      vatRate: "15.00",
      discountPercent: "10.00",
      discountAmount: "0.00",
      lineTotal: "180.00",
      lineVat: "27.00",
    },
  ],
  vatBreakdown: [
    { vatRate: "25.00", taxableAmount: "1700.00", vatAmount: "425.00" },
  ],
  acceptedBy: "Kari Kunde",
  acceptedComment: "Godkjent",
};

async function pdfText(locale: string): Promise<string> {
  const buffer = await renderQuotePdf(data, locale);
  const parser = new PDFParse({ data: buffer });
  try {
    const { text } = await parser.getText();
    return text;
  } finally {
    await parser.destroy();
  }
}

describe("quote-pdf", () => {
  it("har etiketter for alle fire språk med norsk fallback", () => {
    for (const locale of ["nb", "en", "pl", "de"]) {
      const labels = quotePdfLabels(locale);
      expect(labels.title.length).toBeGreaterThan(0);
      expect(labels.vatBreakdown.length).toBeGreaterThan(0);
      expect(labels.terms.length).toBeGreaterThan(0);
    }
    expect(quotePdfLabels("uk").title).toBe("Tilbud");
  });

  it("rendrer en gyldig PDF med selger, kjøper, linjer, rabatt, MVA, gyldighet og vilkår", async () => {
    const buffer = await renderQuotePdf(data, "nb");
    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");

    const text = await pdfText("nb");
    const compact = text.replace(/\s+/g, "").toLowerCase();
    expect(text).toContain("Eksempel Service AS");
    expect(text).toContain("Kunde AS");
    expect(text).toContain("Service av varmepumpe");
    expect(text).toContain("T-261211-ABC123");
    expect(text).toContain("Arbeid");
    expect(text).toContain("Materiell");
    expect(text).toContain("2027-12-31");
    expect(text).toContain("Monteres etter avtale.");
    expect(text).toContain("Betalingsbetingelser");
    expect(compact).toContain("spesifikasjon");
    expect(text).toMatch(/2\s?125,00/);
    expect(text).toMatch(/24\s?437,50/);
    expect(text).toContain("Kari Kunde");
  });

  it("rendrer på engelsk", async () => {
    const text = await pdfText("en");
    const compact = text.replace(/\s+/g, "").toLowerCase();
    expect(compact).toContain("vatbreakdown");
    expect(text).toContain("Quote number");
  });
});
