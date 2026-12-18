/**
 * Delt logikk for vedlikeholdsmodus (PLAT-11).
 *
 * Modulen er ren (ingen Prisma, Next eller DOM) slik at den kan brukes både i
 * proxyen, i tjenestelaget, i ruter og i klientkomponenter uten å trekke inn
 * serveravhengigheter. Oppslaget mot databasen og prosesscachen ligger i
 * `src/lib/maintenance-state.ts`.
 */

/** Fast rad-id i `MaintenanceModeSetting` – det finnes bare én global rad. */
export const MAINTENANCE_SETTING_ID = "default";

/** Miljøvariabelen som nødoverstyrer databasen og slår på modus umiddelbart. */
export const MAINTENANCE_ENV_VAR = "MAINTENANCE_MODE";

/** Maks lengde på den valgfrie meldingen som vises til brukere. */
export const MAINTENANCE_MESSAGE_MAX_LENGTH = 500;

/** Standard Retry-After når ingen planlagt sluttid er satt. */
export const MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS = 300;

/** Øvre grense for Retry-After, også når planlagt sluttid ligger langt frem. */
export const MAINTENANCE_MAX_RETRY_AFTER_SECONDS = 24 * 60 * 60;

/** Minste Retry-After, slik at klienter ikke hamrer på en side som snart er oppe. */
export const MAINTENANCE_MIN_RETRY_AFTER_SECONDS = 60;

export type MaintenanceLocale = "nb" | "en";

export type MaintenanceSource = "env" | "database" | "none";

export type MaintenanceSettingLike = {
  enabled: boolean;
  message?: string | null;
  plannedEndAt?: Date | string | null;
  updatedAt?: Date | string | null;
  updatedById?: string | null;
};

export type MaintenanceState = {
  /** Effektiv tilstand: env-overstyring eller databasen. */
  enabled: boolean;
  /** Hvor den effektive tilstanden kommer fra. */
  source: MaintenanceSource;
  /** Er MAINTENANCE_MODE satt? */
  envOverride: boolean;
  /** Hva databasen sier (uavhengig av env-overstyring). */
  dbEnabled: boolean;
  /** Melding fra databasen, eller null når env-overstyringen slår på uten DB-lesing. */
  message: string | null;
  plannedEndAt: string | null;
  updatedAt: string | null;
  updatedById: string | null;
};

/** Feltene innstillingssiden og API-et viser til administrator. */
export type MaintenanceModeView = {
  enabled: boolean;
  dbEnabled: boolean;
  envOverride: boolean;
  envVariable: string;
  message: string | null;
  plannedEndAt: string | null;
  updatedAt: string | null;
  updatedById: string | null;
  retryAfterSeconds: number;
};

/** Tekstene proxyen bruker for den innebygde 503-siden (fra maintenance.*). */
export type MaintenancePageMessages = {
  title: string;
  heading: string;
  defaultMessage: string;
  plannedEndLabel: string;
  retryAfter: string;
  noPlannedEnd: string;
  footer: string;
};

const TRUTHY_ENV_VALUES = new Set(["1", "true", "yes", "on", "enabled"]);

/**
 * Tolker MAINTENANCE_MODE. Bare eksplisitte sannhetsverdier slår på modus;
 * tomme og ukjente verdier behandles som av, slik at en skrivefeil ikke låser
 * appen. Overstyringen leses direkte fra miljøet ved hver forespørsel, så den
 * virker umiddelbart når variabelen settes.
 */
export function isMaintenanceEnvEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = env[MAINTENANCE_ENV_VAR];
  if (!raw) return false;
  return TRUTHY_ENV_VALUES.has(raw.trim().toLowerCase());
}

/** Trimmet melding, eller null når den er tom. */
export function normalizeMaintenanceMessage(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/\r\n?/g, "\n").trim();
  return cleaned.length > 0 ? cleaned : null;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Slår sammen miljøoverstyring og DB-rad til effektiv tilstand.
 *
 * Miljøvariabelen vinner alltid. Når den er på, brukes ingen DB-rad (den kan
 * være utilgjengelig uten at nødoverstyringen feiler), og standardmeldingen
 * vises. Ellers styrer DB-raden; manglende rad betyr av.
 */
