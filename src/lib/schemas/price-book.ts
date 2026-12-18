import { Prisma } from "@prisma/client";
import { z } from "zod";
import { LIMITS } from "@/lib/sanitize";
import {
  optionalDateOnlySchema,
  optionalIdSchema,
  idSchema,
  requiredText,
} from "./common";

/**
 * Validering for prisbøker og prisboklinjer (REV-03).
 *
 * Penge- og mengdeverdier holdes som desimalstrenger gjennom valideringen og
 * konverteres først til `Prisma.Decimal` i tjenestelaget. Da går ingen beløp
 * veien om binær flyttall og avrundes feil.
 */
export const PRICE_BOOK_TIERS = ["GOOD", "BETTER", "BEST"] as const;
export type PriceBookTier = (typeof PRICE_BOOK_TIERS)[number];

export const MAX_PRICE = 99_999_999;
export const MAX_QUANTITY_BOOK = 99_999_999;

export const priceBookTierSchema = z.enum(PRICE_BOOK_TIERS);

const CURRENCY_RE = /^[A-Z]{3}$/;
const DECIMAL_RE = /^\d+(?:\.\d+)?$/;

export const currencySchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return "NOK";
    if (typeof value !== "string") return value;
    const cleaned = value.trim().toUpperCase();
    return cleaned === "" ? "NOK" : cleaned;
  },
  z.string().regex(CURRENCY_RE, "Ugyldig valuta"),
);

const booleanish = z.preprocess((value) => {
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "on", "yes"].includes(normalized)) return true;
    if (["false", "0", "off", "no", ""].includes(normalized)) return false;
  }
  return value;
}, z.boolean());

function decimalField(maxDecimals: number, maxValue: number) {
  return z.preprocess(
    (value) => {
      if (typeof value === "number") {
        return Number.isFinite(value) ? String(value) : "ugyldig";
      }
      if (typeof value === "string") {
        return value.trim().replace(",", ".");
      }
      return value;
    },
    z
      .string()
      .regex(DECIMAL_RE, "Ugyldig tall")
      .refine(
        (value) => (value.split(".")[1]?.length ?? 0) <= maxDecimals,
        "For mange desimaler",
      )
      .refine((value) => {
        if (!DECIMAL_RE.test(value)) return false;
        try {
          return new Prisma.Decimal(value).lte(maxValue);
        } catch {
          return false;
        }
      }, "Value is too high"),
  );
}

/** Pengebeløp: ikke-negativt med inntil to desimaler. */
export const priceAmountSchema = decimalField(2, MAX_PRICE);

/** Mengde: ikke-negativ med inntil tre desimaler. */
export const priceQuantitySchema = decimalField(3, MAX_QUANTITY_BOOK);

function optionalInteger(min: number, max: number) {
  return z.preprocess(
    (value) =>
      value === "" || value === null || value === undefined ? undefined : value,
    z.coerce.number().int().min(min).max(max).optional(),
  );
}

const validityRefinement = (data: { validFrom?: string; validTo?: string }) =>
  !data.validFrom || !data.validTo || data.validTo >= data.validFrom;

export const priceBookCreateSchema = z
  .object({
    name: requiredText(LIMITS.title),
    description: z.string().max(LIMITS.text).optional(),
    currency: currencySchema.optional(),
    isActive: booleanish.optional(),
    validFrom: optionalDateOnlySchema,
    validTo: optionalDateOnlySchema,
  })
  .refine(validityRefinement, {
    message: "Ugyldig gyldighetsperiode",
    path: ["validTo"],
  });

export const priceBookUpdateSchema = z
  .object({
    name: requiredText(LIMITS.title).optional(),
    description: z.string().max(LIMITS.text).optional(),
    currency: currencySchema.optional(),
    isActive: booleanish.optional(),
    validFrom: optionalDateOnlySchema,
    validTo: optionalDateOnlySchema,
  })
  .refine(validityRefinement, {
    message: "Ugyldig gyldighetsperiode",
    path: ["validTo"],
  });

export const priceBookActivateSchema = z.object({
  id: idSchema,
  isActive: booleanish,
});

export const priceBookDeleteSchema = z.object({
  id: idSchema,
});

export const priceBookItemCreateSchema = z.object({
  priceBookId: idSchema,
  tier: priceBookTierSchema,
  label: requiredText(LIMITS.title),
  description: z.string().max(LIMITS.text).optional(),
  inventoryItemId: optionalIdSchema,
  unit: requiredText(LIMITS.short),
  costPrice: priceAmountSchema,
  salesPrice: priceAmountSchema,
  quantity: priceQuantitySchema,
  included: booleanish,
  sortOrder: optionalInteger(0, 1_000_000),
});

export const priceBookItemUpdateSchema = z.object({
  id: idSchema,
  priceBookId: idSchema,
  tier: priceBookTierSchema.optional(),
  label: requiredText(LIMITS.title).optional(),
  description: z.string().max(LIMITS.text).optional(),
  inventoryItemId: optionalIdSchema,
  unit: requiredText(LIMITS.short).optional(),
  costPrice: priceAmountSchema.optional(),
  salesPrice: priceAmountSchema.optional(),
  quantity: priceQuantitySchema.optional(),
  included: booleanish.optional(),
  sortOrder: optionalInteger(0, 1_000_000),
});

export const priceBookItemDeleteSchema = z.object({
  id: idSchema,
  priceBookId: idSchema,
});

export const priceBookApplySchema = z.object({
  priceBookId: idSchema,
  tier: z.preprocess(
    (value) =>
      value === "" || value === null || value === undefined || value === "ALL"
        ? undefined
        : value,
    priceBookTierSchema.optional(),
  ),
});

export function isPriceBookTier(value: string): value is PriceBookTier {
  return (PRICE_BOOK_TIERS as readonly string[]).includes(value);
}
