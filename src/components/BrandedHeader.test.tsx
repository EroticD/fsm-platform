import { readdirSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";
import { CUSTOMER_NAV, STAFF_NAV } from "@/lib/navigation";

type Translator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

const state = vi.hoisted(
  (): { pathname: string; translate: Translator } => ({
    pathname: "/faktura",
    translate: () => "",
  }),
);

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => createElement("a", { href, ...rest }, children),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (
    key: string,
    values?: Record<string, string | number>,
  ) => state.translate(key, values),
}));

// Barnekomponentene har egne data- og sanntidskilder; brødsmulestien testes i
// isolasjon fra dem.
vi.mock("./LanguageSwitcher", () => ({ default: () => null }));
vi.mock("./GlobalSearch", () => ({ default: () => null }));
vi.mock("./NotificationBell", () => ({ default: () => null }));
vi.mock("./NotificationSoundToggle", () => ({ default: () => null }));
vi.mock("./LogoutButton", () => ({ default: () => null }));
vi.mock("./BrandMark", () => ({ default: () => null }));
vi.mock("./icons", () => ({ default: () => null }));

import BrandedHeader, { BREADCRUMB_LABELS } from "./BrandedHeader";

const LOCALES = ["nb", "en", "pl", "de"] as const;
type Locale = (typeof LOCALES)[number];
const APP_DIR = path.join(process.cwd(), "src", "app");

function getMessage(locale: Locale, key: string): unknown {
  let current: unknown = messages[locale].common;
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function translatorFor(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => {
    const message = getMessage(locale, key);
    if (typeof message !== "string") {
      throw new Error(`Mangler i18n-nøkkel ${locale}:${key}`);
    }
    if (!values) return message;
    return message.replace(/\{(\w+)\}/g, (_, name: string) =>
      name in values ? String(values[name]) : `{${name}}`,
    );
  };
}

function render(pathname: string, locale: Locale) {
  state.pathname = pathname;
  state.translate = translatorFor(locale);
  return renderToStaticMarkup(
    createElement(BrandedHeader, {
      title: "Test",
      role: "ADMIN",
      showNav: true,
      viewMode: "office",
      enabledModules: [],
    }),
  );
}

function breadcrumbSection(html: string) {
  const match = /<nav aria-label="Breadcrumb"[^>]*>([\s\S]*?)<\/nav>/.exec(
    html,
  );
  expect(match, "brødsmulestien ble ikke rendret").not.toBeNull();
  return match?.[1] ?? "";
}

describe("BREADCRUMB_LABELS", () => {
  it("dekker hver toppnivårute i src/app som har en navigasjonsnøkkel", () => {
    const appSegments = new Set(
      readdirSync(APP_DIR, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    );
    expect(appSegments.has("faktura")).toBe(true);

    const topLevelItems = [...STAFF_NAV, ...CUSTOMER_NAV].filter((item) => {
      if (item.href.includes("?") || item.href === "/") return false;
      return item.href.split("/").filter(Boolean).length === 1;
    });

    for (const item of topLevelItems) {
      const segment = item.href.split("/").filter(Boolean)[0];
      if (!segment || !appSegments.has(segment)) continue;
      // Montører får «I dag» som egen etikett via breadcrumbLabel; selve
      // segmentet er fortsatt kartlagt til «Mine oppdrag».
      const expected =
        segment === "mine-oppdrag"
          ? "nav.myWorkOrders"
          : `nav.${item.labelKey}`;
      expect(
        BREADCRUMB_LABELS[segment],
        `src/app/${segment} mangler brødsmulestikk (${expected})`,
      ).toBe(expected);
    }
  });

  it("har alle brødsmulestinøkler i alle fire språk", () => {
    for (const locale of LOCALES) {
      for (const [segment, key] of Object.entries(BREADCRUMB_LABELS)) {
        const message = getMessage(locale, key);
        expect(
          typeof message === "string" && message.trim().length > 0,
          `${locale}: ${segment} → ${key} mangler`,
        ).toBe(true);
      }
    }
  });
});

describe("BrandedHeader-brødsmulesti på engelsk", () => {
  const routes = [
    { pathname: "/faktura", navKey: "nav.invoices", raw: "Faktura" },
    { pathname: "/tilbud", navKey: "nav.quotes", raw: "Tilbud" },
    { pathname: "/lager", navKey: "nav.inventory", raw: "Lager" },
    { pathname: "/utlegg", navKey: "nav.expenses", raw: "Utlegg" },
    { pathname: "/avtaler", navKey: "nav.contracts", raw: "Avtaler" },
    {
      pathname: "/lonnsomhet",
      navKey: "nav.profitability",
      raw: "Lonnsomhet",
    },
    { pathname: "/bookinger", navKey: "nav.bookings", raw: "Bookinger" },
    { pathname: "/meldinger", navKey: "nav.sms", raw: "Meldinger" },
  ] as const;

  it("viser engelske etiketter i stedet for rå segmentnavn", () => {
    for (const route of routes) {
      const expected = getMessage("en", route.navKey);
      expect(typeof expected).toBe("string");
      expect(expected).not.toBe(route.raw);

      const crumbs = breadcrumbSection(render(route.pathname, "en"));
      expect(crumbs, route.pathname).toContain(`>${String(expected)}<`);
      expect(crumbs, route.pathname).not.toContain(`>${route.raw}<`);
    }
  });
});
