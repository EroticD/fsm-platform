import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  saveBranding: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/server/settings", () => ({
  saveBranding: mocks.saveBranding,
  createTemplate: vi.fn(),
  deleteTemplate: vi.fn(),
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  createDocumentTag: vi.fn(),
  updateDocumentTag: vi.fn(),
  deleteDocumentTag: vi.fn(),
}));
vi.mock("@/server/map-settings", () => ({ saveMapSettings: vi.fn() }));
vi.mock("@/server/modules", () => ({ moduleEnabled: vi.fn(async () => true) }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

import { saveBrandingAction } from "./actions";

const actor = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
};

function brandingForm(): FormData {
  const form = new FormData();
  form.set("companyName", "Elektro AS");
  form.set("primaryColor", "#2563eb");
  form.set("orgNumber", "923609016");
  form.append("vatRegistered", "false");
  form.append("vatRegistered", "true");
  form.set("address", "Storgata 1");
  form.set("postalCode", "0155");
  form.set("city", "Oslo");
  form.set("country", "NO");
  form.set("email", "post@elektro.no");
  form.set("phone", "+47 22 33 44 55");
  form.set("website", "https://elektro.no");
  form.set("bankAccount", "12345678903");
  form.set("iban", "NO9386011117947");
  form.set("bic", "DNBANOKK");
  form.set("invoiceFooter", "Takk for din bestilling.");
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(actor);
  mocks.saveBranding.mockResolvedValue({ ok: true, data: { id: "branding-1" } });
});

describe("saveBrandingAction", () => {
  it("sender alle leverandørfelter videre til tjenesten", async () => {
    await saveBrandingAction(brandingForm());

    expect(mocks.saveBranding).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({
        companyName: "Elektro AS",
        orgNumber: "923609016",
        vatRegistered: ["false", "true"],
        address: "Storgata 1",
        postalCode: "0155",
        city: "Oslo",
        country: "NO",
        email: "post@elektro.no",
        phone: "+47 22 33 44 55",
        website: "https://elektro.no",
        bankAccount: "12345678903",
        iban: "NO9386011117947",
        bic: "DNBANOKK",
        invoiceFooter: "Takk for din bestilling.",
      }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/innstillinger");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("gjør ingenting uten innlogget aktør", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);
    await saveBrandingAction(brandingForm());
    expect(mocks.saveBranding).not.toHaveBeenCalled();
  });

  it("videresender valideringsfeil til merkevarefanen", async () => {
    mocks.saveBranding.mockResolvedValue({ ok: false, reason: "invalid_org_number" });
    await saveBrandingAction(brandingForm());
    expect(mocks.redirect).toHaveBeenCalledWith(
      "/innstillinger?tab=merkevare&error=branding",
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
