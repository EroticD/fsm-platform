import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  audit: vi.fn(async () => undefined),
  requireModule: vi.fn(async () => true),
  lockStockLevel: vi.fn(async () => 10),
}));

vi.mock("@/lib/prisma", () => ({
  default: { $transaction: mocks.transaction },
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/server/inventory", () => ({ lockStockLevel: mocks.lockStockLevel }));

import {
  completeStockCount,
  createStockCount,
  lockStockCount,
  recordStockCountLine,
  startStockCount,
} from "./stock-counts";

const office: ServiceActor = {
  id: "office-1",
  name: "Ola Kontor",
  email: "ola@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-1",
  customerId: null,
  contactId: null,
  permissions: ["equipment.view", "equipment.manage"],
  permissionsCustomized: true,
  roleDefinition: null,
};

const viewer: ServiceActor = {
  ...office,
  id: "viewer-1",
  permissions: ["equipment.view"],
};

function withTransaction<Tx>(tx: Tx) {
  mocks.transaction.mockImplementation(
    async (callback: (client: Tx) => unknown) => callback(tx),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.lockStockLevel.mockResolvedValue(10);
  mocks.audit.mockResolvedValue(undefined);
});

describe("createStockCount", () => {
  it("genererer linjer fra StockLevel med expectedQty og tellenummer", async () => {
    const create = vi.fn(async ({ data }: { data: unknown }) => ({
      id: "count-1",
      countNumber: (data as { countNumber: string }).countNumber,
    }));
    const tx = {
      inventoryLocation: {
        findFirst: vi.fn(async () => ({
          id: "loc-1",
          name: "Hovedlager",
          departmentId: "dep-1",
          isActive: true,
        })),
      },
      stockLevel: {
        findMany: vi.fn(async () => [
          { itemId: "item-1", quantity: 5 },
          { itemId: "item-2", quantity: 2.5 },
        ]),
      },
      stockCount: {
        findFirst: vi.fn(async () => null),
        create,
      },
    };
    withTransaction(tx);

    const result = await createStockCount(office, {
      locationId: "loc-1",
      notes: "  Høsttelling  ",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.countNumber).toMatch(/^TL-\d{4}-00001$/);
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          locationId: "loc-1",
          notes: "Høsttelling",
          createdById: "office-1",
          createdByName: "Ola Kontor",
          lines: {
            create: [
              { itemId: "item-1", expectedQty: 5 },
              { itemId: "item-2", expectedQty: 2.5 },
            ],
          },
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        entityType: "StockCount",
        actionCode: "stockCount.created",
        departmentId: "dep-1",
      }),
    );
  });

  it("avviser bruker uten lagerrettighet", async () => {
    const result = await createStockCount(viewer, { locationId: "loc-1" });

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("avviser lokasjon utenfor egen avdeling og lokasjon uten beholdning", async () => {
    const tx = {
      inventoryLocation: { findFirst: vi.fn(async () => null) },
    };
    withTransaction(tx);
    const denied = await createStockCount(office, { locationId: "loc-other" });
    expect(denied).toEqual({ ok: false, reason: "not_found" });

    const txEmpty = {
      inventoryLocation: {
        findFirst: vi.fn(async () => ({
          id: "loc-1",
          name: "Hovedlager",
          departmentId: "dep-1",
          isActive: true,
        })),
      },
      stockLevel: { findMany: vi.fn(async () => []) },
    };
    withTransaction(txEmpty);
    const empty = await createStockCount(office, { locationId: "loc-1" });
    expect(empty).toMatchObject({
      ok: false,
      reason: "invalid",
      details: { code: "stockCount.noLines" },
    });
  });
});

describe("startStockCount og recordStockCountLine", () => {
  it("starter tellingen og går fra DRAFT til COUNTING", async () => {
    const update = vi.fn(async () => undefined);
    const tx = {
      stockCount: {
        findFirst: vi.fn(async () => ({
          id: "count-1",
          countNumber: "TL-2026-00001",
          status: "DRAFT",
          locationId: "loc-1",
          location: { name: "Hovedlager", departmentId: "dep-1" },
        })),
        update,
      },
    };
    withTransaction(tx);

    const result = await startStockCount(office, "count-1");

    expect(result).toEqual({
      ok: true,
      data: { id: "count-1", status: "COUNTING", alreadyStarted: false },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "count-1" },
      data: { status: "COUNTING", startedAt: expect.any(Date) },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actionCode: "stockCount.started" }),
    );
  });

  it("beregner differenceQty og lagrer countedQty per linje", async () => {
    const update = vi.fn(async () => undefined);
    const tx = {
      stockCount: {
        findFirst: vi.fn(async () => ({
          id: "count-1",
          countNumber: "TL-2026-00001",
          status: "COUNTING",
          locationId: "loc-1",
          location: { name: "Hovedlager", departmentId: "dep-1" },
        })),
      },
      stockCountLine: {
        findFirst: vi.fn(async () => ({
          id: "line-1",
          itemId: "item-1",
          expectedQty: 10,
          item: { sku: "SKU-1", name: "Vare", unit: "stk" },
        })),
        update,
      },
    };
    withTransaction(tx);

    const result = await recordStockCountLine(office, {
      countId: "count-1",
      lineId: "line-1",
      countedQty: "7",
      comment: "Mangler to",
    });

    expect(result).toEqual({
      ok: true,
      data: { lineId: "line-1", countedQty: 7, differenceQty: -3 },
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "line-1" },
      data: {
        countedQty: 7,
        differenceQty: -3,
        comment: "Mangler to",
        countedById: "office-1",
        countedAt: expect.any(Date),
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        actionCode: "stockCount.line.recorded",
        metadata: expect.objectContaining({
          expectedQty: 10,
          countedQty: 7,
          differenceQty: -3,
        }),
      }),
    );
  });

  it("avviser registrering etter at tellingen er fullført eller låst", async () => {
    for (const status of ["COMPLETED", "LOCKED"] as const) {
      const tx = {
        stockCount: {
          findFirst: vi.fn(async () => ({
            id: "count-1",
            countNumber: "TL-2026-00001",
            status,
            locationId: "loc-1",
            location: { name: "Hovedlager", departmentId: "dep-1" },
          })),
        },
        stockCountLine: { update: vi.fn() },
      };
      withTransaction(tx);

      const result = await recordStockCountLine(office, {
        countId: "count-1",
        lineId: "line-1",
        countedQty: "3",
      });

      expect(result).toMatchObject({
        ok: false,
        reason: "conflict",
        details: { code: "stockCount.locked" },
      });
      expect(tx.stockCountLine.update).not.toHaveBeenCalled();
    }
  });

  it("avviser negativ talt mengde", async () => {
    const result = await recordStockCountLine(office, {
      countId: "count-1",
      lineId: "line-1",
      countedQty: "-2",
    });
    expect(result).toMatchObject({
      ok: false,
      reason: "invalid",
      details: { code: "stockCount.invalidInput" },
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});

describe("completeStockCount", () => {
  it("justerer avvik, oppdaterer StockLevel og er idempotent ved gjentatt kall", async () => {
    const state = { status: "COUNTING" as "COUNTING" | "COMPLETED" | "LOCKED" };
    const updateMany = vi.fn(
      async ({ data }: { data: { status: "COMPLETED" | "LOCKED" } }) => {
        if (state.status !== "COUNTING") return { count: 0 };
        state.status = data.status;
        return { count: 1 };
      },
    );
    const stockLevelUpdate = vi.fn(async () => undefined);
    const stockMovementCreate = vi.fn(async () => undefined);
    const tx = {
      stockCount: {
        findFirst: vi.fn(async () => ({
          id: "count-1",
          countNumber: "TL-2026-00001",
          status: state.status,
          locationId: "loc-1",
          location: { name: "Hovedlager", departmentId: "dep-1" },
          lines: [
            {
              id: "line-1",
              itemId: "item-1",
              expectedQty: 10,
              countedQty: 7,
              differenceQty: -3,
              comment: "Manko",
              item: { sku: "SKU-1", name: "Vare", unit: "stk" },
            },
            {
              id: "line-2",
              itemId: "item-2",
              expectedQty: 5,
              countedQty: 5,
              differenceQty: 0,
              comment: null,
              item: { sku: "SKU-2", name: "Uendret", unit: "stk" },
            },
            {
              id: "line-3",
              itemId: "item-3",
              expectedQty: 2,
              countedQty: null,
              differenceQty: null,
              comment: null,
              item: { sku: "SKU-3", name: "Ikke talt", unit: "stk" },
            },
          ],
        })),
        updateMany,
        findUnique: vi.fn(async () => ({ status: state.status })),
      },
      stockLevel: { update: stockLevelUpdate },
      stockMovement: { create: stockMovementCreate },
    };
    withTransaction(tx);

    const first = await completeStockCount(office, "count-1", {
      reason: "Høsttelling",
    });

    expect(first).toEqual({
      ok: true,
      data: {
        id: "count-1",
        status: "COMPLETED",
        alreadyCompleted: false,
        adjustedLines: 1,
        adjustedQuantity: -3,
        uncountedLines: 1,
      },
    });
    expect(stockLevelUpdate).toHaveBeenCalledTimes(1);
    expect(stockLevelUpdate).toHaveBeenCalledWith({
      where: { itemId_locationId: { itemId: "item-1", locationId: "loc-1" } },
      data: { quantity: 7 },
    });
    expect(stockMovementCreate).toHaveBeenCalledTimes(1);
    expect(stockMovementCreate).toHaveBeenCalledWith({
      data: {
        itemId: "item-1",
        locationId: "loc-1",
        type: "ADJUST",
        quantity: -3,
        reason: "Høsttelling – Manko",
        userId: "office-1",
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actionCode: "stockCount.adjusted" }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actionCode: "stockCount.completed" }),
    );

    const second = await completeStockCount(office, "count-1", {
      reason: "Høsttelling",
    });

    expect(second).toEqual({
      ok: true,
      data: {
        id: "count-1",
        status: "COMPLETED",
        alreadyCompleted: true,
        adjustedLines: 0,
        adjustedQuantity: 0,
        uncountedLines: 0,
      },
    });
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(stockLevelUpdate).toHaveBeenCalledTimes(1);
    expect(stockMovementCreate).toHaveBeenCalledTimes(1);
  });

  it("avviser fullføring av utkast og krever lagerrettighet", async () => {
    const tx = {
      stockCount: {
        findFirst: vi.fn(async () => ({
          id: "count-1",
          countNumber: "TL-2026-00001",
          status: "DRAFT",
          locationId: "loc-1",
          location: { name: "Hovedlager", departmentId: "dep-1" },
          lines: [],
        })),
        updateMany: vi.fn(),
      },
    };
    withTransaction(tx);

    const draft = await completeStockCount(office, "count-1");
    expect(draft).toMatchObject({
      ok: false,
      reason: "conflict",
      details: { code: "stockCount.invalidTransition" },
    });
    expect(tx.stockCount.updateMany).not.toHaveBeenCalled();

    const denied = await completeStockCount(viewer, "count-1");
    expect(denied).toEqual({ ok: false, reason: "forbidden" });
  });
});

describe("lockStockCount", () => {
  it("låser en fullført telling og er idempotent", async () => {
    const state = { status: "COMPLETED" as "COMPLETED" | "LOCKED" };
    const updateMany = vi.fn(
      async ({ data }: { data: { status: "LOCKED" } }) => {
        if (state.status !== "COMPLETED") return { count: 0 };
        state.status = data.status;
        return { count: 1 };
      },
    );
    const tx = {
      stockCount: {
        findFirst: vi.fn(async () => ({
          id: "count-1",
          countNumber: "TL-2026-00001",
          status: state.status,
          locationId: "loc-1",
          location: { name: "Hovedlager", departmentId: "dep-1" },
        })),
        updateMany,
        findUnique: vi.fn(async () => ({ status: state.status })),
      },
    };
    withTransaction(tx);

    const first = await lockStockCount(office, "count-1");
    expect(first).toEqual({
      ok: true,
      data: { id: "count-1", status: "LOCKED", alreadyLocked: false },
    });
    const second = await lockStockCount(office, "count-1");
    expect(second).toEqual({
      ok: true,
      data: { id: "count-1", status: "LOCKED", alreadyLocked: true },
    });
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ actionCode: "stockCount.locked" }),
    );
  });
});
