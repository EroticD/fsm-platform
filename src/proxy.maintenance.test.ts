import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getToken: vi.fn(),
  readMaintenanceState: vi.fn(),
}));

vi.mock("next-auth/jwt", () => ({ getToken: mocks.getToken }));
vi.mock("@/lib/maintenance-state", () => ({
  readMaintenanceState: mocks.readMaintenanceState,
}));

import { proxy } from "./proxy";
import type { MaintenanceState } from "@/lib/maintenance-mode";

const DISABLED: MaintenanceState = {
  enabled: false,
  source: "none",
  envOverride: false,
  dbEnabled: false,
  message: null,
  plannedEndAt: null,
  updatedAt: null,
  updatedById: null,
};

const ENABLED: MaintenanceState = {
  enabled: true,
  source: "database",
  envOverride: false,
  dbEnabled: true,
  message: "Planlagt oppgradering",
  plannedEndAt: null,
  updatedAt: null,
  updatedById: "admin-1",
};

function request(path: string, headers: Record<string, string> = {}) {
  return new NextRequest(new URL(path, "http://localhost"), { headers });
}

function expectPassedThrough(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("x-middleware-next")).toBe("1");
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getToken.mockResolvedValue(null);
  mocks.readMaintenanceState.mockResolvedValue(DISABLED);
});

describe("proxy: vedlikeholdsmodus", () => {
  it("svarer 503 med HTML, Retry-After og no-store for vanlige sider", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    const response = await proxy(request("/oppdrag"));

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("300");
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toContain("default-src");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    const html = await response.text();
    expect(html).toContain("Planlagt oppgradering");
    expect(html).toContain("Vedlikeholdsmodus");
  });

  it("bruker engelsk side når NEXT_LOCALE er en", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    const response = await proxy(
      request("/oppdrag", { cookie: "NEXT_LOCALE=en" }),
    );
    expect(response.status).toBe(503);
    const html = await response.text();
    expect(html).toContain('lang="en"');
    expect(html).toContain("Maintenance mode");
  });

  it("svarer 503 JSON med Retry-After for API-kall", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    const response = await proxy(request("/api/oppdrag"));

    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("300");
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(response.headers.get("content-type")).toContain("application/json");
    await expect(response.json()).resolves.toEqual({
      error: "maintenance_mode",
      message: "Planlagt oppgradering",
      plannedEndAt: null,
      retryAfterSeconds: 300,
    });
  });

  it("slipper helse, readiness og metrics gjennom uten DB-oppslag", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    for (const path of [
      "/api/health",
      "/api/ready",
      "/api/metrics",
      "/metrics",
    ]) {
      const response = await proxy(request(path));
      expectPassedThrough(response);
      expect(response.status, path).toBe(200);
    }
    expect(mocks.readMaintenanceState).not.toHaveBeenCalled();
  });

  it("slipper statiske ressurser og innlogging gjennom", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    for (const path of [
      "/_next/static/chunks/app.js",
      "/_next/image",
      "/favicon.ico",
      "/manifest.webmanifest",
      "/uploads/bilde.png",
      "/api/auth/session",
      "/logg-inn",
    ]) {
      expectPassedThrough(await proxy(request(path)));
    }
    expect(mocks.readMaintenanceState).not.toHaveBeenCalled();
  });

  it("lar innlogget ADMIN nå innstillingene og vedlikeholds-API-et", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    mocks.getToken.mockResolvedValue({ role: "ADMIN" });

    expectPassedThrough(await proxy(request("/innstillinger?tab=vedlikehold")));
    expectPassedThrough(await proxy(request("/api/innstillinger/maintenance")));
  });

  it("blokkerer ADMIN på andre sider og ikke-admin på innstillingene", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);

    mocks.getToken.mockResolvedValue({ role: "ADMIN" });
    expect((await proxy(request("/oppdrag"))).status).toBe(503);

    for (const role of ["OFFICE", "TECHNICIAN", "CUSTOMER", null]) {
      mocks.getToken.mockResolvedValue(role ? { role } : null);
      expect((await proxy(request("/innstillinger?tab=vedlikehold"))).status, String(role)).toBe(503);
      expect((await proxy(request("/api/innstillinger/maintenance"))).status, String(role)).toBe(503);
    }
  });

  it("blokkerer kundeportalen under vedlikehold", async () => {
    mocks.readMaintenanceState.mockResolvedValue(ENABLED);
    mocks.getToken.mockResolvedValue({ role: "CUSTOMER" });
    expect((await proxy(request("/kundeportal"))).status).toBe(503);
  });

  it("slipper alt gjennom når modus er av", async () => {
    mocks.readMaintenanceState.mockResolvedValue(DISABLED);
    expectPassedThrough(await proxy(request("/oppdrag")));
    expectPassedThrough(await proxy(request("/api/oppdrag")));
    expect(mocks.readMaintenanceState).toHaveBeenCalled();
  });
});
