import { describe, expect, it, vi } from "vitest";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("@/components/BrandingLogoUpload", () => ({
  default: () => createElement("div", { "data-testid": "logo-upload" }),
}));

vi.mock("@/components/forms/ValidatedForm", () => ({
  default: ({
    children,
    className,
  }: {
    children: ReactNode;
    action?: unknown;
    className?: string;
  }) => createElement("form", { className }, children),
}));

import BrandingTab from "./BrandingTab";

const branding = {
  id: "branding-1",
  companyName: "Elektro AS",
  logoUrl: null,
  primaryColor: "#2563eb",
  orgNumber: "923609016",
  vatRegistered: true,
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
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

async function render(error?: string): Promise<string> {
  const element = await BrandingTab({
    branding: branding as never,
    error,
    saveBranding: async () => undefined,
  });
  return renderToStaticMarkup(element);
}

describe("BrandingTab", () => {
  it("viser alle leverandørfelter med eksisterende verdier", async () => {
    const html = await render();

    for (const name of [
      "orgNumber",
      "vatRegistered",
      "address",
      "postalCode",
      "city",
      "country",
      "email",
      "phone",
      "website",
      "bankAccount",
      "iban",
      "bic",
      "invoiceFooter",
    ]) {
      expect(html, name).toContain(`name="${name}"`);
    }

    expect(html).toContain("923609016");
    expect(html).toContain("Storgata 1");
    expect(html).toContain("post@elektro.no");
    expect(html).toContain("https://elektro.no");
    expect(html).toContain("NO9386011117947");
    expect(html).toContain("Takk for din bestilling.");
    expect(html).toContain("settings.branding.orgNumber");
    expect(html).toContain("settings.branding.invoiceFooter");
  });

  it("viser feilmelding for logofeil og generell valideringsfeil", async () => {
    expect(await render("logo")).toContain("settings.branding.logoError");
    expect(await render("branding")).toContain("settings.branding.invalidError");
  });
});
