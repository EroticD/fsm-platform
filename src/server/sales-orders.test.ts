import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => {
  const tx = {
    billingSettings: { upsert: vi.fn() },
    salesOrder: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    salesOrderLine: { deleteMany: vi.fn(), createMany: vi.fn() },
    quote: { update: vi.fn(), findFirst: vi.fn() },
    workOrder: { update: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    customer: { findFirst: vi.fn(), create: vi.fn() },
    contact: { findFirst: vi.fn() },
    externalOrder: { findFirst: vi.fn(), create: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    salesOrder: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
    },
    quote: { findFirst: vi.fn() },
    customer: { findFirst: vi.fn() },
    contact: { findFirst: vi.fn() },
    department: { findFirst: vi.fn() },
    billingSettings: { findUnique: vi.fn() },
    currency: { findUnique: vi.fn() },
    priceBookItem: { findMany: vi.fn() },
    workOrder: { findFirst: vi.fn() },
    externalOrder: { findFirst: vi.fn() },
  };
  return {
    tx,
    prisma,
    audit: vi.fn(),
    assertModule: vi.fn(),
    createWorkOrder: vi.fn(),
    getDefaultDepartmentId: vi.fn(),
    quoteScopeFor: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("./modules", () => ({
  assertModule: mocks.assertModule,
  moduleEnabled: vi.fn(async () => true),
}));
vi.mock("./quotes", () => ({ quoteScopeFor: mocks.quoteScopeFor }));
vi.mock("./work-orders", () => ({ createWorkOrder: mocks.createWorkOrder }));
vi.mock("@/lib/departments", () => ({
  getDefaultDepartmentId: mocks.getDefaultDepartmentId,
}));

import {
  createSalesOrder,
  createSalesOrderAndWorkOrderFromQuote,
  createSalesOrderForExternalOrder,
  createSalesOrderFromQuote,
  createWorkOrderForSalesOrder,
  linkWorkOrderToSalesOrder,
  salesOrderScopeFor,
  unlinkWorkOrderFromSalesOrder,
  updateSalesOrderStatus,
} from "./sales-orders";
import { createExternalOrder } from "./external-orders";
import {
  canTransitionSalesOrder,
  formatSalesOrderNumber,
} from "@/lib/sales-order";

const officePermissions = [
  "customers.view",
  "customers.manage",
  "workorders.view",
  "workorders.create",
  "workorders.update",
];

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "actor-1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    permissions: officePermissions,
    permissionsCustomized: true,
    roleDefinition: { permissions: officePermissions },
    ...overrides,
  };
}

function decimal(value: string | number) {
  return new Prisma.Decimal(value);
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.prisma.$transaction.mockImplementation(async (fn) => fn(mocks.tx));
  mocks.assertModule.mockResolvedValue(undefined);
  mocks.audit.mockResolvedValue(undefined);
  mocks.quoteScopeFor.mockReturnValue({});
  mocks.getDefaultDepartmentId.mockResolvedValue("dep-default");
  mocks.prisma.billingSettings.findUnique.mockResolvedValue({
    vatRate: decimal(25),
  });
  mocks.prisma.priceBookItem.findMany.mockResolvedValue([]);
  mocks.prisma.currency.findUnique.mockResolvedValue(null);
  mocks.prisma.department.findFirst.mockResolvedValue({ id: "dep-a" });
  mocks.prisma.customer.findFirst.mockResolvedValue({
    id: "cust-a",
    departmentId: "dep-a",
  });
  mocks.tx.billingSettings.upsert.mockResolvedValue({
    salesOrderPrefix: "SO",
    nextSalesOrderNumber: 2,
  });
  mocks.tx.salesOrderLine.deleteMany.mockResolvedValue({ count: 0 });
  mocks.tx.salesOrderLine.createMany.mockResolvedValue({ count: 1 });
  mocks.tx.quote.update.mockResolvedValue({});
  mocks.tx.workOrder.update.mockResolvedValue({
    id: "wo1",
    reference: "O-261221-ABCDEF12",
  });
});

