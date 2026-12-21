// i18n-ignore-file: kontonavn og feilkoder er domenedata, ikke UI-tekst.
import { Prisma, type LedgerAccountType } from "@prisma/client";
import type { ModuleKey } from "@/lib/modules";
import { parseDateOnly } from "@/lib/dates";

/**
 * Norsk regnskapsmodul – felles kontoplan, beløpshjelpere og validering.
 *
 * Modulen eier kontoplan, hovedbok/bilag, MVA-melding, bankavstemming og
 * revisjonspakke. Den er modulgatet under nøkkelen `accounting`; hovedagenten
 * legger nøkkelen inn i `src/lib/modules.ts`. Casten under holder typesjekken
 * grønn fram til katalogen er oppdatert, og gir fortsatt 404/skip når modulen
 * er av.
 */
export const ACCOUNTING_MODULE = "accounting" as ModuleKey;

/** Standard norske kontonumre brukt av bokføringen. */
export const ACCOUNTS = {
  INVENTORY: "1460",
  RECEIVABLES: "1500",
  INPUT_VAT: "2700",
  BANK: "1920",
  SHARE_CAPITAL: "2000",
  EQUITY: "2050",
  PAYABLES: "2400",
  OUTPUT_VAT: "2600",
  VAT_SETTLEMENT: "2740",
  SALES_INCOME: "3000",
  SALES_INCOME_ZERO: "3100",
  OTHER_INCOME: "3900",
  PURCHASES: "4300",
  COST_OF_GOODS: "4400",
  PAYROLL: "5000",
  PAYROLL_TAX: "5400",
  DEPRECIATION: "6000",
  RENT: "6300",
  OFFICE: "6800",
  TRAVEL: "7100",
  INTEREST: "8060",
  TAX: "8300",
  RETAINED_RESULT: "8800",
} as const;

export type ChartAccountSeed = {
  accountNumber: string;
  name: string;
  type: LedgerAccountType;
  sortOrder: number;
};

/**
 * Tilnærmet NS-kontoplan for et lite norsk selskap. Kontonumrene er de samme
 * som regnskapsførere forventer, slik at MVA-melding og revisjonspakke kan
 * leses uten egen mapping. Eksisterende rader overskrives ikke ved seeding.
 */
export const CHART_OF_ACCOUNTS: readonly ChartAccountSeed[] = [
  { accountNumber: "1200", name: "Maskiner og utstyr", type: "ASSET", sortOrder: 1200 },
  { accountNumber: "1460", name: "Varelager", type: "ASSET", sortOrder: 1460 },
  { accountNumber: "1500", name: "Kundefordringer", type: "ASSET", sortOrder: 1500 },
  { accountNumber: "1700", name: "Forskuddsbetalinger", type: "ASSET", sortOrder: 1700 },
  { accountNumber: "1920", name: "Bankinnskudd", type: "ASSET", sortOrder: 1920 },
  { accountNumber: "2000", name: "Aksjekapital", type: "EQUITY", sortOrder: 2000 },
  { accountNumber: "2050", name: "Annen egenkapital", type: "EQUITY", sortOrder: 2050 },
  { accountNumber: "2400", name: "Leverandørgjeld", type: "LIABILITY", sortOrder: 2400 },
  { accountNumber: "2600", name: "Utgående merverdiavgift", type: "LIABILITY", sortOrder: 2600 },
  { accountNumber: "2700", name: "Inngående merverdiavgift", type: "ASSET", sortOrder: 2700 },
  { accountNumber: "2740", name: "Merverdiavgiftsoppgjør", type: "LIABILITY", sortOrder: 2740 },
  { accountNumber: "3000", name: "Salgsinntekt", type: "INCOME", sortOrder: 3000 },
  { accountNumber: "3100", name: "Salgsinntekt, avgiftsfri", type: "INCOME", sortOrder: 3100 },
  { accountNumber: "3900", name: "Andre driftsinntekter", type: "INCOME", sortOrder: 3900 },
  { accountNumber: "4300", name: "Varekjøp", type: "EXPENSE", sortOrder: 4300 },
  { accountNumber: "4400", name: "Varekostnad", type: "EXPENSE", sortOrder: 4400 },
  { accountNumber: "5000", name: "Lønn", type: "EXPENSE", sortOrder: 5000 },
  { accountNumber: "5400", name: "Arbeidsgiveravgift", type: "EXPENSE", sortOrder: 5400 },
  { accountNumber: "6000", name: "Avskrivninger", type: "EXPENSE", sortOrder: 6000 },
  { accountNumber: "6300", name: "Husleie", type: "EXPENSE", sortOrder: 6300 },
  { accountNumber: "6800", name: "Kontorutgifter", type: "EXPENSE", sortOrder: 6800 },
  { accountNumber: "7100", name: "Reisekostnader", type: "EXPENSE", sortOrder: 7100 },
  { accountNumber: "8060", name: "Rentekostnader", type: "EXPENSE", sortOrder: 8060 },
  { accountNumber: "8300", name: "Skattekostnad", type: "EXPENSE", sortOrder: 8300 },
  { accountNumber: "8800", name: "Årsresultat", type: "EQUITY", sortOrder: 8800 },
];

