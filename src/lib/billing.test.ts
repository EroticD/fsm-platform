import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  calculateDocument,
  deriveInvoiceStatus,
  formatAmount,
  invoiceOutstanding,
  normalizeCurrency,
  normalizeDiscountAmount,
  normalizeDiscountPercent,
  normalizeExchangeRate,
  normalizeVatRate,
  parseMoney,
  roundMoney,
} from "./billing";

describe("pengeberegning", () => {
  it("regner linjesum og MVA med halv opp til øre", () => {
    const result = calculateDocument(
      [
        { description: "Arbeid", quantity: "3", unitPrice: "199.99", vatRate: "25" },
        { description: "Del", quantity: "0.1", unitPrice: "0.2", vatRate: "15" },
      ],
      25,
    );
    expect(result.lines[0]).toMatchObject({
      lineTotal: "599.97",
      lineVat: "149.99",
    });
    expect(result.lines[1]).toMatchObject({
      lineTotal: "0.02",
      lineVat: "0.00",
    });
    expect(result.subtotal).toBe("599.99");
    expect(result.vatTotal).toBe("149.99");
    expect(result.total).toBe("749.98");
  });

  it("runder 1,005 opp til 1,01 og håndterer negativ null", () => {
    expect(roundMoney(new Prisma.Decimal("1.005")).toFixed(2)).toBe("1.01");
    expect(roundMoney(new Prisma.Decimal("-0.001")).toFixed(2)).toBe("0.00");
  });

  it("tolker komma som desimaltegn og avviser søppel", () => {
    expect(parseMoney("12,50")?.toFixed(2)).toBe("12.50");
    expect(parseMoney(" 1 234,50 ")?.toFixed(2)).toBe("1234.50");
    expect(parseMoney("12,5,0")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
  });

  it("bruker standard MVA når satsen mangler eller er ugyldig", () => {
    expect(normalizeVatRate(undefined, 25)).toBe("25.00");
    expect(normalizeVatRate("12", 25)).toBe("12.00");
    expect(normalizeVatRate("-1", 25)).toBe("25.00");
    expect(normalizeVatRate("101", 25)).toBe("25.00");
  });

  it("beregner utestående uten negative beløp", () => {
    expect(
      invoiceOutstanding({
        total: "100.00",
        paidTotal: "40.00",
        creditedTotal: "10.00",
        dueDate: null,
        issueDate: null,
      }),
    ).toBe("50.00");
    expect(
      invoiceOutstanding({
        total: "100.00",
        paidTotal: "110.00",
        creditedTotal: "0.00",
        dueDate: null,
        issueDate: null,
      }),
    ).toBe("0.00");
  });
});

describe("fakturastatus", () => {
  const future = new Date("2026-12-31T00:00:00.000Z");
  const past = new Date("2026-01-01T00:00:00.000Z");
  const today = new Date("2026-06-01T00:00:00.000Z");

  it("avleder betalt, delvis betalt og forfalt", () => {
    expect(
      deriveInvoiceStatus(
        { total: "100", paidTotal: "0", creditedTotal: "0", dueDate: future, issueDate: null },
        "SENT",
        today,
      ),
    ).toBe("SENT");
    expect(
      deriveInvoiceStatus(
        { total: "100", paidTotal: "25", creditedTotal: "0", dueDate: future, issueDate: null },
        "SENT",
        today,
      ),
    ).toBe("PARTIALLY_PAID");
    expect(
      deriveInvoiceStatus(
        { total: "100", paidTotal: "100", creditedTotal: "0", dueDate: future, issueDate: null },
        "SENT",
        today,
      ),
    ).toBe("PAID");
    expect(
      deriveInvoiceStatus(
        { total: "100", paidTotal: "25", creditedTotal: "0", dueDate: past, issueDate: null },
        "SENT",
        today,
      ),
    ).toBe("OVERDUE");
  });

  it("lar kreditert og kladd være eksplisitte tilstander", () => {
    expect(
      deriveInvoiceStatus(
        { total: "100", paidTotal: "0", creditedTotal: "100", dueDate: past, issueDate: null },
        "SENT",
        today,
      ),
    ).toBe("CREDITED");
    expect(
      deriveInvoiceStatus(
        { total: "100", paidTotal: "0", creditedTotal: "0", dueDate: past, issueDate: null },
        "DRAFT",
        today,
      ),
    ).toBe("SENT");
  });
});

describe("rabatt, MVA-oppsummering og valuta", () => {
  it("trekker linjerabatt (prosent og beløp) fra før MVA", () => {
    const result = calculateDocument([
      {
        description: "Arbeid",
        quantity: "2",
        unitPrice: "100",
        vatRate: "25",
        discountPercent: "10",
        discountAmount: "20",
      },
    ]);

    // Brutto 200 - 10 % (20) - 20 = 160. MVA 25 % = 40.
    expect(result.lines[0]).toMatchObject({
      discountPercent: "10.00",
      discountAmount: "20.00",
      lineDiscount: "40.00",
      lineTotal: "160.00",
      lineVat: "40.00",
    });
    expect(result.subtotal).toBe("160.00");
    expect(result.discountTotal).toBe("40.00");
    expect(result.vatTotal).toBe("40.00");
    expect(result.total).toBe("200.00");
  });

  it("begrenser linjerabatt til bruttolinjesummen", () => {
    const result = calculateDocument([
      {
        description: "Del",
        quantity: "1",
        unitPrice: "50",
        vatRate: "25",
        discountPercent: "50",
        discountAmount: "100",
      },
    ]);
    expect(result.lines[0].lineDiscount).toBe("50.00");
    expect(result.lines[0].lineTotal).toBe("0.00");
    expect(result.lines[0].lineVat).toBe("0.00");
    expect(result.subtotal).toBe("0.00");
  });

  it("fordeler dokumentrabatt forholdsmessig på linjene før MVA", () => {
    const result = calculateDocument(
      [
        { description: "A", quantity: "1", unitPrice: "100", vatRate: "25" },
        { description: "B", quantity: "1", unitPrice: "300", vatRate: "15" },
      ],
      25,
      { discountPercent: "10" },
    );

    // Netto 100 + 300 = 400. Dokumentrabatt 10 % = 40 -> 10 på A, 30 på B.
    expect(result.lines[0]).toMatchObject({
      lineTotal: "90.00",
      lineVat: "22.50",
      lineDiscount: "10.00",
    });
    expect(result.lines[1]).toMatchObject({
      lineTotal: "270.00",
      lineVat: "40.50",
      lineDiscount: "30.00",
    });
    expect(result.subtotal).toBe("360.00");
    expect(result.discountTotal).toBe("40.00");
    expect(result.vatTotal).toBe("63.00");
    expect(result.total).toBe("423.00");
  });

  it("håndterer dokumentrabatt i beløp med øreavrunding og rest til siste linje", () => {
    const result = calculateDocument(
      [
        { description: "A", quantity: "1", unitPrice: "100", vatRate: "25" },
        { description: "B", quantity: "1", unitPrice: "100", vatRate: "25" },
        { description: "C", quantity: "1", unitPrice: "100", vatRate: "25" },
      ],
      25,
      { discountAmount: "100" },
    );
    // 100 / 3 = 33.333... -> 33.33 per linje, rest 0.01 til siste.
    expect(result.lines.map((line) => line.lineTotal)).toEqual([
      "66.67",
      "66.67",
      "66.66",
    ]);
    expect(result.discountTotal).toBe("100.00");
    expect(result.subtotal).toBe("200.00");
    // MVA rundes per linje: 16.67 + 16.67 + 16.67 = 50.01.
    expect(result.vatTotal).toBe("50.01");
    expect(result.total).toBe("250.01");
  });

  it("summerer MVA per sats og bevarer taxRateId/vatCode", () => {
    const result = calculateDocument([
      {
        description: "Mat",
        quantity: "1",
        unitPrice: "100",
        vatRate: "15",
        taxRateId: "tax-15",
        vatCode: "s",
      },
      {
        description: "Arbeid",
        quantity: "1",
        unitPrice: "200",
        vatRate: "25",
        taxRateId: "tax-25",
      },
      { description: "Fritatt", quantity: "1", unitPrice: "50", vatRate: "0" },
      { description: "Mer arbeid", quantity: "1", unitPrice: "100", vatRate: "25" },
    ]);

    expect(result.vatBreakdown).toEqual([
      { vatRate: "25.00", taxableAmount: "300.00", vatAmount: "75.00" },
      { vatRate: "15.00", taxableAmount: "100.00", vatAmount: "15.00" },
      { vatRate: "0.00", taxableAmount: "50.00", vatAmount: "0.00" },
    ]);
    expect(result.lines[0]).toMatchObject({ taxRateId: "tax-15", vatCode: "S" });
    expect(result.lines[1]).toMatchObject({ taxRateId: "tax-25", vatCode: null });
    expect(result.vatTotal).toBe("90.00");
    expect(result.total).toBe("540.00");
  });

  it("regner totalNok med valutakurs og normaliserer valuta", () => {
    const result = calculateDocument(
      [{ description: "Konsultasjon", quantity: "2", unitPrice: "100", vatRate: "25" }],
      25,
      { currency: "eur", exchangeRate: "11.5" },
    );

    expect(result.currency).toBe("EUR");
    expect(result.exchangeRate).toBe("11.50000000");
    expect(result.total).toBe("250.00");
    expect(result.totalNok).toBe("2875.00");

    const nok = calculateDocument([
      { description: "Arbeid", quantity: "1", unitPrice: "100", vatRate: "25" },
    ]);
    expect(nok.currency).toBe("NOK");
    expect(nok.exchangeRate).toBe("1.00000000");
    expect(nok.totalNok).toBe("125.00");
  });

  it("normaliserer rabatt-, kurs- og valutainput", () => {
    expect(normalizeDiscountPercent("-5").toFixed(2)).toBe("0.00");
    expect(normalizeDiscountPercent("150").toFixed(2)).toBe("100.00");
    expect(normalizeDiscountPercent("12,5").toFixed(2)).toBe("12.50");
    expect(normalizeDiscountAmount("-1").toFixed(2)).toBe("0.00");
    expect(normalizeDiscountAmount("25").toFixed(2)).toBe("25.00");
    expect(normalizeExchangeRate("0").toFixed(2)).toBe("1.00");
    expect(normalizeExchangeRate("11,5").toFixed(2)).toBe("11.50");
    expect(normalizeCurrency("usd")).toBe("USD");
    expect(normalizeCurrency("kroner")).toBe("NOK");
  });
});

describe("formatAmount", () => {
  it("formaterer NOK med to desimaler", () => {
    expect(formatAmount("1234.5", "NOK")).toContain("1");
    expect(formatAmount("1234.5", "NOK")).toContain(",50");
  });
});
