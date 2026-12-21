// i18n-ignore-file: ordreflatene er nye og tekstene legges i katalog av hovedagenten.
/**
 * Serverfeil fra ordrehandlingene kommer som stabile koder. Oversett dem til
 * konkrete meldinger i stedet for den generiske «Handlingen kunne ikke
 * fullføres», slik at brukeren ser hva som faktisk gikk galt.
 */
const ORDER_ERROR_KEYS: Record<string, string> = {
  forbidden: "Du har ikke tilgang til å endre salgsordrer.",
  invalid: "Kontroller feltene og prøv igjen.",
  not_found: "Salgsordren eller oppdraget finnes ikke.",
  conflict: "Handlingen kan ikke utføres i ordrens nåværende status.",
  error: "Handlingen kunne ikke fullføres. Prøv igjen.",
};

export function orderErrorMessage(code?: string | null): string | null {
  if (!code) return null;
  return ORDER_ERROR_KEYS[code] ?? ORDER_ERROR_KEYS.error;
}