describe("salgsordrenummer og beregning", () => {
  it("formaterer SO-ÅÅÅÅ-NNNNN med fem sifre", () => {
    expect(formatSalesOrderNumber("SO", 42, new Date("2026-12-21T00:00:00Z"))).toBe(
      "SO-2026-00042",
    );
    expect(formatSalesOrderNumber("", 1, new Date("2025-01-02T00:00:00Z"))).toBe(
      "SO-2025-00001",
    );
  });

  it("tildeler nummer fra BillingSettings og regner rabatt/MVA/valuta på serveren", async () => {
    mocks.tx.billingSettings.upsert.mockResolvedValue({
      salesOrderPrefix: "SO",
      nextSalesOrderNumber: 43,
    });
    mocks.tx.salesOrder.create.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00042",
    });

    const result = await createSalesOrder(actor(), {
      title: "Serviceavtale",
      customerId: "cust-a",
      orderDate: "2026-12-21",
      currency: "NOK",
      discountPercent: "10",
      lines: [
        { description: "Arbeid", quantity: "2", unitPrice: "100", vatRate: "25" },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    expect(result.data).toEqual({ id: "so1", orderNumber: "SO-2026-00042" });

    expect(mocks.tx.billingSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "default" },
        create: { id: "default", nextSalesOrderNumber: 2 },
        update: { nextSalesOrderNumber: { increment: 1 } },
      }),
    );
    const created = mocks.tx.salesOrder.create.mock.calls[0][0].data;
    expect(created.orderNumber).toBe("SO-2026-00042");
    expect(created.status).toBe("DRAFT");
    expect(created.customerId).toBe("cust-a");
    expect(created.departmentId).toBe("dep-a");
    expect(created.subtotal.toString()).toBe("180");
    expect(created.discountPercent.toString()).toBe("10");
    expect(created.discountTotal.toString()).toBe("20");
    expect(created.vatTotal.toString()).toBe("45");
    expect(created.total.toString()).toBe("225");

    const lineData = mocks.tx.salesOrderLine.createMany.mock.calls[0][0].data[0];
    expect(lineData.lineTotal.toString()).toBe("180");
    expect(lineData.lineVat.toString()).toBe("45");
  });
});

describe("avdelingsscope", () => {
  it("lar administrator se alle og begrenser andre til egen aktiv avdeling", () => {
    expect(salesOrderScopeFor(actor({ role: "ADMIN" }))).toEqual({});
    expect(salesOrderScopeFor(actor())).toEqual({
      departmentId: "dep-a",
      department: { isActive: true },
    });
    expect(
      salesOrderScopeFor(actor({ permissions: [], roleDefinition: null })),
    ).toEqual({ id: { in: [] } });
    expect(
      salesOrderScopeFor(actor({ role: "CUSTOMER", customerId: "cust-a" })),
    ).toEqual({ id: { in: [] } });
    expect(salesOrderScopeFor(actor({ isActive: false }))).toEqual({
      id: { in: [] },
    });
  });
});

