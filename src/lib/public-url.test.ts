import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  internalRedirect,
  publicBaseUrl,
  resetPublicUrlWarningForTests,
} from "./public-url";

function headers(values: Record<string, string>): { get(name: string): string | null } {
  const lower = new Map(
    Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return { get: (name) => lower.get(name.toLowerCase()) ?? null };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("APP_URL", "");
  vi.stubEnv("NEXTAUTH_URL", "");
  vi.stubEnv("TRUST_PROXY", "");
  resetPublicUrlWarningForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("publicBaseUrl", () => {
  it("lar APP_URL vinne over NEXTAUTH_URL", () => {
    vi.stubEnv("APP_URL", "https://fsm.example.com/");
    vi.stubEnv("NEXTAUTH_URL", "https://gammel.example.com");

    expect(publicBaseUrl()).toBe("https://fsm.example.com");
  });

  it("faller tilbake til NEXTAUTH_URL når APP_URL mangler", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://fsm.example.com/app");

    expect(publicBaseUrl()).toBe("https://fsm.example.com/app");
  });

  it("avviser 0.0.0.0 fra Host i produksjon og bruker konfigurert URL", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "https://fsm.example.com");
    vi.stubEnv("TRUST_PROXY", "true");

    const base = publicBaseUrl(headers({ host: "0.0.0.0:3000" }));

    expect(base).toBe("https://fsm.example.com");
    expect(base).not.toContain("0.0.0.0");
    // Konfigurert URL brukes direkte; ingen advarsel er nødvendig.
    expect(warn).not.toHaveBeenCalled();
  });

  it("avviser loopback også når bare headeren finnes i produksjon", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TRUST_PROXY", "true");

    const base = publicBaseUrl(headers({ host: "127.0.0.1:3000" }));

    expect(base).toBe("");
    expect(base).not.toContain("127.0.0.1");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe("public_url_loopback_rejected");
  });

  it("bruker X-Forwarded-Host bare når TRUST_PROXY=true", () => {
    const request = headers({
      "x-forwarded-host": "fsm.example.com",
      "x-forwarded-proto": "https",
      host: "0.0.0.0:3000",
    });

    expect(publicBaseUrl(request)).toBe("http://localhost:3000");

    vi.stubEnv("TRUST_PROXY", "true");
    expect(publicBaseUrl(request)).toBe("https://fsm.example.com");
  });

  it("ignorerer Host uten TRUST_PROXY også i produksjon", () => {
    vi.stubEnv("NODE_ENV", "production");

    expect(publicBaseUrl(headers({ host: "fsm.example.com" }))).toBe("");
  });

  it("bruker localhost bare i utvikling", () => {
    expect(publicBaseUrl()).toBe("http://localhost:3000");

    vi.stubEnv("NODE_ENV", "production");
    expect(publicBaseUrl()).toBe("");
  });

  it("avviser en loopback-verdi i selve APP_URL i produksjon", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", "http://0.0.0.0:3000");
    vi.stubEnv("NEXTAUTH_URL", "https://fsm.example.com");

    expect(publicBaseUrl()).toBe("https://fsm.example.com");
  });
});

describe("internalRedirect", () => {
  it("gir relativ Location uten vertsnavn", () => {
    const response = internalRedirect("/mine-oppdrag", 303);

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/mine-oppdrag");
  });

  it("beholder query-parametere", () => {
    const response = internalRedirect("/logg-inn?error=SsoDisabled");

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("/logg-inn?error=SsoDisabled");
  });

  it("avviser protocol-relative og eksterne mål", () => {
    expect(internalRedirect("//evil.example").headers.get("location")).toBe("/");
    expect(
      internalRedirect("https://evil.example/x").headers.get("location"),
    ).toBe("/");
  });
});
