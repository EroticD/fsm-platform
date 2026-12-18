import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  requireModule: vi.fn(async () => true),
  audit: vi.fn(async () => undefined),
  lockStockLevel: vi.fn(async () => 10),
  pickSerialsForReturn: vi.fn(),
  pickLotsForReturn: vi.fn(),
  markSerialsOutbound: vi.fn(),
  restoreSerials: vi.fn(),
  prisma: {
    supplierReturn: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    supplier: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    purchaseOrder: { findFirst: vi.fn() },
    supplierInvoice: { findFirst: vi.fn(), update: vi.fn() },
    inventoryItem: { findUnique: vi.fn(), findMany: vi.fn(async () => []) },
    inventoryLocation: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    stockLevel: { update: vi.fn() },
    stockMovement: { create: vi.fn(), findFirst: vi.fn() },
    inventoryReservation: { aggregate: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/server/inventory", () => ({
  lockStockLevel: mocks.lockStockLevel,
}));
vi.mock("@/server/inventory-tracking", () => ({
  pickSerialsForReturn: mocks.pickSerialsForReturn,
  pickLotsForReturn: mocks.pickLotsForReturn,
  markSerialsOutbound: mocks.markSerialsOutbound,
  restoreSerials: mocks.restoreSerials,
}));

import {
  canTransitionSupplierReturn,
  createSupplierReturn,
  listSupplierReturns,
  parseSupplierReturnLines,
  RETURN_ERROR_CODES,
  supplierReturnScope,
  transitionSupplierReturn,
} from "./supplier-returns";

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

function returnFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "ret-1",
    number: "RET-2026-00001",
    status: "DRAFT",
    supplierId: "sup-1",
    purchaseOrderId: "po-1",
    supplierInvoiceId: null,
    reason: "Feil vare",
    createdById: "user-1",
    createdAt: new Date(),
    updatedAt: new Date(),
    supplier: { id: "sup-1", name: "Nordisk Verktøy", departmentId: "dep-a" },
    purchaseOrder: {
      id: "po-1",
      number: "PO-2026-00001",
      departmentId: "dep-a",
    },
    supplierInvoice: null,
    lines: [
      {
        id: "rl-1",
        quantity: "5",
        unitCost: "100",
        sortOrder: 0,
        inventoryItemId: "item-1",
        locationId: "loc-1",
        inventoryItem: {
          sku: "SKU-1",
          name: "Skrue",
          unit: "stk",
          serialTracking: false,
          lotTracking: false,
        },
        location: { name: "Hovedlager", departmentId: "dep-a" },
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.lockStockLevel.mockResolvedValue(10);
  mocks.pickSerialsForReturn.mockResolvedValue({ ok: true, data: { serialNumbers: [] } });
  mocks.pickLotsForReturn.mockResolvedValue({ ok: true, data: { lotNumbers: [] } });
  mocks.markSerialsOutbound.mockResolvedValue({ ok: true, data: { updated: 1 } });
  mocks.restoreSerials.mockResolvedValue(1);
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: unknown) => unknown) => callback(mocks.prisma),
  );
  mocks.prisma.supplier.findFirst.mockResolvedValue({
    id: "sup-1",
    departmentId: "dep-a",
  });
  mocks.prisma.purchaseOrder.findFirst.mockResolvedValue({
    id: "po-1",
    supplierId: "sup-1",
  });
  mocks.prisma.inventoryItem.findUnique.mockResolvedValue({
    id: "item-1",
    active: true,
  });
  mocks.prisma.inventoryLocation.findFirst.mockResolvedValue({
    id: "loc-1",
    isActive: true,
  });
  mocks.prisma.supplierReturn.count.mockResolvedValue(0);
  mocks.prisma.supplierReturn.findMany.mockResolvedValue([]);
  mocks.prisma.inventoryReservation.aggregate.mockResolvedValue({
    _sum: { quantity: null },
  });
  mocks.prisma.supplierReturn.update.mockResolvedValue({ id: "ret-1" });
  mocks.prisma.supplierInvoice.update.mockResolvedValue({ id: "inv-1" });
  mocks.prisma.stockMovement.create.mockResolvedValue({ id: "mov-1" });
  mocks.prisma.stockLevel.update.mockResolvedValue({});
});

