import { defaultLocale, locales, type Locale } from "../i18n";

/**
 * Standard språk når NEXT_LOCALE-cookien mangler.
 *
 * Demomiljøet kan sette DEFAULT_LOCALE=en for å starte på engelsk, mens
 * produksjon uten variabelen beholder den eksisterende standarden (norsk).
 * Ugyldige eller tomme verdier faller tilbake til `defaultLocale`.
 */
export function resolveDefaultLocale(
  env: Record<string, string | undefined> = process.env,
): Locale {
  const candidate = env.DEFAULT_LOCALE?.trim().toLowerCase();
  if (candidate && (locales as readonly string[]).includes(candidate)) {
    return candidate as Locale;
  }
  return defaultLocale;
}
