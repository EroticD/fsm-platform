// i18n-ignore-file: MVA-koder og rapporteringsetiketter er domenedata.
import { Prisma, type LedgerAccountType } from "@prisma/client";
import { toCsv } from "@/lib/csv";
import { roundMoney, toDecimal } from "@/lib/ledger";

/**
 * MVA-melding per termin (6 terminer i året) med grunnlag og avgift per sats.
 * Kodeverk følger den norske MVA-meldingen (RF-0002) sin tredelte nummerering
 * for salg, utgående avgift, kjøp og inngående avgift.
 */

export type VatReturnCodeDefinition = {
  code: string;
  label: string;
};

export const VAT_RETURN_CODES = {
  salesBase25: { code: "3.1.1", label: "Salgsinntekt med høy sats (25 %)" },
  salesBase15: { code: "3.1.2", label: "Salgsinntekt med middels sats (15 %)" },
  salesBase12: { code: "3.1.3", label: "Salgsinntekt med lav sats (12 %)" },
  salesBase0: { code: "3.1.8", label: "Salgsinntekt med 0-sats" },
  salesBaseOther: { code: "3.1.9", label: "Salgsinntekt med annen sats" },
  outgoingVat25: { code: "3.2.1", label: "Utgående avgift høy sats" },
  outgoingVat15: { code: "3.2.2", label: "Utgående avgift middels sats" },
  outgoingVat12: { code: "3.2.3", label: "Utgående avgift lav sats" },
  outgoingVatOther: { code: "3.2.9", label: "Utgående avgift annen sats" },
  inputVat25: { code: "3.3.1", label: "Inngående avgift høy sats" },
  inputVat15: { code: "3.3.2", label: "Inngående avgift middels sats" },
  inputVat12: { code: "3.3.3", label: "Inngående avgift lav sats" },
  inputVatOther: { code: "3.3.9", label: "Inngående avgift annen sats" },
  purchaseBase25: { code: "3.4.1", label: "Kjøp med høy sats" },
  purchaseBase15: { code: "3.4.2", label: "Kjøp med middels sats" },
  purchaseBase12: { code: "3.4.3", label: "Kjøp med lav sats" },
  purchaseBase0: { code: "3.4.5", label: "Kjøp med fritak / 0-sats" },
  purchaseBaseOther: { code: "3.4.9", label: "Kjøp med annen sats" },
} as const satisfies Record<string, VatReturnCodeDefinition>;

function codeForRate(
  rate: number,
  kind: "sales" | "outgoing" | "input" | "purchase",
): VatReturnCodeDefinition {
  const rounded = Math.round(rate * 100) / 100;
  if (kind === "sales") {
    if (rounded === 25) return VAT_RETURN_CODES.salesBase25;
    if (rounded === 15) return VAT_RETURN_CODES.salesBase15;
    if (rounded === 12) return VAT_RETURN_CODES.salesBase12;
    if (rounded === 0) return VAT_RETURN_CODES.salesBase0;
    return VAT_RETURN_CODES.salesBaseOther;
  }
  if (kind === "outgoing") {
    if (rounded === 25) return VAT_RETURN_CODES.outgoingVat25;
    if (rounded === 15) return VAT_RETURN_CODES.outgoingVat15;
    if (rounded === 12) return VAT_RETURN_CODES.outgoingVat12;
    return VAT_RETURN_CODES.outgoingVatOther;
  }
  if (kind === "input") {
    if (rounded === 25) return VAT_RETURN_CODES.inputVat25;
    if (rounded === 15) return VAT_RETURN_CODES.inputVat15;
    if (rounded === 12) return VAT_RETURN_CODES.inputVat12;
    return VAT_RETURN_CODES.inputVatOther;
  }
  if (rounded === 25) return VAT_RETURN_CODES.purchaseBase25;
  if (rounded === 15) return VAT_RETURN_CODES.purchaseBase15;
  if (rounded === 12) return VAT_RETURN_CODES.purchaseBase12;
  if (rounded === 0) return VAT_RETURN_CODES.purchaseBase0;
  return VAT_RETURN_CODES.purchaseBaseOther;
}

export type VatTerm = 1 | 2 | 3 | 4 | 5 | 6;

export function parseVatTerm(value: unknown): VatTerm | null {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > 6) return null;
  return number as VatTerm;
}

/** Start- og sluttdato (inklusive) for en MVA-termin. */
export function vatTermRange(year: number, term: VatTerm): { from: Date; to: Date } {
  const firstMonth = (term - 1) * 2;
  const from = new Date(Date.UTC(year, firstMonth, 1));
  const to = new Date(Date.UTC(year, firstMonth + 2, 0));
  return { from, to };
}

export function vatTermForDate(date: Date): { year: number; term: VatTerm } {
  const year = date.getUTCFullYear();
  const term = (Math.floor(date.getUTCMonth() / 2) + 1) as VatTerm;
  return { year, term };
}

export type VatReportLine = {
  code: string;
  description: string;
  kind: "sales" | "outgoing" | "input" | "purchase";
  rate: number;
  base: string;
  vat: string;
};

export type VatReturnReport = {
  year: number;
  /** 1–6, eller 0 for en egendefinert periode (from/to). */
  term: number;
  from: string;
  to: string;
  generatedAt: string;
  lines: VatReportLine[];
  totals: {
    salesBase: string;
    outgoingVat: string;
    purchaseBase: string;
    inputVat: string;
    netVat: string;
    /** Positiv = å betale, negativ = til gode. */
    payable: boolean;
  };
};

