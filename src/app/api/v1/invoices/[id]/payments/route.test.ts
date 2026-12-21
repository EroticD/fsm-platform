import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "@/server/actor";

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  moduleEnabled: vi.fn(),
  registerPayment: vi.fn(),
}));

vi.mock("@/lib/api-auth", () => ({
  authenticateApiRequest: mocks.authenticate,
}));
vi.mock("@/server/modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("@/server/invoices", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/invoices")>();
  return { ...actual, registerPayment: mocks.registerPayment };
});

import { POST } from "./route";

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

function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/v1/invoices/inv-1/payments", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function context(id = "inv-1") {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authenticate.mockResolvedValue({
    ok: true,
    actor: actor(),
    apiKeyId: "key-1",
  });
  mocks.moduleEnabled.mockResolvedValue(true);
  mocks.registerPayment.mockResolvedValue({
    ok: true,
    data: { paymentId: "p-new", duplicate: false, status: "PARTIALLY_PAID" },
  });
});

describe("POST /api/v1/invoices/{id}/payments", () => {
  it("registrerer betaling med idempotencyKey fra body og svarer 201", async () => {
    const response = await POST(
      post({
        amount: "500",
        paidAt: "2026-03-10",
        method: "BANK_TRANSFER",
        reference: "OCR",
        idempotencyKey: "pay-1",
      }),
      context(),
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(response.headers.get("location")).toBe("/api/v1/invoices/inv-1");
    expect(mocks.registerPayment).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "inv-1",
      {
        amount: "500",
        paidAt: "2026-03-10",
        method: "BANK_TRANSFER",
        reference: "OCR",
        note: undefined,
        idempotencyKey: "pay-1",
      },
    );
    expect(body.data).toEqual({
      paymentId: "p-new",
      invoiceId: "inv-1",
      duplicate: false,
      status: "PARTIALLY_PAID",
    });
  });

  it("godtar Idempotency-Key-header og returnerer 200 ved replay", async () => {
    mocks.registerPayment.mockResolvedValue({
      ok: true,
      data: { paymentId: "p-1", duplicate: true, status: "PAID" },
    });
    const response = await POST(
      post({ amount: "500" }, { "idempotency-key": "pay-1" }),
      context(),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("idempotent-replay")).toBe("true");
    expect(mocks.registerPayment).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "inv-1",
      expect.objectContaining({ idempotencyKey: "pay-1" }),
    );
    expect(body.data).toMatchObject({ duplicate: true, status: "PAID" });
  });

  it("krever idempotency-nøkkel", async () => {
    const response = await POST(post({ amount: "500" }), context());
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "validation_error", details: { field: "idempotencyKey" } },
    });
    expect(mocks.registerPayment).not.toHaveBeenCalled();
  });

  it("avviser klientberegnede felt som ukjent felt", async () => {
    const response = await POST(
      post({ amount: "500", idempotencyKey: "pay-1", total: "1.00" }),
      context(),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: { details: { field: "total" } },
    });
    expect(mocks.registerPayment).not.toHaveBeenCalled();
  });

  it("avviser motstridende nøkler i body og header", async () => {
    const response = await POST(
      post(
        { amount: "500", idempotencyKey: "a" },
        { "idempotency-key": "b" },
      ),
      context(),
    );
    expect(response.status).toBe(400);
    expect(mocks.registerPayment).not.toHaveBeenCalled();
  });

  it("nekter aktører uten customers.manage", async () => {
    mocks.authenticate.mockResolvedValue({
      ok: true,
      actor: actor({
        permissions: ["customers.view"],
        roleDefinition: { permissions: ["customers.view"] },
      }),
      apiKeyId: "key-1",
    });
    const response = await POST(
      post({ amount: "500", idempotencyKey: "pay-1" }),
      context(),
    );
    expect(response.status).toBe(403);
    expect(mocks.registerPayment).not.toHaveBeenCalled();
  });

  it("oversetter konflikt med feilkode til 409", async () => {
    mocks.registerPayment.mockResolvedValue({
      ok: false,
      reason: "conflict",
      details: { code: "invoice.notPayable" },
    });
    const response = await POST(
      post({ amount: "500", idempotencyKey: "pay-1" }),
      context(),
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "conflict", details: { code: "invoice.notPayable" } },
    });
  });

  it("gir 404 når fakturaen ikke finnes i omfanget", async () => {
    mocks.registerPayment.mockResolvedValue({
      ok: false,
      reason: "not_found",
    });
    const response = await POST(
      post({ amount: "500", idempotencyKey: "pay-1" }),
      context(),
    );
    expect(response.status).toBe(404);
  });
});
