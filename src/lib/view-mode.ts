/**
 * Kontor/felt-visningsmodus. Interne brukere kan bytte mellom kontorflatene
 * (dashbord, lys kontorstil) og feltflatene (/mine-oppdrag, mørk feltstil).
 * Valget huskes i en cookie slik at server-layout og meny er enige om modusen.
 *
 * Modulen er ren (ingen Next-importer) slik at den kan brukes både i
 * serverkomponenter, klientkomponenter og tester.
 */
export type ViewMode = "office" | "field";

export const VIEW_MODE_COOKIE = "fsm_view_mode";

/** Standardmodus for en rolle når brukeren ikke har valgt noe selv. */
export function defaultViewMode(role?: string | null): ViewMode {
  return role === "TECHNICIAN" ? "field" : "office";
}

/** Leser en cookverdi. Ukjente verdier gir null, ikke en fallback. */
export function parseViewMode(value?: string | null): ViewMode | null {
  return value === "office" || value === "field" ? value : null;
}

/**
 * Effektiv modus. Kundeportalbrukere er alltid i kontorvisning (de har ingen
 * feltside). For andre vinner en gyldig cookie over rollens standard.
 */
export function resolveViewMode(
  role?: string | null,
  cookieValue?: string | null,
): ViewMode {
  if (role === "CUSTOMER") return "office";
  return parseViewMode(cookieValue) ?? defaultViewMode(role);
}

/** Hjemflaten for valgt modus. */
export function viewModeHomePath(mode: ViewMode): "/" | "/mine-oppdrag" {
  return mode === "field" ? "/mine-oppdrag" : "/";
}

/**
 * Kan brukeren bytte mellom kontor og felt? Kunder kan aldri, og brukeren må
 * ha tilgang til oppdrag (workorders.view) for å ha noe i feltflaten å gjøre.
 * Administrator ser alt.
 */
export function canSwitchViewMode(
  role?: string | null,
  permissions?: ReadonlySet<string> | readonly string[] | null,
): boolean {
  if (role === "CUSTOMER") return false;
  if (role === "ADMIN") return true;
  if (!permissions) return false;
  const set =
    permissions instanceof Set ? permissions : new Set(permissions);
  return set.has("workorders.view");
}
