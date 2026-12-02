import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  bumpSessionVersion: vi.fn(),
  clearRecoveryCodesForDisplay: vi.fn(),
  auditStandalone: vi.fn(),
  auditRequestContext: vi.fn(),
}));

vi.mock("@/lib/credentials", () => ({
  verifyCredentials: vi.fn(),
}));
vi.mock("@/lib/session", () => ({
  bumpSessionVersion: mocks.bumpSessionVersion,
}));
vi.mock("@/lib/session-token", () => ({
  clearRecoveryCodesForDisplay: mocks.clearRecoveryCodesForDisplay,
}));
vi.mock("@/lib/audit", () => ({
  auditStandalone: mocks.auditStandalone,
  auditRequestContext: mocks.auditRequestContext,
}));
vi.mock("next-auth/next", () => ({
  getServerSession: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  default: { user: { findUnique: vi.fn() } },
}));

import {
  authOptions,
  SESSION_MAX_AGE_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
} from "./auth-options";
import { verifyCredentials } from "@/lib/credentials";

const mockedVerify = vi.mocked(verifyCredentials);

const provider = authOptions.providers[0] as unknown as {
  authorize?: (credentials: Record<string, string>, request: unknown) => Promise<unknown>;
  options?: {
    authorize?: (credentials: Record<string, string>, request: unknown) => Promise<unknown>;
  };
};
// NextAuth setter en stub på `authorize`; den ekte funksjonen ligger i `options`.
const authorize = provider.options?.authorize ?? provider.authorize;

