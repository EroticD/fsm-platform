import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  assertSameOrigin: vi.fn(() => true),
  listPriceBooks: vi.fn(),
  createPriceBook: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/origin", () => ({ assertSameOrigin: mocks.assertSameOrigin }));
vi.mock("@/server/price-books", () => ({
  listPriceBooks: mocks.listPriceBooks,
  createPriceBook: mocks.createPriceBook,
}));

import { GET, POST } from "./route";

function user() {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
  };
}

function request(method: string, body?: unknown): Request {
  return new Request("http://localhost/api/prisbok", {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined
      ? {}
      : {
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(user());
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.listPriceBooks.mockResolvedValue({
    ok: true,
    data: { priceBooks: [] },
  });
  mocks.createPriceBook.mockResolvedValue({ ok: true, data: { id: "pb1" } });
});

describe("GET og POST /api/prisbok", () => {
  it("returnerer 401 uten innlogget bruker", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    const response = await GET(request("GET"));
    expect(response.status).toBe(401);
    expect(mocks.listPriceBooks).not.toHaveBeenCalled();
  });

  it("returnerer 403 når tjenesten avviser tilgang", async () => {
    mocks.listPriceBooks.mockResolvedValue({ ok: false, reason: "forbidden" });
    const response = await GET(request("GET"));
    expect(response.status).toBe(403);
  });

  it("returnerer listen fra tjenesten", async () => {
    const response = await GET(request("GET"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      data: { priceBooks: [] },
    });
    expect(mocks.listPriceBooks).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      { query: null, activeOnly: false },
    );
  });

  it("avviser POST fra feil origin før noe opprettes", async () => {
    mocks.assertSameOrigin.mockReturnValue(false);
    const response = await POST(request("POST", { name: "Standard" }));
    expect(response.status).toBe(403);
    expect(mocks.createPriceBook).not.toHaveBeenCalled();
  });

  it("avviser ugyldig JSON med 400", async () => {
    const response = await POST(request("POST", "ikke json"));
    expect(response.status).toBe(400);
    expect(mocks.createPriceBook).not.toHaveBeenCalled();
  });

  it("mapper valideringsfeil til 422 og succes til 201", async () => {
    mocks.createPriceBook.mockResolvedValueOnce({
      ok: false,
      reason: "invalid",
    });
    const invalid = await POST(request("POST", { name: "" }));
    expect(invalid.status).toBe(422);

    const created = await POST(
      request("POST", { name: "Standard", currency: "NOK" }),
    );
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toEqual({ data: { id: "pb1" } });
  });
});
