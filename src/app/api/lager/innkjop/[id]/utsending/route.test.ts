import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "@/server/actor";

const mocks = vi.hoisted(() => ({
  guard: vi.fn(async (): Promise<unknown> => null),
  getCurrentUser: vi.fn(),
  payload: vi.fn(),
  auditStandalone: vi.fn(async () => undefined),
  auditRequestContext: vi.fn(async () => ({})),
}));

vi.mock("@/lib/module-guards", () => ({ moduleApiGuard: mocks.guard }));
vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/server/purchase-dispatch", () => ({
  getPurchaseOrderDispatchPayload: mocks.payload,
}));
vi.mock("@/lib/audit", () => ({
  auditStandalone: mocks.auditStandalone,
  auditRequestContext: mocks.auditRequestContext,
}));

import { GET } from "./route";

function user(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    permissionsCustomized: true,
    permissions: ["equipment.view", "equipment.manage"],
    roleDefinition: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.guard.mockResolvedValue(null);
  mocks.getCurrentUser.mockResolvedValue(user());
  mocks.payload.mockResolvedValue({
    ok: true,
    data: {
      orderId: "po-1",
      orderNumber: "PO-1",
      format: "csv",
      method: "CSV",
      content: "csv-content",
      contentType: "text/csv; charset=utf-8",
      filename: "PO-1.csv",
    },
  });
});

describe("GET /api/lager/innkjop/[id]/utsending", () => {
  it("gir 404 når modulen er av", async () => {
    const { NextResponse } = await import("next/server");
    mocks.guard.mockResolvedValue(
      NextResponse.json({ error: { code: "not_found" } }, { status: 404 }),
    );
    const response = await GET(
      new Request("http://localhost/api/lager/innkjop/po-1/utsending"),
      { params: Promise.resolve({ id: "po-1" }) },
    );
    expect(response.status).toBe(404);
    expect(mocks.payload).not.toHaveBeenCalled();
  });

  it("avviser uinnloggede og videresender format", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const denied = await GET(
      new Request("http://localhost/api/lager/innkjop/po-1/utsending"),
      { params: Promise.resolve({ id: "po-1" }) },
    );
    expect(denied.status).toBe(403);

    mocks.getCurrentUser.mockResolvedValue(user());
    const response = await GET(
      new Request(
        "http://localhost/api/lager/innkjop/po-1/utsending?format=csv",
      ),
      { params: Promise.resolve({ id: "po-1" }) },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("csv-content");
    expect(response.headers.get("content-disposition")).toContain("PO-1.csv");
    expect(mocks.payload).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "po-1",
      { format: "csv", method: undefined },
    );
    expect(mocks.auditStandalone).toHaveBeenCalledWith(
      expect.objectContaining({
        actionCode: "purchasing.order.dispatch_downloaded",
      }),
    );
  });

  it("oversetter tjenestefeil til HTTP-koder", async () => {
    mocks.payload.mockResolvedValue({ ok: false, reason: "forbidden" });
    const forbidden = await GET(
      new Request("http://localhost/api/lager/innkjop/po-1/utsending"),
      { params: Promise.resolve({ id: "po-1" }) },
    );
    expect(forbidden.status).toBe(403);

    mocks.payload.mockResolvedValue({ ok: false, reason: "not_found" });
    const missing = await GET(
      new Request("http://localhost/api/lager/innkjop/po-1/utsending"),
      { params: Promise.resolve({ id: "po-1" }) },
    );
    expect(missing.status).toBe(404);

    mocks.payload.mockResolvedValue({ ok: false, reason: "invalid" });
    const invalid = await GET(
      new Request("http://localhost/api/lager/innkjop/po-1/utsending?format=xml"),
      { params: Promise.resolve({ id: "po-1" }) },
    );
    expect(invalid.status).toBe(400);
  });
});
