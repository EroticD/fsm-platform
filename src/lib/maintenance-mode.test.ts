import { describe, expect, it } from "vitest";
import {
  MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
  MAINTENANCE_ENV_VAR,
  MAINTENANCE_MAX_RETRY_AFTER_SECONDS,
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  buildMaintenanceView,
  chooseMaintenanceLocale,
  formatPlannedEnd,
  formatRetryAfterMessage,
  isApiPath,
  isMaintenanceAdminPath,
  isMaintenanceEnvEnabled,
  isMaintenanceExempt,
  isMaintenanceExemptPath,
  maintenanceHtml,
  maintenancePayload,
  normalizeMaintenanceMessage,
  parsePlannedEndAt,
  resolveMaintenanceState,
  retryAfterSeconds,
  type MaintenancePageMessages,
} from "./maintenance-mode";

const pageMessages: MaintenancePageMessages = {
  title: "Vedlikeholdsmodus",
  heading: "Systemet er midlertidig utilgjengelig",
  defaultMessage: "Vi utfører planlagt vedlikehold.",
  plannedEndLabel: "Planlagt ferdig",
  retryAfter: "Prøv igjen om {minutes} minutter.",
  noPlannedEnd: "Tidspunktet er ikke satt.",
  footer: "Ingen data er tapt.",
};

describe("miljøoverstyring", () => {
  it("tolker bare eksplisitte sannhetsverdier som på", () => {
    for (const value of ["true", "TRUE", "1", "yes", "on", " enabled "]) {
      expect(isMaintenanceEnvEnabled({ [MAINTENANCE_ENV_VAR]: value }), value).toBe(true);
    }
    for (const value of ["", "false", "0", "off", "no", "tull"]) {
      expect(isMaintenanceEnvEnabled({ [MAINTENANCE_ENV_VAR]: value }), value).toBe(false);
    }
    expect(isMaintenanceEnvEnabled({})).toBe(false);
  });

  it("overstyrer DB uansett hva innstillingen sier", () => {
    const state = resolveMaintenanceState(true, {
      enabled: false,
      message: "Gammel melding",
      plannedEndAt: null,
    });
    expect(state).toMatchObject({
      enabled: true,
      source: "env",
      envOverride: true,
      dbEnabled: false,
      message: null,
    });
  });
});

describe("DB-styrt tilstand", () => {
  it("er på når raden er aktivert og normaliserer feltene", () => {
    const state = resolveMaintenanceState(false, {
      enabled: true,
      message: "  Viktig melding  ",
      plannedEndAt: "2030-01-02T03:04:05.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      updatedById: "admin-1",
    });
    expect(state).toMatchObject({
      enabled: true,
      source: "database",
      envOverride: false,
      dbEnabled: true,
      message: "Viktig melding",
      plannedEndAt: "2030-01-02T03:04:05.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      updatedById: "admin-1",
    });
  });

  it("er av uten rad eller med deaktivert rad", () => {
    expect(resolveMaintenanceState(false, null)).toMatchObject({
      enabled: false,
      source: "none",
    });
    expect(
      resolveMaintenanceState(false, { enabled: false, message: "x" }),
    ).toMatchObject({ enabled: false, source: "none", message: "x" });
  });

  it("beholder DB-feltene i admin-visningen under env-overstyring", () => {
    const view = buildMaintenanceView(
      true,
      {
        enabled: false,
        message: "  Kladd  ",
        plannedEndAt: null,
        updatedAt: null,
        updatedById: "admin-1",
      },
      new Date("2026-01-01T00:00:00.000Z"),
    );
    expect(view).toMatchObject({
      enabled: true,
      dbEnabled: false,
      envOverride: true,
      envVariable: MAINTENANCE_ENV_VAR,
      message: "Kladd",
      updatedById: "admin-1",
      retryAfterSeconds: MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
    });
  });

  it("normaliserer meldinger og tømmer blanke", () => {
    expect(normalizeMaintenanceMessage("  hei\r\npa  ")).toBe("hei\npa");
    expect(normalizeMaintenanceMessage("   ")).toBeNull();
    expect(normalizeMaintenanceMessage(null)).toBeNull();
    expect(MAINTENANCE_MESSAGE_MAX_LENGTH).toBeGreaterThan(0);
  });
});

describe("Retry-After og planlagt sluttid", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");

  it("bruker standard uten gyldig fremtidig sluttid", () => {
    expect(retryAfterSeconds({ plannedEndAt: null }, now)).toBe(
      MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
    );
    expect(
      retryAfterSeconds({ plannedEndAt: "2025-12-31T12:00:00.000Z" }, now),
    ).toBe(MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS);
    expect(retryAfterSeconds({ plannedEndAt: "tull" }, now)).toBe(
      MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
    );
  });

  it("regner ut tiden frem til planlagt sluttid med grenser", () => {
    expect(
      retryAfterSeconds({ plannedEndAt: "2026-01-01T12:10:00.000Z" }, now),
    ).toBe(600);
    expect(
      retryAfterSeconds({ plannedEndAt: "2026-01-01T12:00:30.000Z" }, now),
    ).toBe(60);
    expect(
      retryAfterSeconds({ plannedEndAt: "2027-01-01T12:00:00.000Z" }, now),
    ).toBe(MAINTENANCE_MAX_RETRY_AFTER_SECONDS);
  });

  it("tolker planlagt sluttid trygt", () => {
    expect(parsePlannedEndAt(undefined)).toEqual({ ok: true, value: null });
    expect(parsePlannedEndAt(null)).toEqual({ ok: true, value: null });
    expect(parsePlannedEndAt("")).toEqual({ ok: true, value: null });
    const parsed = parsePlannedEndAt("2030-01-02T03:04:05.000Z");
    expect(parsed.ok && parsed.value?.toISOString()).toBe(
      "2030-01-02T03:04:05.000Z",
    );
    expect(parsePlannedEndAt("ikke-en-dato")).toEqual({ ok: false });
    expect(parsePlannedEndAt(123)).toEqual({ ok: false });
    expect(parsePlannedEndAt(new Date("ugyldig"))).toEqual({ ok: false });
  });
});

