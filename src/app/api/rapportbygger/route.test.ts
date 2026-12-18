import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import type { ReportDefinition } from "@/lib/report-builder";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  hasPermission: vi.fn(),
  moduleApiGuard: vi.fn(),
  assertSameOrigin: vi.fn(),
  listReportDefinitions: vi.fn(),
  createReportDefinition: vi.fn(),
  runReport: vi.fn(),
  exportReportCsv: vi.fn(),
  exportReportPdf: vi.fn(),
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
  listReportDefinitions: mocks.listReportDefinitions,
  createReportDefinition: mocks.createReportDefinition,
  runReport: mocks.runReport,
  exportReportCsv: mocks.exportReportCsv,
  exportReportPdf: mocks.exportReportPdf,
}));

import { POST as preview } from "./forhandsvisning/route";
import { GET as exportRoute } from "./eksport/route";
import { GET as listRoute, POST as createRoute } from "./route";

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
  description: null,
  sections: ["revenue"],
  filters: {
    from: "2026-11-01",
    to: "2026-11-30",
    departmentId: null,
    customerId: null,
    technicianId: null,
  },
  allowedRoles: [],
  createdById: "office-1",
  createdAt: new Date("2026-11-01T10:00:00.000Z"),
  updatedAt: new Date("2026-11-02T10:00:00.000Z"),
};

function postRequest(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(office);
  mocks.hasPermission.mockReturnValue(true);
  mocks.moduleApiGuard.mockResolvedValue(null);
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.listReportDefinitions.mockResolvedValue({ ok: true, data: [definition] });
  mocks.createReportDefinition.mockResolvedValue({ ok: true, data: definition });
  mocks.runReport.mockResolvedValue({
    ok: true,
    data: {
      name: null,
      description: null,
      sections: ["revenue"],
      filters: definition.filters,
      options: { departments: [], customers: [], technicians: [] },
      metrics: [],
      redactedFields: [],
    },
  });
  mocks.exportReportCsv.mockResolvedValue({
    ok: true,
    data: {
      csv: "\uFEFF\"Seksjon\"\r\n",
      fileName: "rapportbygger-rapport-2026-11-01-2026-11-30.csv",
      checksum: "abc",
      rowCount: 1,
      filters: definition.filters,
    },
  });
  mocks.exportReportPdf.mockResolvedValue({
    ok: true,
    data: {
      buffer: Buffer.from("%PDF-1.4 test"),
      fileName: "rapportbygger-rapport-2026-11-01-2026-11-30.pdf",
      checksum: "abc",
      rowCount: 1,
      filters: definition.filters,
    },
  });
});

