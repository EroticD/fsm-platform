import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  requireModule: vi.fn(async () => true),
  audit: vi.fn(async () => undefined),
  prisma: {
    purchaseOrder: { findFirst: vi.fn(), update: vi.fn() },
    purchaseOrderDispatch: { create: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));

import {
  buildCsvPayload,
  buildEdiPadyload,
  buildJsonPayload,
  canDispatchPurchaseOrder,
  dispatchPurchaseOrder,
  DISPATCH_ERROR_CODES,
  formatForMethod,
  generatePurchaseOrderPayload,
  getPurchaseOrderDispatchPayload,
  listPurchaseOrderDispatches,
  type DispatchOrder,
} from "./purchase-dispatch";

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

const order: DispatchOrder = {
  number: "PO-2026-00001",
  status: "ORDERED",
  supplierName: "Nordisk Verktøy",
  supplierOrgNumber: "123456789",
  supplierEmail: "lev@example.test",
  locationName: "Hovedlager",
  expectedAt: new Date("2026-12-20T00:00:00.000Z"),
  notes: "Haster",
  orderedAt: new Date("2026-12-18T10:00:00.000Z"),
  lines: [
    {
      sku: "SKU-1",
      name: "Skrue 50 mm",
      unit: "stk",
      orderedQuantity: 2,
      unitCost: 50,
    },
  ],
};

function orderFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "po-1",
    number: "PO-2026-00001",
    status: "ORDERED",
    departmentId: "dep-a",
    expectedAt: new Date("2026-12-20T00:00:00.000Z"),
    notes: "Haster",
    orderedAt: new Date("2026-12-18T10:00:00.000Z"),
    dispatchMethod: null,
    dispatchReference: null,
    supplier: {
      id: "sup-1",
      name: "Nordisk Verktøy",
      orgNumber: "123456789",
      email: "lev@example.test",
    },
    location: { id: "loc-1", name: "Hovedlager" },
    lines: [
      {
        inventoryItemId: "item-1",
        orderedQuantity: "2",
        receivedQuantity: "0",
        unitCost: "50",
        inventoryItem: { sku: "SKU-1", name: "Skrue 50 mm", unit: "stk" },
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: unknown) => unknown) => callback(mocks.prisma),
  );
  mocks.prisma.purchaseOrder.findFirst.mockResolvedValue(orderFixture());
  mocks.prisma.purchaseOrder.update.mockResolvedValue({ id: "po-1" });
  mocks.prisma.purchaseOrderDispatch.create.mockResolvedValue({ id: "disp-1" });
  mocks.prisma.purchaseOrderDispatch.findMany.mockResolvedValue([]);
});

describe("ordreutsending – payload-generering", () => {
  it("lager JSON-payload med serverberegnet linjesum", () => {
    const payload = buildJsonPayload(order);
    expect(payload).toMatchObject({
      documentType: "PURCHASE_ORDER",
      number: "PO-2026-00001",
      total: "100.00",
    });
    const lines = payload.lines as Array<Record<string, unknown>>;
    expect(lines[0]).toMatchObject({
      sku: "SKU-1",
      quantity: 2,
      unitCost: 50,
      lineTotal: "100.00",
    });
    const parsed = JSON.parse(generatePurchaseOrderPayload(order, "json"));
    expect(parsed.number).toBe("PO-2026-00001");
  });

  it("lager CSV med header og sikre celler", () => {
    const csv = buildCsvPayload(order);
    expect(csv).toContain('"orderNumber";"supplier";"shipTo"');
    expect(csv).toContain('"PO-2026-00001"');
    expect(csv).toContain('"SKU-1"');
    expect(csv).toContain('"100.00"');
  });

  it("lager EDIFACT ORDERS med linjer og antall", () => {
    const edi = buildEdiPadyload(order);
    expect(edi.startsWith("UNB+UNOC:3+FSM+SENDER+")).toBe(true);
    expect(edi).toContain("UNH+1+ORDERS:D96A:UN'");
    expect(edi).toContain("BGM+220+PO-2026-00001+9'");
    expect(edi).toContain("LIN+1++SKU-1:SA'");
    expect(edi).toContain("QTY+21:2'");
    expect(edi).toContain("PRI+AAA:50.00'");
    expect(edi.endsWith("UNZ+1+PO-2026-00001'")).toBe(true);
  });

  it("mapper metode til format og validerer ordrestatus", () => {
    expect(formatForMethod("EDI")).toBe("edi");
    expect(formatForMethod("CSV")).toBe("csv");
    expect(formatForMethod("EMAIL")).toBe("json");
    expect(formatForMethod("MANUAL")).toBe("json");
    expect(canDispatchPurchaseOrder("ORDERED", 1)).toBe(true);
    expect(canDispatchPurchaseOrder("PARTIALLY_RECEIVED", 1)).toBe(true);
    expect(canDispatchPurchaseOrder("DRAFT", 1)).toBe(false);
    expect(canDispatchPurchaseOrder("ORDERED", 0)).toBe(false);
    expect(canDispatchPurchaseOrder("RECEIVED", 1)).toBe(false);
  });
});

