import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    maintenanceModeSetting: { findUnique: mocks.findUnique },
  },
}));

vi.mock("@/lib/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: mocks.logError,
  },
}));

import {
  MAINTENANCE_CACHE_TTL_MS,
  invalidateMaintenanceCache,
  readMaintenanceState,
} from "./maintenance-state";

const row = {
  enabled: true,
  message: "Planlagt vedlikehold",
  plannedEndAt: new Date("2030-01-01T12:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedById: "admin-1",
};

beforeEach(() => {
  vi.clearAllMocks();
  invalidateMaintenanceCache();
});

describe("readMaintenanceState", () => {
  it("lar MAINTENANCE_MODE overstyre DB og leser ikke databasen", async () => {
    mocks.findUnique.mockResolvedValue({ ...row, enabled: false });
    const state = await readMaintenanceState({
      env: { MAINTENANCE_MODE: "true" },
    });
    expect(state).toMatchObject({
      enabled: true,
      source: "env",
      envOverride: true,
    });
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("følger DB-innstillingen når miljøvariabelen ikke er satt", async () => {
    mocks.findUnique.mockResolvedValue(row);
    const state = await readMaintenanceState({ env: {} });
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { id: "default" },
      select: {
        enabled: true,
        message: true,
        plannedEndAt: true,
        updatedAt: true,
        updatedById: true,
      },
    });
    expect(state).toMatchObject({
      enabled: true,
      source: "database",
      envOverride: false,
      dbEnabled: true,
      message: "Planlagt vedlikehold",
      plannedEndAt: "2030-01-01T12:00:00.000Z",
      updatedById: "admin-1",
    });
  });

  it("er av når raden mangler eller er deaktivert", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await readMaintenanceState({ env: {} })).toMatchObject({
      enabled: false,
      source: "none",
    });
    invalidateMaintenanceCache();
    mocks.findUnique.mockResolvedValue({ ...row, enabled: false });
    expect(await readMaintenanceState({ env: {} })).toMatchObject({
      enabled: false,
      dbEnabled: false,
    });
  });

  it("feiler åpent når databasen ikke svarer", async () => {
    mocks.findUnique.mockRejectedValue(new Error("db nede"));
    const state = await readMaintenanceState({ env: {} });
    expect(state).toMatchObject({ enabled: false, source: "none" });
    expect(mocks.logError).toHaveBeenCalledWith(
      expect.stringContaining("Vedlikeholdsmodus"),
      expect.objectContaining({ error: "db nede" }),
    );
  });

  it("bruker kort prosesscache og kan tvinges fersk", async () => {
    const t0 = 1_000_000;
    mocks.findUnique.mockResolvedValue(row);
    const first = await readMaintenanceState({ env: {}, now: t0 });
    expect(first.enabled).toBe(true);

    // Innenfor TTL-en skal forrige svar gjenbrukes uten DB-kall.
    mocks.findUnique.mockResolvedValue({ ...row, enabled: false });
    const cached = await readMaintenanceState({
      env: {},
      now: t0 + MAINTENANCE_CACHE_TTL_MS - 1,
    });
    expect(cached.enabled).toBe(true);
    expect(mocks.findUnique).toHaveBeenCalledTimes(1);

    // Etter TTL-en leses databasen på nytt.
    const refreshed = await readMaintenanceState({
      env: {},
      now: t0 + MAINTENANCE_CACHE_TTL_MS,
    });
    expect(refreshed.enabled).toBe(false);
    expect(mocks.findUnique).toHaveBeenCalledTimes(2);

    // fresh hopper over cachen; invalidering tømmer den.
    mocks.findUnique.mockResolvedValue(row);
    const forced = await readMaintenanceState({ env: {}, fresh: true, now: t0 });
    expect(forced.enabled).toBe(true);
    invalidateMaintenanceCache();
    expect(mocks.findUnique).toHaveBeenCalledTimes(3);
  });

  it("prøver databasen igjen etter en feil når cachen er ugyldig", async () => {
    mocks.findUnique.mockRejectedValueOnce(new Error("kort feil"));
    expect((await readMaintenanceState({ env: {}, now: 1 })).enabled).toBe(false);
    mocks.findUnique.mockResolvedValue(row);
    const fresh = await readMaintenanceState({ env: {}, fresh: true, now: 2 });
    expect(fresh.enabled).toBe(true);
  });
});