describe("1:N ordre → arbeidsoppdrag", () => {
  it("kobler et eksisterende oppdrag og er idempotent", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00001",
      departmentId: "dep-a",
      status: "CONFIRMED",
    });
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      reference: "O-261221-ABCDEF12",
      salesOrderId: null,
    });

    const linked = await linkWorkOrderToSalesOrder(actor(), "so1", "wo1");
    expect(linked.ok).toBe(true);
    if (linked.ok) {
      expect(linked.data).toMatchObject({
        workOrderId: "wo1",
        alreadyLinked: false,
      });
    }
    expect(mocks.tx.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo1" },
      data: { salesOrderId: "so1" },
    });

    mocks.tx.workOrder.update.mockClear();
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      reference: "O-261221-ABCDEF12",
      salesOrderId: "so1",
    });
    const replay = await linkWorkOrderToSalesOrder(actor(), "so1", "wo1");
    expect(replay.ok).toBe(true);
    if (replay.ok) expect(replay.data.alreadyLinked).toBe(true);
    expect(mocks.tx.workOrder.update).not.toHaveBeenCalled();
  });

  it("avviser oppdrag som allerede tilhører en annen ordre", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00001",
      departmentId: "dep-a",
      status: "DRAFT",
    });
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      reference: "O-1",
      salesOrderId: "so-other",
    });
    const result = await linkWorkOrderToSalesOrder(actor(), "so1", "wo1");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("conflict");
  });

  it("fjerner koblingen mellom ordre og oppdrag", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00001",
      departmentId: "dep-a",
    });
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      reference: "O-1",
    });
    const result = await unlinkWorkOrderFromSalesOrder(actor(), "so1", "wo1");
    expect(result.ok).toBe(true);
    expect(mocks.tx.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo1" },
      data: { salesOrderId: null },
    });
  });

  it("oppretter nytt oppdrag fra ordren med riktig avdeling og kunde", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00001",
      title: "Serviceavtale",
      notes: "Notat",
      customerId: "cust-a",
      contactId: null,
      departmentId: "dep-a",
      status: "CONFIRMED",
      orderDate: new Date("2026-12-21T00:00:00Z"),
      deliveryDate: new Date("2026-12-22T00:00:00Z"),
    });
    mocks.createWorkOrder.mockResolvedValue({ ok: true, id: "wo1" });
    mocks.tx.workOrder.update.mockResolvedValue({
      id: "wo1",
      reference: "O-261222-ABCDEF12",
    });

    const result = await createWorkOrderForSalesOrder(actor(), "so1", {
      title: "Serviceavtale – oppdrag",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.reference).toBe("O-261222-ABCDEF12");
    expect(mocks.createWorkOrder).toHaveBeenCalledWith(
      expect.objectContaining({ id: "actor-1" }),
      expect.objectContaining({
        title: "Serviceavtale – oppdrag",
        departmentId: "dep-a",
        customerId: "cust-a",
        scheduledFor: "2026-12-22",
      }),
      { tx: mocks.tx },
    );
    expect(mocks.tx.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo1" },
      data: { salesOrderId: "so1" },
      select: { id: true, reference: true },
    });
  });
});

