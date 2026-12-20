import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  requireModule: vi.fn(async () => true),
  audit: vi.fn(async () => undefined),
  prisma: {
    inventorySerial: { findMany: vi.fn() },
    stockMovement: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));

import {
  markSerialsOutbound,
  parseTrackingList,
  pickLotsForReturn,
  pickSerialsForReturn,
  prepareMovementTracking,
  registerSerialsOnReceipt,
  restoreSerials,
  searchTracking,
  TRACKING_ERROR_CODES,
} from "./inventory-tracking";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "user-1",
    name: "Kari Kontor",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    permissionsCustomized: true,
    permissions: ["equipment.view", "equipment.manage"],
    roleDefinition: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.prisma.inventorySerial.findMany.mockResolvedValue([]);
  mocks.prisma.stockMovement.findMany.mockResolvedValue([]);
});

describe("sporing – parsing og validering", () => {
  it("deler, trimmer og dedupliserer serienumre fra skjema", () => {
    expect(parseTrackingList("SN-1, SN-2\nSN-1; SN-3")).toEqual([
      "SN-1",
      "SN-2",
      "SN-3",
    ]);
    expect(parseTrackingList(["A", "B, A"])).toEqual(["A", "B"]);
    expect(parseTrackingList("")).toEqual([]);
  });

  it("krever serienummer når serialTracking er på", () => {
    const result = prepareMovementTracking({
      item: { serialTracking: true, lotTracking: false },
      quantity: 1,
      tracking: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("invalid");
      expect(result.details).toMatchObject({
        code: TRACKING_ERROR_CODES.serialRequired,
      });
    }
  });

  it("avviser feil antall serienumre og negative mengder", () => {
    const mismatch = prepareMovementTracking({
      item: { serialTracking: true },
      quantity: 2,
      tracking: { serialNumbers: "SN-1" },
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) {
      expect(mismatch.details).toMatchObject({
        code: TRACKING_ERROR_CODES.serialCountMismatch,
      });
    }
    const negative = prepareMovementTracking({
      item: {},
      quantity: -1,
      tracking: {},
    });
    expect(negative.ok).toBe(false);
  });

  it("krever lotnummer når lotTracking er på", () => {
    const result = prepareMovementTracking({
      item: { lotTracking: true },
      quantity: 5,
      tracking: { serialNumbers: ["A", "B"] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: TRACKING_ERROR_CODES.lotRequired,
      });
    }
    const okResult = prepareMovementTracking({
      item: { lotTracking: true, serialTracking: true },
      quantity: 2,
      tracking: { serialNumbers: "SN-1,SN-2", lotNumbers: "LOT-1", expiryDate: "2027-01-31" },
    });
    expect(okResult.ok).toBe(true);
    if (okResult.ok) {
      expect(okResult.data.serialNumbers).toEqual(["SN-1", "SN-2"]);
      expect(okResult.data.lotNumbers).toEqual(["LOT-1"]);
      expect(okResult.data.expiryDate?.toISOString().slice(0, 10)).toBe("2027-01-31");
    }
  });

  it("avviser ugyldig utløpsdato", () => {
    const result = prepareMovementTracking({
      item: {},
      quantity: 1,
      tracking: { expiryDate: "01.01.2027" },
    });
    expect(result.ok).toBe(false);
  });
});

describe("sporing – serieregister", () => {
  it("avviser duplikat serienummer for samme vare", async () => {
    const tx = {
      inventorySerial: {
        findMany: vi.fn(async () => [{ serialNumber: "SN-1" }]),
        create: vi.fn(),
      },
    };
    const result = await registerSerialsOnReceipt(tx as never, {
      itemId: "item-1",
      locationId: "loc-1",
      item: { serialTracking: true },
      quantity: 2,
      tracking: { serialNumbers: ["SN-1", "SN-2"], lotNumbers: [], expiryDate: null },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: TRACKING_ERROR_CODES.serialDuplicate,
      });
    }
    expect(tx.inventorySerial.create).not.toHaveBeenCalled();
  });

  it("oppretter serier med status IN_STOCK og lokasjon", async () => {
    const tx = {
      inventorySerial: {
        findMany: vi.fn(async () => []),
        create: vi.fn(async () => ({ id: "s" })),
      },
    };
    const result = await registerSerialsOnReceipt(tx as never, {
      itemId: "item-1",
      locationId: "loc-1",
      item: { serialTracking: true, lotTracking: true },
      quantity: 2,
      tracking: { serialNumbers: ["SN-1", "SN-2"], lotNumbers: ["LOT-A"], expiryDate: null },
      purchaseOrderLineId: "line-1",
    });
    expect(result).toEqual({ ok: true, data: { created: 2 } });
    expect(tx.inventorySerial.create).toHaveBeenCalledTimes(2);
    expect(tx.inventorySerial.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          serialNumber: "SN-1",
          lotNumber: "LOT-A",
          status: "IN_STOCK",
          locationId: "loc-1",
          purchaseOrderLineId: "line-1",
        }),
      }),
    );
  });

  it("avviser uttak av serie som mangler eller ligger annen lokasjon", async () => {
    const tx = {
      inventorySerial: {
        findMany: vi.fn(async () => [
          { id: "s1", serialNumber: "SN-1", locationId: "loc-other" },
        ]),
        updateMany: vi.fn(),
      },
    };
    const result = await markSerialsOutbound(tx as never, {
      itemId: "item-1",
      locationId: "loc-1",
      item: { serialTracking: true },
      serialNumbers: ["SN-1", "SN-2"],
      status: "CONSUMED",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: TRACKING_ERROR_CODES.serialNotFound,
        missing: ["SN-2"],
        wrongLocation: ["SN-1"],
      });
    }
    expect(tx.inventorySerial.updateMany).not.toHaveBeenCalled();
  });

  it("merker serie som forbrukt og setter workOrderId", async () => {
    const tx = {
      inventorySerial: {
        findMany: vi.fn(async () => [
          { id: "s1", serialNumber: "SN-1", locationId: "loc-1" },
        ]),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    };
    const result = await markSerialsOutbound(tx as never, {
      itemId: "item-1",
      locationId: "loc-1",
      item: { serialTracking: true },
      serialNumbers: ["SN-1"],
      status: "CONSUMED",
      workOrderId: "wo-1",
    });
    expect(result).toEqual({ ok: true, data: { updated: 1 } });
    expect(tx.inventorySerial.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "CONSUMED", workOrderId: "wo-1" },
      }),
    );
  });

  it("gjenoppretter serier ved kansellering og avviser for lite lager ved retur", async () => {
    const tx = {
      inventorySerial: {
        updateMany: vi.fn(async () => ({ count: 1 })),
        findMany: vi.fn(async () => [{ serialNumber: "SN-1" }]),
      },
    };
    expect(
      await restoreSerials(tx as never, {
        itemId: "item-1",
        locationId: "loc-1",
        serialNumbers: ["SN-1"],
      }),
    ).toBe(1);
    const picked = await pickSerialsForReturn(tx as never, {
      itemId: "item-1",
      locationId: "loc-1",
      quantity: 2,
    });
    expect(picked.ok).toBe(false);
    if (!picked.ok) {
      expect(picked.details).toMatchObject({
        code: TRACKING_ERROR_CODES.serialRequired,
      });
    }
  });

  it("krever lotnummer for retur når ingen mottatte lots finnes", async () => {
    const tx = {
      stockMovement: { findMany: vi.fn(async () => []) },
    };
    const result = await pickLotsForReturn(tx as never, {
      itemId: "item-1",
      locationId: "loc-1",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: TRACKING_ERROR_CODES.lotRequired,
      });
    }
  });
});

