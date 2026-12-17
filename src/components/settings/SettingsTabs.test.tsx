import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

let translate = (key: string) => key;

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => translate(key),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

import SettingsTabs, {
  navigateToSettingsTab,
  settingsTabHref,
} from "./SettingsTabs";
import { SETTINGS_TAB_ORDER } from "@/lib/settings-tabs";

const baseProps = {
  currentTab: "sikkerhet",
  canBranding: false,
  canMap: false,
  canUsers: false,
  canWorkforce: false,
  canTemplates: false,
  canDocuments: false,
  canEquipment: false,
  canAudit: false,
  canStats: false,
  canSla: false,
  canSms: false,
  canDispatch: false,
  isAdmin: false,
  canCustomerTransfer: false,
  canModules: false,
};

const adminProps = {
  ...baseProps,
  currentTab: "sikkerhet",
  canBranding: true,
  canMap: true,
  canUsers: true,
  canWorkforce: true,
  canTemplates: true,
  canDocuments: true,
  canEquipment: true,
  canAudit: true,
  canStats: true,
  canSla: true,
  canSms: true,
  canDispatch: true,
  isAdmin: true,
  canCustomerTransfer: true,
  canModules: true,
};

function optionValues(html: string): string[] {
  return Array.from(html.matchAll(/<option[^>]*value="([^"]+)"/g)).map(
    (match) => match[1],
  );
}

beforeEach(() => {
  translate = (key: string) => key;
  pushMock.mockReset();
});

describe("SettingsTabs", () => {
  it("rendrer en rullegardin med alle tillatte valg i alfabetisk nøkkelrekkefølge", () => {
    const html = renderToStaticMarkup(createElement(SettingsTabs, adminProps));

    expect(html).toContain("data-settings-tabs");
    expect(html).toContain("<label");
    expect(html).toContain("<select");
    expect(html).toContain("settings.tabs.selectLabel");
    expect(optionValues(html)).toEqual([...SETTINGS_TAB_ORDER]);
  });

  it("viser bare valg brukeren har rettigheter til", () => {
    const office = {
      ...baseProps,
      canUsers: true,
      canTemplates: true,
      currentTab: "ansatte",
    };
    const html = renderToStaticMarkup(createElement(SettingsTabs, office));

    expect(optionValues(html)).toEqual([
      "ansatte",
      "maler",
      "sikkerhet",
      "tags",
    ]);
    expect(html).not.toContain('value="roller"');
    expect(html).not.toContain('value="api"');
  });

  it("lar canModules styre moduler-valget for administrator", () => {
    const withoutModules = renderToStaticMarkup(
      createElement(SettingsTabs, { ...adminProps, canModules: false }),
    );
    const withModules = renderToStaticMarkup(
      createElement(SettingsTabs, adminProps),
    );

    expect(optionValues(withoutModules)).not.toContain("moduler");
    expect(optionValues(withModules)).toContain("moduler");
  });

  it("markerer currentTab som valgt verdi", () => {
    const html = renderToStaticMarkup(
      createElement(SettingsTabs, { ...adminProps, currentTab: "roller" }),
    );

    expect(html).toMatch(/<option[^>]*value="roller"[^>]*selected=""/);
    expect(html).toMatch(/<option[^>]*value="ansatte">/);
  });

  it("navigerer til ?tab=<nøkkel> når brukeren velger en fane", () => {
    navigateToSettingsTab({ push: pushMock }, "kart");

    expect(pushMock).toHaveBeenCalledWith("?tab=kart");
    expect(settingsTabHref("kundeoverforing")).toBe("?tab=kundeoverforing");
  });

  it("beholder samme valg-rekkefølge uavhengig av språk og oversatte etiketter", () => {
    const nb: Record<string, string> = {
      "settings.tabs.selectLabel": "Velg seksjon",
      "settings.tabs.employees": "Ansatte & Roller",
      "settings.tabs.templates": "Sjekklister / Maler",
      "settings.tabs.tags": "Tags",
      "settings.tabs.security": "Sikkerhet",
    };
    const en: Record<string, string> = {
      "settings.tabs.selectLabel": "Choose section",
      "settings.tabs.employees": "Employees & Roles",
      "settings.tabs.templates": "Checklists / Templates",
      "settings.tabs.tags": "Tags",
      "settings.tabs.security": "Security",
    };
    const office = {
      ...baseProps,
      canUsers: true,
      canTemplates: true,
      currentTab: "ansatte",
    };

    translate = (key) => nb[key] ?? key;
    const nbHtml = renderToStaticMarkup(createElement(SettingsTabs, office));
    translate = (key) => en[key] ?? key;
    const enHtml = renderToStaticMarkup(createElement(SettingsTabs, office));

    expect(optionValues(nbHtml)).toEqual(optionValues(enHtml));
    expect(optionValues(nbHtml)).toEqual([
      "ansatte",
      "maler",
      "sikkerhet",
      "tags",
    ]);
    expect(nbHtml).toContain("Velg seksjon");
    expect(enHtml).toContain("Choose section");
  });
});
