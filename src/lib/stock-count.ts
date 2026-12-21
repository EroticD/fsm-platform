/**
 * Ren forretningslogikk for varetelling.
 *
 * Tjenestelaget i `src/server/stock-counts.ts` bruker disse hjelperne, slik at
 * statusoverganger, avviksberegning og nummerering kan testes uten database.
 */

import { roundQuantity } from "@/lib/inventory";

export const STOCK_COUNT_STATUSES = [
  "DRAFT",
  "COUNTING",
  "COMPLETED",
  "LOCKED",
  "CANCELLED",
] as const;

export type StockCountStatusValue = (typeof STOCK_COUNT_STATUSES)[number];

export type StockCountTransition =
  | "start"
  | "complete"
  | "lock"
  | "cancel"
  | "record";

export function isStockCountStatus(value: unknown): value is StockCountStatusValue {
  return (
    typeof value === "string" &&
    (STOCK_COUNT_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Tillatte overganger:
 * DRAFT -> COUNTING -> COMPLETED -> LOCKED, pluss avbestilling før tellingen
 * er fullført. Etter COMPLETED/LOCKED kan ingen linjer endres.
 */
export function canTransitionStockCount(
  from: StockCountStatusValue,
  to: StockCountStatusValue,
): boolean {
  if (from === "DRAFT") return to === "COUNTING" || to === "CANCELLED";
  if (from === "COUNTING") return to === "COMPLETED" || to === "CANCELLED";
  if (from === "COMPLETED") return to === "LOCKED";
  return false;
}

export function canRunStockCountAction(
  status: StockCountStatusValue,
  action: StockCountTransition,
): boolean {
  if (action === "start") return canTransitionStockCount(status, "COUNTING");
  if (action === "complete") return canTransitionStockCount(status, "COMPLETED");
  if (action === "lock") return canTransitionStockCount(status, "LOCKED");
  if (action === "cancel") return canTransitionStockCount(status, "CANCELLED");
  return canEditStockCountLines(status);
}

/** Bare en aktiv telling kan registrere talte mengder. */
export function canEditStockCountLines(status: StockCountStatusValue): boolean {
  return status === "COUNTING";
}

/** Fullført, låst eller kansellert telling er historikk og kan ikke endres. */
export function isStockCountImmutable(status: StockCountStatusValue): boolean {
  return status === "COMPLETED" || status === "LOCKED" || status === "CANCELLED";
}

/** Nummerformat: TL-ÅÅÅÅ-NNNNN. */
export function formatStockCountNumber(year: number, sequence: number): string {
  const safeYear = Math.trunc(year);
  const safeSequence = Math.max(1, Math.trunc(sequence));
  return `TL-${safeYear}-${String(safeSequence).padStart(5, "0")}`;
}

/** Henter sekvensnummeret fra et tellenummer for samme år, ellers null. */
export function parseStockCountSequence(
  countNumber: string,
  year: number,
): number | null {
  const match = /^TL-(\d{4})-(\d{5,})$/.exec(countNumber.trim());
  if (!match) return null;
  if (Number(match[1]) !== Math.trunc(year)) return null;
  const sequence = Number(match[2]);
  return Number.isInteger(sequence) && sequence > 0 ? sequence : null;
}

export type ParsedCountedQuantity =
  | { ok: true; value: number | null }
  | { ok: false };

/**
 * Tolk en talt mengde fra skjema eller API. Tom verdi betyr «ikke talt ennå»
 * og lagres som null. Negative eller ugyldige verdier avvises.
 */
export function parseCountedQuantity(value: unknown): ParsedCountedQuantity {
  if (value === null || value === undefined) return { ok: true, value: null };
  const text = String(value).trim().replace(",", ".");
  if (!text) return { ok: true, value: null };
  const parsed = Number(text);
  if (!Number.isFinite(parsed) || parsed < 0) return { ok: false };
  return { ok: true, value: roundQuantity(parsed) };
}

/** Avvik = talt mengde minus forventet mengde. */
export function computeStockCountDifference(
  expectedQty: number,
  countedQty: number | null,
): number | null {
  if (countedQty === null || !Number.isFinite(expectedQty) || !Number.isFinite(countedQty)) {
    return null;
  }
  return roundQuantity(countedQty - expectedQty);
}

export type StockCountLineSummaryInput = {
  expectedQty: number;
  countedQty: number | null;
  differenceQty: number | null;
};

export type StockCountSummary = {
  lineCount: number;
  countedCount: number;
  uncountedCount: number;
  deviationCount: number;
  positiveCount: number;
  negativeCount: number;
  totalExpected: number;
  totalCounted: number;
  totalDifference: number;
};

export function summarizeStockCountLines(
  lines: readonly StockCountLineSummaryInput[],
): StockCountSummary {
  let countedCount = 0;
  let deviationCount = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  let totalExpected = 0;
  let totalCounted = 0;
  let totalDifference = 0;

  for (const line of lines) {
    totalExpected = roundQuantity(totalExpected + line.expectedQty);
    if (line.countedQty === null) continue;
    countedCount += 1;
    totalCounted = roundQuantity(totalCounted + line.countedQty);
    const difference =
      line.differenceQty ??
      computeStockCountDifference(line.expectedQty, line.countedQty) ??
      0;
    totalDifference = roundQuantity(totalDifference + difference);
    if (difference !== 0) {
      deviationCount += 1;
      if (difference > 0) positiveCount += 1;
      else negativeCount += 1;
    }
  }

  return {
    lineCount: lines.length,
    countedCount,
    uncountedCount: lines.length - countedCount,
    deviationCount,
    positiveCount,
    negativeCount,
    totalExpected,
    totalCounted,
    totalDifference,
  };
}
