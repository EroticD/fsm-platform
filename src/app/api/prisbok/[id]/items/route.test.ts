import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  assertSameOrigin: vi.fn(() => true),
  addPriceBookItem: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/origin", () => ({ assertSameOrigin: mocks.assertSameOrigin }));
vi.mock("@/server/price-books", () => ({
  addPriceBookItem: mocks.addPriceBookItem,
}));

import { POST } from "./route";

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

const context = { params: Promise.resolve({ id: "pb1" }) };

function request(body: unknown): Request {
  return new Request("http://localhost/api/prisbok/pb1/items", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(user());
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.addPriceBookItem.mockResolvedValue({ ok: true, data: { id: "i1" } });
});

describe("POST /api/prisbok/[id]/items", () => {
  it("bruker prisbok-id fra ruten og oppretter linjen", async () => {
    const response = await POST(
      request({ priceBookId: "annet", tier: "GOOD", label: "Pumpe", salesPrice: "10" }),
      context,
    );
    expect(response.status).toBe(201);
    expect(mocks.addPriceBookItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      expect.objectContaining({ priceBookId: "pb1", tier: "GOOD" }),
    );
  });

  it("mapper ugyldig validering til 422", async () => {
    mocks.addPriceBookItem.mockResolvedValue({
      ok: false,
      reason: "invalid",
    });
    const response = await POST(
      request({ tier: "PREMIUM", salesPrice: "-1" }),
      context,
    );
    expect(response.status).toBe(422);
  });
});
