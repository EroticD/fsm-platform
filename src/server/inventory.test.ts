import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  createLocation: vi.fn(),
  transaction: vi.fn(),
  audit: vi.fn(async () => undefined),
  requireModule: vi.fn(async () => true),
  getDefaultDepartmentId: vi.fn(async () => "dep-default"),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    inventoryLocation: { create: mocks.createLocation },
    $transaction: mocks.transaction,
  },
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/lib/departments", () => ({
  getDefaultDepartmentId: mocks.getDefaultDepartmentId,
}));

import { createInventoryLocation } from "./inventory";

const admin: ServiceActor = {
  id: "admin-1",
  name: "Ada Administrator",
  email: "ada@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
  customerId: null,
  contactId: null,
  permissions: null,
  permissionsCustomized: false,
  roleDefinition: null,
};

const office: ServiceActor = {
  id: "office-1",
  name: "Ola Kontor",
  email: "ola@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-office",
  customerId: null,
  contactId: null,
  permissions: ["equipment.view", "equipment.manage"],
  permissionsCustomized: true,
  roleDefinition: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.getDefaultDepartmentId.mockResolvedValue("dep-default");
  mocks.createLocation.mockImplementation(
    async ({ data }: { data: { name: string } }) => ({
      id: "loc-1",
      name: data.name,
    }),
  );
  mocks.transaction.mockImplementation(
    async (
      callback: (tx: {
        inventoryLocation: { create: typeof mocks.createLocation };
      }) => unknown,
    ) =>
      callback({
        inventoryLocation: { create: mocks.createLocation },
      }),
  );
});

describe("createInventoryLocation", () => {
  it("lar en administrator uten avdeling bruke standardavdelingen", async () => {
    const result = await createInventoryLocation(admin, { name: "Hovedlager" });

    expect(result.ok).toBe(true);
    expect(mocks.getDefaultDepartmentId).toHaveBeenCalledTimes(1);
    expect(mocks.createLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Hovedlager",
          departmentId: "dep-default",
        }),
      }),
    );
  });

  it("bruker avdelingen administratoren velger", async () => {
    const result = await createInventoryLocation(admin, {
      name: "Filiallager",
      departmentId: "dep-valgt",
    });

    expect(result.ok).toBe(true);
    expect(mocks.getDefaultDepartmentId).not.toHaveBeenCalled();
    expect(mocks.createLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ departmentId: "dep-valgt" }),
      }),
    );
  });

  it("bruker egen avdeling for kontor og overser valgt avdeling", async () => {
    const result = await createInventoryLocation(office, {
      name: "Kontorlager",
      departmentId: "dep-andre",
    });

    expect(result.ok).toBe(true);
    expect(mocks.getDefaultDepartmentId).not.toHaveBeenCalled();
    expect(mocks.createLocation).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ departmentId: "dep-office" }),
      }),
    );
  });

  it("gjetter ikke avdeling for kontor uten egen avdeling", async () => {
    const result = await createInventoryLocation(
      { ...office, departmentId: null },
      { name: "Uten avdeling" },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("invalid");
    }
    expect(mocks.getDefaultDepartmentId).not.toHaveBeenCalled();
    expect(mocks.createLocation).not.toHaveBeenCalled();
  });
});
