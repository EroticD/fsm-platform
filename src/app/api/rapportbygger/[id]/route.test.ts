import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportDefinition } from "@/lib/report-builder";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasPermission: vi.fn(),
  moduleApiGuard: vi.fn(),
  assertSameOrigin: vi.fn(),
  getReportDefinition: vi.fn(),
  updateReportDefinition: vi.fn(),
  deleteReportDefinition: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
  isOffice: (role?: string | null) => role === "ADMIN" || role === "OFFICE",
}));
vi.mock("@/lib/permissions", () => ({ hasPermission: mocks.hasPermission }));
vi.mock("@/lib/module-guards", () => ({
  moduleApiGuard: mocks.moduleApiGuard,
}));
vi.mock("@/lib/origin", () => ({ assertSameOrigin: mocks.assertSameOrigin }));
vi.mock("@/server/report-builder", () => ({
  getReportDefinition: mocks.getReportDefinition,
  updateReportDefinition: mocks.updateReportDefinition,
  deleteReportDefinition: mocks.deleteReportDefinition,
}));

import { DELETE, GET, PATCH } from "./route";

const office = {
  id: "office-1",
  name: "Kari",
  email: "kari@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-a",
};

const definition: ReportDefinition = {
  id: "def-1",
  name: "Månedsrapport",
  description: "Omsetning",
  sections: ["revenue"],
  filters: {
    from: "2026-11-01",
    to: "2026-11-30",
    departmentId: null,
    customerId: null,
    technicianId: null,
  },
  allowedRoles: ["OFFICE"],
  createdById: "office-1",
  createdAt: new Date("2026-11-01T10:00:00.000Z"),
  updatedAt: new Date("2026-11-02T10:00:00.000Z"),
};

function context(id = "def-1") {
  return { params: Promise.resolve({ id }) };
}

function request(method: string, body?: unknown) {
  return new Request("http://localhost/api/rapportbygger/def-1", {
    method,
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(office);
  mocks.hasPermission.mockReturnValue(true);
  mocks.moduleApiGuard.mockResolvedValue(null);
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.getReportDefinition.mockResolvedValue({ ok: true, data: definition });
  mocks.updateReportDefinition.mockResolvedValue({ ok: true, data: definition });
  mocks.deleteReportDefinition.mockResolvedValue({
    ok: true,
    data: { id: "def-1" },
  });
});

describe("/api/rapportbygger/[id]", () => {
  it("henter én definisjon", async () => {
    const response = await GET(request("GET"), context());
    expect(response.status).toBe(200);
    expect(mocks.getReportDefinition).toHaveBeenCalledWith(office, "def-1");
    const body = await response.json();
    expect(body.data.id).toBe("def-1");
    expect(body.data.createdAt).toBe("2026-11-01T10:00:00.000Z");
  });

  it("gir 404 når definisjonen mangler", async () => {
    mocks.getReportDefinition.mockResolvedValue({ ok: false, reason: "not_found" });
    const response = await GET(request("GET"), context());
    expect(response.status).toBe(404);
  });

  it("oppdaterer definisjonen", async () => {
    const payload = { name: "Ny", sections: ["revenue", "hours"] };
    const response = await PATCH(request("PATCH", payload), context());
    expect(response.status).toBe(200);
    expect(mocks.updateReportDefinition).toHaveBeenCalledWith(
      office,
      "def-1",
      payload,
    );
  });

  it("avviser oppdatering fra annet origin og uten tilgang", async () => {
    mocks.assertSameOrigin.mockReturnValue(false);
    expect(
      (await PATCH(request("PATCH", { name: "Ny" }), context())).status,
    ).toBe(403);

    mocks.assertSameOrigin.mockReturnValue(true);
    mocks.updateReportDefinition.mockResolvedValue({ ok: false, reason: "forbidden" });
    expect(
      (await PATCH(request("PATCH", { name: "Ny" }), context())).status,
    ).toBe(403);
  });

  it("sletter definisjonen", async () => {
    const response = await DELETE(request("DELETE"), context());
    expect(response.status).toBe(200);
    expect(mocks.deleteReportDefinition).toHaveBeenCalledWith(office, "def-1");
    await expect(response.json()).resolves.toEqual({
      data: { id: "def-1" },
    });
  });

  it("nekter sletting av annen brukers definisjon", async () => {
    mocks.deleteReportDefinition.mockResolvedValue({
      ok: false,
      reason: "forbidden",
    });
    expect((await DELETE(request("DELETE"), context())).status).toBe(403);
  });

  it("nekter tekniker helt", async () => {
    mocks.getCurrentUser.mockResolvedValue({ ...office, role: "TECHNICIAN" });
    expect((await GET(request("GET"), context())).status).toBe(403);
    expect(mocks.getReportDefinition).not.toHaveBeenCalled();
  });
});
