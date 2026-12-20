import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import DemoLoginPanel, {
  demoCredentialsText,
  fillDemoCredentials,
  type DemoLoginLabels,
} from "@/components/DemoLoginPanel";
import { DEMO_ACCOUNTS, type DemoAccount } from "@/lib/demo-accounts";

const labels: DemoLoginLabels = {
  heading: "Demo accounts",
  description: "Public demo environment, reset every hour.",
  credentialsLabel: "Email and password",
  useAccount: "Sign in as {name}",
  roles: {
    ADMIN: "Administrator",
    OFFICE: "Office",
    TECHNICIAN: "Technician",
    CUSTOMER: "Customer",
  },
};

const account = DEMO_ACCOUNTS[0];
const customer = DEMO_ACCOUNTS[3];

function fakeInput() {
  return {
    value: "",
    focus: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  };
}

describe("demoCredentialsText", () => {
  it("lister e-post og passord på én linje per konto", () => {
    expect(demoCredentialsText(DEMO_ACCOUNTS).split("\n")).toEqual([
      "admin@demo.eqal.no / Demo1234!",
      "office@demo.eqal.no / Demo1234!",
      "tech@demo.eqal.no / Demo1234!",
      "customer@demo.eqal.no / Demo1234!",
    ]);
  });
});

describe("fillDemoCredentials", () => {
  it("fyller e-post og passord og melder fra uten å sende skjemaet", () => {
    const email = fakeInput();
    const password = fakeInput();
    const doc = {
      querySelector: vi.fn((selector: string) =>
        selector.includes("email") ? email : password,
      ),
    };

    expect(fillDemoCredentials(customer, doc)).toBe(true);
    expect(email.value).toBe("customer@demo.eqal.no");
    expect(password.value).toBe("Demo1234!");
    expect(email.dispatchEvent).toHaveBeenCalledTimes(1);
    expect(password.dispatchEvent).toHaveBeenCalledTimes(1);
    expect(email.focus).toHaveBeenCalledTimes(1);
  });

  it("gjør ingenting når skjemaet mangler felter", () => {
    const doc = { querySelector: vi.fn(() => null) };
    expect(fillDemoCredentials(account, doc)).toBe(false);
    expect(doc.querySelector).toHaveBeenCalledWith('input[name="email"]');
    expect(doc.querySelector).toHaveBeenCalledWith('input[name="password"]');
  });
});

describe("DemoLoginPanel", () => {
  it("viser alle fire kontoer med kopierbar tekst og én knapp per konto", () => {
    const html = renderToStaticMarkup(
      createElement(DemoLoginPanel, { accounts: DEMO_ACCOUNTS, labels }),
    );

    expect(html).toContain("data-demo-login-panel");
    expect(html).toContain(labels.heading);
    expect(html).toContain(labels.description);
    expect(html).toContain("Demo accounts");

    // Tilgjengelig label koblet til den readonly tekstboksen.
    expect(html).toMatch(/<label[^>]*for="[^"]+"[^>]*>Email and password<\/label>/);
    expect(html).toContain("<textarea");
    expect(html).toMatch(/readonly/i);
    expect(html).toContain("admin@demo.eqal.no / Demo1234!");
    expect(html).toContain("tech@demo.eqal.no / Demo1234!");

    for (const demo of DEMO_ACCOUNTS) {
      expect(html).toContain(labels.roles[demo.role]);
      expect(html).toContain(demo.email);
      expect(html).toContain(`Sign in as ${demo.name}`);
    }
    expect(html).toContain('type="button"');
  });

  it("viser ikke passordet som synlig knapp eller skjemafelt", () => {
    const html = renderToStaticMarkup(
      createElement(DemoLoginPanel, { accounts: DEMO_ACCOUNTS, labels }),
    );
    // Passordet ligger bare i den readonly tekstboksen (én linje per konto).
    expect(html.match(/Demo1234!/g)).toHaveLength(DEMO_ACCOUNTS.length);
    expect(html).not.toContain('type="submit"');
  });
});