describe("NextAuth authorize", () => {
  beforeEach(() => {
    mockedVerify.mockReset();
    mocks.auditStandalone.mockReset();
    mocks.auditStandalone.mockResolvedValue(undefined);
    mocks.auditRequestContext.mockResolvedValue({ ip: "203.0.113.9" });
  });

  it("slipper gjennom en aktiv bruker uten 2FA", async () => {
    mockedVerify.mockResolvedValue({
      status: "ok",
      user: {
        id: "u1",
        email: "kari@example.com",
        name: "Kari",
        role: "OFFICE",
        isTwoFactorEnabled: false,
        sessionVersion: 3,
      },
    });

    const result = await authorize!({ email: "kari@example.com", password: "x" }, { headers: {} });
    expect(result).toMatchObject({ id: "u1", sessionVersion: 3 });
  });

  it("avviser en 2FA-bruker slik at engangskoden ikke kan hoppes over", async () => {
    mockedVerify.mockResolvedValue({
      status: "ok",
      user: {
        id: "u2",
        email: "ola@example.com",
        name: "Ola",
        role: "ADMIN",
        isTwoFactorEnabled: true,
        sessionVersion: 0,
      },
    });

    const result = await authorize!({ email: "ola@example.com", password: "x" }, { headers: {} });
    expect(result).toBeNull();
  });

  it("avviser privilegert bruker uten 2FA når policyen krever det", async () => {
    const original = process.env.REQUIRE_2FA_ROLES;
    process.env.REQUIRE_2FA_ROLES = "ADMIN,OFFICE";
    try {
      mockedVerify.mockResolvedValue({
        status: "ok",
        user: {
          id: "u3",
          email: "office@example.com",
          name: "Office",
          role: "OFFICE",
          isTwoFactorEnabled: false,
          sessionVersion: 0,
        },
      });

      const result = await authorize!(
        { email: "office@example.com", password: "x" },
        { headers: {} },
      );
      expect(result).toBeNull();
    } finally {
      if (original === undefined) delete process.env.REQUIRE_2FA_ROLES;
      else process.env.REQUIRE_2FA_ROLES = original;
    }
  });

  it("avviser en inaktiv konto", async () => {
    mockedVerify.mockResolvedValue({ status: "inactive" });

    await expect(
      authorize!({ email: "inaktiv@example.com", password: "x" }, { headers: {} }),
    ).rejects.toThrow("AccountNotActivated");

    expect(mocks.auditStandalone).toHaveBeenCalledWith(
      expect.objectContaining({
        actionCode: "auth.login.inactive",
        outcome: "DENIED",
        entityId: "unknown",
      }),
    );
  });

  it("avviser feil passord", async () => {
    const forsoktPassord = "UnikTestPassord-42";
    mockedVerify.mockResolvedValue({ status: "invalid" });
    const result = await authorize!(
      { email: "feil@example.com", password: forsoktPassord },
      { headers: {} },
    );
    expect(result).toBeNull();

    expect(mocks.auditStandalone).toHaveBeenCalledWith(
      expect.objectContaining({
        actionCode: "auth.login.failed",
        outcome: "DENIED",
        entityId: "unknown",
      }),
    );
    // Verken e-posten eller passordet skal havne i revisjonsraden.
    const serialized = JSON.stringify(mocks.auditStandalone.mock.calls);
    expect(serialized).not.toContain("feil@example.com");
    expect(serialized).not.toContain(forsoktPassord);
  });

  it("ignorerer X-Forwarded-For når proxy ikke er betrodd", async () => {
    const original = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = "false";
    try {
      mockedVerify.mockResolvedValue({ status: "invalid" });
      await authorize!(
        { email: "kari@example.com", password: "x" },
        { headers: { "x-forwarded-for": "1.2.3.4" } },
      );
      expect(mockedVerify).toHaveBeenCalledWith("kari@example.com", "x", undefined);
    } finally {
      process.env.TRUST_PROXY = original;
    }
  });

  it("bruker siste X-Forwarded-For når proxy er betrodd", async () => {
    const original = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = "true";
    try {
      mockedVerify.mockResolvedValue({ status: "invalid" });
      await authorize!(
        { email: "kari@example.com", password: "x" },
        { headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.1" } },
      );
      expect(mockedVerify).toHaveBeenCalledWith("kari@example.com", "x", "10.0.0.1");
    } finally {
      process.env.TRUST_PROXY = original;
    }
  });
});

describe("jwt callback", () => {
  const jwt = authOptions.callbacks!.jwt!;

  it("setter rolle, id og øktversjon ved innlogging", async () => {
    const token = await jwt({
      token: {},
      user: { id: "u1", role: "OFFICE", sessionVersion: 2 },
    } as never);

    expect(token).toMatchObject({
      id: "u1",
      role: "OFFICE",
      sessionVersion: 2,
    });
  });

  it("lar et eksisterende token passere uendret", async () => {
    const token = {
      id: "u1",
      role: "OFFICE",
      sessionVersion: 2,
      exp: Math.floor(Date.now() / 1000) + 60,
    };

    const result = await jwt({ token } as never);

    expect(result).not.toBeNull();
    expect(result).toEqual(token);
  });

  it("kaster ikke ut en økt bare fordi den er gammel", async () => {
    // En økt som har levd lenger enn den gamle sjudøgnsfristen skal fortsatt
    // leve: det er inaktivitet, ikke alder, som nå avgjør.
    const token = {
      id: "u1",
      role: "OFFICE",
      sessionVersion: 2,
      sessionIssuedAt: Math.floor(Date.now() / 1000) - 400 * 24 * 60 * 60,
    };

    const result = await jwt({ token } as never);

    expect(result).not.toBeNull();
    expect(result).toMatchObject({ id: "u1", sessionVersion: 2 });
    // Ingen «sesjon utløpt»-rad skal skrives for en aktiv økt.
    expect(mocks.auditStandalone).not.toHaveBeenCalledWith(
      expect.objectContaining({ actionCode: "auth.session.expired" }),
    );
  });
});

describe("sesjonens levetid", () => {
  it("bruker 30 døgns glidende vindu med fornyelse hver time", () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(30 * 24 * 60 * 60);
    expect(SESSION_UPDATE_AGE_SECONDS).toBe(60 * 60);

    expect(authOptions.session).toMatchObject({
      strategy: "jwt",
      maxAge: 30 * 24 * 60 * 60,
      updateAge: 60 * 60,
    });

    // 30 døgn, ikke 12 timer.
    expect(authOptions.session!.maxAge! / (24 * 60 * 60)).toBe(30);
    // Fornyelsen må skje mye oftere enn fristen, ellers kan en aktiv bruker
    // rekke å bli kastet ut mellom to fornyelser.
    expect(authOptions.session!.updateAge).toBe(60 * 60);
    expect(authOptions.session!.updateAge!).toBeLessThan(
      authOptions.session!.maxAge!,
    );
  });
});

