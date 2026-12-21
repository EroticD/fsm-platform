import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "@/server/actor";

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  moduleEnabled: vi.fn(),
  getInvoice: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({
  authenticateApiRequest: mocks.authenticate,
}));
vi.mock("@/server/modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("@/server/invoices", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/invoices")>();
  return { ...actual, getInvoice: mocks.getInvoice };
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

function request() {
  return new Request("http://localhost/api/v1/invoices/inv-1");
}

function dec(value: number) {
  return { toFixed: (digits: number) => value.toFixed(digits) };
}

const invoice = {
  id: "inv-1",
  invoiceNumber: "F-2026-0001",
  status: "SENT",
  currency: "NOK",
  exchangeRate: dec(1),
  subtotal: dec(1000),
  discountPercent: dec(0),
  discountAmount: dec(0),
  discountTotal: dec(0),
  vatTotal: dec(250),
  total: dec(1250),
  paidTotal: dec(0),
  creditedTotal: dec(0),
  outstanding: dec(1250),
  vatRate: dec(25),
  issueDate: new Date("2026-03-01T00:00:00.000Z"),
  dueDate: new Date("2026-03-15T00:00:00.000Z"),
  notes: null,
  kid: "1234567890123",
  customer: { id: "c1", name: "Nordlys AS" },
  contact: null,
  department: { id: "dep-a", name: "Oslo" },
  workOrder: null,
  report: null,
  quote: null,
  lines: [
    {
      id: "l1",
      sortOrder: 0,
      description: "Arbeid",
      quantity: dec(1),
      unit: "time",
      unitPrice: dec(1000),
      discountPercent: dec(0),
      discountAmount: dec(0),
      vatRate: dec(25),
      lineTotal: dec(1000),
      lineVat: dec(250),
    },
  ],
  payments: [
    {
      id: "p1",
      amount: dec(500),
      paidAt: new Date("2026-03-10T00:00:00.000Z"),
      method: "BANK_TRANSFER",
      reference: "Betaling",
      note: null,
      createdAt: new Date("2026-03-10T10:00:00.000Z"),
      reversedAt: null,
      reversalReason: null,
    },
  ],
  creditNotes: [],
  accountingSyncs: [],
  sentAt: new Date("2026-03-01T12:00:00.000Z"),
  paidAt: null,
  creditedAt: null,
  createdAt: new Date("2026-03-01T10:00:00.000Z"),
  updatedAt: new Date("2026-03-10T10:00:00.000Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authenticate.mockResolvedValue({
    ok: true,
    actor: actor(),
    apiKeyId: "key-1",
  });
  mocks.moduleEnabled.mockResolvedValue(true);
  mocks.getInvoice.mockResolvedValue({ ok: true, data: invoice });
});

describe("GET /api/v1/invoices/{id}", () => {
  it("returnerer faktura med linjer, betalinger og desimalstrenger", async () => {
    const response = await GET(request(), {
      params: Promise.resolve({ id: "inv-1" }),
    });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data).toMatchObject({
      id: "inv-1",
      invoiceNumber: "F-2026-0001",
      status: "SENT",
      subtotal: "1000.00",
      vatTotal: "250.00",
      total: "1250.00",
      outstanding: "1250.00",
      issueDate: "2026-03-01",
      dueDate: "2026-03-15",
      kid: "1234567890123",
    });
    expect(body.data.lines[0]).toMatchObject({
      description: "Arbeid",
      quantity: "1.00",
      unitPrice: "1000.00",
      lineTotal: "1000.00",
      lineVat: "250.00",
    });
    expect(body.data.payments[0]).toMatchObject({
      id: "p1",
      amount: "500.00",
      paidAt: "2026-03-10",
      method: "BANK_TRANSFER",
    });
  });

  it("gir 404 når fakturaen er utenfor omfanget", async () => {
    mocks.getInvoice.mockResolvedValue({ ok: false, reason: "not_found" });
    const response = await GET(request(), {
      params: Promise.resolve({ id: "inv-1" }),
    });
    expect(response.status).toBe(404);
  });

  it("gir 403 uten leserettighet", async () => {
    mocks.authenticate.mockResolvedValue({
      ok: true,
      actor: actor({
        role: "TECHNICIAN",
        permissions: [],
        roleDefinition: { permissions: [] },
      }),
      apiKeyId: "key-1",
    });
    const response = await GET(request(), {
      params: Promise.resolve({ id: "inv-1" }),
    });
    expect(response.status).toBe(403);
    expect(mocks.getInvoice).not.toHaveBeenCalled();
  });
});
