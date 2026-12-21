import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  ACCOUNTS,
  CHART_OF_ACCOUNTS,
  groupVatFromLines,
  isBalanced,
  normalizeJournalLines,
  normalizeLedgerDate,
  roundMoney,
  toDecimal,
  toNok,
} from "./ledger";

describe("kontoplan", () => {
  it("inneholder norske standardkontoer for bank, fordringer, MVA, inntekt og årsresultat", () => {
    const numbers = new Set(CHART_OF_ACCOUNTS.map((account) => account.accountNumber));
    for (const required of [
      ACCOUNTS.BANK,
      ACCOUNTS.RECEIVABLES,
      ACCOUNTS.PAYABLES,
      ACCOUNTS.OUTPUT_VAT,
      ACCOUNTS.INPUT_VAT,
      ACCOUNTS.SALES_INCOME,
      ACCOUNTS.PURCHASES,
      ACCOUNTS.PAYROLL,
      ACCOUNTS.DEPRECIATION,
      ACCOUNTS.RENT,
      ACCOUNTS.EQUITY,
      ACCOUNTS.RETAINED_RESULT,
    ]) {
      expect(numbers.has(required), `mangler konto ${required}`).toBe(true);
    }
    const byNumber = new Map(CHART_OF_ACCOUNTS.map((account) => [account.accountNumber, account]));
    expect(byNumber.get("1920")?.type).toBe("ASSET");
    expect(byNumber.get("1500")?.type).toBe("ASSET");
    expect(byNumber.get("2400")?.type).toBe("LIABILITY");
    expect(byNumber.get("2600")?.type).toBe("LIABILITY");
    expect(byNumber.get("2700")?.type).toBe("ASSET");
    expect(byNumber.get("3000")?.type).toBe("INCOME");
    expect(byNumber.get("4300")?.type).toBe("EXPENSE");
    expect(byNumber.get("6300")?.type).toBe("EXPENSE");
    expect(byNumber.get("2050")?.type).toBe("EQUITY");
    expect(byNumber.get("8800")?.type).toBe("EQUITY");
  });
});

describe("normalizeJournalLines og balanse", () => {
  it("godtar et balansert bilag med debet lik kredit", () => {
    const result = normalizeJournalLines([
      { accountNumber: "1920", debit: "1250,50" },
      { accountNumber: "3000", credit: "1000,40" },
      { accountNumber: "2600", credit: "250,10" },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.totalDebit.toFixed(2)).toBe("1250.50");
    expect(result.totalCredit.toFixed(2)).toBe("1250.50");
    expect(result.lines).toHaveLength(3);
  });

  it("avviser bilag der debet og kredit ikke er like store", () => {
    const result = normalizeJournalLines([
      { accountNumber: "1920", debit: "100.00" },
      { accountNumber: "3000", credit: "90.00" },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe("unbalanced");
    expect(isBalanced([{ debit: 100, credit: 0 }, { debit: 0, credit: 90 }])).toBe(false);
  });

  it("avviser linjer med både debet og kredit, tomme linjer og for få linjer", () => {
    const both = normalizeJournalLines([
      { accountNumber: "1920", debit: "10", credit: "10" },
      { accountNumber: "3000", credit: "10" },
    ]);
    expect(both.ok).toBe(false);
    if (!both.ok) expect(both.error).toBe("lineBothSides");

    const empty = normalizeJournalLines([
      { accountNumber: "1920", debit: "10" },
      { accountNumber: "3000" },
    ]);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toBe("emptyLine");

    const few = normalizeJournalLines([{ accountNumber: "1920", debit: "10" }]);
    expect(few.ok).toBe(false);
    if (!few.ok) expect(few.error).toBe("noLines");

    const missing = normalizeJournalLines([
      { debit: "10" },
      { accountNumber: "3000", credit: "10" },
    ]);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toBe("missingAccount");

    const negative = normalizeJournalLines([
      { accountNumber: "1920", debit: "-10" },
      { accountNumber: "3000", credit: "-10" },
    ]);
    expect(negative.ok).toBe(false);
    if (!negative.ok) expect(negative.error).toBe("negativeAmount");
  });

  it("avrunder til øre med halv opp", () => {
    expect(roundMoney(new Prisma.Decimal("10.005")).toFixed(2)).toBe("10.01");
    expect(roundMoney(new Prisma.Decimal("10.004")).toFixed(2)).toBe("10.00");
  });
});

describe("MVA-gruppering per dokument", () => {
  it("grupperer linjer med ulike satser og summerer grunnlag og MVA", () => {
    const groups = groupVatFromLines(
      [
        { vatRate: 25, lineTotal: "1000", lineVat: "250", taxRateId: "tr-25" },
        { vatRate: 15, lineTotal: "200", lineVat: "30", taxRateId: "tr-15" },
        { vatRate: 25, lineTotal: "500", lineVat: "125", taxRateId: "tr-25" },
      ],
      25,
      new Prisma.Decimal("1700"),
      new Prisma.Decimal("405"),
    );
    expect(groups).toHaveLength(2);
    const high = groups.find((group) => group.vatRate.toNumber() === 25);
    expect(high?.base.toFixed(2)).toBe("1500.00");
    expect(high?.vat.toFixed(2)).toBe("375.00");
    expect(high?.taxRateId).toBe("tr-25");
    const mid = groups.find((group) => group.vatRate.toNumber() === 15);
    expect(mid?.base.toFixed(2)).toBe("200.00");
    expect(mid?.vat.toFixed(2)).toBe("30.00");
  });

  it("faller tilbake til dokumentets totaler når linjene ikke stemmer", () => {
    const groups = groupVatFromLines(
      [{ vatRate: 25, lineTotal: "999", lineVat: "249.75" }],
      25,
      new Prisma.Decimal("1000"),
      new Prisma.Decimal("250"),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].base.toFixed(2)).toBe("1000.00");
    expect(groups[0].vat.toFixed(2)).toBe("250.00");
  });

  it("lager én gruppe uten linjer", () => {
    const groups = groupVatFromLines([], 15, new Prisma.Decimal("200"), new Prisma.Decimal("30"));
    expect(groups).toHaveLength(1);
    expect(groups[0].vatRate.toFixed(0)).toBe("15");
    expect(groups[0].base.toFixed(2)).toBe("200.00");
  });
});

describe("datoer og valuta", () => {
  it("tolker dato-only uten tidssoneglidning", () => {
    expect(normalizeLedgerDate("2026-05-01")?.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    expect(normalizeLedgerDate(new Date("2026-05-01T23:30:00Z"))?.toISOString()).toBe(
      "2026-05-01T00:00:00.000Z",
    );
    expect(normalizeLedgerDate("ugyldig")).toBeNull();
  });

  it("konverterer til NOK med kurs og standard 1", () => {
    expect(toNok(toDecimal("100"), "10.5").toFixed(2)).toBe("1050.00");
    expect(toNok(toDecimal("100"), null).toFixed(2)).toBe("100.00");
  });
});