describe("unntak fra vedlikeholdsmodus", () => {
  it("unntar helse, readiness og metrics", () => {
    for (const path of [
      "/api/health",
      "/api/health/",
      "/api/ready",
      "/api/metrics",
      "/metrics",
      "/api/metrics?format=prometheus",
    ]) {
      expect(isMaintenanceExemptPath(path), path).toBe(true);
    }
  });

  it("unntar statiske ressurser og innloggingsflyten", () => {
    for (const path of [
      "/_next/static/chunks/app.js",
      "/_next/image",
      "/favicon.ico",
      "/favicon-32x32.png",
      "/manifest.webmanifest",
      "/sw.js",
      "/uploads/bilde.png",
      "/api/auth/session",
      "/logg-inn",
      "/logg-inn/2fa",
    ]) {
      expect(isMaintenanceExemptPath(path), path).toBe(true);
    }
    expect(isMaintenanceExemptPath("/oppdrag")).toBe(false);
    expect(isMaintenanceExemptPath("/api/oppdrag")).toBe(false);
  });

  it("slipper bare ADMIN inn på innstillingssiden og vedlikeholds-API-et", () => {
    for (const path of [
      "/innstillinger",
      "/innstillinger?tab=vedlikehold",
      "/api/innstillinger/maintenance",
    ]) {
      expect(isMaintenanceAdminPath(path), path).toBe(true);
      expect(isMaintenanceExempt(path, "ADMIN"), path).toBe(true);
      expect(isMaintenanceExempt(path, "OFFICE"), path).toBe(false);
      expect(isMaintenanceExempt(path, null), path).toBe(false);
    }
    expect(isMaintenanceExempt("/oppdrag", "ADMIN")).toBe(false);
    expect(isMaintenanceExempt("/api/oppdrag", "ADMIN")).toBe(false);
    expect(isMaintenanceExempt("/api/health", null)).toBe(true);
  });

  it("skiller API-stier fra sider", () => {
    expect(isApiPath("/api")).toBe(true);
    expect(isApiPath("/api/oppdrag")).toBe(true);
    expect(isApiPath("/oppdrag")).toBe(false);
  });
});

describe("503-innhold", () => {
  const now = new Date("2026-01-01T12:00:00.000Z");

  it("lager JSON-kropp med melding og Retry-After", () => {
    const payload = maintenancePayload(
      {
        message: "Vi er tilbake snart",
        plannedEndAt: "2026-01-01T12:30:00.000Z",
      },
      "nb",
      pageMessages,
      now,
    );
    expect(payload).toEqual({
      error: "maintenance_mode",
      message: "Vi er tilbake snart",
      plannedEndAt: "2026-01-01T12:30:00.000Z",
      retryAfterSeconds: 1800,
    });
    expect(
      maintenancePayload({ message: null, plannedEndAt: null }, "en", {
        ...pageMessages,
        defaultMessage: "Back soon",
      }, now),
    ).toEqual({
      error: "maintenance_mode",
      message: "Back soon",
      plannedEndAt: null,
      retryAfterSeconds: MAINTENANCE_DEFAULT_RETRY_AFTER_SECONDS,
    });
  });

  it("lager selvstendig HTML med escaping og planlagt sluttid", () => {
    const html = maintenanceHtml(
      {
        message: 'Vedlikehold <script>alert("x")</script>',
        plannedEndAt: "2026-01-01T12:30:00.000Z",
      },
      "nb",
      pageMessages,
      now,
    );
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain('lang="nb"');
    expect(html).toContain("Vedlikehold &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Planlagt ferdig");
    expect(html).toContain("Prøv igjen om 30 minutter.");
    expect(html).toContain("Ingen data er tapt.");
  });

  it("viser standardmelding og manglende sluttid", () => {
    const html = maintenanceHtml(
      { message: null, plannedEndAt: null },
      "en",
      {
        ...pageMessages,
        title: "Maintenance mode",
        heading: "Temporarily unavailable",
        defaultMessage: "Back soon",
        noPlannedEnd: "No end time yet",
        retryAfter: "Try again in {minutes} minutes.",
        footer: "Nothing lost",
      },
      now,
    );
    expect(html).toContain('lang="en"');
    expect(html).toContain("Back soon");
    expect(html).toContain("No end time yet");
    expect(html).toContain("Try again in 5 minutes.");
  });

  it("formaterer hjelpetekster og faller tilbake ved ugyldig dato", () => {
    expect(formatRetryAfterMessage("om {minutes} min", 1)).toBe("om 1 min");
    expect(formatRetryAfterMessage("om {minutes} min", 61)).toBe("om 2 min");
    expect(formatPlannedEnd("ikke-dato", "nb")).toBe("ikke-dato");
    expect(formatPlannedEnd("2030-01-02T03:04:05.000Z", "nb")).toContain("2030");
    expect(chooseMaintenanceLocale("en")).toBe("en");
    expect(chooseMaintenanceLocale("nb")).toBe("nb");
    expect(chooseMaintenanceLocale("pl")).toBe("nb");
    expect(chooseMaintenanceLocale(undefined)).toBe("nb");
  });
});
