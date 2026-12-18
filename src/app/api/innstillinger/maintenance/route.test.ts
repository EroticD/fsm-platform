import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  assertSameOrigin: vi.fn(),
  getView: vi.fn(),
  setMode: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/origin", () => ({ assertSameOrigin: mocks.assertSameOrigin }));
vi.mock("@/server/maintenance-mode", () => ({
  getMaintenanceModeView: mocks.getView,
  setMaintenanceMode: mocks.setMode,
}));

import { GET, POST, PUT } from "./route";

const admin = { id: "admin-1", role: "ADMIN", isActive: true };
const office = { id: "office-1", role: "OFFICE", isActive: true };

const view = {
  enabled: true,
  dbEnabled: true,
  envOverride: false,
  envVariable: "MAINTENANCE_MODE",
  message: "Viktig",
  plannedEndAt: null,
  updatedAt: "2026-01-01T00:00:00.000Z",
  updatedById: "admin-1",
  retryAfterSeconds: 300,
};

function putRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/innstillinger/maintenance", {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.getCurrentUser.mockResolvedValue(admin);
  mocks.getView.mockResolvedValue({ ok: true, data: view });
  mocks.setMode.mockResolvedValue({ ok: true, data: view });
});

describe("GET /api/innstillinger/maintenance", () => {
  it("gir 401 uten aktiv økt", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthenticated" });
    expect(mocks.getView).not.toHaveBeenCalled();
  });

  it("gir 403 til innlogget ikke-administrator", async () => {
    mocks.getCurrentUser.mockResolvedValue(office);
    const response = await GET();
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "forbidden" });
    expect(mocks.getView).not.toHaveBeenCalled();
  });

  it("returnerer status for administrator", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ ok: true, ...view });
    expect(mocks.getView).toHaveBeenCalledWith(admin);
  });
});

describe("PUT /api/innstillinger/maintenance", () => {
  it("avviser feil origin før autorisasjon", async () => {
    mocks.assertSameOrigin.mockReturnValue(false);
    const response = await PUT(putRequest({ enabled: true }));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "invalid-origin" });
    expect(mocks.setMode).not.toHaveBeenCalled();
  });

  it("gir 401 og 403 for manglende økt og ikke-admin", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    expect((await PUT(putRequest({ enabled: true }))).status).toBe(401);

    mocks.getCurrentUser.mockResolvedValue(office);
    const forbidden = await PUT(putRequest({ enabled: true }));
    expect(forbidden.status).toBe(403);
    expect(mocks.setMode).not.toHaveBeenCalled();
  });

  it("gir 400 ved ugyldig JSON", async () => {
    const response = await PUT(putRequest("{ikke json"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid-json" });
    expect(mocks.setMode).not.toHaveBeenCalled();
  });

  it("oppdaterer for administrator og støtter POST-alias", async () => {
    const body = {
      enabled: true,
      message: "Viktig",
      plannedEndAt: "2030-01-01T12:00:00.000Z",
    };
    const response = await PUT(putRequest(body));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, ...view });
    expect(mocks.setMode).toHaveBeenCalledWith(admin, body);

    const postResponse = await POST(putRequest(body));
    expect(postResponse.status).toBe(200);
    expect(mocks.setMode).toHaveBeenCalledTimes(2);
  });

  it("videresender valideringsfeil som 400 med detaljer", async () => {
    mocks.setMode.mockResolvedValue({
      ok: false,
      reason: "invalid",
      details: { code: "maintenance.messageTooLong", max: 500 },
    });
    const response = await PUT(putRequest({ enabled: true, message: "x" }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid",
      details: { code: "maintenance.messageTooLong", max: 500 },
    });
  });

  it("gir 403 når tjenestelaget avviser", async () => {
    mocks.setMode.mockResolvedValue({ ok: false, reason: "forbidden" });
    const response = await PUT(putRequest({ enabled: true }));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "forbidden" });
  });

  it("gir 500 når tjenestelaget kaster", async () => {
    mocks.setMode.mockRejectedValue(new Error("db nede"));
    const response = await PUT(putRequest({ enabled: true }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "server-error" });
  });
});
