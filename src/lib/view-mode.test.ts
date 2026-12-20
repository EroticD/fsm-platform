import { describe, expect, it } from "vitest";
import {
  canSwitchViewMode,
  defaultViewMode,
  parseViewMode,
  resolveViewMode,
  VIEW_MODE_COOKIE,
  viewModeHomePath,
} from "./view-mode";

describe("view-mode", () => {
  it("bruker felt som standard for montører og kontor for alle andre", () => {
    expect(defaultViewMode("TECHNICIAN")).toBe("field");
    expect(defaultViewMode("OFFICE")).toBe("office");
    expect(defaultViewMode("ADMIN")).toBe("office");
    expect(defaultViewMode("CUSTOMER")).toBe("office");
    expect(defaultViewMode("EGENDEFINERT")).toBe("office");
    expect(defaultViewMode(undefined)).toBe("office");
    expect(defaultViewMode(null)).toBe("office");
  });

  it("godtar bare office og field som cookieverdi", () => {
    expect(parseViewMode("office")).toBe("office");
    expect(parseViewMode("field")).toBe("field");
    expect(parseViewMode("FELT")).toBeNull();
    expect(parseViewMode("")).toBeNull();
    expect(parseViewMode(undefined)).toBeNull();
    expect(parseViewMode(null)).toBeNull();
  });

  it("lar cookien overstyre rollens standard for interne brukere", () => {
    expect(resolveViewMode("TECHNICIAN", "office")).toBe("office");
    expect(resolveViewMode("TECHNICIAN", null)).toBe("field");
    expect(resolveViewMode("TECHNICIAN", "ugyldig")).toBe("field");
    expect(resolveViewMode("OFFICE", "field")).toBe("field");
    expect(resolveViewMode("ADMIN", "field")).toBe("field");
    expect(resolveViewMode("OFFICE", undefined)).toBe("office");
  });

  it("holder kundeportalbrukere i kontorvisning uansett cookie", () => {
    expect(resolveViewMode("CUSTOMER", "field")).toBe("office");
    expect(resolveViewMode("CUSTOMER", "office")).toBe("office");
  });

  it("peker til riktig hjemflate per modus", () => {
    expect(viewModeHomePath("office")).toBe("/");
    expect(viewModeHomePath("field")).toBe("/mine-oppdrag");
  });

  it("har et stabilt cookienavn", () => {
    expect(VIEW_MODE_COOKIE).toBe("fsm_view_mode");
  });

  it("lar bare interne brukere med oppdragstilgang bytte visning", () => {
    expect(canSwitchViewMode("TECHNICIAN", ["workorders.view"])).toBe(true);
    expect(canSwitchViewMode("OFFICE", new Set(["workorders.view"]))).toBe(true);
    expect(canSwitchViewMode("OFFICE", ["customers.view"])).toBe(false);
    expect(canSwitchViewMode("ADMIN", [])).toBe(true);
    expect(canSwitchViewMode("CUSTOMER", ["workorders.view"])).toBe(false);
    expect(canSwitchViewMode("OFFICE", null)).toBe(false);
  });
});
