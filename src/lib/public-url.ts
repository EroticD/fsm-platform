/**
 * Én kilde til sannhet for den offentlige base-URL-en appen lager lenker med.
 *
 * Lenker i e-post, invitasjoner, tilbakestilling av passord, QR-etiketter og
 * delelenker må peke på adressen brukeren faktisk åpner – ikke på
 * containerens interne `Host` (typisk `0.0.0.0:3000` bak en proxy).
 *
 * Prioriteten er:
 *   1. `APP_URL`
 *   2. `NEXTAUTH_URL`
 *   3. `X-Forwarded-Host`/`Host` – bare når `TRUST_PROXY=true`
 *   4. `http://localhost:3000` – bare utenfor produksjon
 *
 * Loopback-verter (`0.0.0.0`, `127.0.0.0/8`, `localhost`, `::`, `::1`)
 * returneres aldri i produksjon. Da brukes den konfigurerte URL-en, og
 * funksjonen logger én advarsel per prosess. Er ingenting gyldig konfigurert i
 * produksjon, returneres en tom streng slik at lenken blir relativ istedenfor å
 * peke på en intern adresse.
 */

const DEV_FALLBACK = "http://localhost:3000";

const LOOPBACK_HOSTNAMES = new Set([
  "0.0.0.0",
  "127.0.0.1",
  "localhost",
  "::",
  "::1",
  "[::]",
  "[::1]",
]);

/** Minste grensesnittet vi trenger fra `Request`, `Headers` eller `next/headers`. */
export type HeaderSource = {
  get(name: string): string | null;
};

let loopbackWarningLogged = false;

function warnLoopbackRejected(value: string): void {
  if (loopbackWarningLogged) return;
  loopbackWarningLogged = true;
  // Bare vertsnavnet logges – aldri hele URL-er med query eller tokens.
  console.warn("public_url_loopback_rejected", {
    code: "public_url_loopback_rejected",
    value,
    hint: "Sett APP_URL (eller NEXTAUTH_URL) til den offentlige adressen.",
  });
}

/** Nullstiller «advarsel én gang»-flagget. Brukes bare av tester. */
export function resetPublicUrlWarningForTests(): void {
  loopbackWarningLogged = false;
}

/** Er vertsnavnet en loopback-/villkort-adresse som aldri skal deles? */
export function isLoopbackHostname(hostname: string): boolean {
  const value = hostname.trim().toLowerCase();
  if (LOOPBACK_HOSTNAMES.has(value)) return true;
  // Hele 127.0.0.0/8 er loopback.
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value);
}

function isLoopbackUrl(value: string): boolean {
  try {
    return isLoopbackHostname(new URL(value).hostname);
  } catch {
    return false;
  }
}

/**
 * Normaliserer en konfigurert URL. Beholder en eventuell sti (app kan ligge
 * under et underdomene-prefiks), men fjerner query, fragment og trailing slash.
 */
function normalizeConfigured(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    // Vilkårlige protokoller eller credentials i en delt lenke er alltid feil.
    if (url.username || url.password) return null;
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}

/** Henter første verdi fra en komma-separert proxy-header. */
function firstHeaderValue(value: string | null | undefined): string | null {
  const first = value?.split(",")[0]?.trim();
  return first ? first : null;
}

function hostFromHeaders(
  request: HeaderSource | undefined,
  isProduction: boolean,
): string | null {
  if (!request) return null;

  const forwardedHost = firstHeaderValue(request.get("x-forwarded-host"));
  const host = forwardedHost ?? firstHeaderValue(request.get("host"));
  if (!host) return null;

  // Vertsnavn og port. Avvis alt annet, slik at en header med mellomrom,
  // skråstrek eller linjeskift ikke kan smuggles inn i en URL.
  if (!/^[a-z0-9._\-:[\]]+$/i.test(host)) return null;

  const forwardedProto = firstHeaderValue(
    request.get("x-forwarded-proto"),
  )?.toLowerCase();
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : isProduction
        ? "https"
        : "http";

  return normalizeConfigured(`${proto}://${host}`);
}

/**
 * Returnerer den offentlige base-URL-en uten trailing slash.
 *
 * Send inn `request`/`headers()` der det er tilgjengelig, slik at
 * `X-Forwarded-Host` kan brukes – men bare når `TRUST_PROXY=true`.
 */
export function publicBaseUrl(request?: HeaderSource): string {
  const isProduction = process.env.NODE_ENV === "production";

  for (const configured of [process.env.APP_URL, process.env.NEXTAUTH_URL]) {
    const value = normalizeConfigured(configured);
    if (!value) continue;
    if (isProduction && isLoopbackUrl(value)) {
      warnLoopbackRejected(value);
      continue;
    }
    return value;
  }

  // Host/X-Forwarded-Host er klientstyrt med mindre en betrodd proxy har
  // overskrevet dem. Uten TRUST_PROXY ignoreres de helt.
  if (process.env.TRUST_PROXY === "true") {
    const value = hostFromHeaders(request, isProduction);
    if (value) {
      if (!isProduction || !isLoopbackUrl(value)) return value;
      warnLoopbackRejected(value);
    }
  }

  if (!isProduction) return DEV_FALLBACK;
  return "";
}

/**
 * Lager et omdirigeringssvar med relativ `Location`. Route-handlere skal ikke
 * bygge absolutte URL-er fra `request.url`: bak en proxy er den interna
 * adressen (for eksempel `http://0.0.0.0:3000`) synlig for klienten.
 *
 * Bare samme-origin-stier godtas. En verdi som `//evil.example` eller en
 * ekstern URL faller tilbake til `/`.
 */
export function internalRedirect(location: string, status = 307): Response {
  const safeLocation =
    location.startsWith("/") && !location.startsWith("//") ? location : "/";
  return new Response(null, {
    status,
    headers: { Location: safeLocation },
  });
}
