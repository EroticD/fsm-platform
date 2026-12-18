/**
 * Stabile feilkoder fra prisboktjenesten og tilbudskoblingen. Oversettes til
 * konkrete meldinger i stedet for den generiske feilmeldingen.
 */
const PRICE_BOOK_ERROR_CODES = new Set([
  "pricebook.inactive",
  "pricebook.expired",
  "pricebook.empty",
  "pricebook.currency",
]);

const BASE_ERROR_CODES = new Set([
  "forbidden",
  "invalid",
  "not_found",
  "conflict",
]);

export function priceBookErrorKey(code?: string | null): string | null {
  if (!code) return null;
  if (PRICE_BOOK_ERROR_CODES.has(code)) {
    return `priceBook.errors.${code}`;
  }
  return `priceBook.errors.${BASE_ERROR_CODES.has(code) ? code : "generic"}`;
}
