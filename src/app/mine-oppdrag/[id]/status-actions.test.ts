import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  revalidatePath: vi.fn(),
  getCurrentUser: vi.fn(),
  changeWorkOrderStatus: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/server/work-orders", () => ({
  changeWorkOrderStatus: mocks.changeWorkOrderStatus,
}));
vi.mock("@/server/visits", () => ({}));
vi.mock("@/server/modules", () => ({ moduleEnabled: vi.fn(async () => true) }));

import { updateStatus } from "./actions";

const technician = {
  id: "tech-1",
  name: "Ola Montør",
  email: "montor@example.test",
  role: "TECHNICIAN",
  isActive: true,
  departmentId: "dep-1",
};

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(technician);
});

describe("updateStatus på feltdetaljen", () => {
  it("videresender en egendefinert status som custom:<id> til tjenesten", async () => {
    mocks.changeWorkOrderStatus.mockResolvedValue({ ok: true });

    await updateStatus(
      form({ workOrderId: "wo-1", status: "custom:cs-1" }),
    );

    expect(mocks.changeWorkOrderStatus).toHaveBeenCalledWith(
      technician,
      "wo-1",
      "custom:cs-1",
      "field",
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/mine-oppdrag/wo-1");
  });

  it("bruker samme tilgangskontroll og feilvei for innebygde statuser", async () => {
    mocks.changeWorkOrderStatus.mockResolvedValue({
      ok: false,
      error: "ugyldig-status",
    });

    await expect(
      updateStatus(form({ workOrderId: "wo-1", status: "PLANNED" })),
    ).rejects.toThrow("NEXT_REDIRECT:/mine-oppdrag/wo-1?error=ugyldig-status");

    expect(mocks.changeWorkOrderStatus).toHaveBeenCalledWith(
      technician,
      "wo-1",
      "PLANNED",
      "field",
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
