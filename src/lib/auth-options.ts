// i18n-ignore-file: revisjons- og loggtekst er stabile driftsdata.
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { verifyCredentials } from "@/lib/credentials";
import {
  auditRequestContext,
  auditStandalone,
  type AuditEntry,
} from "@/lib/audit";
import { clientIpFrom } from "@/lib/client-ip";
import { requiresTwoFactorEnrollment } from "@/lib/two-factor-policy";
import {
  readSsoConfig,
  ssoDisplayName,
  ssoEmail,
  ssoProviderById,
  ssoTwoFactorGate,
  type SsoClaims,
  type SsoProviderConfig,
} from "@/lib/sso";
import { logger } from "@/lib/logger";
import { resolveSsoUser, recordSsoLogin } from "@/server/sso";

/**
 * Hvor lenge en økt lever uten aktivitet. NextAuth skriver sesjonscookien på
 * nytt med en fersk utløpsdato når den brukes, slik at fristen glir framover
 * for en aktiv bruker. En økt som ikke har vært i bruk på 30 døgn dør.
 */
export { SESSION_MAX_AGE_SECONDS, SESSION_UPDATE_AGE_SECONDS } from "@/lib/session-constants";
import { SESSION_MAX_AGE_SECONDS, SESSION_UPDATE_AGE_SECONDS } from "@/lib/session-constants";

/**
 * Hvor ofte fornyelsen skal skje. Uten dette ville hver eneste
 * sesjonsforespørsel skrevet en ny cookie; med én time holder vi nede både
 * cookiestørrelse og belastning, og en aktiv bruker fornyes fortsatt langt
 * oftere enn 30-døgnsfristen.
 */


/** Aktøren for avviste forsøk der vi ikke vet hvilken konto det gjaldt. */
const UNKNOWN_ACTOR = { id: "", name: null, email: null };

/**
 * Revisjonsrad for en identitets- eller økthendelse.
 *
 * NextAuth-callbackene må aldri feile fordi revisjonsloggen ikke kan skrives:
 * da ville en databasefeil logget ut brukeren eller avvist en gyldig
 * innlogging. Feilen svelges, og den rå feilmeldingen logges aldri fordi raden
 * kan inneholde brukerens e-post.
 */
async function auditAuth(entry: Omit<AuditEntry, "context">): Promise<void> {
  try {
    await auditStandalone({ ...entry, context: await auditRequestContext() });
  } catch {
    logger.warn("Kunne ikke skrive revisjonsrad for identitetshendelse");
  }
}

/**
 * NextAuth-provider for én OIDC-leverandør.
 *
 * Vi bruker discovery (`wellKnown`) i stedet for hardkodede endepunkter, slik
 * at Entra ID, Keycloak, Authentik og Zitadel alle virker uten egne
 * providerklasser. PKCE, state og nonce er påkrevd.
 */
function ssoOidcProvider(config: SsoProviderConfig) {
  return {
    id: config.id,
    name: config.displayName,
    type: "oauth" as const,
    wellKnown: config.discoveryUrl,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    authorization: { params: { scope: config.scopes.join(" ") } },
    checks: ["pkce", "state", "nonce"] as ("pkce" | "state" | "nonce")[],
    idToken: true,
    profile(profile: Record<string, unknown>) {
      return {
        id: typeof profile.sub === "string" ? profile.sub : "",
        email: ssoEmail(profile),
        name: ssoDisplayName(profile),
        image: typeof profile.picture === "string" ? profile.picture : null,
      };
    },
  };
}

/**
 * SSO-feil vises som en stabil kode på innloggingssiden. Meldingen inneholder
 * aldri e-post, claims eller tokens.
 */
const SSO_ERROR_CODES: Record<string, string> = {
  invalid_claims: "SsoInvalidClaims",
  missing_email: "SsoMissingEmail",
  unverified_email: "SsoUnverifiedEmail",
  domain_not_allowed: "SsoDomainNotAllowed",
  inactive: "SsoInactive",
  not_provisioned: "SsoNotProvisioned",
  role_conflict: "SsoRoleConflict",
  invalid_role: "SsoInvalidRole",
  invalid_department: "SsoInvalidDepartment",
  customer_account: "SsoCustomerAccount",
  identity_conflict: "SsoIdentityConflict",
  server_error: "SsoServerError",
};

function ssoErrorRedirect(reason: string): string {
  return `/logg-inn?error=${encodeURIComponent(
    SSO_ERROR_CODES[reason] ?? "SsoServerError",
  )}`;
}