describe("session callback", () => {
  const sessionCb = authOptions.callbacks!.session!;
  type SessionShape = {
    expires: string;
    user?: { id?: string; role?: string; sessionVersion?: number };
  };

  it("beholder utløpsdatoen NextAuth har regnet ut", async () => {
    const expires = new Date(
      Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
    ).toISOString();
    const result = (await sessionCb({
      session: { user: { name: "Kari", email: "kari@example.test" }, expires },
      token: { id: "u1", role: "OFFICE", sessionVersion: 2 },
    } as never)) as SessionShape;

    // Callbacken skal ikke sette en kortere frist selv.
    expect(result.expires).toBe(expires);
  });

  it("sender øktversjonen videre uendret, også når den er utdatert", async () => {
    const result = (await sessionCb({
      session: {
        user: { name: "Kari", email: "kari@example.test" },
        expires: new Date(Date.now() + 1000).toISOString(),
      },
      token: { id: "u1", role: "OFFICE", sessionVersion: 4 },
    } as never)) as SessionShape;

    expect(result.user?.sessionVersion).toBe(4);
    expect(result.user?.id).toBe("u1");
    expect(result.user?.role).toBe("OFFICE");
  });

  it("avviser fortsatt en sesjon med gammel sessionVersion", async () => {
    const { getServerSession } = await import("next-auth/next");
    const prisma = (await import("@/lib/prisma")).default;

    // Økten er langlivet, men bærer versjon 4 mens databasen står på 5
    // (passordet er byttet). Da skal getCurrentUser avvise den.
    const session = await sessionCb({
      session: {
        user: { name: "Kari", email: "kari@example.test" },
        expires: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000).toISOString(),
      },
      token: { id: "u1", role: "OFFICE", sessionVersion: 4 },
    } as never);

    vi.mocked(getServerSession).mockResolvedValue(session as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: "u1",
      isActive: true,
      sessionVersion: 5,
      department: null,
      roleDefinition: null,
    } as never);

    const { getCurrentUser } = await vi.importActual<typeof import("./session")>(
      "@/lib/session",
    );

    expect(await getCurrentUser()).toBeNull();
  });
});

describe("signOut event", () => {
  beforeEach(() => {
    mocks.bumpSessionVersion.mockReset();
    mocks.clearRecoveryCodesForDisplay.mockReset();
    mocks.auditStandalone.mockReset();
    mocks.auditRequestContext.mockReset();
    mocks.bumpSessionVersion.mockResolvedValue(3);
    mocks.clearRecoveryCodesForDisplay.mockResolvedValue(undefined);
    mocks.auditStandalone.mockResolvedValue(undefined);
    mocks.auditRequestContext.mockResolvedValue({});
  });

  it("ugyldiggjør brukerens JWTs og rydder visningscookien", async () => {
    await authOptions.events!.signOut!({
      token: { id: "u1" },
      session: {},
    } as never);

    expect(mocks.bumpSessionVersion).toHaveBeenCalledWith("u1");
    expect(mocks.clearRecoveryCodesForDisplay).toHaveBeenCalled();
  });

  it("revisjonslogger utloggingen med auth.logout", async () => {
    await authOptions.events!.signOut!({
      token: { id: "u1", name: "Kari", email: "kari@example.test" },
      session: {},
    } as never);

    expect(mocks.auditStandalone).toHaveBeenCalledWith(
      expect.objectContaining({
        entityType: "User",
        entityId: "u1",
        actionCode: "auth.logout",
        outcome: "SUCCESS",
      }),
    );
  });

  it("fullfører utloggingen selv om revisjonsloggen feiler", async () => {
    mocks.auditStandalone.mockRejectedValue(new Error("db nede"));

    await expect(
      authOptions.events!.signOut!({
        token: { id: "u1" },
        session: {},
      } as never),
    ).resolves.toBeUndefined();

    expect(mocks.bumpSessionVersion).toHaveBeenCalledWith("u1");
    expect(mocks.clearRecoveryCodesForDisplay).toHaveBeenCalled();
  });
});
