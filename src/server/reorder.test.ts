import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  requireModule: vi.fn(async () => true),
  audit: vi.fn(async () => undefined),
  nextOrderNumber: vi.fn(async () => "PO-2026-00042"),
  prisma: {
    reorderRule: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    inventoryItem: { findUnique: vi.fn() },
    inventoryLocation: { findFirst: vi.fn(), findMany: vi.fn() },
    supplier: { findFirst: vi.fn() },
    stockLevel: { findUnique: vi.fn() },
    inventoryReservation: { aggregate: vi.fn() },
    purchaseOrderLine: { findFirst: vi.fn() },
    purchaseOrder: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/server/purchasing", () => ({
  nextOrderNumber: mocks.nextOrderNumber,
  purchaseOrderScope: (actor: ServiceActor) =>
    actor.role === "ADMIN" ? {} : { departmentId: actor.departmentId },
  supplierScope: (actor: ServiceActor) =>
    actor.role === "ADMIN"
      ? {}
      : {
          OR: [
            { departmentId: actor.departmentId },
            { departmentId: null },
          ],
        },
}));

import {
  createReorderRule,
  deleteReorderRule,
  evaluateReorderTrigger,
  listReorderRules,
  REORDER_COOLDOWN_MS,
  REORDER_ERROR_CODES,
  reorderRuleScope,
  runReorderJob,
  updateReorderRule,
} from "./reorder";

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

const now = new Date("2026-12-18T12:00:00.000Z");

function ruleFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "rule-1",
    inventoryItemId: "item-1",
    locationId: "loc-1",
    minQuantity: "5",
    reorderQuantity: "10",
    preferredSupplierId: "sup-1",
    isActive: true,
    autoApprove: false,
    lastTriggeredAt: null,
    inventoryItem: { sku: "SKU-1", name: "Skrue", active: true },
    location: {
      id: "loc-1",
      departmentId: "dep-a",
      isActive: true,
      name: "Hovedlager",
    },
    preferredSupplier: {
      id: "sup-1",
      active: true,
      departmentId: "dep-a",
      name: "Nordisk Verktøy",
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.nextOrderNumber.mockResolvedValue("PO-2026-00042");
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: unknown) => unknown) => callback(mocks.prisma),
  );
  mocks.prisma.reorderRule.findMany.mockResolvedValue([]);
  mocks.prisma.reorderRule.create.mockResolvedValue({ id: "rule-1" });
  mocks.prisma.reorderRule.update.mockResolvedValue({ id: "rule-1" });
  mocks.prisma.inventoryItem.findUnique.mockResolvedValue({
    id: "item-1",
    sku: "SKU-1",
    name: "Skrue",
    active: true,
  });
  mocks.prisma.inventoryLocation.findFirst.mockResolvedValue({
    id: "loc-1",
    isActive: true,
  });
  mocks.prisma.inventoryLocation.findMany.mockResolvedValue([
    { id: "loc-1", departmentId: "dep-a", isActive: true },
  ]);
  mocks.prisma.supplier.findFirst.mockResolvedValue({
    id: "sup-1",
    active: true,
  });
  mocks.prisma.stockLevel.findUnique.mockResolvedValue({ quantity: "3" });
  mocks.prisma.inventoryReservation.aggregate.mockResolvedValue({
    _sum: { quantity: null },
  });
  mocks.prisma.purchaseOrderLine.findFirst.mockResolvedValue(null);
  mocks.prisma.purchaseOrder.create.mockResolvedValue({
    id: "po-1",
    number: "PO-2026-00042",
  });
});

describe("etterfylling – ren triggerlogikk", () => {
  it("krever at beholdning er under minQuantity", () => {
    expect(
      evaluateReorderTrigger({
        available: 5,
        minQuantity: 5,
        lastTriggeredAt: null,
        now,
      }),
    ).toEqual({ eligible: false, reason: "aboveMin" });
    expect(
      evaluateReorderTrigger({
        available: 4.5,
        minQuantity: 5,
        lastTriggeredAt: null,
        now,
      }),
    ).toEqual({ eligible: true, reason: "ok" });
  });

  it("håndhever cooldown via lastTriggeredAt", () => {
    const recent = new Date(now.getTime() - 60_000);
    expect(
      evaluateReorderTrigger({
        available: 0,
        minQuantity: 5,
        lastTriggeredAt: recent,
        now,
      }),
    ).toEqual({ eligible: false, reason: "cooldown" });
    const old = new Date(now.getTime() - REORDER_COOLDOWN_MS - 1);
    expect(
      evaluateReorderTrigger({
        available: 0,
        minQuantity: 5,
        lastTriggeredAt: old,
        now,
      }),
    ).toEqual({ eligible: true, reason: "ok" });
    expect(
      evaluateReorderTrigger({
        available: 0,
        minQuantity: -1,
        lastTriggeredAt: null,
        now,
      }),
    ).toEqual({ eligible: false, reason: "invalid" });
  });

  it("begrenser regelvisning til egen avdeling og felles regler", () => {
    expect(reorderRuleScope(actor())).toEqual({
      OR: [
        { locationId: null },
        { location: { departmentId: "dep-a" } },
      ],
    });
    expect(reorderRuleScope(actor({ role: "ADMIN" }))).toEqual({});
    expect(reorderRuleScope(actor({ departmentId: null }))).toEqual({
      id: { in: [] },
    });
  });
});