/**
 * To-trinns verifisering etter SSO. Vi oppretter en kortlevd «venter på
 * 2FA»-cookie og sender brukeren til det vanlige kode- eller oppsettsteget.
 * NextAuth lager ingen sesjon når signIn returnerer en URL.
 */
async function ssoTwoFactorRedirect(user: {
  id: string;
  email: string;
  name: string | null;
  role: string;
  isTwoFactorEnabled: boolean;
}): Promise<string | null> {
  const gate = ssoTwoFactorGate(user);
  if (gate === "ok") return null;

  const { setPendingTwoFactor } = await import("@/lib/session-token");
  await setPendingTwoFactor(user.id);

  if (gate === "enroll") {
    await auditAuth({
      entityType: "User",
      entityId: user.id,
      action: "2FA: påkrevd oppsett startet",
      actionCode: "user.2fa.enrollment.required",
      outcome: "SUCCESS",
      retentionClass: "SECURITY_1Y",
      actor: { id: user.id, name: user.name, email: user.email },
      targetUserId: user.id,
      metadata: { reason: "policy", method: "sso" },
    });
    return "/logg-inn/2fa/oppsett";
  }

  return "/logg-inn/2fa";
}

const ssoConfig = readSsoConfig();
for (const error of ssoConfig.errors) {
  // Hemmeligheter logges aldri – bare hvilken innstilling som er ugyldig.
  logger.error("Ugyldig SSO-konfigurasjon", { error });
}


/**
 * NextAuth gir `request.headers` som enten et Headers-objekt eller et vanlig
 * objekt, avhengig av adapter. Den lille wrapperen gjør at vi alltid kan bruke
 * den samme, proxy-bevisste IP-hjelperen.
 */
function requestHeaders(request: { headers?: unknown } | undefined) {
  const raw = request?.headers;
  if (!raw) return null;
  return {
    get(name: string): string | null {
      const lower = name.toLowerCase();
      if (typeof (raw as Headers).get === "function") {
        return (raw as Headers).get(lower);
      }
      const record = raw as Record<string, unknown>;
      const value = record[lower] ?? record[name];
      return typeof value === "string" ? value : null;
    },
  };
}

/**
 * Felles NextAuth-konfigurasjon.
 *
 * Den ligger her og ikke i rutefilen fordi `getServerSession()` uten argumenter
 * ikke kjører callbackene våre: da mangler `session.user.role`, og
 * grensesnittet kan ikke tilpasse seg rollen (f.eks. navigasjonen). Server-
 * komponenter som trenger rollen bruker `getServerSession(authOptions)`.
 */
