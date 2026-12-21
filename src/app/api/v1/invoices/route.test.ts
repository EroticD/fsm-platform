import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "@/server/actor";

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  moduleEnabled: vi.fn(),
  listInvoices: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({
  authenticateApiRequest: mocks.authenticate,
}));
vi.mock("@/server/modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("@/server/invoices", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/invoices")>();
  return { ...actual, listInvoices: mocks.listInvoices };
});

import { GET } from "./route";

function actor(overrides: Record<string, unknown> = {}): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: ["customers.manage", "customers.view"],
    permissionsCustomized: true,
    roleDefinition: { permissions: ["customers.manage", "customers.view"] },
    ...overrides,
  } as ServiceActor;
}

function authenticated(overrides: Record<string, unknown> = {}) {
  return { ok: true as const, actor: actor(overrides), apiKeyId: "key-1" };
}

function request(path = "/api/v1/invoices") {
  return new Request(`http://localhost${path}`);
}

const listRow = {
  id: "inv-1",
  invoiceNumber: "F-2026-0001",
  status: "SENT",
  issueDate: new Date("2026-03-01T00:00:00.000Z"),
  dueDate: new Date("2026-03-15T00:00:00.000Z"),
  total: { toFixed: (digits: number) => (1250).toFixed(digits) },
  paidTotal: { toFixed: (digits: number) => (0).toFixed(digits) },
  creditedTotal: { toFixed: (digits: number) => (0).toFixed(digits) },
  outstanding: { toFixed: (digits: number) => (1250).toFixed(digits) },
  currency: "NOK",
  customer: { id: "c1", name: "Nordlys AS" },
  workOrder: { id: "wo1", title: "Service" },
  lines: [{ description: "Arbeid" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authenticate.mockResolvedValue(authenticated());
  mocks.moduleEnabled.mockResolvedValue(true);
  mocks.listInvoices.mockResolvedValue({
    ok: true,
    data: { invoices: [], total: 0 },
  });
});

describe("GET /api/v1/invoices", () => {
  it("returnerer 401 uten gyldig nøkkel", async () => {
    mocks.authenticate.mockResolvedValue({
      ok: false,
      response: new Response("{}", { status: 401 }),
    });
    expect((await GET(request())).status).toBe(401);
    expect(mocks.listInvoices).not.toHaveBeenCalled();
  });

  it("gir 404 når faktureringsmodulen er av", async () => {
    mocks.moduleEnabled.mockResolvedValue(false);
    const response = await GET(request());
    expect(response.status).toBe(404);
    expect(mocks.listInvoices).not.toHaveBeenCalled();
  });

  it("nekter aktører uten tilgang til faktura", async () => {
    mocks.authenticate.mockResolvedValue(
      authenticated({
        role: "TECHNICIAN",
        permissions: [],
        roleDefinition: { permissions: [] },
      }),
    );
    const response = await GET(request());
    expect(response.status).toBe(403);
    expect(mocks.listInvoices).not.toHaveBeenCalled();
  });

  it("videresender filtre og returnerer paginert liste", async () => {
    mocks.listInvoices.mockResolvedValue({
      ok: true,
      data: { invoices: [listRow], total: 1 },
    });

    const response = await GET(
      request(
        "/api/v1/invoices?status=SENT&customerId=c1&q=nordlys&overdue=1&from=2026-01-01&to=2026-03-31&page=2&limit=10",
      ),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mocks.listInvoices).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      {
        page: 2,
        pageSize: 10,
        status: "SENT",
        overdue: true,
        customerId: "c1",
        query: "nordlys",
        from: "2026-01-01",
        to: "2026-03-31",
      },
    );
    expect(body.data[0]).toMatchObject({
      id: "inv-1",
      invoiceNumber: "F-2026-0001",
      status: "SENT",
      total: "1250.00",
      outstanding: "1250.00",
      issueDate: "2026-03-01",
      dueDate: "2026-03-15",
      description: "Arbeid",
    });
    expect(body.meta).toEqual({
      page: 2,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
  });

  it("avviser ugyldig status og dato", async () => {
    const badStatus = await GET(request("/api/v1/invoices?status=NOPE"));
    expect(badStatus.status).toBe(400);
    await expect(badStatus.json()).resolves.toMatchObject({
      error: { code: "validation_error", details: { field: "status" } },
    });

    const badDate = await GET(request("/api/v1/invoices?from=i-dag"));
    expect(badDate.status).toBe(400);
    await expect(badDate.json()).resolves.toMatchObject({
      error: { details: { field: "from" } },
    });
  });

  it("oversetter tjenestefeil til stabile HTTP-koder", async () => {
    mocks.listInvoices.mockResolvedValue({ ok: false, reason: "forbidden" });
    expect((await GET(request())).status).toBe(403);
  });
});
