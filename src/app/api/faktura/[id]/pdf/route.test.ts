import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  moduleApiGuard: vi.fn(),
  getInvoicePdf: vi.fn(),
  auditStandalone: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/module-guards", () => ({ moduleApiGuard: mocks.moduleApiGuard }));
vi.mock("@/lib/audit", () => ({
  auditStandalone: mocks.auditStandalone,
  auditRequestContext: vi.fn(async () => ({})),
}));
vi.mock("@/server/invoices", () => ({ getInvoicePdf: mocks.getInvoicePdf }));

import { GET } from "./route";

function context(id = "inv-1") {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.moduleApiGuard.mockResolvedValue(null);
  mocks.getCurrentUser.mockResolvedValue({
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
  });
});

describe("GET /api/faktura/[id]/pdf", () => {
  it("leverer PDF med application/pdf og vedleggsheader", async () => {
    mocks.getInvoicePdf.mockResolvedValue({
      ok: true,
      data: { buffer: Buffer.from("%PDF-1.4 test"), fileName: "faktura-F-1.pdf" },
    });
    const response = await GET(new Request("http://localhost/api/faktura/inv-1/pdf"), context());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain("faktura-F-1.pdf");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.subarray(0, 4).toString()).toBe("%PDF");
    expect(mocks.auditStandalone).toHaveBeenCalledWith(
      expect.objectContaining({ retentionClass: "ACCOUNTING_5Y" }),
    );
  });

  it("svarer 409 for kladd og 404 for ukjent faktura", async () => {
    mocks.getInvoicePdf.mockResolvedValueOnce({ ok: false, reason: "conflict" });
    const draft = await GET(new Request("http://localhost/api/faktura/inv-1/pdf"), context());
    expect(draft.status).toBe(409);

    mocks.getInvoicePdf.mockResolvedValueOnce({ ok: false, reason: "not_found" });
    const missing = await GET(new Request("http://localhost/api/faktura/x/pdf"), context("x"));
    expect(missing.status).toBe(404);
  });

  it("avviser uinnlogget bruker", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const response = await GET(new Request("http://localhost/api/faktura/inv-1/pdf"), context());
    expect(response.status).toBe(403);
    expect(mocks.getInvoicePdf).not.toHaveBeenCalled();
  });
});