describe("etterfylling – CRUD, tilgang og validering", () => {
  it("avviser oppretting uten equipment.manage", async () => {
    const denied = await createReorderRule(
      actor({ permissions: ["equipment.view"] }),
      { itemId: "item-1", minQuantity: "5", reorderQuantity: "10" },
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe("forbidden");
    expect(mocks.prisma.reorderRule.create).not.toHaveBeenCalled();
  });

  it("avviser negative minQuantity og null reorderQuantity", async () => {
    const negative = await createReorderRule(actor(), {
      itemId: "item-1",
      minQuantity: "-1",
      reorderQuantity: "10",
    });
    expect(negative.ok).toBe(false);
    if (!negative.ok) {
      expect(negative.details).toMatchObject({
        code: REORDER_ERROR_CODES.invalidQuantity,
      });
    }
    const zero = await createReorderRule(actor(), {
      itemId: "item-1",
      minQuantity: "0",
      reorderQuantity: "0",
    });
    expect(zero.ok).toBe(false);
  });

  it("oppretter regel med avdeling og reviderer", async () => {
    const result = await createReorderRule(actor(), {
      itemId: "item-1",
      locationId: "loc-1",
      minQuantity: "5",
      reorderQuantity: "10",
      preferredSupplierId: "sup-1",
      autoApprove: "true",
    });
    expect(result).toEqual({ ok: true, data: { id: "rule-1" } });
    expect(mocks.prisma.reorderRule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          inventoryItemId: "item-1",
          minQuantity: "5.000",
          reorderQuantity: "10.000",
          autoApprove: true,
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "ReorderRule",
        actionCode: "purchasing.reorder.rule_created",
      }),
    );
  });

  it("håndhever unik regel per vare", async () => {
    mocks.prisma.reorderRule.create.mockRejectedValue({ code: "P2002" });
    const result = await createReorderRule(actor(), {
      itemId: "item-1",
      locationId: "loc-1",
      minQuantity: "5",
      reorderQuantity: "10",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("conflict");
      expect(result.details).toMatchObject({
        code: REORDER_ERROR_CODES.duplicateRule,
      });
    }
  });

  it("oppdaterer og sletter regel innenfor avdelingssperren", async () => {
    mocks.prisma.reorderRule.findFirst.mockResolvedValue({
      id: "rule-1",
      inventoryItemId: "item-1",
      locationId: "loc-1",
      minQuantity: "5",
      reorderQuantity: "10",
      preferredSupplierId: null,
      isActive: true,
      autoApprove: false,
      inventoryItem: { sku: "SKU-1", name: "Skrue" },
    });
    const updated = await updateReorderRule(actor(), {
      id: "rule-1",
      minQuantity: "7",
    });
    expect(updated).toEqual({ ok: true, data: { id: "rule-1" } });
    expect(mocks.prisma.reorderRule.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ minQuantity: "7.000" }),
      }),
    );

    mocks.prisma.reorderRule.delete.mockResolvedValue({ id: "rule-1" });
    const deleted = await deleteReorderRule(actor(), "rule-1");
    expect(deleted).toEqual({ ok: true, data: { id: "rule-1" } });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.reorder.rule_deleted" }),
    );
  });

  it("lister regler med varer, lokasjon og leverandør", async () => {
    mocks.prisma.reorderRule.findMany.mockResolvedValue([
      {
        id: "rule-1",
        inventoryItemId: "item-1",
        locationId: "loc-1",
        minQuantity: "5",
        reorderQuantity: "10",
        preferredSupplierId: "sup-1",
        isActive: true,
        autoApprove: false,
        lastTriggeredAt: null,
        inventoryItem: { sku: "SKU-1", name: "Skrue", unit: "stk" },
        location: { name: "Hovedlager" },
        preferredSupplier: { name: "Nordisk Verktøy" },
      },
    ]);
    const result = await listReorderRules(actor());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.rules[0]).toMatchObject({
        sku: "SKU-1",
        minQuantity: 5,
        preferredSupplierName: "Nordisk Verktøy",
      });
    }
  });
});

