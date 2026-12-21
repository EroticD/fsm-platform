import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  moduleApiGuard: vi.fn(),
  prisma: {
    creditNote: { findFirst: vi.fn() },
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

function creditNoteRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cn-1",
    creditNoteNumber: "K-2026-0001",
    amount: "1000.00",
    vatAmount: "250.00",
    total: "1250.00",
    reason: "Feil <fakturert> mengde",
    issuedAt: new Date("2026-03-20T00:00:00.000Z"),
    currency: "NOK",
    lines: [],
    invoice: {
      id: "inv-1",
      invoiceNumber: "F-2026-0001",
      issueDate: new Date("2026-03-01T00:00:00.000Z"),
      vatRate: "25",
      customer: {
        name: "Kunde & Sønn AS",
        orgNumber: "987654321",
        address: "Vei 2",
        postalCode: "5003",
        city: "Bergen",
        email: "post@kunde.test",
        phone: null,
      },
    },
    ...overrides,
  };
}

function request() {
  return new Request("http://localhost/api/faktura/credit-notes/cn-1/ehf");
}

function context(id = "cn-1") {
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
    email: null,
    phone: null,
    bankAccount: "12345678901",
    iban: null,
    bic: null,
    vatRegistered: true,
  });
  mocks.prisma.creditNote.findFirst.mockResolvedValue(creditNoteRow());
});

describe("GET /api/faktura/credit-notes/{id}/ehf", () => {
  it("returnerer kreditnota-XML med referanse til originalfaktura", async () => {
    const response = await GET(request(), context());
    const xml = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/xml");
    expect(response.headers.get("content-disposition")).toContain(
      "kreditnota-K-2026-0001.xml",
    );
    expect(xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(xml).toContain("<cbc:ID>K-2026-0001</cbc:ID>");
    expect(xml).toContain("<cbc:ID>F-2026-0001</cbc:ID>");
    expect(xml).toContain("Feil &lt;fakturert&gt; mengde");
    expect(xml).toContain("<cbc:PayableAmount currencyID=\"NOK\">1250.00</cbc:PayableAmount>");
    expect(mocks.auditStandalone).toHaveBeenCalled();
  });

  it("nekter brukere uten fakturarettighet", async () => {
    mocks.getCurrentUser.mockResolvedValue(
      user({
        role: "TECHNICIAN",
        permissions: [],
        roleDefinition: { permissions: [] },
      }),
    );
    const response = await GET(request(), context());
    expect(response.status).toBe(403);
  });

  it("gir 404 når kreditnotaen er utenfor omfanget", async () => {
    mocks.prisma.creditNote.findFirst.mockResolvedValue(null);
    const response = await GET(request(), context());
    expect(response.status).toBe(404);
  });
});