describe("retur/kredit – parsing og status", () => {
  it("avviser negative eller null mengder", () => {
    const negative = parseSupplierReturnLines([
      { itemId: "item-1", locationId: "loc-1", quantity: "-2" },
    ]);
    expect(negative.ok).toBe(false);
    const zero = parseSupplierReturnLines([
      { itemId: "item-1", locationId: "loc-1", quantity: "0" },
    ]);
    expect(zero.ok).toBe(false);
    const empty = parseSupplierReturnLines([]);
    expect(empty.ok).toBe(false);
    const valid = parseSupplierReturnLines([
      { itemId: "item-1", locationId: "loc-1", quantity: "2", unitCost: "10" },
    ]);
    expect(valid.ok).toBe(true);
  });

  it("validerer overganger", () => {
    expect(canTransitionSupplierReturn("DRAFT", "SENT")).toBe(true);
    expect(canTransitionSupplierReturn("SENT", "CREDITED")).toBe(true);
    expect(canTransitionSupplierReturn("SENT", "CANCELLED")).toBe(true);
    expect(canTransitionSupplierReturn("CREDITED", "CANCELLED")).toBe(false);
    expect(canTransitionSupplierReturn("CANCELLED", "SENT")).toBe(false);
  });

  it("begrenser returer til egen avdeling og felles leverandør", () => {
    expect(supplierReturnScope(actor())).toMatchObject({
      supplier: { OR: [{ departmentId: "dep-a" }, { departmentId: null }] },
    });
    expect(supplierReturnScope(actor({ role: "ADMIN" }))).toEqual({});
  });

  it("avviser oppretting uten equipment.manage", async () => {
    const denied = await createSupplierReturn(
      actor({ permissions: ["equipment.view"] }),
      {
        supplierId: "sup-1",
        lines: [{ itemId: "item-1", locationId: "loc-1", quantity: "1" }],
      },
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe("forbidden");
  });
});

describe("retur/kredit – opprett og nummer", () => {
  it("tildeler nummer fra teller og oppretter linjer", async () => {
    mocks.prisma.supplierReturn.create.mockImplementation(
      async ({ data }: { data: { number: string } }) => ({
        id: "ret-1",
        number: data.number,
      }),
    );
    const result = await createSupplierReturn(actor(), {
      supplierId: "sup-1",
      purchaseOrderId: "po-1",
      reason: "Feil vare",
      lines: [{ itemId: "item-1", locationId: "loc-1", quantity: "5", unitCost: "100" }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.number).toMatch(/^RET-\d{4}-00001$/);
    const createCall = mocks.prisma.supplierReturn.create.mock.calls.at(-1)?.[0] as {
      data: {
        lines: { create: Array<{ quantity: string; unitCost: string }> };
      };
    };
    expect(createCall.data.lines.create[0]).toMatchObject({
      quantity: "5.000",
      unitCost: "100.00",
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "SupplierReturn",
        actionCode: "purchasing.return.created",
      }),
    );
  });

  it("avviser retur mot leverandør som ikke eier ordren", async () => {
    mocks.prisma.purchaseOrder.findFirst.mockResolvedValue({
      id: "po-1",
      supplierId: "sup-other",
    });
    const result = await createSupplierReturn(actor(), {
      supplierId: "sup-1",
      purchaseOrderId: "po-1",
      lines: [{ itemId: "item-1", locationId: "loc-1", quantity: "1" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: RETURN_ERROR_CODES.invalidReturn,
      });
    }
  });

  it("prøver på nytt ved kollisjon i returnummer og gir opp etter tre forsøk", async () => {
    mocks.prisma.supplierReturn.create
      .mockRejectedValueOnce({ code: "P2002" })
      .mockImplementationOnce(
        async ({ data }: { data: { number: string } }) => ({
          id: "ret-2",
          number: data.number,
        }),
      );
    const retried = await createSupplierReturn(actor(), {
      supplierId: "sup-1",
      lines: [{ itemId: "item-1", locationId: "loc-1", quantity: "1" }],
    });
    expect(retried.ok).toBe(true);
    if (retried.ok) expect(retried.data.id).toBe("ret-2");
    expect(mocks.prisma.supplierReturn.create).toHaveBeenCalledTimes(2);

    mocks.prisma.supplierReturn.create.mockReset();
    mocks.prisma.supplierReturn.create.mockRejectedValue({ code: "P2002" });
    const exhausted = await createSupplierReturn(actor(), {
      supplierId: "sup-1",
      lines: [{ itemId: "item-1", locationId: "loc-1", quantity: "1" }],
    });
    expect(exhausted.ok).toBe(false);
    if (!exhausted.ok) {
      expect(exhausted.reason).toBe("conflict");
      expect(exhausted.details).toMatchObject({
        code: RETURN_ERROR_CODES.duplicateNumber,
      });
    }
    expect(mocks.prisma.supplierReturn.create).toHaveBeenCalledTimes(3);
  });

  it("lister returer med totaler", async () => {
    mocks.prisma.supplierReturn.findMany.mockResolvedValue([
      {
        id: "ret-1",
        number: "RET-2026-00001",
        status: "DRAFT",
        supplierId: "sup-1",
        supplier: { name: "Nordisk Verktøy" },
        purchaseOrder: { number: "PO-1" },
        supplierInvoice: null,
        reason: null,
        createdAt: new Date(),
        lines: [{ quantity: "5", unitCost: "100" }],
      },
    ]);
    const result = await listSupplierReturns(actor());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.returns[0]).toMatchObject({
        number: "RET-2026-00001",
        total: "500.00",
        lineCount: 1,
      });
    }
  });
});

describe("retur/kredit – lagerbevegelser ved send/avbryt/krediter", () => {
  it("avviser SENT når tilgjengelig beholdning er for liten", async () => {
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(returnFixture());
    mocks.lockStockLevel.mockResolvedValue(2);
    mocks.prisma.inventoryReservation.aggregate.mockResolvedValue({
      _sum: { quantity: "1" },
    });
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "SENT",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("conflict");
      expect(result.details).toMatchObject({
        code: RETURN_ERROR_CODES.insufficientStock,
        available: 1,
        requested: 5,
      });
    }
    expect(mocks.prisma.stockLevel.update).not.toHaveBeenCalled();
    expect(mocks.prisma.supplierReturn.update).not.toHaveBeenCalled();
  });

  it("SENT trekker beholdning med negativ OUT-bevegelse og oppdaterer status", async () => {
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(returnFixture());
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "SENT",
    });
    expect(result).toEqual({ ok: true, data: { id: "ret-1", status: "SENT" } });
    expect(mocks.prisma.stockLevel.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          itemId_locationId: { itemId: "item-1", locationId: "loc-1" },
        },
        data: { quantity: 5 },
      }),
    );
    expect(mocks.prisma.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          itemId: "item-1",
          locationId: "loc-1",
          type: "OUT",
          quantity: 5,
          reason: "Retur RET-2026-00001",
          userId: "user-1",
        }),
      }),
    );
    expect(mocks.prisma.supplierReturn.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "SENT" } }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.return.sent" }),
    );
  });

  it("SENT plukker og markerer serienumre for sporede varer", async () => {
    const fixture = returnFixture();
    fixture.lines[0].quantity = "1";
    fixture.lines[0].inventoryItem.serialTracking = true;
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(fixture);
    mocks.pickSerialsForReturn.mockResolvedValue({
      ok: true,
      data: { serialNumbers: ["SN-1"] },
    });
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "SENT",
    });
    expect(result.ok).toBe(true);
    expect(mocks.prisma.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          serialNumbers: ["SN-1"],
          type: "OUT",
        }),
      }),
    );
    expect(mocks.markSerialsOutbound).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        serialNumbers: ["SN-1"],
        status: "RETURNED",
        locationId: "loc-1",
      }),
    );
  });

  it("kansellering av SENT reverserer med IN-bevegelse og lik mengde", async () => {
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(
      returnFixture({ status: "SENT" }),
    );
    mocks.lockStockLevel.mockResolvedValue(5);
    mocks.prisma.stockMovement.findFirst.mockResolvedValue({
      serialNumbers: ["SN-1"],
      lotNumbers: ["LOT-1"],
      expiryDate: new Date("2027-01-01T00:00:00.000Z"),
    });
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "CANCELLED",
    });
    expect(result).toEqual({ ok: true, data: { id: "ret-1", status: "CANCELLED" } });
    expect(mocks.prisma.stockLevel.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { quantity: 10 } }),
    );
    expect(mocks.prisma.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "IN",
          quantity: 5,
          reason: "Kansellert retur RET-2026-00001",
          serialNumbers: ["SN-1"],
          lotNumbers: ["LOT-1"],
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.return.cancelled" }),
    );
  });

  it("kansellering av DRAFT rører ikke lageret", async () => {
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(returnFixture());
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "CANCELLED",
    });
    expect(result.ok).toBe(true);
    expect(mocks.prisma.stockMovement.create).not.toHaveBeenCalled();
    expect(mocks.prisma.stockLevel.update).not.toHaveBeenCalled();
  });

  it("CREDITED krediterer tilknyttet leverandørfaktura og reviderer", async () => {
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(
      returnFixture({ status: "SENT", supplierInvoiceId: "inv-1" }),
    );
    mocks.prisma.supplierInvoice.findFirst.mockResolvedValue({
      id: "inv-1",
      invoiceNumber: "F-100",
      status: "APPROVED",
      supplierId: "sup-1",
    });
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "CREDITED",
    });
    expect(result).toEqual({ ok: true, data: { id: "ret-1", status: "CREDITED" } });
    expect(mocks.prisma.supplierInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "CREDITED" } }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.invoice.credited" }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.return.credited" }),
    );
  });

  it("avviser ugyldig overgang fra SENT til DRAFT", async () => {
    mocks.prisma.supplierReturn.findFirst.mockResolvedValue(
      returnFixture({ status: "SENT" }),
    );
    const result = await transitionSupplierReturn(actor(), "ret-1", {
      status: "DRAFT",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("conflict");
      expect(result.details).toMatchObject({
        code: RETURN_ERROR_CODES.invalidTransition,
      });
    }
  });
});
