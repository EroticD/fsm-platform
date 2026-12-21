// i18n-ignore-file: bankkolonner og feilkoder er domenedata.
import { Prisma } from "@prisma/client";
import { parseDateOnly } from "@/lib/dates";
import { extractKidFromText, parseOcrLines } from "@/lib/ledger-kid";
import { normalizeLedgerDate, roundMoney, toDecimal } from "@/lib/ledger";

/**
 * Bankavstemming: CSV- og OCR-import, beløpstolkning og kandidatvalg for
 * matching mot åpne fakturaer. Selve databaseskrivingen ligger i
 * `src/server/accounting-ledger.ts`.
 */

export type BankImportRow = {
  transactionDate: Date;
  valueDate: Date | null;
  description: string;
  reference: string | null;
  kid: string | null;
  amount: Prisma.Decimal;
  currency: string;
  raw: Record<string, string>;
};

export type BankImportResult = {
  rows: BankImportRow[];
  errors: string[];
};

/** Tolker norske og engelske beløp: «1 234,56», «1.234,56», «1234.56», «-250». */
export function parseBankAmount(value: unknown): Prisma.Decimal | null {
  if (value instanceof Prisma.Decimal) return roundMoney(value);
  if (typeof value === "number") {
    return Number.isFinite(value) ? roundMoney(new Prisma.Decimal(value)) : null;
  }
  if (typeof value !== "string") return null;
  let text = value.trim().replace(/\u00a0/g, " ").replace(/\s/g, "");
  if (!text) return null;
  const negative = /^\(.*\)$/.test(text) || text.startsWith("-");
  text = text.replace(/^\((.*)\)$/, "$1").replace(/^[+-]/, "");
  text = text.replace(/(?:kr|nok|NOK|,-)/gi, "");
  if (!text) return null;

  const hasComma = text.includes(",");
  const hasDot = text.includes(".");
  if (hasComma && hasDot) {
    if (text.lastIndexOf(",") > text.lastIndexOf(".")) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else {
      text = text.replace(/,/g, "");
    }
  } else if (hasComma) {
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (hasDot) {
    // «1.234» uten desimaler er tusen, «12.5» er desimaler.
    const parts = text.split(".");
    if (parts.length > 2) text = parts.join("");
    else if (parts[1] && parts[1].length === 3 && parts[0].length <= 3 && !/^0$/.test(parts[0])) {
      text = parts.join("");
    }
  }
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const parsed = new Prisma.Decimal(text);
  return roundMoney(negative ? parsed.negated() : parsed);
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function detectDelimiter(line: string): string {
  const candidates = [";", "\t", ","];
  let best = ";";
  let bestCount = 0;
  for (const candidate of candidates) {
    const count = line.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[æ]/g, "ae")
    .replace(/[ø]/g, "o")
    .replace(/[å]/g, "a")
    .replace(/[^a-z0-9]/g, "");
}

const HEADER_ALIASES: Record<string, string[]> = {
  date: ["dato", "date", "transaksjonsdato", "transactiondate", "bokforingsdato", "bokforingsdato"],
  valueDate: ["verdidato", "valuedate", "verdi"],
  description: ["beskrivelse", "description", "tekst", "text", "memo", "melding"],
  reference: ["referanse", "reference", "ref", "fakturanummer", "invoicenumber"],
  kid: ["kid", "kidnummer", "kidnr"],
  amount: ["belop", "beloep", "amount", "sum", "belopsum", "utbelop", "innbelop", "transaksjonsbelop"],
  currency: ["valuta", "currency", "mynt"],
};

function mapHeader(header: string[]): Record<string, number> {
  const mapping: Record<string, number> = {};
  header.forEach((cell, index) => {
    const normalized = normalizeHeader(cell);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
      if (aliases.includes(normalized) && mapping[field] === undefined) {
        mapping[field] = index;
      }
    }
  });
  return mapping;
}

function parseDateCell(value: string | undefined): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return normalizeLedgerDate(trimmed.slice(0, 10));
  const norwegian = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(trimmed);
  if (norwegian) {
    const day = Number(norwegian[1]);
    const month = Number(norwegian[2]);
    let year = Number(norwegian[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const parsed = parseDateOnly(iso);
    return parsed ? new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate())) : null;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return normalizeLedgerDate(parsed);
}

export function parseBankCsv(text: string): BankImportResult {
  const rows: BankImportRow[] = [];
  const errors: string[] = [];
  const lines = String(text ?? "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { rows, errors: ["empty"] };

  const delimiter = detectDelimiter(lines[0]);
  const firstCells = parseCsvLine(lines[0], delimiter);
  const headerMapping = mapHeader(firstCells);
  const hasHeader = headerMapping.date !== undefined && headerMapping.amount !== undefined;
  const dataLines = hasHeader ? lines.slice(1) : lines;

  dataLines.forEach((line, index) => {
    const cells = parseCsvLine(line, delimiter);
    const get = (field: string, fallbackIndex?: number): string | undefined => {
      const position = headerMapping[field] ?? fallbackIndex;
      return position === undefined ? undefined : cells[position];
    };

    const dateCell = hasHeader
      ? get("date")
      : (cells[0] ?? "");
    const transactionDate = parseDateCell(dateCell);
    const amountCell = hasHeader ? get("amount") : (cells[4] ?? cells[2] ?? cells[1]);
    const amount = parseBankAmount(amountCell);
    if (!transactionDate || !amount) {
      errors.push(`rad ${index + (hasHeader ? 2 : 1)}: ugyldig dato eller beløp`);
      return;
    }
    const descriptionCell = hasHeader
      ? (get("description") ?? get("reference") ?? "")
      : (cells[1] ?? "");
    const referenceCell = hasHeader ? (get("reference") ?? "") : (cells[2] ?? "");
    const kidCell = hasHeader ? (get("kid") ?? "") : (cells[3] ?? "");
    const valueDateCell = hasHeader ? (get("valueDate") ?? "") : "";
    const currencyCell = hasHeader ? (get("currency") ?? "") : (cells[5] ?? "");

    const description = descriptionCell.trim() || "Banktransaksjon";
    const explicitKid = kidCell.replace(/\D/g, "");
    const extractedKid = explicitKid || extractKidFromText(`${description} ${referenceCell}`)?.kid || null;
    const reference = referenceCell.trim() || null;

    rows.push({
      transactionDate,
      valueDate: parseDateCell(valueDateCell),
      description,
      reference,
      kid: extractedKid,
      amount,
      currency: (currencyCell.trim() || "NOK").toUpperCase().slice(0, 3),
      raw: Object.fromEntries(cells.map((cell, cellIndex) => [`col${cellIndex}`, cell])),
    });
  });

  return { rows, errors };
}

/**
 * Tolker OCR-linjer som bankimport. Linjer med KID og beløp blir rader;
 * dato settes til `fallbackDate` fordi OCR-linjer ofte mangler dato.
 */
export function parseOcrBankLines(text: string, fallbackDate: Date): BankImportResult {
  const rows: BankImportRow[] = [];
  const errors: string[] = [];
  const lines = parseOcrLines(text);
  lines.forEach((line, index) => {
    const amount = parseBankAmount(line.amount);
    if (!line.kid && !amount) {
      errors.push(`linje ${index + 1}: mangler KID og beløp`);
      return;
    }
    rows.push({
      transactionDate: normalizeLedgerDate(fallbackDate) ?? fallbackDate,
      valueDate: null,
      description: line.text,
      reference: null,
      kid: line.kid,
      amount: amount ?? new Prisma.Decimal(0),
      currency: "NOK",
      raw: { line: line.text },
    });
  });
  return { rows, errors };
}

/** Auto-detekterer CSV med skilletegn eller OCR-linjer. */
export function parseBankImport(
  text: string,
  options: { format?: "auto" | "csv" | "ocr"; fallbackDate?: Date } = {},
): BankImportResult {
  const format = options.format ?? "auto";
  if (format === "ocr") return parseOcrBankLines(text, options.fallbackDate ?? new Date());
  if (format === "csv") return parseBankCsv(text);
  const firstLine = String(text ?? "").replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim());
  if (!firstLine) return { rows: [], errors: ["empty"] };
  if (/[;\t,]/.test(firstLine)) return parseBankCsv(text);
  return parseOcrBankLines(text, options.fallbackDate ?? new Date());
}

export type MatchableInvoice = {
  id: string;
  invoiceNumber: string | null;
  kid: string | null;
  status: string;
  total: Prisma.Decimal | string | number;
  paidTotal: Prisma.Decimal | string | number;
  creditedTotal: Prisma.Decimal | string | number;
  dueDate?: Date | null;
  issueDate?: Date | null;
};

export type MatchTransaction = {
  kid?: string | null;
  reference?: string | null;
  description?: string | null;
  amount: Prisma.Decimal | string | number;
};

export type InvoiceMatch = {
  invoiceId: string;
  reason: "kid" | "reference" | "amount";
};

const PAYABLE_STATUSES = new Set(["SENT", "PARTIALLY_PAID", "OVERDUE"]);

function outstandingOf(invoice: MatchableInvoice): Prisma.Decimal {
  const value = new Prisma.Decimal(invoice.total)
    .sub(invoice.paidTotal ?? 0)
    .sub(invoice.creditedTotal ?? 0);
  return roundMoney(value.isNegative() ? new Prisma.Decimal(0) : value);
}

function normalizeRef(value: string | null | undefined): string {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, "");
}

