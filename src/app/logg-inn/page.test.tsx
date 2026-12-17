import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  moduleEnabled: vi.fn(async () => false),
  readSsoConfig: vi.fn(() => ({ providers: [] })),
  samlProviderConfigs: vi.fn(() => []),
}));

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => (key: string) =>
    key === "components.login.demo.useAccount" ? "Logg inn som {name}" : key,
  ),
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
vi.mock("@/lib/prisma", () => ({
  default: { branding: { findFirst: vi.fn(async () => null) } },
}));
vi.mock("@/lib/sso", () => ({ readSsoConfig: mocks.readSsoConfig }));
vi.mock("@/lib/saml", () => ({
  samlProviderConfigs: mocks.samlProviderConfigs,
}));
vi.mock("@/server/modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("@/components/LoginSsoButtons", () => ({ default: () => null }));
vi.mock("@/components/LoginSamlButtons", () => ({ default: () => null }));
vi.mock("@/components/BrandMark", () => ({ default: () => null }));
vi.mock("./actions", () => ({ loginAction: vi.fn() }));
vi.mock("./SubmitButton", () => ({ default: () => null }));

import LoginPage from "./page";

const previousDemoMode = process.env.DEMO_MODE;

afterEach(() => {
  if (previousDemoMode === undefined) delete process.env.DEMO_MODE;
  else process.env.DEMO_MODE = previousDemoMode;
});

async function renderLogin() {
  const element = await LoginPage({ searchParams: Promise.resolve({}) });
  return renderToStaticMarkup(element);
}

describe("LoginPage – demomodus", () => {
  it("skjuler demopanelet og passordene når DEMO_MODE ikke er true", async () => {
    delete process.env.DEMO_MODE;
    const html = await renderLogin();

    expect(html).not.toContain("data-demo-login-panel");
    expect(html).not.toContain("admin@demo.eqal.no");
    expect(html).not.toContain("Demo1234!");
  });

  it("viser offentlige demokontoer med knapper når DEMO_MODE er true", async () => {
    process.env.DEMO_MODE = "true";
    const html = await renderLogin();

    expect(html).toContain("data-demo-login-panel");
    expect(html).toContain("components.login.demo.heading");
    expect(html).toContain("components.login.demo.roles.admin");
    for (const email of [
      "admin@demo.eqal.no",
      "office@demo.eqal.no",
      "tech@demo.eqal.no",
      "customer@demo.eqal.no",
    ]) {
      expect(html).toContain(email);
    }
    expect(html.match(/Demo1234!/g)).toHaveLength(4);
    expect(html).toContain("Logg inn som Demo Admin");
    expect(html).toContain("Logg inn som Demo Customer");
    // Skjemaet sendes fortsatt bare av den vanlige innloggingsknappen.
    expect(html).toContain('name="email"');
    expect(html).toContain('name="password"');
  });
});
