// i18n-ignore-file: standardnoter og etiketter er regnskapsdata, ikke UI-tekst.
/**
 * Beregning og datatyper for årsregnskapet.
 *
 * Alle beløp regnes i øre (heltall) internt og returneres som NOK med to
 * desimaler. Det gjør at balansekontrollen er eksakt og ikke avhenger av
 * flyttallsavrunding. Årsregnskapet bygges fra hovedboken: hver konto får
 * saldoen sin fra debet/kredit på posteringene i regnskapsåret, og linjene
 * grupperes etter kontotype (eiendel, gjeld, egenkapital, inntekt, kostnad).
 */

export type AnnualAccountType =
  | "ASSET"
  | "LIABILITY"
  | "EQUITY"
  | "INCOME"
  | "EXPENSE";

const ACCOUNT_TYPES: readonly AnnualAccountType[] = [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "INCOME",
  "EXPENSE",
];

export type DecimalLike = number | string | { toString(): string };

export type AnnualAccountInput = {
  id: string;
  accountNumber: string;
  name: string;
  type: string;
  sortOrder?: number;
};

export type AnnualJournalLineInput = {
  accountId: string;
  debit: DecimalLike;
  credit: DecimalLike;
};

export type StatementLine = {
  accountNumber: string;
  name: string;
  amount: number;
};

export type IncomeStatement = {
  incomeLines: StatementLine[];
  expenseLines: StatementLine[];
  totalIncome: number;
  totalExpenses: number;
  result: number;
};

export type BalanceSheet = {
  assetLines: StatementLine[];
  liabilityLines: StatementLine[];
  equityLines: StatementLine[];
  totalAssets: number;
  totalLiabilities: number;
  totalEquity: number;
  result: number;
  totalEquityAndLiabilities: number;
  balanced: boolean;
  difference: number;
};

export type AnnualReportNotes = {
  accountingPrinciples: string;
  goingConcern: string;
  employees: string;
  eventsAfterBalanceDate: string;
};

export type AnnualReportSnapshot = {
  version: 1;
  year: number;
  startDate: string;
  endDate: string;
  fiscalYearStatus: string;
  companyName: string;
  generatedAt: string;
  generatedByName: string | null;
  incomeStatement: IncomeStatement;
  balanceSheet: BalanceSheet;
  notes: AnnualReportNotes;
};

export const ANNUAL_REPORT_NOTE_FIELDS = [
  "accountingPrinciples",
  "goingConcern",
  "employees",
  "eventsAfterBalanceDate",
] as const satisfies ReadonlyArray<keyof AnnualReportNotes>;

export const ANNUAL_REPORT_NOTE_MAX_LENGTH = 8000;

function toCents(value: DecimalLike | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const numeric = Number(value.toString());
  if (!Number.isFinite(numeric)) return 0;
  return Math.round(numeric * 100);
}

function fromCents(cents: number): number {
  const value = cents / 100;
  return Object.is(value, -0) ? 0 : Math.round(value * 100) / 100;
}

function compareAccounts(a: AnnualAccountInput, b: AnnualAccountInput): number {
  const byNumber = a.accountNumber.localeCompare(b.accountNumber, "nb", {
    numeric: true,
  });
  if (byNumber !== 0) return byNumber;
  return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
}

function isAccountType(value: string): value is AnnualAccountType {
  return (ACCOUNT_TYPES as readonly string[]).includes(value);
}

type AccountTotals = {
  account: AnnualAccountInput;
  type: AnnualAccountType;
  debitCents: number;
  creditCents: number;
};

/**
 * Beregner resultatregnskap og balanse fra kontoer og hovedboksposteringer.
 *
 * Posteringer som hører til utkast eller reverserte bilag skal være filtrert
 * bort av kalleren (tjenesten henter bare `POSTED`). Funksjonen tar derfor
 * alle linjene den får og summerer debet og kredit per konto.
 */
