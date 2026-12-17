import { describe, expect, it } from "vitest";
import { resolveDefaultLocale } from "./default-locale";

describe("resolveDefaultLocale", () => {
  it("bruker DEFAULT_LOCALE når verdien er et gyldig språk", () => {
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: "en" })).toBe("en");
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: " PL " })).toBe("pl");
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: "de" })).toBe("de");
  });

  it("faller tilbake til norsk når variabelen mangler eller er ugyldig", () => {
    expect(resolveDefaultLocale({})).toBe("nb");
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: "" })).toBe("nb");
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: "  " })).toBe("nb");
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: "sv" })).toBe("nb");
    expect(resolveDefaultLocale({ DEFAULT_LOCALE: "english" })).toBe("nb");
    expect(resolveDefaultLocale({ OTHER: "en" })).toBe("nb");
  });

  it("leser process.env når ingen miljø innsendes", () => {
    const previous = process.env.DEFAULT_LOCALE;
    try {
      delete process.env.DEFAULT_LOCALE;
      expect(resolveDefaultLocale()).toBe("nb");
      process.env.DEFAULT_LOCALE = "en";
      expect(resolveDefaultLocale()).toBe("en");
    } finally {
      if (previous === undefined) delete process.env.DEFAULT_LOCALE;
      else process.env.DEFAULT_LOCALE = previous;
    }
  });
});
