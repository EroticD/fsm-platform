import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { buildCsp, createNonce } from "@/lib/csp";
import { requestIdFrom } from "@/lib/logger";
import { LOCALE_COOKIE } from "@/i18n";
import {
  chooseMaintenanceLocale,
  isApiPath,
  isMaintenanceExempt,
  isMaintenanceExemptPath,
  maintenanceHtml,
  maintenancePayload,
  retryAfterSeconds,
  type MaintenancePageMessages,
  type MaintenanceState,
} from "@/lib/maintenance-mode";
import { readMaintenanceState } from "@/lib/maintenance-state";
import maintenanceNbFragment from "../messages/fragments/maintenance.nb.json";
import maintenanceEnFragment from "../messages/fragments/maintenance.en.json";

const PAGE_MESSAGES: Record<"nb" | "en", MaintenancePageMessages> = {
  nb: maintenanceNbFragment.maintenance.page,
  en: maintenanceEnFragment.maintenance.page,
};

/**
 * Kontrollert 503-svar når vedlikeholdsmodus er på.
 *
 * API-kall får JSON med `error: "maintenance_mode"`; vanlige sider får en
 * selvstendig HTML-side uten eksterne ressurser. Begge har Retry-After og
 * Cache-Control: no-store, slik at verken nettlesere eller mellomliggende
 * cacher beholder svaret. CSP og request-id følger samme mønster som øvrige
 * proxysvar.
 */
