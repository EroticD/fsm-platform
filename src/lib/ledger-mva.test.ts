import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  buildVatReturn,
  parseVatTerm,
  VAT_RETURN_CODES,
  vatReportToCsv,
  vatTermForDate,
  vatTermRange,
  type VatSourceEntry,
} from "./ledger-mva";

function entry(
  type: string,
  lines: Array<{ accountNumber: string; accountType: string; debit?: number; credit?: number; vatRate?: number }>,
): VatSourceEntry {
  return {
    entryNumber: "B-2026-00001",
    date: new Date("2026-05-10T00:00:00Z"),
    type,
    status: "POSTED",
    lines: lines.map((line) => ({
      accountNumber: line.accountNumber,
      accountType: line.accountType,
      debit: new Prisma.Decimal(line.debit ?? 0),
      credit: new Prisma.Decimal(line.credit ?? 0),
      vatRate: line.vatRate === undefined ? null : new Prisma.Decimal(line.vatRate),
    })),
  };
}

describe("MVA-terminer", () => {
  it("deler året inn i seks terminer med riktige datoer", () => {
    expect(vatTermRange(2026, 1)).toEqual({
      from: new Date("2026-01-01T00:00:00Z"),
      to: new Date("2026-02-28T00:00:00Z"),
    });
    expect(vatTermRange(2024, 1).to).toEqual(new Date("2024-02-29T00:00:00Z"));
    expect(vatTermRange(2026, 6)).toEqual({
      from: new Date("2026-11-01T00:00:00Z"),
      to: new Date("2026-12-31T00:00:00Z"),
    });
    expect(vatTermForDate(new Date("2026-05-15T00:00:00Z"))).toEqual({ year: 2026, term: 3 });
    expect(vatTermForDate(new Date("2026-12-31T00:00:00Z"))).toEqual({ year: 2026, term: 6 });
    expect(parseVatTerm("3")).toBe(3);
    expect(parseVatTerm("7")).toBeNull();
    expect(parseVatTerm("x")).toBeNull();
  });
});

describe("MVA-melding per termin", () => {
  const report = buildVatReturn({
    year: 2026,
    term: 3,
    ...vatTermRange(2026, 3),
    generatedAt: new Date("2026-07-01T12:00:00Z"),
    entries: [
      entry("INVOICE", [
        { accountNumber: "1500", accountType: "ASSET", debit: 1250 },
        { accountNumber: "3000", accountType: "INCOME", credit: 1000, vatRate: 25 },
        { accountNumber: "2600", accountType: "LIABILITY", credit: 250, vatRate: 25 },
      ]),
      entry("INVOICE", [
        { accountNumber: "1500", accountType: "ASSET", debit: 1150 },
        { accountNumber: "3000", accountType: "INCOME", credit: 1000, vatRate: 15 },
        { accountNumber: "2600", accountType: "LIABILITY", credit: 150, vatRate: 15 },
      ]),
      entry("INVOICE", [
        { accountNumber: "1500", accountType: "ASSET", debit: 1120 },
        { accountNumber: "3000", accountType: "INCOME", credit: 1000, vatRate: 12 },
        { accountNumber: "2600", accountType: "LIABILITY", credit: 120, vatRate: 12 },
      ]),
      entry("INVOICE", [
        { accountNumber: "1500", accountType: "ASSET", debit: 500 },
        { accountNumber: "3100", accountType: "INCOME", credit: 500, vatRate: 0 },
      ]),
      entry("MANUAL", [
        { accountNumber: "4300", accountType: "EXPENSE", debit: 500, vatRate: 25 },
        { accountNumber: "2700", accountType: "ASSET", debit: 125, vatRate: 25 },
        { accountNumber: "1920", accountType: "ASSET", credit: 625 },
      ]),
      entry("CREDIT_NOTE", [
        { accountNumber: "3000", accountType: "INCOME", debit: 100, vatRate: 25 },
        { accountNumber: "2600", accountType: "LIABILITY", debit: 25, vatRate: 25 },
        { accountNumber: "1500", accountType: "ASSET", credit: 125 },
      ]),
      // Skal holdes utenfor meldingen.
      entry("VAT_SETTLEMENT", [
        { accountNumber: "2600", accountType: "LIABILITY", debit: 495, vatRate: 25 },
        { accountNumber: "2700", accountType: "ASSET", credit: 125, vatRate: 25 },
        { accountNumber: "2740", accountType: "LIABILITY", credit: 370 },
      ]),
    ],
  });

  it("beregner grunnlag og avgift per sats med norske MVA-koder", () => {
    const byCode = new Map(report.lines.map((line) => [line.code, line]));
    expect(byCode.get(VAT_RETURN_CODES.salesBase25.code)).toMatchObject({
      base: "900.00",
      vat: "0.00",
    });
    expect(byCode.get(VAT_RETURN_CODES.salesBase15.code)?.base).toBe("1000.00");
    expect(byCode.get(VAT_RETURN_CODES.salesBase12.code)?.base).toBe("1000.00");
    expect(byCode.get(VAT_RETURN_CODES.salesBase0.code)?.base).toBe("500.00");
    expect(byCode.get(VAT_RETURN_CODES.outgoingVat25.code)?.vat).toBe("225.00");
    expect(byCode.get(VAT_RETURN_CODES.outgoingVat15.code)?.vat).toBe("150.00");
    expect(byCode.get(VAT_RETURN_CODES.outgoingVat12.code)?.vat).toBe("120.00");
    expect(byCode.get(VAT_RETURN_CODES.inputVat25.code)?.vat).toBe("125.00");
    expect(byCode.get(VAT_RETURN_CODES.purchaseBase25.code)?.base).toBe("500.00");
  });

  it("summerer salgsgrunnlag, utgående og inngående MVA", () => {
    expect(report.totals.salesBase).toBe("3400.00");
    expect(report.totals.outgoingVat).toBe("495.00");
    expect(report.totals.purchaseBase).toBe("500.00");
    expect(report.totals.inputVat).toBe("125.00");
    expect(report.totals.netVat).toBe("370.00");
    expect(report.totals.payable).toBe(true);
    expect(report.from).toBe("2026-05-01");
    expect(report.to).toBe("2026-06-30");
  });

  it("viser til gode når inngående MVA er større enn utgående", () => {
    const refund = buildVatReturn({
      year: 2026,
      term: 1,
      ...vatTermRange(2026, 1),
      entries: [
        entry("MANUAL", [
          { accountNumber: "4300", accountType: "EXPENSE", debit: 1000, vatRate: 25 },
          { accountNumber: "2700", accountType: "ASSET", debit: 250, vatRate: 25 },
          { accountNumber: "1920", accountType: "ASSET", credit: 1250 },
        ]),
      ],
    });
    expect(refund.totals.netVat).toBe("-250.00");
    expect(refund.totals.payable).toBe(false);
  });

  it("eksporterer MVA-melding som CSV med koder og sum", () => {
    const csv = vatReportToCsv(report);
    expect(csv).toContain('"Kode";"Beskrivelse";"Type";"Sats";"Grunnlag";"Avgift"');
    expect(csv).toContain("3.1.1");
    expect(csv).toContain("3.2.1");
    expect(csv).toContain("SUM");
    expect(csv).toContain("370.00");
  });
});
