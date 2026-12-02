import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`REDIRECT:${url}`);
  }),
  revalidatePath: vi.fn(),
  getCurrentUser: vi.fn(),
  moduleEnabled: vi.fn(async () => true),
  createInventoryLocation: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock("@/server/modules", () => ({
  moduleEnabled: mocks.moduleEnabled,
}));
vi.mock("@/server/inventory", () => ({
  adjustStock: vi.fn(),
  consumeReservation: vi.fn(),
  consumeReservationsForVisit: vi.fn(),
  createInventoryItem: vi.fn(),
  createInventoryLocation: mocks.createInventoryLocation,
  releaseReservation: vi.fn(),
  reserveStock: vi.fn(),
  updateInventoryItem: vi.fn(),
  updateInventoryLocation: vi.fn(),
}));

import { createInventoryLocationAction } from "./actions";

const admin = {
  id: "admin-1",
  name: "Ada Administrator",
  email: "ada@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
};

function locationForm() {
  const formData = new FormData();
  formData.set("name", "Hovedlager");
  formData.set("type", "WAREHOUSE");
  formData.set("returnTo", "/lager");
  return formData;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.moduleEnabled.mockResolvedValue(true);
  mocks.getCurrentUser.mockResolvedValue(admin);
});

describe("createInventoryLocationAction", () => {
  it("redirecter tilbake til /lager med kvittering ved suksess", async () => {
    mocks.createInventoryLocation.mockResolvedValue({
      ok: true,
      data: { id: "loc-1" },
    });

    await expect(
      createInventoryLocationAction(locationForm()),
    ).rejects.toThrow("REDIRECT:/lager?meldt=location-created");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/lager");
  });

  it("sender feilkoden tilbake til lokasjonsskjemaet", async () => {
    mocks.createInventoryLocation.mockResolvedValue({
      ok: false,
      reason: "invalid",
      details: { code: "inventory.invalidLocation" },
    });

    await expect(
      createInventoryLocationAction(locationForm()),
    ).rejects.toThrow(
      "REDIRECT:/lager?feil=inventory.invalidLocation&skjema=lokasjon",
    );
  });

  it("slipper ikke gjennom når inventory-modulen er av", async () => {
    mocks.moduleEnabled.mockResolvedValue(false);

    await expect(
      createInventoryLocationAction(locationForm()),
    ).rejects.toThrow("REDIRECT:/");
    expect(mocks.createInventoryLocation).not.toHaveBeenCalled();
  });
});
