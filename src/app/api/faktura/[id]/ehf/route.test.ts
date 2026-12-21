import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  moduleApiGuard: vi.fn(),
  prisma: {
    invoice: { findFirst: vi.fn() },
    branding: { findFirst: vi.fn() },
  },
  auditStandalone: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/module-guards", () => ({
  moduleApiGuard: mocks.moduleApiGuard,
}));
vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({
  auditStandalone: mocks.auditStandalone,
  auditRequestContext: vi.fn(async () => ({})),
}));

import { GET } from "./route";

function user(overrides: Record<string, unknown> = {}) {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    permissions: ["customers.manage"],
    permissionsCustomized: true,
    roleDefinition: { permissions: ["customers.manage"] },
    ...overrides,
  };
}

function invoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv-1",
    invoiceNumber: "F-2026-0001",
    status: "SENT",
    currency: "NOK",
    issueDate: new Date("2026-03-01T00:00:00.000Z"),
    dueDate: new Date("2026-03-15T00:00:00.000Z"),
    createdAt: new Date("2026-02-28T00:00:00.000Z"),
    kid: "1234567890123",
    notes: "Takk <for> oppdraget",
    customer: {
      name: "Kunde & Sønn AS",
      orgNumber: "987654321",
      address: "Vei 2",
      postalCode: "5003",
      city: "Bergen",
      email: "post@kunde.test",
      phone: null,
    },
    lines: [
      {
        description: "Arbeid <script>",
        quantity: "2",
        unit: "time",
        unitPrice: "1000",
        discountPercent: "0",
        discountAmount: "0",
        vatRate: "25",
        lineTotal: "2000",
        lineVat: "500",
        taxRate: { vatCode: "S" },
      },
    ],
    ...overrides,
  };
}

function request() {
  return new Request("http://localhost/api/faktura/inv-1/ehf");
}

function context(id = "inv-1") {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.moduleApiGuard.mockResolvedValue(null);
  mocks.getCurrentUser.mockResolvedValue(user());
  mocks.prisma.branding.findFirst.mockResolvedValue({
    companyName: "Nordlys Service AS",
    orgNumber: "912345678",
    address: "Storgata 1",
    postalCode: "0155",
    city: "Oslo",
    country: "NO",
    email: "faktura@nordlys.test",
    phone: null,
    bankAccount: "12345678901",
    iban: null,
    bic: "DNBANOKKXXX",
    vatRegistered: true,
  });
  mocks.prisma.invoice.findFirst.mockResolvedValue(invoiceRow());
});

describe("GET /api/faktura/{id}/ehf", () => {
  it("returnerer EHF XML som vedlegg med escaping og selger/kjøper", async () => {
    const response = await GET(request(), context());
    const xml = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/xml");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    expect(response.headers.get("content-disposition")).toContain(
      "faktura-F-2026-0001.xml",
    );
    expect(xml).toContain("<cbc:ID>F-2026-0001</cbc:ID>");
    expect(xml).toContain("Nordlys Service AS");
    expect(xml).toContain("Kunde &amp; Sønn AS");
    expect(xml).toContain("NO912345678MVA");
    expect(xml).toContain("<cbc:PaymentID>1234567890123</cbc:PaymentID>");
    expect(xml).toContain("Takk &lt;for&gt; oppdraget");
    expect(xml).toContain("Arbeid &lt;script&gt;");
    expect(xml).not.toContain("<script>");
    expect(mocks.auditStandalone).toHaveBeenCalled();
  });

  it("nekter brukere uten fakturarettighet", async () => {
    mocks.getCurrentUser.mockResolvedValue(
      user({
        role: "TECHNICIAN",
        permissions: ["workorders.view"],
        roleDefinition: { permissions: ["workorders.view"] },
      }),
    );
    const response = await GET(request(), context());
    expect(response.status).toBe(403);
    expect(mocks.prisma.invoice.findFirst).not.toHaveBeenCalled();
  });

  it("gir 404 når fakturaen er utenfor omfanget", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue(null);
    const response = await GET(request(), context());
    expect(response.status).toBe(404);
  });

  it("avviser kladd uten fakturanummer med 409", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue(
      invoiceRow({ invoiceNumber: null, status: "DRAFT" }),
    );
    const response = await GET(request(), context());
    expect(response.status).toBe(409);
  });

  it("gir 404 når modulen er av", async () => {
    mocks.moduleApiGuard.mockResolvedValue(new Response("{}", { status: 404 }));
    const response = await GET(request(), context());
    expect(response.status).toBe(404);
    expect(mocks.getCurrentUser).not.toHaveBeenCalled();
  });
});