function maintenanceResponse(
  request: NextRequest,
  state: MaintenanceState,
  context: { csp: string; requestId: string; locale: "nb" | "en" },
): NextResponse {
  const messages = PAGE_MESSAGES[context.locale];
  const retryAfter = String(retryAfterSeconds(state));
  const headers = {
    "Content-Security-Policy": context.csp,
    "x-request-id": context.requestId,
    "Retry-After": retryAfter,
    "Cache-Control": "no-store, max-age=0",
    "X-Robots-Tag": "noindex",
  };

  if (isApiPath(request.nextUrl.pathname)) {
    return NextResponse.json(
      maintenancePayload(state, context.locale, messages),
      { status: 503, headers },
    );
  }

  return new NextResponse(maintenanceHtml(state, context.locale, messages), {
    status: 503,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}

// Stier som kundeportalbrukere (CUSTOMER) har lov til å bruke.
// Alt annet sendes tilbake til kundeportalen.
const CUSTOMER_ALLOWED_PREFIXES = [
  "/kundeportal",
  "/api/kundeportal", // CSV-eksport av egne oppdrag (tilgang sjekkes i ruten)
  "/api/branding", // merkevare (firmanavn, logo, farge) i header
  "/api/rapporter", // selve PDF-filen (tilgang sjekkes per oppdrag i ruten)
  "/api/tracking", // offentlig ETA for sporingslenken (token sjekkes i ruten)
  "/uploads", // bilder og vedlegg som vises i rapportene
  "/api/auth", // innlogging / utlogging
  "/api/v1", // REST-API: autentiseres med API-nøkkel og svarer JSON ved manglende tilgang
  "/api/scim", // SCIM: autentiseres med eget bearer-token, ikke sesjon
  "/glemt-passord",
  "/tilbakestill-passord",
  "/aktiver-konto",
  // Offentlige token-sider. De krever ingen innlogging, men en innlogget
  // kundeportalbruker må ikke sendes bort fra lenken kunden fikk tilsendt.
  "/sporing",
  "/anmeldelse",
];

// Rapportviseren per oppdrag: /rapporter/<oppdragsId>. Innholdet krever at
// kunden eier oppdraget, noe siden selv sjekker. Den interne rapportlisten
// (/rapporter uten id) er derimot kun for kontoret og er ikke tillatt her.
const REPORT_VIEWER = /^\/rapporter\/[^/]+/;

export function isAllowedForCustomer(
  pathname: string,
  searchParams: URLSearchParams,
) {
  // Kunden får bare åpne sikkerhetsfanen i innstillingene. Selve siden skjuler
  // alle administrative faner, og denne vakten hindrer at andre faner i det
  // hele tatt lastes for en kundeportalbruker.
  if (pathname === "/innstillinger") {
    const tabs = searchParams.getAll("tab");
    return tabs.length > 0 && tabs.every((tab) => tab === "sikkerhet");
  }
  if (REPORT_VIEWER.test(pathname)) return true;
  return CUSTOMER_ALLOWED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export async function proxy(request: NextRequest) {
  // Nonce per forespørsel. Next.js leser CSP-headeren og setter nonce på sine
  // egne script-tagger, slik at inline-script fra appen selv fortsatt virker.
  const nonce = createNonce();
  const csp = buildCsp(nonce);
  const requestHeaders = new Headers(request.headers);
  const requestId = requestIdFrom(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  requestHeaders.set("Content-Security-Policy", csp);

  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
  });

  const { pathname, searchParams } = request.nextUrl;

  // Vedlikeholdsmodus: helse/readiness/metrics, statiske ressurser og
  // innloggingsflyten slipper alltid gjennom uten DB-oppslag. Ellers leses
  // miljøoverstyring/DB, og alt annet enn ADMINs innstillingsside og
  // vedlikeholds-API får kontrollert 503 med Retry-After. ADMIN-unntaket her
  // er bare adgang til siden/API-et; API-et autoriserer sesjonen på nytt.
  if (!isMaintenanceExemptPath(pathname)) {
    const maintenance = await readMaintenanceState();
    const role = typeof token?.role === "string" ? token.role : null;
    if (maintenance.enabled && !isMaintenanceExempt(pathname, role)) {
      const locale = chooseMaintenanceLocale(
        request.cookies.get(LOCALE_COOKIE)?.value,
      );
      return maintenanceResponse(request, maintenance, {
        csp,
        requestId,
        locale,
      });
    }
  }

  // Kundeportalbrukere skal kun se egen kundedata og teknikertilgjengelighet.
  if (token?.role === "CUSTOMER") {
    if (!isAllowedForCustomer(pathname, searchParams)) {
      // Middleware må svare med en absolutt URL. Bruk konfigurert adresse når
      // den finnes, ellers den offentlige verten fra forespørselen (proxyen
      // setter Host). Aldri containerens interne adresse.
      const configured = process.env.APP_URL || process.env.NEXTAUTH_URL;
      const base = configured || request.nextUrl.origin;
      const redirect = NextResponse.redirect(new URL("/kundeportal", base));
      redirect.headers.set("Content-Security-Policy", csp);
      redirect.headers.set("x-request-id", requestId);
      return redirect;
    }
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("x-request-id", requestId);

  // Token-sider skal aldri ligge i en delt cache eller lekke tokenet videre
  // gjennom Referer. Selve siden er allerede dynamisk; dette lukker også
  // nettleser- og proxybuffere.
  if (/^\/(sporing|anmeldelse)(\/|$)/.test(pathname)) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("Referrer-Policy", "no-referrer");
  }

  return response;
}

export const config = {
  matcher: [
    // Kjør på alle sider – også HTML-ruter som tilfeldigvis slutter på .js
    // eller .png. En tidligere utvidelsesbasert utelatelse gjorde at slike
    // ruter fikk HTML uten CSP. Bare kjente statiske mapper og filer hoppes
    // over, slik at vanlige _next-chunks ikke går gjennom proxyen.
    "/((?!_next/static|_next/image|_next/webpack-hmr|favicon\\.ico|favicon\\.svg|favicon-\\d+x\\d+\\.png|apple-touch-icon\\.png|android-chrome-\\d+x\\d+\\.png|maskable-\\d+x\\d+\\.png|manifest\\.webmanifest|sw\\.js|offline\\.js|uploads/).*)",
  ],
};