export function computeAnnualAccounts(input: {
  accounts: AnnualAccountInput[];
  lines: AnnualJournalLineInput[];
}): {
  incomeStatement: IncomeStatement;
  balanceSheet: BalanceSheet;
} {
  const byId = new Map<string, AccountTotals>();
  for (const account of input.accounts) {
    if (!isAccountType(account.type)) continue;
    byId.set(account.id, {
      account,
      type: account.type,
      debitCents: 0,
      creditCents: 0,
    });
  }

  for (const line of input.lines) {
    const totals = byId.get(line.accountId);
    if (!totals) continue;
    totals.debitCents += toCents(line.debit);
    totals.creditCents += toCents(line.credit);
  }

  const incomeLines: StatementLine[] = [];
  const expenseLines: StatementLine[] = [];
  const assetLines: StatementLine[] = [];
  const liabilityLines: StatementLine[] = [];
  const equityLines: StatementLine[] = [];

  let totalIncomeCents = 0;
  let totalExpensesCents = 0;
  let totalAssetsCents = 0;
  let totalLiabilitiesCents = 0;
  let totalEquityCents = 0;

  const ordered = [...byId.values()].sort((a, b) =>
    compareAccounts(a.account, b.account),
  );

  for (const totals of ordered) {
    const { account, type, debitCents, creditCents } = totals;
    // Saldo i debet/kredit-retning: eiendeler og kostnader er debetnormale,
    // gjeld, egenkapital og inntekter er kreditnormale.
    const debitNormal = type === "ASSET" || type === "EXPENSE";
    const balanceCents = debitNormal
      ? debitCents - creditCents
      : creditCents - debitCents;
    if (balanceCents === 0) continue;

    const line: StatementLine = {
      accountNumber: account.accountNumber,
      name: account.name,
      amount: fromCents(balanceCents),
    };

    switch (type) {
      case "INCOME":
        incomeLines.push(line);
        totalIncomeCents += balanceCents;
        break;
      case "EXPENSE":
        expenseLines.push(line);
        totalExpensesCents += balanceCents;
        break;
      case "ASSET":
        assetLines.push(line);
        totalAssetsCents += balanceCents;
        break;
      case "LIABILITY":
        liabilityLines.push(line);
        totalLiabilitiesCents += balanceCents;
        break;
      case "EQUITY":
        equityLines.push(line);
        totalEquityCents += balanceCents;
        break;
    }
  }

  const resultCents = totalIncomeCents - totalExpensesCents;
  const totalEquityAndLiabilitiesCents =
    totalLiabilitiesCents + totalEquityCents + resultCents;
  const differenceCents = totalAssetsCents - totalEquityAndLiabilitiesCents;

  return {
    incomeStatement: {
      incomeLines,
      expenseLines,
      totalIncome: fromCents(totalIncomeCents),
      totalExpenses: fromCents(totalExpensesCents),
      result: fromCents(resultCents),
    },
    balanceSheet: {
      assetLines,
      liabilityLines,
      equityLines,
      totalAssets: fromCents(totalAssetsCents),
      totalLiabilities: fromCents(totalLiabilitiesCents),
      totalEquity: fromCents(totalEquityCents),
      result: fromCents(resultCents),
      totalEquityAndLiabilities: fromCents(totalEquityAndLiabilitiesCents),
      balanced: differenceCents === 0,
      difference: fromCents(differenceCents),
    },
  };
}

export function defaultAnnualReportNotes(year?: number): AnnualReportNotes {
  const period = year ? ` for regnskapsåret ${year}` : "";
  return {
    accountingPrinciples: `Årsregnskapet${period} er satt opp i samsvar med regnskapsloven og god regnskapsskikk.`,
    goingConcern:
      "Forutsetningen om fortsatt drift er lagt til grunn ved utarbeidelsen av årsregnskapet.",
    employees: "Antall ansatte i regnskapsåret: 0.",
    eventsAfterBalanceDate:
      "Det er ikke inntruffet vesentlige hendelser etter balansedagen.",
  };
}

function cleanNote(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  return value.trim().slice(0, ANNUAL_REPORT_NOTE_MAX_LENGTH);
}