describe("sporing – søk og tilgang", () => {
  it("avviser søk uten equipment.view", async () => {
    const result = await searchTracking(
      actor({ permissions: ["equipment.manage"] }),
      { q: "SN-1" },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("forbidden");
  });

  it("gir 404 når inventory-modulen er av", async () => {
    mocks.requireModule.mockResolvedValue(false);
    const result = await searchTracking(actor(), { q: "SN-1" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });

  it("begrenser treff til egen avdeling og returnerer tomt for tomt søk", async () => {
    const empty = await searchTracking(actor(), { q: "  " });
    expect(empty.ok).toBe(true);
    expect(mocks.prisma.inventorySerial.findMany).not.toHaveBeenCalled();

    mocks.prisma.inventorySerial.findMany.mockResolvedValue([
      {
        id: "s1",
        serialNumber: "SN-1",
        lotNumber: "L1",
        status: "IN_STOCK",
        inventoryItemId: "item-1",
        locationId: "loc-1",
        purchaseOrderLineId: "line-1",
        workOrderId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        inventoryItem: { sku: "SKU-1", name: "Vare" },
        location: { name: "Hovedlager" },
      },
    ]);
    mocks.prisma.stockMovement.findMany.mockResolvedValue([]);
    const result = await searchTracking(actor(), { q: "SN-1" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.serials).toHaveLength(1);
      expect(result.data.serials[0].sku).toBe("SKU-1");
    }
    const serialCall = mocks.prisma.inventorySerial.findMany.mock.calls.at(-1)?.[0] as {
      where: { AND: Array<Record<string, unknown>> };
    };
    expect(serialCall.where.AND[0]).toEqual({ location: { departmentId: "dep-a" } });

    await searchTracking(actor({ role: "ADMIN" }), { q: "SN-1" });
    const adminCall = mocks.prisma.inventorySerial.findMany.mock.calls.at(-1)?.[0] as {
      where: { AND: Array<Record<string, unknown>> };
    };
    expect(adminCall.where.AND[0]).toEqual({ location: {} });
  });
});