describe("konvertering fra tilbud", () => {
  function quoteRow() {
    return {
      id: "quote-1",
      quoteNumber: "T-2026-00001",
      title: "Tilbud på service",
      status: "ACCEPTED",
      customerId: "cust-a",
      customerName: null,
      contactId: null,
      departmentId: "dep-a",
      currency: "EUR",
      exchangeRate: decimal("11.5"),
      discountPercent: decimal("10"),
      discountAmount: decimal("0"),
      vatRate: decimal("25"),
      notes: "Notat fra tilbud",
      lines: [
        {
          description: "Arbeid",
          quantity: decimal("2"),
          unit: "stk",
          unitPrice: decimal("100"),
          vatRate: decimal("25"),
          discountPercent: decimal("0"),
          discountAmount: decimal("0"),
          taxRateId: null,
        },
      ],
    };
  }

  it("kopierer kunde, linjer, rabatt, MVA og valuta og setter convertedSalesOrderAt", async () => {
    mocks.prisma.salesOrder.findUnique.mockResolvedValue(null);
    mocks.prisma.quote.findFirst.mockResolvedValue(quoteRow());
    mocks.tx.salesOrder.findUnique.mockResolvedValue(null);
    mocks.tx.customer.findFirst.mockResolvedValue({ id: "cust-a" });
    mocks.tx.billingSettings.upsert.mockResolvedValue({
      salesOrderPrefix: "SO",
      nextSalesOrderNumber: 8,
    });
    mocks.tx.salesOrder.create.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00007",
    });

    const result = await createSalesOrderFromQuote(actor(), "quote-1");
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    expect(result.data).toEqual({
      id: "so1",
      orderNumber: "SO-2026-00007",
      replay: false,
    });

    const data = mocks.tx.salesOrder.create.mock.calls[0][0].data;
    expect(data.quoteId).toBe("quote-1");
    expect(data.title).toBe("Tilbud på service");
    expect(data.customerId).toBe("cust-a");
    expect(data.departmentId).toBe("dep-a");
    expect(data.currency).toBe("EUR");
    expect(data.exchangeRate.toString()).toBe("11.5");
    expect(data.discountPercent.toString()).toBe("10");
    expect(data.subtotal.toString()).toBe("180");
    expect(data.discountTotal.toString()).toBe("20");
    expect(data.vatTotal.toString()).toBe("45");
    expect(data.total.toString()).toBe("225");
    expect(data.notes).toBe("Notat fra tilbud");
    expect(mocks.tx.quote.update).toHaveBeenCalledWith({
      where: { id: "quote-1" },
      data: { convertedSalesOrderAt: expect.any(Date) },
    });
  });

  it("er idempotent via SalesOrder.quoteId", async () => {
    mocks.prisma.salesOrder.findUnique.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00007",
    });
    const result = await createSalesOrderFromQuote(actor(), "quote-1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({
        id: "so1",
        orderNumber: "SO-2026-00007",
        replay: true,
      });
    }
    expect(mocks.prisma.quote.findFirst).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("samlet konvertering fra tilbud", () => {
  it("oppretter salgsordre og arbeidsoppdrag i én operasjon", async () => {
    mocks.tx.quote.findFirst.mockResolvedValue({
      id: "quote-1",
      quoteNumber: "T-261221-000001",
      title: "Serviceavtale",
      status: "ACCEPTED",
      customerId: "cust-a",
      customerName: null,
      contactId: null,
      productId: null,
      departmentId: "dep-a",
      currency: "NOK",
      exchangeRate: decimal(1),
      discountPercent: decimal(0),
      discountAmount: decimal(0),
      vatRate: decimal(25),
      notes: null,
      convertedWorkOrderId: null,
      convertedAt: null,
      convertedSalesOrderAt: null,
      lines: [
        {
          description: "Arbeid",
          quantity: decimal(2),
          unit: "time",
          unitPrice: decimal(500),
          vatRate: decimal(25),
          discountPercent: decimal(0),
          discountAmount: decimal(0),
          taxRateId: null,
          priceBookItemId: null,
        },
      ],
    });
    mocks.tx.customer.findFirst.mockResolvedValue({ id: "cust-a" });
    mocks.tx.salesOrder.findUnique.mockResolvedValue(null);
    mocks.tx.billingSettings.upsert.mockResolvedValue({
      salesOrderPrefix: "SO",
      nextSalesOrderNumber: 2,
    });
    mocks.tx.salesOrder.create.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00001",
      customerId: "cust-a",
      departmentId: "dep-a",
    });
    mocks.tx.workOrder.create.mockResolvedValue({
      id: "wo1",
      reference: "O-261221-ABCDEF12",
    });

    const result = await createSalesOrderAndWorkOrderFromQuote(actor(), "quote-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      salesOrderId: "so1",
      orderNumber: "SO-2026-00001",
      workOrderId: "wo1",
      replay: false,
    });
    const workOrderData = mocks.tx.workOrder.create.mock.calls[0][0].data;
    expect(workOrderData.salesOrderId).toBe("so1");
    expect(workOrderData.status).toBe("PENDING");
    const quoteUpdate = mocks.tx.quote.update.mock.calls[0][0].data;
    expect(quoteUpdate.convertedWorkOrderId).toBe("wo1");
    expect(quoteUpdate.convertedSalesOrderAt).toBeInstanceOf(Date);
  });

  it("er idempotent når ordre og oppdrag allerede finnes", async () => {
    mocks.tx.quote.findFirst.mockResolvedValue({
      id: "quote-1",
      title: "Serviceavtale",
      status: "ACCEPTED",
      customerId: "cust-a",
      customerName: null,
      contactId: null,
      productId: null,
      departmentId: "dep-a",
      currency: "NOK",
      exchangeRate: decimal(1),
      discountPercent: decimal(0),
      discountAmount: decimal(0),
      vatRate: decimal(25),
      notes: null,
      convertedWorkOrderId: "wo1",
      convertedAt: new Date("2026-12-21"),
      convertedSalesOrderAt: new Date("2026-12-21"),
      lines: [],
    });
    mocks.tx.salesOrder.findUnique.mockResolvedValue({
      id: "so1",
      orderNumber: "SO-2026-00001",
      customerId: "cust-a",
      departmentId: "dep-a",
    });
    mocks.tx.workOrder.findUnique.mockResolvedValue({
      id: "wo1",
      reference: "O-261221-ABCDEF12",
      salesOrderId: "so1",
    });

    const result = await createSalesOrderAndWorkOrderFromQuote(actor(), "quote-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.replay).toBe(true);
    expect(mocks.tx.salesOrder.create).not.toHaveBeenCalled();
    expect(mocks.tx.workOrder.create).not.toHaveBeenCalled();
  });

  it("avviser tilbud som ikke er akseptert", async () => {
    mocks.tx.quote.findFirst.mockResolvedValue({
      id: "quote-1",
      title: "Serviceavtale",
      status: "SENT",
      customerId: "cust-a",
      customerName: null,
      contactId: null,
      productId: null,
      departmentId: "dep-a",
      currency: "NOK",
      exchangeRate: decimal(1),
      discountPercent: decimal(0),
      discountAmount: decimal(0),
      vatRate: decimal(25),
      notes: null,
      convertedWorkOrderId: null,
      convertedAt: null,
      convertedSalesOrderAt: null,
      lines: [],
    });

    const result = await createSalesOrderAndWorkOrderFromQuote(actor(), "quote-1");

    expect(result).toMatchObject({
      ok: false,
      reason: "conflict",
      details: { code: "quote.notAccepted" },
    });
  });
});

