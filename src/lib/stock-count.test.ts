import { describe, expect, it } from "vitest";
import {
  canEditStockCountLines,
  canRunStockCountAction,
  canTransitionStockCount,
  computeStockCountDifference,
  formatStockCountNumber,
  isStockCountImmutable,
  parseCountedQuantity,
  parseStockCountSequence,
  summarizeStockCountLines,
} from "./stock-count";

describe("stock-count nummerering", () => {
  it("formaterer TL-ÅÅÅÅ-NNNNN med fem sifre", () => {
    expect(formatStockCountNumber(2026, 1)).toBe("TL-2026-00001");
    expect(formatStockCountNumber(2026, 42)).toBe("TL-2026-00042");
    expect(formatStockCountNumber(2026, 123456)).toBe("TL-2026-123456");
  });

  it("leser sekvensnummer bare for samme år", () => {
    expect(parseStockCountSequence("TL-2026-00042", 2026)).toBe(42);
    expect(parseStockCountSequence("TL-2025-00042", 2026)).toBeNull();
    expect(parseStockCountSequence("noe-annet", 2026)).toBeNull();
  });
});

describe("stock-count statusoverganger", () => {
  it("følger DRAFT -> COUNTING -> COMPLETED -> LOCKED", () => {
    expect(canTransitionStockCount("DRAFT", "COUNTING")).toBe(true);
    expect(canTransitionStockCount("COUNTING", "COMPLETED")).toBe(true);
    expect(canTransitionStockCount("COMPLETED", "LOCKED")).toBe(true);
  });

  it("tillater kansellering bare før fullføring", () => {
    expect(canTransitionStockCount("DRAFT", "CANCELLED")).toBe(true);
    expect(canTransitionStockCount("COUNTING", "CANCELLED")).toBe(true);
    expect(canTransitionStockCount("COMPLETED", "CANCELLED")).toBe(false);
    expect(canTransitionStockCount("LOCKED", "CANCELLED")).toBe(false);
  });

  it("avviser endringer etter COMPLETED og LOCKED", () => {
    for (const status of ["COMPLETED", "LOCKED", "CANCELLED"] as const) {
      expect(canEditStockCountLines(status)).toBe(false);
      expect(canRunStockCountAction(status, "record")).toBe(false);
      expect(isStockCountImmutable(status)).toBe(true);
    }
    expect(canEditStockCountLines("COUNTING")).toBe(true);
    expect(canRunStockCountAction("DRAFT", "record")).toBe(false);
    expect(canRunStockCountAction("DRAFT", "start")).toBe(true);
    expect(canRunStockCountAction("COUNTING", "complete")).toBe(true);
    expect(canRunStockCountAction("COMPLETED", "lock")).toBe(true);
  });
});

describe("stock-count beregning", () => {
  it("tolker talte mengder og avviser negative eller ugyldige verdier", () => {
    expect(parseCountedQuantity("")).toEqual({ ok: true, value: null });
    expect(parseCountedQuantity("  ")).toEqual({ ok: true, value: null });
    expect(parseCountedQuantity("12,5")).toEqual({ ok: true, value: 12.5 });
    expect(parseCountedQuantity(0)).toEqual({ ok: true, value: 0 });
    expect(parseCountedQuantity("4.1234")).toEqual({ ok: true, value: 4.123 });
    expect(parseCountedQuantity("-1")).toEqual({ ok: false });
    expect(parseCountedQuantity("abc")).toEqual({ ok: false });
  });

  it("beregner avvik som talt minus forventet", () => {
    expect(computeStockCountDifference(10, 7)).toBe(-3);
    expect(computeStockCountDifference(10, 12)).toBe(2);
    expect(computeStockCountDifference(10, 10)).toBe(0);
    expect(computeStockCountDifference(10, null)).toBeNull();
  });

  it("oppsummerer linjer med talte, ikke talte og avvik", () => {
    const summary = summarizeStockCountLines([
      { expectedQty: 10, countedQty: 7, differenceQty: -3 },
      { expectedQty: 5, countedQty: 5, differenceQty: 0 },
      { expectedQty: 2, countedQty: null, differenceQty: null },
      { expectedQty: 4, countedQty: 6, differenceQty: 2 },
    ]);

    expect(summary).toEqual({
      lineCount: 4,
      countedCount: 3,
      uncountedCount: 1,
      deviationCount: 2,
      positiveCount: 1,
      negativeCount: 1,
      totalExpected: 21,
      totalCounted: 18,
      totalDifference: -1,
    });
  });
});
