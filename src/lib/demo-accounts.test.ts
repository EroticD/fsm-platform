import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS, isDemoMode } from "./demo-accounts";

describe("DEMO_ACCOUNTS", () => {
  it("har de fire kanoniske kontoene i fast rekkefølge", () => {
    expect(DEMO_ACCOUNTS.map((account) => account.role)).toEqual([
      "ADMIN",
      "OFFICE",
      "TECHNICIAN",
      "CUSTOMER",
    ]);
    expect(DEMO_ACCOUNTS.map((account) => account.email)).toEqual([
      "admin@demo.eqal.no",
      "office@demo.eqal.no",
      "tech@demo.eqal.no",
      "customer@demo.eqal.no",
    ]);
  });

  it("har samme passord og tydelige navn på alle kontoene", () => {
    for (const account of DEMO_ACCOUNTS) {
      expect(account.password).toBe("Demo1234!");
      expect(account.name.trim().length).toBeGreaterThan(0);
    }
    expect(DEMO_ACCOUNTS.map((account) => account.name)).toEqual([
      "Demo Admin",
      "Demo Office",
      "Demo Technician",
      "Demo Customer",
    ]);
  });
});

describe("isDemoMode", () => {
  it("er bare på når DEMO_MODE er eksplisitt true", () => {
    expect(isDemoMode({ DEMO_MODE: "true" })).toBe(true);
    expect(isDemoMode({ DEMO_MODE: " TRUE " })).toBe(true);
    expect(isDemoMode({ DEMO_MODE: "True" })).toBe(true);
  });

  it("er av når variabelen mangler eller har en annen verdi", () => {
    expect(isDemoMode({})).toBe(false);
    expect(isDemoMode({ DEMO_MODE: "" })).toBe(false);
    expect(isDemoMode({ DEMO_MODE: "false" })).toBe(false);
    expect(isDemoMode({ DEMO_MODE: "1" })).toBe(false);
    expect(isDemoMode({ DEMO_MODE: "yes" })).toBe(false);
    expect(isDemoMode({ OTHER: "true" })).toBe(false);
  });

  it("leser process.env når ingen miljø innsendes", () => {
    const previous = process.env.DEMO_MODE;
    try {
      delete process.env.DEMO_MODE;
      expect(isDemoMode()).toBe(false);
      process.env.DEMO_MODE = "true";
      expect(isDemoMode()).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = previous;
    }
  });
});