export const authOptions: NextAuthOptions = {
  // Bak Caddy/nginx (reverse proxy) bruker vi AUTH_TRUST_HOST=true i .env,
  // som gjør at NextAuth utleder verten fra X-Forwarded-* headere. Da peker
  // den ikke tilbake til localhost, og innlogging looper ikke.
  providers: [
    CredentialsProvider({
      name: "Logg inn",
      credentials: {
        email: { label: "E-post", type: "email", placeholder: "din@epost.no" },
        password: { label: "Passord", type: "password" },
      },
      async authorize(credentials, request) {
        const requestHeadersView = requestHeaders(request);
        const ip = requestHeadersView ? clientIpFrom(requestHeadersView) : undefined;

        const result = await verifyCredentials(
          credentials?.email ?? "",
          credentials?.password ?? "",
          ip
        );

        if (result.status === "locked") {
          await auditAuth({
            entityType: "User",
            entityId: "unknown",
            action: "Innlogging avvist: for mange forsøk",
            actionCode: "auth.login.locked",
            outcome: "DENIED",
            retentionClass: "SECURITY_1Y",
            actor: UNKNOWN_ACTOR,
            metadata: {
              reason: "locked",
              retryAfterSeconds: result.retryAfterSeconds,
              method: "password",
            },
          });
          throw new Error("TooManyAttempts");
        }

        if (result.status === "invalid") {
          await auditAuth({
            entityType: "User",
            entityId: "unknown",
            action: "Innlogging avvist: feil legitimasjon",
            actionCode: "auth.login.failed",
            outcome: "DENIED",
            retentionClass: "SECURITY_1Y",
            actor: UNKNOWN_ACTOR,
            metadata: { reason: "invalid", method: "password" },
          });
          return null;
        }

        // Kontoen må være manuelt aktivert av en administrator.
        // Feilen fanges opp av innloggingssiden og vises som en tydelig melding.
        if (result.status === "inactive") {
          await auditAuth({
            entityType: "User",
            entityId: "unknown",
            action: "Innlogging avvist: kontoen er ikke aktivert",
            actionCode: "auth.login.inactive",
            outcome: "DENIED",
            retentionClass: "SECURITY_1Y",
            actor: UNKNOWN_ACTOR,
            metadata: { reason: "inactive", method: "password" },
          });
          throw new Error("AccountNotActivated");
        }

        // To-trinns verifisering må gå gjennom /logg-inn og
        // verifyTwoFactorAction. Uten dette ville en klient kunne poste
        // e-post/passord rett til /api/auth/callback/credentials og hoppe over
        // engangskoden.
        if (result.user.isTwoFactorEnabled) {
          return null;
        }

        // Påkrevd 2FA for privilegerte roller: en klient kan ikke hoppe over
        // oppsettet ved å poste passord direkte til NextAuth. En slik bruker
        // må gå gjennom /logg-inn og enrollment-gaten.
        if (requiresTwoFactorEnrollment(result.user)) {
          return null;
        }

        // Returner dataene som lagres i brukerens "session"
        return {
          id: result.user.id,
          email: result.user.email,
          name: result.user.name,
          role: result.user.role, // Viktig for å skille Admin fra Montør
          sessionVersion: result.user.sessionVersion,
        };
      },
    }),
    // OIDC-leverandører fra miljøet. Passordinnloggingen over beholdes alltid
    // som break-glass, også når SSO er konfigurert.
    ...ssoConfig.providers.map(ssoOidcProvider),
  ],
  session: {
    /**
     * Glidende 30-døgnsøkt: en aktiv bruker blir aldri kastet ut, mens en økt
     * som ikke har vært i bruk på 30 døgn utløper. Den gamle 12-timersfristen
     * tvang brukerne til å logge inn hver dag fordi `exp` aldri ble skjøvet
     * framover.
     *
     * Vi har bevisst ingen kortere absolutt frist: en slik frist ville kastet
     * ut nettopp de aktive brukerne vi vil beholde. Tilbakekalling skjer i
     * stedet umiddelbart – `sessionVersion` ugyldiggjør alle økter ved
     * passord-, rolle-, rettighets- og 2FA-endring, og `getCurrentUser()`
     * avviser i tillegg hver forespørsel der brukeren er deaktivert. En
     * langlivet cookie gir derfor ikke langlivet tilgang etter en endring.
     */
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
    updateAge: SESSION_UPDATE_AGE_SECONDS,
  },
  pages: {
    signIn: "/logg-inn",
    error: "/logg-inn",
  },
  events: {
    /**
     * Engangskodene for gjenoppretting skal ikke bli liggende i en cookie etter
     * utlogging. Ryddingen er best-effort: en feilet cookie-sletting skal ikke
     * hindre selve utloggingen.
     */
    async signOut({ token }) {
      // En utlogget JWT skal ikke kunne gjenbrukes hvis den er kopiert. Vi
      // øker øktversjonen, slik at alle JWTs for brukeren blir ugyldige.
      const userId =
        typeof token?.id === "string"
          ? token.id
          : typeof token?.sub === "string"
            ? token.sub
            : null;
      if (userId) {
        try {
          const { bumpSessionVersion } = await import("@/lib/session");
          await bumpSessionVersion(userId);
        } catch {
          // Utloggingen skal fullføres selv om databasen ikke svarer.
        }

        // Utlogging er en sikkerhetshendelse og skal stå i den hash-kjedede
        // loggen. `auditAuth` svelger feil, så en treg database kan aldri
        // hindre brukeren i å logge ut.
        await auditAuth({
          entityType: "User",
          entityId: userId,
          action: "Logget ut",
          actionCode: "auth.logout",
          outcome: "SUCCESS",
          retentionClass: "SECURITY_1Y",
          actor: {
            id: userId,
            name: typeof token?.name === "string" ? token.name : null,
            email: typeof token?.email === "string" ? token.email : null,
          },
          metadata: { method: "signout" },
        });
      }

      try {
        const { clearRecoveryCodesForDisplay } = await import(
          "@/lib/session-token"
        );
        await clearRecoveryCodesForDisplay();
      } catch {
        // Ignorer – cookien er uansett bundet til brukeren og kortlevd.
      }
    },
  },
  callbacks: {
    /**
     * SSO-innlogging. Credentials-provideren har allerede kjørt sine egne
     * 2FA- og aktiveringskontroller i `authorize`, så den slippes rett gjennom.
     * For OIDC kobles identiteten til en lokal bruker, og 2FA sendes videre til
     * det vanlige kode-/oppsettsteget før noen sesjon opprettes.
     */
    async signIn({ user, account, profile }) {
      if (account?.provider === "credentials") return true;

      const { moduleEnabled } = await import("@/server/modules");
      if (!(await moduleEnabled("sso"))) {
        await auditAuth({
          entityType: "User",
          entityId: "unknown",
          action: "SSO-innlogging avvist: modulen er slått av",
          actionCode: "auth.sso.rejected",
          outcome: "DENIED",
          retentionClass: "SECURITY_1Y",
          actor: UNKNOWN_ACTOR,
          metadata: {
            reason: "module_disabled",
            provider: account?.provider ?? null,
          },
        });
        return "/logg-inn?error=SsoDisabled";
      }

      const provider = ssoProviderById(account?.provider ?? "");
      if (!provider) {
        await auditAuth({
          entityType: "User",
          entityId: "unknown",
          action: "SSO-innlogging avvist: ukjent leverandør",
          actionCode: "auth.sso.rejected",
          outcome: "DENIED",
          retentionClass: "SECURITY_1Y",
          actor: UNKNOWN_ACTOR,
          metadata: {
            reason: "unknown_provider",
            provider: account?.provider ?? null,
          },
        });
        return "/logg-inn?error=SsoConfiguration";
      }

      const claims = (profile ?? {}) as SsoClaims;
      const result = await resolveSsoUser(provider, claims);
      if (!result.ok) {
        logger.warn("SSO-innlogging avvist", {
          provider: provider.slug,
          reason: result.reason,
        });
        // Avvisningen er en sikkerhetshendelse. Claims, e-post og tokens
        // lagres aldri – bare leverandøren og den stabile årsakskoden.
        await auditAuth({
          entityType: "User",
          entityId: "unknown",
          action: `SSO: innlogging avvist (${result.reason})`,
          actionCode: "auth.sso.rejected",
          outcome: "DENIED",
          retentionClass: "SECURITY_1Y",
          actor: UNKNOWN_ACTOR,
          metadata: { provider: provider.slug, reason: result.reason },
        });
        return ssoErrorRedirect(result.reason);
      }

      // NextAuth bruker `user.id` som `sub` i JWT-en. Vi overskriver
      // profilobjektet med den lokale brukeren, slik at økten får vår id,
      // rolle og øktversjon – aldri IdP-ens sub eller grupper.
      const sessionUser = result.user;
      user.id = sessionUser.id;
      user.email = sessionUser.email;
      user.name = sessionUser.name;
      const mutableUser = user as typeof user & {
        role: string;
        sessionVersion: number;
      };
      mutableUser.role = sessionUser.role;
      mutableUser.sessionVersion = sessionUser.sessionVersion;

      await recordSsoLogin(sessionUser, provider, {
        provisioned: result.provisioned,
        linked: result.linked,
        roleChanged: result.roleChanged,
      });

      return (await ssoTwoFactorRedirect(sessionUser)) ?? true;
    },
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.id = user.id;
        token.sessionVersion = user.sessionVersion;
      }

      // Tokenet returneres uendret. `exp` settes av NextAuth når
      // sesjonscookien skrives på nytt, og en fast frist her ville gjort
      // 30-døgns glidning om til en hard utløpsdato fra innloggingstidspunktet
      // – altså nøyaktig feilen vi retter (brukerne ble kastet ut på faste
      // tidspunkt uansett hvor aktive de var).
      //
      // Uten en absolutt frist er det `sessionVersion` som gir tilbakekalling:
      // den ligger i tokenet uendret og sammenlignes med databasen i
      // getCurrentUser(), så passord-, rolle- og 2FA-endringer dreper alle
      // eksisterende JWTs umiddelbart.
      return token;
    },
    async session({ session, token }) {
      // Et utløpt token gir ingen bruker-id, og getCurrentUser() avviser da
      // økten. Vi unngår å kaste feil i selve sesjonskallet.
      if (!token) return session;
      if (session.user) {
        session.user.role = token.role as string;
        session.user.id = token.id as string;
        session.user.sessionVersion = token.sessionVersion as number;
      }
      return session;
    },
  },
};
