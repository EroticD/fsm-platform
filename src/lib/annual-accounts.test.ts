import { describe, expect, it } from "vitest";
import {
  buildAnnualReportSnapshot,
  computeAnnualAccounts,
  defaultAnnualReportNotes,
  normalizeAnnualReportNotes,
  parseAnnualReportNotes,
  parseAnnualReportSnapshot,
  serializeAnnualReportNotes,
} from "./annual-accounts";

const accounts = [
  { id: "a-bank", accountNumber: "1920", name: "Bankinnskudd", type: "ASSET" },
  { id: "a-recv", accountNumber: "1500", name: "Kundefordringer", type: "ASSET" },
  { id: "a-vat", accountNumber: "2700", name: "Utgående mva", type: "LIABILITY" },
  { id: "a-eq", accountNumber: "2050", name: "Egenkapital", type: "EQUITY" },
  { id: "a-income", accountNumber: "3000", name: "Salgsinntekter", type: "INCOME" },
  { id: "a-expense", accountNumber: "4000", name: "Varekjøp", type: "EXPENSE" },
];

const lines = [
  { accountId: "a-bank", debit: 5000, credit: 400 },
  { accountId: "a-recv", debit: 1250, credit: 0 },
  { accountId: "a-vat", debit: 0, credit: 250 },
  { accountId: "a-eq", debit: 0, credit: 5000 },
  { accountId: "a-income", debit: 0, credit: 1000 },
  { accountId: "a-expense", debit: 400, credit: 0 },
];

describe("computeAnnualAccounts", () => {
  it("beregner resultat og balanse per konto og gruppe", () => {
    const result = computeAnnualAccounts({ accounts, lines });

    expect(result.incomeStatement).toEqual({
      incomeLines: [
        { accountNumber: "3000", name: "Salgsinntekter", amount: 1000 },
      ],
      expenseLines: [
        { accountNumber: "4000", name: "Varekjøp", amount: 400 },
      ],
      totalIncome: 1000,
      totalExpenses: 400,
      result: 600,
    });

    expect(result.balanceSheet).toEqual({
      assetLines: [
        { accountNumber: "1500", name: "Kundefordringer", amount: 1250 },
        { accountNumber: "1920", name: "Bankinnskudd", amount: 4600 },
      ],
      liabilityLines: [
        { accountNumber: "2700", name: "Utgående mva", amount: 250 },
      ],
      equityLines: [
        { accountNumber: "2050", name: "Egenkapital", amount: 5000 },
      ],
      totalAssets: 5850,
      totalLiabilities: 250,
      totalEquity: 5000,
      result: 600,
      totalEquityAndLiabilities: 5850,
      balanced: true,
      difference: 0,
    });
  });

  it("avdekker at balansen ikke balanserer", () => {
    const result = computeAnnualAccounts({
      accounts,
      lines: lines.filter(
        (line) => line.accountId !== "a-vat" || line.credit === 0,
      ),
    });

    expect(result.balanceSheet.balanced).toBe(false);
    expect(result.balanceSheet.difference).toBe(250);
  });

  it("håndterer øre og negativ saldo uten flyttallsavvik", () => {
    const result = computeAnnualAccounts({
      accounts: [
        { id: "x", accountNumber: "1920", name: "Bank", type: "ASSET" },
        { id: "y", accountNumber: "2050", name: "Egenkapital", type: "EQUITY" },
        { id: "z", accountNumber: "3000", name: "Inntekt", type: "INCOME" },
        { id: "w", accountNumber: "4000", name: "Kostnad", type: "EXPENSE" },
      ],
      lines: [
        { accountId: "x", debit: "100.10", credit: "0" },
        { accountId: "y", debit: "0", credit: "0.10" },
        { accountId: "z", debit: "0", credit: "200.00" },
        { accountId: "w", debit: "100.00", credit: "0" },
      ],
    });

    expect(result.incomeStatement.result).toBe(100);
    expect(result.balanceSheet.totalAssets).toBe(100.1);
    expect(result.balanceSheet.totalEquityAndLiabilities).toBe(100.1);
    expect(result.balanceSheet.balanced).toBe(true);
  });

  it("utelater kontoer uten saldo og ukjente kontotyper", () => {
    const result = computeAnnualAccounts({
      accounts: [
        ...accounts,
        { id: "unused", accountNumber: "1999", name: "Tom", type: "ASSET" },
        { id: "unknown", accountNumber: "9999", name: "Ukjent", type: "OTHER" },
      ],
      lines: [
        ...lines,
        { accountId: "unknown", debit: 999, credit: 0 },
      ],
    });

    expect(result.balanceSheet.assetLines.map((line) => line.accountNumber)).toEqual([
      "1500",
      "1920",
    ]);
    expect(result.balanceSheet.balanced).toBe(true);
  });
});

describe("noter og snapshot", () => {
  it("normaliserer og tolker standardnoter med fallback", () => {
    const defaults = defaultAnnualReportNotes(2026);
    expect(normalizeAnnualReportNotes({}, 2026)).toEqual(defaults);
    expect(parseAnnualReportNotes("ikke json", 2026)).toEqual(defaults);
    expect(parseAnnualReportNotes(null, 2026)).toEqual(defaults);

    const custom = {
      accountingPrinciples: "  Prinsipp A  ",
      goingConcern: "Fortsett drift ja",
      employees: "12 ansatte",
      eventsAfterBalanceDate: "Ingen",
    };
    expect(normalizeAnnualReportNotes(custom, 2026)).toEqual({
      ...custom,
      accountingPrinciples: "Prinsipp A",
    });
    expect(
      parseAnnualReportNotes(serializeAnnualReportNotes(custom), 2026),
    ).toEqual({ ...custom, accountingPrinciples: "Prinsipp A" });
  });

  it("bygger og tolker et snapshot med resultat, balanse og noter", () => {
    const notes = {
      accountingPrinciples: "Prinsipper",
      goingConcern: "Drift",
      employees: "3 ansatte",
      eventsAfterBalanceDate: "Ingen hendelser",
    };
    const snapshot = buildAnnualReportSnapshot({
      year: 2026,
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      fiscalYearStatus: "CLOSED",
      companyName: "Test Service AS",
      generatedAt: new Date("2027-03-01T10:00:00.000Z"),
      generatedByName: "Regnskap",
      accounts,
      lines,
      notes,
    });

    expect(snapshot).toMatchObject({
      version: 1,
      year: 2026,
      startDate: "2026-01-01",
      endDate: "2026-12-31",
      fiscalYearStatus: "CLOSED",
      companyName: "Test Service AS",
      generatedAt: "2027-03-01T10:00:00.000Z",
      generatedByName: "Regnskap",
      notes,
    });
    expect(snapshot.incomeStatement.result).toBe(600);
    expect(snapshot.balanceSheet.balanced).toBe(true);

    const parsed = parseAnnualReportSnapshot(JSON.stringify(snapshot));
    expect(parsed).toEqual(snapshot);
    expect(parseAnnualReportSnapshot("{}")).toBeNull();
    expect(parseAnnualReportSnapshot("ødelagt")).toBeNull();
  });
});
