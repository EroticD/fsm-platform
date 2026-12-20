import { cookies } from "next/headers";
import { locales, LOCALE_COOKIE, type Locale } from "@/i18n";
import { resolveDefaultLocale } from "@/lib/default-locale";

/**
 * Språket for gjeldende forespørsel utenfor next-intl-konteksten (for eksempel
 * PDF-ruter som rendres uten React-komponenttreet). Samme regel som
 * `src/i18n/request.ts`: gyldig NEXT_LOCALE-cookie vinner, ellers
 * `DEFAULT_LOCALE` (fallback nb). Feil fra `cookies()` (tester, jobber) gir
 * standardspråket i stedet for å velte kallet.
 */
export async function getRequestLocale(): Promise<Locale> {
  try {
    const store = await cookies();
    const value = store.get(LOCALE_COOKIE)?.value;
    if (value && (locales as readonly string[]).includes(value)) {
      return value as Locale;
    }
  } catch {
    // Ingen forespørselskontekst – bruk standard.
  }
  return resolveDefaultLocale();
}