export function resolveMaintenanceState(
  envEnabled: boolean,
  setting: MaintenanceSettingLike | null,
): MaintenanceState {
  const dbEnabled = setting?.enabled === true;
  if (envEnabled) {
    return {
      enabled: true,
      source: "env",
      envOverride: true,
      dbEnabled,
      message: null,
      plannedEndAt: null,
      updatedAt: null,
      updatedById: null,
    };
  }
  return {
    enabled: dbEnabled,
    source: dbEnabled ? "database" : "none",
    envOverride: false,
    dbEnabled,
    message: normalizeMaintenanceMessage(setting?.message),
    plannedEndAt: toIso(setting?.plannedEndAt),
    updatedAt: toIso(setting?.updatedAt),
    updatedById: setting?.updatedById ?? null,
  };
}

/** Bygger visningsmodellen for admin-API/UI uten å miste DB-feltene ved env-overstyring. */
export function buildMaintenanceView(
  envEnabled: boolean,
  setting: MaintenanceSettingLike | null,
  now: Date = new Date(),
): MaintenanceModeView {
  const state = resolveMaintenanceState(envEnabled, setting);
  return {
    enabled: state.enabled,
    dbEnabled: setting?.enabled === true,
    envOverride: envEnabled,
    envVariable: MAINTENANCE_ENV_VAR,
    message: normalizeMaintenanceMessage(setting?.message),
    plannedEndAt: toIso(setting?.plannedEndAt),
    updatedAt: toIso(setting?.updatedAt),
    updatedById: setting?.updatedById ?? null,
    retryAfterSeconds: retryAfterSeconds(state, now),
  };
}

/**
 * Retry-After i sekunder. En planlagt sluttid i fremtiden gir tiden frem til
 * den (minst ett minutt, maks ett døgn). Ellers brukes standarden på fem
 * minutter.
 */
export function retryAfterSeconds(
  state: Pick<MaintenanceState, "plannedEndAt">,
  now: Date = new Date(),
): number {
  if (state.plannedEndAt) {
    const end = new Date(state.plannedEndAt).getTime();
    if (Number.isFinite(end) && end > now.getTime()) {
      const seconds = Math.ceil((end - now.getTime()) / 1000);
      return Math.min(
        MAINTENANCE_MAX_RETRY_AFTER_SECONDS,
        Math.max(MAINTENANCE_MIN_RETRY_AFTER_SECONDS, seconds),
      );
    }
  }
  return MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS;
}

export type ParsedPlannedEnd =
  | { ok: true; value: Date | null }
  | { ok: false };

/** Tolker planlagt sluttid fra API/skjema. Tom verdi betyr «ingen». */
export function parsePlannedEndAt(value: unknown): ParsedPlannedEnd {
  if (value === undefined || value === null || value === "") {
    return { ok: true, value: null };
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? { ok: false }
      : { ok: true, value };
  }
  if (typeof value !== "string") return { ok: false };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? { ok: false } : { ok: true, value: date };
}

const EXEMPT_EXACT = new Set([
  "/api/health",
  "/api/ready",
  "/api/metrics",
  "/metrics",
  "/manifest.webmanifest",
  "/sw.js",
  "/offline.js",
]);

const EXEMPT_STATIC_PREFIXES = ["/_next/static", "/_next/image", "/uploads"];

const EXEMPT_STATIC_FILE =
  /^\/(?:favicon\.ico|favicon\.svg|favicon-\d+x\d+\.png|apple-touch-icon\.png|android-chrome-\d+x\d+\.png|maskable-\d+x\d+\.png)$/;