/**
 * Velger faktura for en banktransaksjon. KID er sterkest, deretter
 * fakturanummer/referanse, og til slutt eksakt utestående beløp. Ved flere
 * beløpslike kandidater velges den eldste forfalte/utstedte fakturaen.
 */
export function chooseInvoiceMatch(
  transaction: MatchTransaction,
  invoices: readonly MatchableInvoice[],
): InvoiceMatch | null {
  const payable = invoices.filter((invoice) => PAYABLE_STATUSES.has(invoice.status));

  const kid = transaction.kid?.replace(/\D/g, "");
  if (kid) {
    const byKid = payable.find((invoice) => invoice.kid === kid);
    if (byKid) return { invoiceId: byKid.id, reason: "kid" };
  }

  const reference = normalizeRef(transaction.reference);
  if (reference) {
    const byReference = payable.find(
      (invoice) =>
        normalizeRef(invoice.invoiceNumber) === reference || invoice.id === reference,
    );
    if (byReference) return { invoiceId: byReference.id, reason: "reference" };
  }

  const amount = roundMoney(toDecimal(transaction.amount, 0));
  if (amount.gt(0)) {
    const byAmount = payable
      .filter((invoice) => outstandingOf(invoice).equals(amount))
      .sort((a, b) => {
        const aDate = (a.dueDate ?? a.issueDate ?? new Date(8640000000000000)).getTime();
        const bDate = (b.dueDate ?? b.issueDate ?? new Date(8640000000000000)).getTime();
        if (aDate !== bDate) return aDate - bDate;
        return a.id.localeCompare(b.id);
      });
    if (byAmount.length > 0) return { invoiceId: byAmount[0].id, reason: "amount" };
  }

  return null;
}