describe("statusløp", () => {
  it("følger DRAFT → SENT → CONFIRMED → IN_PROGRESS → COMPLETED/CANCELLED", () => {
    expect(canTransitionSalesOrder("DRAFT", "SENT")).toBe(true);
    expect(canTransitionSalesOrder("SENT", "CONFIRMED")).toBe(true);
    expect(canTransitionSalesOrder("CONFIRMED", "IN_PROGRESS")).toBe(true);
    expect(canTransitionSalesOrder("IN_PROGRESS", "COMPLETED")).toBe(true);
    expect(canTransitionSalesOrder("IN_PROGRESS", "CANCELLED")).toBe(true);
    expect(canTransitionSalesOrder("DRAFT", "COMPLETED")).toBe(false);
    expect(canTransitionSalesOrder("COMPLETED", "CANCELLED")).toBe(false);
  });

  it("avviser ugyldige overganger", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so1",
      status: "DRAFT",
      orderNumber: "SO-2026-00001",
    });
    const result = await updateSalesOrderStatus(actor(), "so1", "COMPLETED");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("conflict");
  });

  it("oppdaterer gyldig status og revisjonslogger", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so1",
      status: "DRAFT",
      orderNumber: "SO-2026-00001",
    });
    mocks.tx.salesOrder.updateMany.mockResolvedValue({ count: 1 });
    const result = await updateSalesOrderStatus(actor(), "so1", "SENT");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("SENT");
    expect(mocks.tx.salesOrder.updateMany).toHaveBeenCalledWith({
      where: { id: "so1", status: "DRAFT" },
      data: { status: "SENT" },
    });
    expect(mocks.audit).toHaveBeenCalled();
  });
});