describe("GET /api/rapportbygger", () => {
  it("gir 404 når bi-modulen er av", async () => {
    mocks.moduleApiGuard.mockResolvedValue(new NextResponse(null, { status: 404 }));
    const response = await listRoute();
    expect(response.status).toBe(404);
    expect(mocks.listReportDefinitions).not.toHaveBeenCalled();
  });

  it("nekter montør", async () => {
    mocks.getCurrentUser.mockResolvedValue({ ...office, role: "TECHNICIAN" });
    const response = await listRoute();
    expect(response.status).toBe(403);
    expect(mocks.listReportDefinitions).not.toHaveBeenCalled();
  });

  it("nekter kontor uten reports.view", async () => {
    mocks.hasPermission.mockReturnValue(false);
    const response = await listRoute();
    expect(response.status).toBe(403);
    expect(mocks.listReportDefinitions).not.toHaveBeenCalled();
  });

  it("returnerer serialiserte definisjoner", async () => {
    const response = await listRoute();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual([
      {
        ...definition,
        createdAt: "2026-11-01T10:00:00.000Z",
        updatedAt: "2026-11-02T10:00:00.000Z",
      },
    ]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("POST /api/rapportbygger", () => {
  it("avviser annet origin", async () => {
    mocks.assertSameOrigin.mockReturnValue(false);
    const response = await createRoute(
      postRequest("http://localhost/api/rapportbygger", { name: "R" }),
    );
    expect(response.status).toBe(403);
    expect(mocks.createReportDefinition).not.toHaveBeenCalled();
  });

  it("avviser ugyldig JSON", async () => {
    const request = new Request("http://localhost/api/rapportbygger", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: "{",
    });
    const response = await createRoute(request);
    expect(response.status).toBe(400);
    expect(mocks.createReportDefinition).not.toHaveBeenCalled();
  });

  it("oppretter definisjon og returnerer 201", async () => {
    const payload = { name: "Månedsrapport", sections: ["revenue"] };
    const response = await createRoute(
      postRequest("http://localhost/api/rapportbygger", payload),
    );
    expect(response.status).toBe(201);
    expect(mocks.createReportDefinition).toHaveBeenCalledWith(office, payload);
    const body = await response.json();
    expect(body.data.id).toBe("def-1");
  });

  it("oversetter tjenestefeil til HTTP-status", async () => {
    mocks.createReportDefinition.mockResolvedValue({ ok: false, reason: "invalid" });
    expect(
      (await createRoute(postRequest("http://localhost/api/rapportbygger", {}))).status,
    ).toBe(400);

    mocks.createReportDefinition.mockResolvedValue({ ok: false, reason: "conflict" });
    expect(
      (await createRoute(postRequest("http://localhost/api/rapportbygger", {}))).status,
    ).toBe(409);

    mocks.createReportDefinition.mockResolvedValue({ ok: false, reason: "forbidden" });
    expect(
      (await createRoute(postRequest("http://localhost/api/rapportbygger", {}))).status,
    ).toBe(403);
  });
});

describe("POST /api/rapportbygger/forhandsvisning", () => {
  it("returnerer forhåndsvisningen", async () => {
    const response = await preview(
      postRequest("http://localhost/api/rapportbygger/forhandsvisning", {
        sections: ["revenue"],
        filters: { from: "2026-11-01", to: "2026-11-30" },
      }),
    );
    expect(response.status).toBe(200);
    expect(mocks.runReport).toHaveBeenCalledWith(office, {
      sections: ["revenue"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
      name: null,
      description: null,
    });
  });

  it("gir 400 ved ugyldig konfigurasjon", async () => {
    mocks.runReport.mockResolvedValue({ ok: false, reason: "invalid" });
    const response = await preview(
      postRequest("http://localhost/api/rapportbygger/forhandsvisning", {
        sections: ["nope"],
      }),
    );
    expect(response.status).toBe(400);
  });
});

describe("GET /api/rapportbygger/eksport", () => {
  it("eksporterer CSV for ulagret konfigurasjon", async () => {
    const response = await exportRoute(
      new Request(
        "http://localhost/api/rapportbygger/eksport?format=csv&sections=revenue,orders&fra=2026-11-01&til=2026-11-30&avdeling=dep-a&navn=Maaned",
      ),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toContain("attachment;");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(mocks.exportReportCsv).toHaveBeenCalledWith(office, {
      definitionId: null,
      sections: ["revenue", "orders"],
      filters: {
        from: "2026-11-01",
        to: "2026-11-30",
        departmentId: "dep-a",
        customerId: "",
        technicianId: "",
      },
      name: "Maaned",
      locale: "nb",
    });
    await expect(response.text()).resolves.toContain("Seksjon");
  });

  it("eksporterer PDF for lagret definisjon", async () => {
    const response = await exportRoute(
      new Request(
        "http://localhost/api/rapportbygger/eksport?id=def-1&format=pdf&locale=en",
      ),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain(".pdf");
    expect(mocks.exportReportPdf).toHaveBeenCalledWith(
      office,
      expect.objectContaining({ definitionId: "def-1", locale: "en" }),
    );
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.toString()).toBe("%PDF-1.4 test");
  });

  it("avviser ukjent format", async () => {
    const response = await exportRoute(
      new Request("http://localhost/api/rapportbygger/eksport?format=xml"),
    );
    expect(response.status).toBe(400);
    expect(mocks.exportReportCsv).not.toHaveBeenCalled();
  });

  it("oversetter forbidden og too_large", async () => {
    mocks.exportReportCsv.mockResolvedValue({ ok: false, reason: "forbidden" });
    expect(
      (
        await exportRoute(
          new Request("http://localhost/api/rapportbygger/eksport?id=def-1&format=csv"),
        )
      ).status,
    ).toBe(403);

    mocks.exportReportCsv.mockResolvedValue({ ok: false, reason: "too_large" });
    expect(
      (
        await exportRoute(
          new Request("http://localhost/api/rapportbygger/eksport?id=def-1&format=csv"),
        )
      ).status,
    ).toBe(413);
  });
});
