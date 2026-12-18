import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  assertSameOrigin: vi.fn(() => true),
  applyPriceBookToQuote: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/origin", () => ({ assertSameOrigin: mocks.assertSameOrigin }));
vi.mock("@/server/quotes", () => ({
  applyPriceBookToQuote: mocks.applyPriceBookToQuote,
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
  return new Request("http://localhost/api/prisbok/pb1/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(user());
  mocks.assertSameOrigin.mockReturnValue(true);
  mocks.applyPriceBookToQuote.mockResolvedValue({
    ok: true,
    data: { quoteId: "q1", addedLines: 1, updatedLines: 0, totalLines: 1, total: "10.00" },
  });
});

describe("POST /api/prisbok/[id]/apply", () => {
  it("krever quoteId i kroppen", async () => {
    const response = await POST(request({ tier: "GOOD" }), context);
    expect(response.status).toBe(400);
    expect(mocks.applyPriceBookToQuote).not.toHaveBeenCalled();
  });

  it("sender prisbok, tier og tilbud til tjenesten", async () => {
    const response = await POST(
      request({ quoteId: "q1", tier: "BETTER" }),
      context,
    );
    expect(response.status).toBe(200);
    expect(mocks.applyPriceBookToQuote).toHaveBeenCalledWith(
      expect.objectContaining({ id: "u1" }),
      "q1",
      { priceBookId: "pb1", tier: "BETTER" },
    );
  });
});