export const LEDGER_ACCOUNT_TYPES: readonly LedgerAccountType[] = [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "INCOME",
  "EXPENSE",
];

export const JOURNAL_ENTRY_TYPES = [
  "OPENING",
  "INVOICE",
  "CREDIT_NOTE",
  "PAYMENT",
  "REFUND",
  "MANUAL",
  "STOCK_ADJUSTMENT",
  "VAT_SETTLEMENT",
  "CLOSING",
] as const;

export type JournalEntryTypeValue = (typeof JOURNAL_ENTRY_TYPES)[number];

export function isLedgerAccountType(value: unknown): value is LedgerAccountType {
  return typeof value === "string" && (LEDGER_ACCOUNT_TYPES as readonly string[]).includes(value);
}

export function isJournalEntryType(value: unknown): value is JournalEntryTypeValue {
  return typeof value === "string" && (JOURNAL_ENTRY_TYPES as readonly string[]).includes(value);
}

export function toDecimal(value: unknown, fallback = 0): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) return value;
  if (typeof value === "number" && Number.isFinite(value)) return new Prisma.Decimal(value);
  if (typeof value === "string") {
    const text = value.trim().replace(/\s/g, "").replace(",", ".");
    if (text && /^-?\d+(?:\.\d+)?$/.test(text)) {
      try {
        return new Prisma.Decimal(text);
      } catch {
        return new Prisma.Decimal(fallback);
      }
    }
  }
  return new Prisma.Decimal(fallback);
}

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Konverterer et dokumentbeløp til NOK med dokumentets lagrede kurs. */
export function toNok(amount: Prisma.Decimal, exchangeRate: unknown): Prisma.Decimal {
  const rate = toDecimal(exchangeRate, 1);
  if (rate.lte(0)) return roundMoney(amount);
  return roundMoney(amount.mul(rate));
}

/** Tolker en dato (Date eller YYYY-MM-DD) til en dato-only UTC-midnatt. */
export function normalizeLedgerDate(value: unknown): Date | null {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      const parsed = parseDateOnly(trimmed.slice(0, 10));
      return parsed ? new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate())) : null;
    }
  }
  return null;
}

export function fiscalYearForDate(date: Date): { year: number; startDate: Date; endDate: Date } {
  const year = date.getUTCFullYear();
  return {
    year,
    startDate: new Date(Date.UTC(year, 0, 1)),
    endDate: new Date(Date.UTC(year, 11, 31)),
  };
}

export type NormalizedJournalLine = {
  accountId?: string;
  accountNumber?: string;
  description: string | null;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  taxRateId: string | null;
  vatRate: Prisma.Decimal | null;
  departmentId: string | null;
  sortOrder: number;
};

export type RawJournalLineInput = {
  accountId?: unknown;
  accountNumber?: unknown;
  description?: unknown;
  debit?: unknown;
  credit?: unknown;
  taxRateId?: unknown;
  vatRate?: unknown;
  departmentId?: unknown;
  sortOrder?: unknown;
};

export type NormalizeLinesResult =
  | {
      ok: true;
      lines: NormalizedJournalLine[];
      totalDebit: Prisma.Decimal;
      totalCredit: Prisma.Decimal;
    }
  | { ok: false; error: string };

function textOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function decimalOrNull(value: unknown): Prisma.Decimal | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Prisma.Decimal) return value;
  const parsed = toDecimal(value, Number.NaN);
  return parsed.isFinite() ? parsed : null;
}

/**
 * Validerer og normaliserer bilagslinjer. Debet og kredit må være like store
 * (til øre), ingen linje kan ha begge sider, og en bilag må ha minst to linjer.
 */