describe("ordreutsending – tilgang og lagring", () => {
  it("avviser utsendelse uten equipment.manage og ugyldig metode", async () => {
    const denied = await dispatchPurchaseOrder(
      actor({ permissions: ["equipment.view"] }),
      "po-1",
      { method: "EDI" },
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe("forbidden");
    expect(mocks.prisma.purchaseOrderDispatch.create).not.toHaveBeenCalled();

    const invalid = await dispatchPurchaseOrder(actor(), "po-1", {
      method: "FAX",
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.details).toMatchObject({
        code: DISPATCH_ERROR_CODES.invalidMethod,
      });
    }
  });

  it("avviser utsendelse av utkast", async () => {
    mocks.prisma.purchaseOrder.findFirst.mockResolvedValue(
      orderFixture({ status: "DRAFT" }),
    );
    const result = await dispatchPurchaseOrder(actor(), "po-1", {
      method: "EDI",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("conflict");
      expect(result.details).toMatchObject({
        code: DISPATCH_ERROR_CODES.invalidTransition,
      });
    }
    expect(mocks.prisma.purchaseOrderDispatch.create).not.toHaveBeenCalled();
  });

  it("lagrer dispatch med referanse, payload og oppdaterer ordren", async () => {
    const result = await dispatchPurchaseOrder(actor(), "po-1", {
      method: "EDI",
      reference: "EDI-2026-1",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        id: "disp-1",
        method: "EDI",
        reference: "EDI-2026-1",
        payloadFormat: "edi",
      });
      expect(result.data.payload).toContain("UNH+1+ORDERS:D96A:UN");
    }
    expect(mocks.prisma.purchaseOrderDispatch.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          purchaseOrderId: "po-1",
          method: "EDI",
          reference: "EDI-2026-1",
          sentById: "user-1",
          payloadJson: expect.objectContaining({ format: "edi" }),
        }),
      }),
    );
    expect(mocks.prisma.purchaseOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "po-1" },
        data: expect.objectContaining({
          dispatchMethod: "EDI",
          dispatchReference: "EDI-2026-1",
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "PurchaseOrder",
        actionCode: "purchasing.order.dispatched",
      }),
    );
  });

  it("genererer standardreferanse når referanse mangler", async () => {
    const result = await dispatchPurchaseOrder(actor(), "po-1", {
      method: "CSV",
      reference: "",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.reference).toBe("PO-2026-00001-CSV");
  });

  it("henter payload for nedlasting med valgt format og respekterer avdelingssperre", async () => {
    const result = await getPurchaseOrderDispatchPayload(actor(), "po-1", {
      format: "csv",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.format).toBe("csv");
      expect(result.data.filename).toBe("PO-2026-00001.csv");
      expect(result.data.content).toContain('"orderNumber";"supplier";"shipTo"');
    }
    const call = mocks.prisma.purchaseOrder.findFirst.mock.calls.at(-1)?.[0] as {
      where: Record<string, unknown>;
    };
    expect(call.where.departmentId).toBe("dep-a");

    const invalid = await getPurchaseOrderDispatchPayload(actor(), "po-1", {
      format: "xml",
    });
    expect(invalid.ok).toBe(false);

    const denied = await getPurchaseOrderDispatchPayload(
      actor({ permissions: [] }),
      "po-1",
    );
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.reason).toBe("forbidden");
  });

  it("lister utsendelser med format fra lagret payload", async () => {
    mocks.prisma.purchaseOrderDispatch.findMany.mockResolvedValue([
      {
        id: "disp-1",
        method: "EDI",
        reference: "EDI-1",
        sentAt: new Date(),
        sentById: "user-1",
        payloadJson: { format: "edi", content: "UNB" },
      },
    ]);
    const result = await listPurchaseOrderDispatches(actor(), "po-1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.dispatches[0]).toMatchObject({
        method: "EDI",
        format: "edi",
      });
    }
  });
});