export type VatSourceEntryLine = {
  accountNumber: string;
  accountName?: string | null;
  accountType: LedgerAccountType | string;
  debit: Prisma.Decimal | string | number;
  credit: Prisma.Decimal | string | number;
  vatRate?: Prisma.Decimal | string | number | null;
};

export type VatSourceEntry = {
  id?: string;
  entryNumber?: string;
  date: Date | string;
  type: string;
  status?: string;
  lines: readonly VatSourceEntryLine[];
};

export type VatReturnInput = {
  year: number;
  term: number;
  from: Date;
  to: Date;
  entries: readonly VatSourceEntry[];
  generatedAt?: Date;
};

type Bucket = { base: Prisma.Decimal; vat: Prisma.Decimal };

function dateKey(date: Date | string): string {
  const value = date instanceof Date ? date : new Date(date);
  return value.toISOString().slice(0, 10);
}

/**
 * Bygger MVA-melding fra bokførte bilag i perioden. MVA-oppgjørsbilag og
 * årsavslutning holdes utenfor, ellers ville avregningen nullet ut terminen.
 * Kreditnotaer har debet på inntektskonto og trekker dermed grunnlaget ned.
 */
export function buildVatReturn(input: VatReturnInput): VatReturnReport {
  const sales = new Map<number, Bucket>();
  const outgoing = new Map<number, Bucket>();
  const inputVat = new Map<number, Bucket>();
  const purchases = new Map<number, Bucket>();

  const add = (map: Map<number, Bucket>, rate: number, base: Prisma.Decimal, vat: Prisma.Decimal) => {
    const current = map.get(rate) ?? { base: new Prisma.Decimal(0), vat: new Prisma.Decimal(0) };
    current.base = current.base.add(base);
    current.vat = current.vat.add(vat);
    map.set(rate, current);
  };

  for (const entry of input.entries) {
    if (entry.status && entry.status !== "POSTED") continue;
    if (entry.type === "VAT_SETTLEMENT" || entry.type === "CLOSING") continue;
    for (const line of entry.lines) {
      const debit = roundMoney(toDecimal(line.debit, 0));
      const credit = roundMoney(toDecimal(line.credit, 0));
      const rateValue =
        line.vatRate === null || line.vatRate === undefined || line.vatRate === ""
          ? null
          : Math.round(Number(toDecimal(line.vatRate, 0)) * 100) / 100;

      if (line.accountNumber === "2600") {
        const vat = roundMoney(credit.sub(debit));
        add(outgoing, rateValue ?? 0, new Prisma.Decimal(0), vat);
        continue;
      }
      if (line.accountNumber === "2700") {
        const vat = roundMoney(debit.sub(credit));
        add(inputVat, rateValue ?? 0, new Prisma.Decimal(0), vat);
        continue;
      }
      if (rateValue === null) continue;

      if (line.accountType === "INCOME") {
        const base = roundMoney(credit.sub(debit));
        add(sales, rateValue, base, new Prisma.Decimal(0));
      } else if (line.accountType === "EXPENSE") {
        const base = roundMoney(debit.sub(credit));
        add(purchases, rateValue, base, new Prisma.Decimal(0));
      }
    }
  }

  const lines: VatReportLine[] = [];
  const pushLines = (
    map: Map<number, Bucket>,
    kind: "sales" | "outgoing" | "input" | "purchase",
    useBase: boolean,
  ) => {
    const rates = [...map.keys()].sort((a, b) => b - a);
    for (const rate of rates) {
      const bucket = map.get(rate)!;
      const base = roundMoney(bucket.base);
      const vat = roundMoney(bucket.vat);
      if (base.isZero() && vat.isZero()) continue;
      if (useBase && base.isZero()) continue;
      if (!useBase && vat.isZero()) continue;
      const definition = codeForRate(rate, kind);
      lines.push({
        code: definition.code,
        description: definition.label,
        kind,
        rate,
        base: base.toFixed(2),
        vat: vat.toFixed(2),
      });
    }
  };

  pushLines(sales, "sales", true);
  pushLines(outgoing, "outgoing", false);
  pushLines(purchases, "purchase", true);
  pushLines(inputVat, "input", false);
  lines.sort((a, b) => a.code.localeCompare(b.code));

  const sum = (kind: VatReportLine["kind"], field: "base" | "vat") =>
    lines
      .filter((line) => line.kind === kind)
      .reduce((total, line) => total.add(new Prisma.Decimal(line[field])), new Prisma.Decimal(0));

  const salesBase = roundMoney(sum("sales", "base"));
  const outgoingVat = roundMoney(sum("outgoing", "vat"));
  const purchaseBase = roundMoney(sum("purchase", "base"));
  const inputVatTotal = roundMoney(sum("input", "vat"));
  const netVat = roundMoney(outgoingVat.sub(inputVatTotal));

  return {
    year: input.year,
    term: input.term,
    from: dateKey(input.from),
    to: dateKey(input.to),
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    lines,
    totals: {
      salesBase: salesBase.toFixed(2),
      outgoingVat: outgoingVat.toFixed(2),
      purchaseBase: purchaseBase.toFixed(2),
      inputVat: inputVatTotal.toFixed(2),
      netVat: netVat.toFixed(2),
      payable: netVat.gte(0),
    },
  };
}

export function vatReportToCsv(report: VatReturnReport): string {
  const rows: unknown[][] = report.lines.map((line) => [
    line.code,
    line.description,
    line.kind,
    line.rate.toFixed(2),
    line.base,
    line.vat,
  ]);
  rows.push([
    "SUM",
    "Netto merverdiavgift",
    "summary",
    "",
    "",
    report.totals.netVat,
  ]);
  return toCsv(
    ["Kode", "Beskrivelse", "Type", "Sats", "Grunnlag", "Avgift"],
    rows,
  );
}