function normalizePathname(pathname: string): string {
  if (!pathname) return "/";
  const withoutQuery = pathname.split("?")[0] || "/";
  if (withoutQuery.length > 1 && withoutQuery.endsWith("/")) {
    return withoutQuery.replace(/\/+$/, "") || "/";
  }
  return withoutQuery;
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/**
 * Stier som alltid skal slippe gjennom vedlikeholdsmodus, uten å lese
 * databasen: helse/readiness/metrics, statiske ressurser og innloggingsflyten
 * (slik at administrator kan logge inn for å slå modusen av).
 */
export function isMaintenanceExemptPath(pathname: string): boolean {
  const path = normalizePathname(pathname);
  if (EXEMPT_EXACT.has(path)) return true;
  if (EXEMPT_STATIC_FILE.test(path)) return true;
  if (EXEMPT_STATIC_PREFIXES.some((prefix) => matchesPrefix(path, prefix))) {
    return true;
  }
  if (matchesPrefix(path, "/api/auth")) return true;
  if (matchesPrefix(path, "/logg-inn")) return true;
  return false;
}

/**
 * Stiene en innlogget ADMIN må kunne nå mens vedlikeholdsmodus er på, ellers
 * ville man låst seg ute fra å slå den av: innstillingssiden og vedlikeholds-
 * API-et. Selve API-et autoriserer med sesjon og database på nytt.
 */
export function isMaintenanceAdminPath(pathname: string): boolean {
  const path = normalizePathname(pathname);
  if (matchesPrefix(path, "/innstillinger")) return true;
  if (matchesPrefix(path, "/api/innstillinger/maintenance")) return true;
  return false;
}

/** Er stien unntatt for denne rollen? ADMIN slipper til innstillingene. */
export function isMaintenanceExempt(
  pathname: string,
  role: string | null | undefined,
): boolean {
  if (isMaintenanceExemptPath(pathname)) return true;
  return role === "ADMIN" && isMaintenanceAdminPath(pathname);
}

/** Er dette et API-kall som skal få JSON-svar i stedet for HTML? */
export function isApiPath(pathname: string): boolean {
  const path = normalizePathname(pathname);
  return path === "/api" || path.startsWith("/api/");
}

export function chooseMaintenanceLocale(
  cookieLocale: string | null | undefined,
): MaintenanceLocale {
  return cookieLocale === "en" ? "en" : "nb";
}

export function formatRetryAfterMessage(
  template: string,
  seconds: number,
): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return template.replace(/\{minutes\}/g, String(minutes));
}

export function formatPlannedEnd(
  plannedEndAt: string,
  locale: MaintenanceLocale,
): string {
  const date = new Date(plannedEndAt);
  if (Number.isNaN(date.getTime())) return plannedEndAt;
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "nb-NO", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Europe/Oslo",
    }).format(date);
  } catch {
    return plannedEndAt;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** JSON-kroppen API-klienter får når vedlikeholdsmodus er på. */
export function maintenancePayload(
  state: Pick<MaintenanceState, "message" | "plannedEndAt">,
  locale: MaintenanceLocale,
  messages: MaintenancePageMessages,
  now: Date = new Date(),
): {
  error: "maintenance_mode";
  message: string;
  plannedEndAt: string | null;
  retryAfterSeconds: number;
} {
  const retry = retryAfterSeconds(state, now);
  return {
    error: "maintenance_mode",
    message: state.message ?? messages.defaultMessage,
    plannedEndAt: state.plannedEndAt,
    retryAfterSeconds: retry,
  };
}

/**
 * Selvstendig HTML-side for 503-svaret. Den har ingen eksterne ressurser eller
 * skript, slik at den fungerer selv om appen er i vedlikehold og CSP-en ikke
 * trenger ekstra unntak (inline stil er allerede tillatt).
 */
export function maintenanceHtml(
  state: Pick<MaintenanceState, "message" | "plannedEndAt">,
  locale: MaintenanceLocale,
  messages: MaintenancePageMessages,
  now: Date = new Date(),
): string {
  const retry = retryAfterSeconds(state, now);
  const message = escapeHtml(state.message ?? messages.defaultMessage);
  const plannedEndBlock = state.plannedEndAt
    ? `<p class="detail"><strong>${escapeHtml(messages.plannedEndLabel)}:</strong> ${escapeHtml(
        formatPlannedEnd(state.plannedEndAt, locale),
      )}</p>`
    : `<p class="detail">${escapeHtml(messages.noPlannedEnd)}</p>`;
  const retryLine = escapeHtml(
    formatRetryAfterMessage(messages.retryAfter, retry),
  );
  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(messages.title)}</title>
<style>
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#f2efe6;color:#101310;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:100%;max-width:560px;background:#fff;border:1px solid #dedcd1;border-radius:16px;padding:32px}
.badge{display:inline-block;margin-bottom:16px;padding:4px 10px;border-radius:999px;background:#eef7d6;color:#283509;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
h1{margin:0 0 12px;font-size:24px;line-height:1.2}
p{margin:0 0 12px;line-height:1.55}
.message{font-size:16px;white-space:pre-wrap}
.detail{font-size:14px;color:#62685f}
.retry{font-weight:700}
footer{margin-top:20px;padding-top:16px;border-top:1px solid #dedcd1;font-size:13px;color:#62685f}
</style>
</head>
<body>
<main>
<div class="badge">${escapeHtml(messages.title)}</div>
<h1>${escapeHtml(messages.heading)}</h1>
<p class="message">${message}</p>
${plannedEndBlock}
<p class="retry">${retryLine}</p>
<footer>${escapeHtml(messages.footer)}</footer>
</main>
</body>
</html>`;
}
