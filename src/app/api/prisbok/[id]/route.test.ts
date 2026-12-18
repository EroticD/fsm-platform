import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  assertSameOrigin: vi.fn(() => true),
  getPriceBook: vi.fn(),
  updatePriceBook: vi.fn(),
  deletePriceBook: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/origin", () => ({ assertSameOrigin: mocks.assertSameOrigin }));
vi.mock("@/server/price-books", () => ({
  getPriceBook: mocks.getPriceBook,
  updatePriceBook: mocks.updatePriceBook,
  deletePriceBook: mocks.deletePriceBook,
}));

import { DELETE, GET, PATCH } from "./route";

function user() {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "ADMIN",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
  };
}

function request(method: string, body?: unknown): Request {
  return new Request("http://localhost/api/prisbok/pb1", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const context = { params: Promise.resolve({ id: "pb1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(user());
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.getPriceBook.mockResolvedValue({
    ok: true,
    data: { priceBook: { id: "pb1" }, items: [], summaries: [] },
  });
  mocks.updatePriceBook.mockResolvedValue({ ok: true, data: { id: "pb1" } });
  mocks.deletePriceBook.mockResolvedValue({ ok: true, data: { id: "pb1" } });
});

describe("/api/prisbok/[id]", () => {
  it("henter detaljer og sender id videre", async () => {
    const response = await GET(request("GET"), context);
    expect(response.status).toBe(200);
    expect(mocks.getPriceBook).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "pb1",
    );
  });

  it("oppdaterer prisboken med kroppsdata", async () => {
    const response = await PATCH(request("PATCH", { name: "Ny" }), context);
    expect(response.status).toBe(200);
    expect(mocks.updatePriceBook).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "pb1",
      { name: "Ny" },
    );
  });

  it("avviser sletting fra feil origin og mapper tjenestefeil", async () => {
    mocks.assertSameOrigin.mockReturnValue(false);
    const forbiddenOrigin = await DELETE(request("DELETE"), context);
    expect(forbiddenOrigin.status).toBe(403);
    expect(mocks.deletePriceBook).not.toHaveBeenCalled();

    mocks.assertSameOrigin.mockReturnValue(true);
    mocks.deletePriceBook.mockResolvedValue({
      ok: false,
      reason: "forbidden",
    });
    const forbidden = await DELETE(request("DELETE"), context);
    expect(forbidden.status).toBe(403);
  });

  it("returnerer 409 med detaljer ved konflikt", async () => {
    mocks.updatePriceBook.mockResolvedValue({
      ok: false,
      reason: "conflict",
      details: { code: "pricebook.inactive" },
    });
    const response = await PATCH(request("PATCH", {}), context);
    expect(response.status).toBe(409);
  });
});