describe("ExternalOrder-bro", () => {
  it("oppretter salgsordre med linjer og ordrenummer for ekstern ordre", async () => {
    mocks.tx.billingSettings.upsert.mockResolvedValue({
      salesOrderPrefix: "SO",
      nextSalesOrderNumber: 5,
    });
    mocks.tx.salesOrder.create.mockResolvedValue({
      id: "so-ext",
      orderNumber: "SO-2026-00004",
    });

    const order = await createSalesOrderForExternalOrder(mocks.tx as never, {
      actor: actor(),
      title: "Akutt service",
      customerId: "cust-a",
      departmentId: "dep-a",
      orderDate: new Date("2026-11-20T00:00:00Z"),
      source: "erp",
      externalId: "WO-1",
      lines: [
        {
          description: "Servicebesøk",
          quantity: decimal(1),
          unit: "stk",
          unitPrice: decimal(1250),
          vatRate: decimal(25),
        },
      ],
    });

    expect(order).toEqual({ id: "so-ext", orderNumber: "SO-2026-00004" });
    const data = mocks.tx.salesOrder.create.mock.calls[0][0].data;
    expect(data.status).toBe("CONFIRMED");
    expect(data.customerId).toBe("cust-a");
    expect(data.departmentId).toBe("dep-a");
    expect(data.subtotal.toString()).toBe("1250");
    expect(data.vatTotal.toString()).toBe("312.5");
    expect(data.total.toString()).toBe("1562.5");
    expect(mocks.tx.salesOrderLine.createMany).toHaveBeenCalled();
  });

  it("createExternalOrder knytter salgsordren til både oppdraget og ExternalOrder", async () => {
    mocks.prisma.externalOrder.findFirst.mockResolvedValue(null);
    mocks.tx.externalOrder.findFirst.mockResolvedValue(null);
    mocks.tx.customer.findFirst.mockResolvedValue({
      id: "cust-a",
      name: "Kunde",
      departmentId: "dep-a",
    });
    mocks.createWorkOrder.mockResolvedValue({ ok: true, id: "wo1" });
    mocks.tx.workOrder.findUnique.mockResolvedValue({
      reference: "O-261120-ABCDEF12",
      departmentId: "dep-a",
    });
    mocks.tx.billingSettings.upsert.mockResolvedValue({
      salesOrderPrefix: "SO",
      nextSalesOrderNumber: 2,
    });
    mocks.tx.salesOrder.create.mockResolvedValue({
      id: "so-ext",
      orderNumber: "SO-2026-00001",
    });
    mocks.tx.externalOrder.create.mockResolvedValue({ id: "eo1" });

    const result = await createExternalOrder(actor(), {
      source: "erp",
      externalId: "WO-1",
      customerId: "cust-a",
      title: "Akutt service",
      requestedDate: "2026-11-20",
      lines: [
        { description: "Servicebesøk", quantity: "1", unitPrice: "1250", vatRate: "25" },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.reason);
    expect(result.data).toMatchObject({
      id: "eo1",
      workOrderId: "wo1",
      reference: "O-261120-ABCDEF12",
      replay: false,
      salesOrderId: "so-ext",
      orderNumber: "SO-2026-00001",
    });

    const externalData = mocks.tx.externalOrder.create.mock.calls[0][0].data;
    expect(externalData.workOrderId).toBe("wo1");
    expect(externalData.salesOrderId).toBe("so-ext");
    expect(mocks.tx.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo1" },
      data: { salesOrderId: "so-ext" },
    });
    const salesOrderData = mocks.tx.salesOrder.create.mock.calls[0][0].data;
    expect(salesOrderData.title).toBe("Akutt service");
    expect(salesOrderData.customerId).toBe("cust-a");
    expect(salesOrderData.departmentId).toBe("dep-a");
  });
});
