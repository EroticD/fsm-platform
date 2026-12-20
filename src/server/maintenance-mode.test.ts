import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "@/server/actor";

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  invalidate: vi.fn(),
  findUnique: vi.fn(),
  txFindUnique: vi.fn(),
  txUpsert: vi.fn(),
}));

vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/maintenance-state", () => ({
  invalidateMaintenanceCache: mocks.invalidate,
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    maintenanceModeSetting: { findUnique: mocks.findUnique },
    $transaction: vi.fn(async (run: (tx: unknown) => unknown) =>
      run({
        maintenanceModeSetting: {
          findUnique: mocks.txFindUnique,
          upsert: mocks.txUpsert,
        },
      }),
    ),
  },
}));

import {
  canManageMaintenanceMode,
  getMaintenanceModeView,
  setMaintenanceMode,
} from "./maintenance-mode";

const admin: ServiceActor = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
  permissionsCustomized: false,
  permissions: null,
  roleDefinition: null,
};

const office: ServiceActor = { ...admin, id: "office-1", role: "OFFICE" };
const inactiveAdmin: ServiceActor = { ...admin, isActive: false };

const savedRow = {
  enabled: true,
  message: "Viktig",
  plannedEndAt: new Date("2030-01-01T12:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedById: "admin-1",
};

const originalEnv = process.env.MAINTENANCE_MODE;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.MAINTENANCE_MODE;
  mocks.findUnique.mockResolvedValue(null);
  mocks.txFindUnique.mockResolvedValue({ ...savedRow, enabled: false, message: null, plannedEndAt: null });
  mocks.txUpsert.mockResolvedValue(savedRow);
});

afterEach(() => {
  if (originalEnv === undefined) delete process.env.MAINTENANCE_MODE;
  else process.env.MAINTENANCE_MODE = originalEnv;
});

describe("autorisasjon", () => {
  it("krever aktiv ADMIN med settings.manage", () => {
    expect(canManageMaintenanceMode(admin)).toBe(true);
    expect(canManageMaintenanceMode(office)).toBe(false);
    expect(canManageMaintenanceMode(inactiveAdmin)).toBe(false);
  });

  it("avviser ikke-admin uten å lese eller skrive", async () => {
    await expect(getMaintenanceModeView(office)).resolves.toMatchObject({
      ok: false,
      reason: "forbidden",
    });
    await expect(
      setMaintenanceMode(office, { enabled: true }),
    ).resolves.toMatchObject({ ok: false, reason: "forbidden" });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.txUpsert).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});

describe("getMaintenanceModeView", () => {
  it("viser effektiv tilstand og DB-feltene for administrator", async () => {
    mocks.findUnique.mockResolvedValue(savedRow);
    const result = await getMaintenanceModeView(admin);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      enabled: true,
      dbEnabled: true,
      envOverride: false,
      envVariable: "MAINTENANCE_MODE",
      message: "Viktig",
      plannedEndAt: "2030-01-01T12:00:00.000Z",
      updatedById: "admin-1",
    });
    expect(result.data.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("viser env-overstyring mens DB-verdien fortsatt redigeres", async () => {
    process.env.MAINTENANCE_MODE = "true";
    mocks.findUnique.mockResolvedValue({ ...savedRow, enabled: false });
    const result = await getMaintenanceModeView(admin);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      enabled: true,
      dbEnabled: false,
      envOverride: true,
      message: "Viktig",
    });
  });
});

describe("setMaintenanceMode", () => {
  it("lagrer melding og planlagt sluttid og reviserer på-slag", async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const result = await setMaintenanceMode(admin, {
      enabled: true,
      message: "  Viktig  ",
      plannedEndAt: future,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({ enabled: true, message: "Viktig" });
    }

    expect(mocks.txUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "default" },
        update: expect.objectContaining({
          enabled: true,
          message: "Viktig",
          plannedEndAt: new Date(future),
          updatedById: "admin-1",
        }),
        create: expect.objectContaining({
          id: "default",
          enabled: true,
          message: "Viktig",
          plannedEndAt: new Date(future),
          updatedById: "admin-1",
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entityType: "MaintenanceModeSetting",
        entityId: "default",
        action: "Slått på vedlikeholdsmodus",
        actionCode: "maintenance.mode.updated",
        actor: expect.objectContaining({ id: "admin-1" }),
        metadata: expect.objectContaining({
          enabled: true,
          previousEnabled: false,
          message: "Viktig",
          plannedEndAt: new Date(future).toISOString(),
        }),
      }),
    );
    expect(mocks.invalidate).toHaveBeenCalled();
  });

  it("reviserer av-slag med forrige tilstand", async () => {
    mocks.txUpsert.mockResolvedValue({ ...savedRow, enabled: false });
    const result = await setMaintenanceMode(admin, {
      enabled: false,
      message: "",
      plannedEndAt: null,
    });
    expect(result.ok).toBe(true);
    expect(mocks.txUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          enabled: false,
          message: null,
          plannedEndAt: null,
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: "Slått av vedlikeholdsmodus",
        actionCode: "maintenance.mode.updated",
        metadata: expect.objectContaining({
          enabled: false,
          previousEnabled: false,
          message: null,
          plannedEndAt: null,
        }),
      }),
    );
  });

  it("avviser ugyldig input før transaksjonen", async () => {
    const cases: Array<[unknown, string]> = [
      [null, "maintenance.invalidInput"],
      [{ enabled: "ja" }, "maintenance.invalidEnabled"],
      [{ enabled: true, message: 42 }, "maintenance.invalidMessage"],
      [{ enabled: true, message: "x".repeat(501) }, "maintenance.messageTooLong"],
      [{ enabled: true, plannedEndAt: "tull" }, "maintenance.invalidPlannedEnd"],
      [
        { enabled: true, plannedEndAt: "2020-01-01T00:00:00.000Z" },
        "maintenance.plannedEndInPast",
      ],
    ];
    for (const [input, code] of cases) {
      const result = await setMaintenanceMode(admin, input);
      expect(result.ok, code).toBe(false);
      if (!result.ok) {
        expect(result.reason).toBe("invalid");
        expect(result.details).toMatchObject({ code });
      }
    }
    expect(mocks.txUpsert).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();

    const tooLong = await setMaintenanceMode(admin, {
      enabled: true,
      message: "x".repeat(501),
    });
    if (!tooLong.ok) {
      expect(tooLong.details).toMatchObject({ max: 500 });
    }
  });

  it("lar miljøvariabelen vinne over lagret av-slag", async () => {
    process.env.MAINTENANCE_MODE = "true";
    mocks.txUpsert.mockResolvedValue({ ...savedRow, enabled: false });
    const result = await setMaintenanceMode(admin, { enabled: false });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        enabled: true,
        envOverride: true,
        dbEnabled: false,
      });
    }
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "Slått av vedlikeholdsmodus" }),
    );
  });
});