/** Normaliserer vilkårlige noter til det faste settet med standardnoter. */
export function normalizeAnnualReportNotes(
  input: unknown,
  year?: number,
): AnnualReportNotes {
  const defaults = defaultAnnualReportNotes(year);
  const source =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return {
    accountingPrinciples: cleanNote(
      source.accountingPrinciples,
      defaults.accountingPrinciples,
    ),
    goingConcern: cleanNote(source.goingConcern, defaults.goingConcern),
    employees: cleanNote(source.employees, defaults.employees),
    eventsAfterBalanceDate: cleanNote(
      source.eventsAfterBalanceDate,
      defaults.eventsAfterBalanceDate,
    ),
  };
}

export function parseAnnualReportNotes(
  json: string | null | undefined,
  year?: number,
): AnnualReportNotes {
  if (!json) return defaultAnnualReportNotes(year);
  try {
    return normalizeAnnualReportNotes(JSON.parse(json), year);
  } catch {
    return defaultAnnualReportNotes(year);
  }
}

export function serializeAnnualReportNotes(notes: AnnualReportNotes): string {
  return JSON.stringify(normalizeAnnualReportNotes(notes));
}

function dateOnlyString(value: Date | string): string {
  if (typeof value === "string") {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    if (match) return match[1];
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime())
      ? value
      : parsed.toISOString().slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

export function buildAnnualReportSnapshot(input: {
  year: number;
  startDate: Date | string;
  endDate: Date | string;
  fiscalYearStatus: string;
  companyName: string;
  generatedAt: Date | string;
  generatedByName: string | null;
  accounts: AnnualAccountInput[];
  lines: AnnualJournalLineInput[];
  notes: AnnualReportNotes;
}): AnnualReportSnapshot {
  const computed = computeAnnualAccounts({
    accounts: input.accounts,
    lines: input.lines,
  });
  return {
    version: 1,
    year: input.year,
    startDate: dateOnlyString(input.startDate),
    endDate: dateOnlyString(input.endDate),
    fiscalYearStatus: input.fiscalYearStatus,
    companyName: input.companyName,
    generatedAt:
      input.generatedAt instanceof Date
        ? input.generatedAt.toISOString()
        : input.generatedAt,
    generatedByName: input.generatedByName,
    incomeStatement: computed.incomeStatement,
    balanceSheet: computed.balanceSheet,
    notes: normalizeAnnualReportNotes(input.notes, input.year),
  };
}

/** Tolker et lagret snapshot. Returnerer null dersom innholdet er ugyldig. */
export function parseAnnualReportSnapshot(
  json: string | null | undefined,
): AnnualReportSnapshot | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as Partial<AnnualReportSnapshot> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.year !== "number" ||
      !parsed.incomeStatement ||
      !parsed.balanceSheet
    ) {
      return null;
    }
    const income = parsed.incomeStatement;
    const balance = parsed.balanceSheet;
    if (
      !Array.isArray(income.incomeLines) ||
      !Array.isArray(income.expenseLines) ||
      !Array.isArray(balance.assetLines) ||
      !Array.isArray(balance.liabilityLines) ||
      !Array.isArray(balance.equityLines)
    ) {
      return null;
    }
    return {
      version: 1,
      year: parsed.year,
      startDate: String(parsed.startDate ?? ""),
      endDate: String(parsed.endDate ?? ""),
      fiscalYearStatus: String(parsed.fiscalYearStatus ?? ""),
      companyName: String(parsed.companyName ?? ""),
      generatedAt: String(parsed.generatedAt ?? ""),
      generatedByName:
        typeof parsed.generatedByName === "string"
          ? parsed.generatedByName
          : null,
      incomeStatement: income,
      balanceSheet: balance,
      notes: normalizeAnnualReportNotes(parsed.notes, parsed.year),
    };
  } catch {
    return null;
  }
}

export function annualReportPdfFileName(year: number): string {
  return `arsrapport-${year}.pdf`;
}