export function normalizeJournalLines(raw: unknown): NormalizeLinesResult {
  if (!Array.isArray(raw) || raw.length < 2) return { ok: false, error: "noLines" };
  if (raw.length > 200) return { ok: false, error: "tooManyLines" };

  const lines: NormalizedJournalLine[] = [];
  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);

  for (let index = 0; index < raw.length; index += 1) {
    const input = (raw[index] ?? {}) as RawJournalLineInput;
    const accountId = textOrNull(input.accountId);
    const accountNumber = textOrNull(input.accountNumber);
    if (!accountId && !accountNumber) return { ok: false, error: "missingAccount" };

    const debit = roundMoney(decimalOrNull(input.debit) ?? new Prisma.Decimal(0));
    const credit = roundMoney(decimalOrNull(input.credit) ?? new Prisma.Decimal(0));
    if (debit.isNegative() || credit.isNegative()) return { ok: false, error: "negativeAmount" };
    if (debit.gt(0) && credit.gt(0)) return { ok: false, error: "lineBothSides" };
    if (debit.lte(0) && credit.lte(0)) return { ok: false, error: "emptyLine" };

    const rawVat = decimalOrNull(input.vatRate);
    const vatRate = rawVat === null ? null : roundMoney(rawVat);
    const description = textOrNull(input.description);
    const sortOrderRaw = Number(input.sortOrder);
    const sortOrder = Number.isFinite(sortOrderRaw) ? Math.trunc(sortOrderRaw) : index;

    totalDebit = totalDebit.add(debit);
    totalCredit = totalCredit.add(credit);
    lines.push({
      ...(accountId ? { accountId } : {}),
      ...(accountNumber ? { accountNumber } : {}),
      description,
      debit,
      credit,
      taxRateId: textOrNull(input.taxRateId),
      vatRate,
      departmentId: textOrNull(input.departmentId),
      sortOrder,
    });
  }

  totalDebit = roundMoney(totalDebit);
  totalCredit = roundMoney(totalCredit);
  if (totalDebit.lte(0)) return { ok: false, error: "zeroEntry" };
  if (!totalDebit.equals(totalCredit)) return { ok: false, error: "unbalanced" };

  return { ok: true, lines, totalDebit, totalCredit };
}

/** Sjekker balansen i et sett linjer uten å normalisere dem. */
export function isBalanced(lines: ReadonlyArray<{ debit: unknown; credit: unknown }>): boolean {
  const result = normalizeJournalLines(lines);
  return result.ok;
}

export type VatGroup = {
  vatRate: Prisma.Decimal;
  base: Prisma.Decimal;
  vat: Prisma.Decimal;
  taxRateId: string | null;
};

export type VatSourceLine = {
  vatRate?: unknown;
  lineTotal?: unknown;
  lineVat?: unknown;
  taxRateId?: string | null;
};

function rateKey(rate: Prisma.Decimal): string {
  return roundMoney(rate).toFixed(2);
}

/**
 * Grupperer dokumentlinjer per MVA-sats. Summen av linjene brukes når den
 * stemmer med dokumentets subtotal/vatTotal; ellers faller vi tilbake til
 * dokumentets egne totaler slik at bilaget alltid balanserer.
 */
export function groupVatFromLines(
  lines: readonly VatSourceLine[],
  fallbackRate: unknown,
  netTotal: Prisma.Decimal,
  vatTotal: Prisma.Decimal,
): VatGroup[] {
  const fallback = roundMoney(toDecimal(fallbackRate, 25));
  const groups = new Map<string, VatGroup>();
  for (const line of lines) {
    const rate = roundMoney(toDecimal(line.vatRate ?? fallback, Number(fallback)));
    const key = rateKey(rate);
    const base = roundMoney(toDecimal(line.lineTotal, 0));
    const vat = roundMoney(toDecimal(line.lineVat, 0));
    const existing = groups.get(key);
    if (existing) {
      existing.base = existing.base.add(base);
      existing.vat = existing.vat.add(vat);
      if (!existing.taxRateId && line.taxRateId) existing.taxRateId = line.taxRateId;
    } else {
      groups.set(key, {
        vatRate: rate,
        base,
        vat,
        taxRateId: line.taxRateId ?? null,
      });
    }
  }

  if (groups.size === 0) {
    return [
      {
        vatRate: fallback,
        base: roundMoney(netTotal),
        vat: roundMoney(vatTotal),
        taxRateId: null,
      },
    ];
  }

  const list = [...groups.values()];
  const sumBase = roundMoney(list.reduce((sum, group) => sum.add(group.base), new Prisma.Decimal(0)));
  const sumVat = roundMoney(list.reduce((sum, group) => sum.add(group.vat), new Prisma.Decimal(0)));
  const baseDiff = roundMoney(netTotal.sub(sumBase));
  const vatDiff = roundMoney(vatTotal.sub(sumVat));
  if (baseDiff.abs().gt("0.01") || vatDiff.abs().gt("0.01")) {
    if (list.length === 1) {
      list[0].base = roundMoney(netTotal);
      list[0].vat = roundMoney(vatTotal);
    } else {
      // Legg avrundingsdifferansen på den største gruppen, slik at satsene
      // fortsatt er riktige og totalen matcher dokumentet.
      let largest = list[0];
      for (const group of list) {
        if (group.base.abs().gt(largest.base.abs())) largest = group;
      }
      largest.base = roundMoney(largest.base.add(baseDiff));
      largest.vat = roundMoney(largest.vat.add(vatDiff));
    }
  }
  return list.sort((a, b) => b.vatRate.cmp(a.vatRate));
}

/** Saldo for en konto: positiv = debet, negativ = kredit. */
export function lineBalance(debit: Prisma.Decimal, credit: Prisma.Decimal): Prisma.Decimal {
  return roundMoney(debit.sub(credit));
}

export function formatDecimal(value: Prisma.Decimal): string {
  return roundMoney(value).toFixed(2);
}
