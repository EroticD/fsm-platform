import { describe, expect, it } from "vitest";
import {
  PRICE_BOOK_TIERS,
  priceAmountSchema,
  priceBookCreateSchema,
  priceBookItemCreateSchema,
  priceBookTierSchema,
  priceQuantitySchema,
} from "./price-book";

function validItem(overrides: Record<string, unknown> = {}) {
  return {
    priceBookId: "pb1",
    tier: "GOOD",
    label: "Pumpe",
    description: "Energiklasse A",
    inventoryItemId: "",
    unit: "stk",
    costPrice: "500.00",
    salesPrice: "800.00",
    quantity: "2",
    included: "true",
    sortOrder: "0",
    ...overrides,
  };
}

describe("prisbok-validering", () => {
  it("godtar bare GOOD, BETTER og BEST som nivå", () => {
    for (const tier of PRICE_BOOK_TIERS) {
      expect(priceBookTierSchema.safeParse(tier).success).toBe(true);
    }
    expect(priceBookTierSchema.safeParse("PREMIUM").success).toBe(false);
    expect(priceBookTierSchema.safeParse("good").success).toBe(false);
    expect(priceBookItemCreateSchema.safeParse(validItem({ tier: "BASIC" })).success).toBe(false);
  });

  it("avviser negative og ugyldige pengebeløp", () => {
    expect(priceAmountSchema.safeParse("0").success).toBe(true);
    expect(priceAmountSchema.safeParse("10.50").success).toBe(true);
    expect(priceAmountSchema.safeParse("10,50").success).toBe(true);
    expect(priceAmountSchema.safeParse("-1").success).toBe(false);
    expect(priceAmountSchema.safeParse("abc").success).toBe(false);
    expect(priceAmountSchema.safeParse("10.123").success).toBe(false);
    expect(
      priceBookItemCreateSchema.safeParse(validItem({ salesPrice: "-5" }))
        .success,
    ).toBe(false);
    expect(
      priceBookItemCreateSchema.safeParse(validItem({ costPrice: "-0.01" }))
        .success,
    ).toBe(false);
  });

  it("avviser negativ mengde og for mange desimaler", () => {
    expect(priceQuantitySchema.safeParse("1.125").success).toBe(true);
    expect(priceQuantitySchema.safeParse("0").success).toBe(true);
    expect(priceQuantitySchema.safeParse("1.1255").success).toBe(false);
    expect(priceQuantitySchema.safeParse("-2").success).toBe(false);
    expect(
      priceBookItemCreateSchema.safeParse(validItem({ quantity: "-1" }))
        .success,
    ).toBe(false);
  });

  it("validerer valuta og gyldighetsperiode", () => {
    const valid = priceBookCreateSchema.safeParse({
      name: "Standard",
      description: "Tilhørende priser",
      currency: "nok",
      isActive: "true",
      validFrom: "2026-01-01",
      validTo: "2026-12-31",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.currency).toBe("NOK");
      expect(valid.data.isActive).toBe(true);
    }

    expect(
      priceBookCreateSchema.safeParse({
        name: "Standard",
        currency: "EURO",
      }).success,
    ).toBe(false);
    expect(
      priceBookCreateSchema.safeParse({
        name: "Standard",
        validFrom: "2026-12-31",
        validTo: "2026-01-01",
      }).success,
    ).toBe(false);
  });
});