describe("etterfylling – jobb, idempotens og duplikat åpne ordrer", () => {
  it("avviser jobb uten equipment.manage og når modulen er av", async () => {
    const denied = await runReorderJob(
      actor({ permissions: ["equipment.view"] }),
      { now },
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe("forbidden");

    mocks.requireModule.mockResolvedValue(false);
    const off = await runReorderJob(actor(), { now });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.reason).toBe("not_found");
  });

  it("lager utkast til innkjøpsordre under minQuantity og setter lastTriggeredAt", async () => {
    const rule = ruleFixture();
    const mutableRule = rule as unknown as { lastTriggeredAt: Date | null };
    mocks.prisma.reorderRule.findMany.mockResolvedValue([{ id: "rule-1" }]);
    mocks.prisma.reorderRule.findFirst.mockResolvedValue(rule);
    mocks.prisma.reorderRule.update.mockImplementation(
      async ({ data }: { data: { lastTriggeredAt?: Date } }) => {
        mutableRule.lastTriggeredAt = data.lastTriggeredAt ?? null;
        return { id: "rule-1" };
      },
    );

    const result = await runReorderJob(actor(), { now });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({ evaluated: 1, triggered: 1 });
      expect(result.data.orders[0]).toMatchObject({
        ruleId: "rule-1",
        orderId: "po-1",
        orderNumber: "PO-2026-00042",
        status: "DRAFT",
        quantity: "10.000",
      });
    }
    expect(mocks.prisma.purchaseOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "DRAFT",
          supplierId: "sup-1",
          locationId: "loc-1",
          departmentId: "dep-a",
          orderedAt: null,
          lines: {
            create: [
              {
                inventoryItemId: "item-1",
                orderedQuantity: "10",
                sortOrder: 0,
              },
            ],
          },
        }),
      }),
    );
    expect(mocks.prisma.reorderRule.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { lastTriggeredAt: now } }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.reorder.order_created" }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.reorder.triggered" }),
    );

    // Andre kjøring samme tidspunkt er idempotent via lastTriggeredAt.
    const second = await runReorderJob(actor(), { now });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.data.triggered).toBe(0);
      expect(second.data.skipped[0]).toMatchObject({
        ruleId: "rule-1",
        reason: "cooldown",
      });
    }
    expect(mocks.prisma.purchaseOrder.create).toHaveBeenCalledTimes(1);
  });

  it("autoApprove oppretter og ordrefester innkjøpsordren", async () => {
    mocks.prisma.reorderRule.findMany.mockResolvedValue([{ id: "rule-1" }]);
    mocks.prisma.reorderRule.findFirst.mockResolvedValue(
      ruleFixture({ autoApprove: true }),
    );
    const result = await runReorderJob(actor(), { now });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.orders[0].status).toBe("ORDERED");
    }
    expect(mocks.prisma.purchaseOrder.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "ORDERED",
          orderedAt: now,
        }),
      }),
    );
  });

  it("unngår duplikat når det finnes en åpen ordre for varen på lokasjonen", async () => {
    mocks.prisma.reorderRule.findMany.mockResolvedValue([{ id: "rule-1" }]);
    mocks.prisma.reorderRule.findFirst.mockResolvedValue(ruleFixture());
    mocks.prisma.purchaseOrderLine.findFirst.mockResolvedValue({ id: "line-1" });
    const result = await runReorderJob(actor(), { now });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.triggered).toBe(0);
      expect(result.data.skipped[0]).toMatchObject({ reason: "openOrder" });
    }
    expect(mocks.prisma.purchaseOrder.create).not.toHaveBeenCalled();
    expect(mocks.prisma.reorderRule.update).not.toHaveBeenCalled();
  });

  it("hopper over når beholdningen er over minQuantity eller leverandør mangler", async () => {
    mocks.prisma.reorderRule.findMany.mockResolvedValue([
      { id: "rule-1" },
      { id: "rule-2" },
    ]);
    mocks.prisma.stockLevel.findUnique.mockResolvedValue({ quantity: "9" });
    mocks.prisma.reorderRule.findFirst
      .mockResolvedValueOnce(ruleFixture())
      .mockResolvedValueOnce(
        ruleFixture({ id: "rule-2", preferredSupplier: null }),
      );
    const above = await runReorderJob(actor(), { now });
    expect(above.ok).toBe(true);
    if (above.ok) {
      expect(above.data.skipped[0]).toMatchObject({ reason: "aboveMin" });
    }

    mocks.prisma.stockLevel.findUnique.mockResolvedValue({ quantity: "1" });
    mocks.prisma.purchaseOrder.create.mockClear();
    mocks.prisma.reorderRule.findMany.mockResolvedValue([{ id: "rule-2" }]);
    mocks.prisma.reorderRule.findFirst.mockImplementation(
      async ({ where }: { where: { id: string } }) =>
        where.id === "rule-2"
          ? ruleFixture({ id: "rule-2", preferredSupplier: null })
          : ruleFixture(),
    );
    const noSupplier = await runReorderJob(actor(), { now });
    expect(noSupplier.ok).toBe(true);
    if (noSupplier.ok) {
      expect(noSupplier.data.skipped[0]).toMatchObject({ reason: "noSupplier" });
    }
    expect(mocks.prisma.purchaseOrder.create).not.toHaveBeenCalled();
  });
});
