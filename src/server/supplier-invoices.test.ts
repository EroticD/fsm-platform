import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  requireModule: vi.fn(async () => true),
  audit: vi.fn(async () => undefined),
  prisma: {
    supplierInvoice: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    supplierInvoiceLine: {
      deleteMany: vi.fn(),
      create: vi.fn(),
    },
    supplier: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    purchaseOrder: { findFirst: vi.fn(), findMany: vi.fn(async () => []) },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));

import {
  canTransitionSupplierInvoice,
  computeInvoiceTotals,
  createSupplierInvoice,
  evaluateInvoiceMatch,
  getSupplierInvoice,
  INVOICE_ERROR_CODES,
  listSupplierInvoices,
  matchSupplierInvoice,
  priceWithinTolerance,
  supplierInvoiceScope,
  transitionSupplierInvoice,
  updateSupplierInvoice,
} from "./supplier-invoices";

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

function invoiceFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv-1",
    supplierId: "sup-1",
    purchaseOrderId: null,
    invoiceNumber: "F-100",
    invoiceDate: new Date("2026-12-01T00:00:00.000Z"),
    dueDate: null,
    status: "OPEN",
    currency: "NOK",
    subtotal: "1000.00",
    vatAmount: "250.00",
    total: "1250.00",
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    supplier: { id: "sup-1", name: "Nordisk Verktøy", departmentId: "dep-a" },
    purchaseOrder: null,
    lines: [
      {
        id: "line-1",
        description: "Skrue",
        quantity: 10,
        unitPrice: 100,
        vatRate: 25,
        lineTotal: "1000.00",
        sortOrder: 0,
        purchaseOrderLineId: null,
        purchaseOrderLine: null,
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
  mocks.prisma.supplier.findFirst.mockResolvedValue({
    id: "sup-1",
    name: "Nordisk Verktøy",
    active: true,
    departmentId: "dep-a",
  });
  mocks.prisma.purchaseOrder.findFirst.mockResolvedValue(null);
  mocks.prisma.supplierInvoice.findMany.mockResolvedValue([]);
});

describe("leverandørfaktura – summer og matching", () => {
  it("beregner linjesum, MVA og total på serveren", () => {
    const totals = computeInvoiceTotals([
      { description: "Skrue", quantity: "10", unitPrice: "100", vatRate: "25" },
      { description: "Mutter", quantity: "2.5", unitPrice: "20", vatRate: "15" },
    ]);
    expect(totals.ok).toBe(true);
    if (totals.ok) {
      expect(totals.data.subtotal.toFixed(2)).toBe("1050.00");
      expect(totals.data.vatAmount.toFixed(2)).toBe("257.50");
      expect(totals.data.total.toFixed(2)).toBe("1307.50");
      expect(totals.data.lines[0].lineTotal.toFixed(2)).toBe("1000.00");
    }
  });

  it("avviser tomme linjer og negative/ugyldige mengder", () => {
    expect(computeInvoiceTotals([]).ok).toBe(false);
    expect(
      computeInvoiceTotals([
        { description: "Skrue", quantity: "-1", unitPrice: "100" },
      ]).ok,
    ).toBe(false);
    expect(
      computeInvoiceTotals([
        { description: "", quantity: "1", unitPrice: "100" },
      ]).ok,
    ).toBe(false);
  });

  it("matcher mottatt mengde og enhetspris med toleranse", () => {
    const line = {
      purchaseOrderLineId: "pol-1",
      quantity: 5,
      unitPrice: 102,
      purchaseOrderLine: {
        orderedQuantity: "5",
        receivedQuantity: "5",
        unitCost: "100",
      },
    };
    expect(priceWithinTolerance(102, 100)).toBe(true);
    expect(priceWithinTolerance(102.5, 100)).toBe(false);
    const matched = evaluateInvoiceMatch({ linkedToOrder: true, lines: [line] });
    expect(matched.status).toBe("MATCHED");
    expect(matched.allMatched).toBe(true);

    const overQty = evaluateInvoiceMatch({
      linkedToOrder: true,
      lines: [{ ...line, quantity: 6 }],
    });
    expect(overQty.status).toBe("DISPUTED");
    expect(overQty.issues).toContain("quantityExceeded");

    const notReceived = evaluateInvoiceMatch({
      linkedToOrder: true,
      lines: [
        {
          ...line,
          purchaseOrderLine: { receivedQuantity: "0", unitCost: "100" },
        },
      ],
    });
    expect(notReceived.issues).toContain("notReceived");

    const price = evaluateInvoiceMatch({
      linkedToOrder: true,
      lines: [{ ...line, unitPrice: 120 }],
    });
    expect(price.issues).toContain("priceVariance");

    const unmatched = evaluateInvoiceMatch({
      linkedToOrder: true,
      lines: [{ ...line, purchaseOrderLineId: null, purchaseOrderLine: null }],
    });
    expect(unmatched.status).toBe("DISPUTED");
    expect(unmatched.issues).toContain("unmatchedLine");

    const noOrder = evaluateInvoiceMatch({
      linkedToOrder: false,
      lines: [{ ...line, purchaseOrderLineId: null, purchaseOrderLine: null }],
    });
    expect(noOrder.status).toBe("OPEN");
  });

  it("validerer statusoverganger", () => {
    expect(canTransitionSupplierInvoice("OPEN", "MATCHED")).toBe(true);
    expect(canTransitionSupplierInvoice("MATCHED", "APPROVED")).toBe(true);
    expect(canTransitionSupplierInvoice("APPROVED", "PAID")).toBe(true);
    expect(canTransitionSupplierInvoice("DISPUTED", "APPROVED")).toBe(false);
    expect(canTransitionSupplierInvoice("PAID", "OPEN")).toBe(false);
    expect(canTransitionSupplierInvoice("CREDITED", "OPEN")).toBe(false);
  });
});

describe("leverandørfaktura – tilgang og avdelingssperre", () => {
  it("begrenser fakturaer til egen leverandør og egen ordreavdeling", () => {
    const scope = supplierInvoiceScope(actor());
    expect(scope).toMatchObject({
      supplier: { OR: [{ departmentId: "dep-a" }, { departmentId: null }] },
    });
    expect(supplierInvoiceScope(actor({ role: "ADMIN" }))).toEqual({});
    expect(supplierInvoiceScope(actor({ departmentId: null }))).toEqual({
      id: { in: [] },
    });
  });

  it("avviser lesing uten equipment.view og oppretting uten equipment.manage", async () => {
    const deniedList = await listSupplierInvoices(
      actor({ permissions: ["equipment.manage"] }),
    );
    expect(deniedList.ok).toBe(false);
    if (!deniedList.ok) expect(deniedList.reason).toBe("forbidden");

    const deniedCreate = await createSupplierInvoice(
      actor({ permissions: ["equipment.view"] }),
      {
        supplierId: "sup-1",
        invoiceNumber: "F-1",
        invoiceDate: "2026-12-01",
        lines: [{ description: "Skrue", quantity: "1", unitPrice: "10" }],
      },
    );
    expect(deniedCreate.ok).toBe(false);
    if (!deniedCreate.ok) expect(deniedCreate.reason).toBe("forbidden");
    expect(mocks.prisma.supplierInvoice.create).not.toHaveBeenCalled();
  });

  it("gir 404 når inventory-modulen er av", async () => {
    mocks.requireModule.mockResolvedValue(false);
    const result = await listSupplierInvoices(actor());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_found");
  });
});

describe("leverandørfaktura – opprett, match og duplikatsperre", () => {
  it("beregner totaler server-side, matcher mot ordre og reviderer", async () => {
    mocks.prisma.purchaseOrder.findFirst.mockResolvedValue({
      id: "po-1",
      number: "PO-2026-00001",
      supplierId: "sup-1",
      lines: [
        {
          id: "pol-1",
          orderedQuantity: "10",
          receivedQuantity: "10",
          unitCost: "100",
        },
      ],
    });
    mocks.prisma.supplierInvoice.create.mockImplementation(
      async ({ data }: { data: { status: string } }) => ({
        id: "inv-1",
        status: data.status,
      }),
    );

    const result = await createSupplierInvoice(actor(), {
      supplierId: "sup-1",
      purchaseOrderId: "po-1",
      invoiceNumber: "F-100",
      invoiceDate: "2026-12-01",
      dueDate: "2026-12-30",
      // Klientforsøk på å overstyre totaler skal ignoreres.
      ...({ total: "1.00", subtotal: "1.00" } as Record<string, unknown>),
      lines: [
        {
          description: "Skrue",
          quantity: "10",
          unitPrice: "100",
          vatRate: "25",
          purchaseOrderLineId: "pol-1",
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        id: "inv-1",
        status: "MATCHED",
        subtotal: "1000.00",
        vatAmount: "250.00",
        total: "1250.00",
      });
    }
    const createCall = mocks.prisma.supplierInvoice.create.mock.calls.at(-1)?.[0] as {
      data: Record<string, unknown>;
    };
    expect(createCall.data).toMatchObject({
      total: "1250.00",
      subtotal: "1000.00",
      status: "MATCHED",
      invoiceNumber: "F-100",
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "SupplierInvoice",
        entityId: "inv-1",
        actionCode: "purchasing.invoice.created",
      }),
    );
  });

  it("setter DISPUTED når fakturaen avviker fra mottatt mengde", async () => {
    mocks.prisma.purchaseOrder.findFirst.mockResolvedValue({
      id: "po-1",
      number: "PO-1",
      supplierId: "sup-1",
      lines: [
        { id: "pol-1", orderedQuantity: "10", receivedQuantity: "8", unitCost: "100" },
      ],
    });
    mocks.prisma.supplierInvoice.create.mockImplementation(
      async ({ data }: { data: { status: string } }) => ({
        id: "inv-2",
        status: data.status,
      }),
    );
    const result = await createSupplierInvoice(actor(), {
      supplierId: "sup-1",
      purchaseOrderId: "po-1",
      invoiceNumber: "F-101",
      invoiceDate: "2026-12-01",
      lines: [
        {
          description: "Skrue",
          quantity: "10",
          unitPrice: "100",
          purchaseOrderLineId: "pol-1",
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.status).toBe("DISPUTED");
  });

  it("håndhever duplikatsperre på (leverandør, fakturanummer)", async () => {
    mocks.prisma.supplierInvoice.create.mockRejectedValue({ code: "P2002" });
    const result = await createSupplierInvoice(actor(), {
      supplierId: "sup-1",
      invoiceNumber: "F-DUP",
      invoiceDate: "2026-12-01",
      lines: [{ description: "Skrue", quantity: "1", unitPrice: "10" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("conflict");
      expect(result.details).toMatchObject({
        code: INVOICE_ERROR_CODES.duplicateInvoice,
      });
    }
  });

  it("avviser linje som ikke hører til ordren", async () => {
    mocks.prisma.purchaseOrder.findFirst.mockResolvedValue({
      id: "po-1",
      number: "PO-1",
      supplierId: "sup-1",
      lines: [],
    });
    const result = await createSupplierInvoice(actor(), {
      supplierId: "sup-1",
      purchaseOrderId: "po-1",
      invoiceNumber: "F-102",
      invoiceDate: "2026-12-01",
      lines: [
        {
          description: "Skrue",
          quantity: "1",
          unitPrice: "10",
          purchaseOrderLineId: "pol-other",
        },
      ],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: INVOICE_ERROR_CODES.invalidLine,
      });
    }
  });

  it("avviser faktura mot leverandør som ikke eier ordren", async () => {
    mocks.prisma.purchaseOrder.findFirst.mockResolvedValue({
      id: "po-1",
      number: "PO-1",
      supplierId: "sup-other",
      lines: [],
    });
    const result = await createSupplierInvoice(actor(), {
      supplierId: "sup-1",
      purchaseOrderId: "po-1",
      invoiceNumber: "F-103",
      invoiceDate: "2026-12-01",
      lines: [{ description: "Skrue", quantity: "1", unitPrice: "10" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.details).toMatchObject({
        code: INVOICE_ERROR_CODES.invalidOrder,
      });
    }
  });
});

describe("leverandørfaktura – status og redigering", () => {
  it("avviser ugyldig statusovergang og lar ikke betalte fakturaer redigeres", async () => {
    mocks.prisma.supplierInvoice.findFirst.mockResolvedValue(
      invoiceFixture({ status: "PAID" }),
    );
    const transition = await transitionSupplierInvoice(actor(), "inv-1", {
      status: "OPEN",
    });
    expect(transition.ok).toBe(false);
    if (!transition.ok) {
      expect(transition.reason).toBe("conflict");
      expect(transition.details).toMatchObject({
        code: INVOICE_ERROR_CODES.invalidTransition,
      });
    }
    expect(mocks.prisma.supplierInvoice.update).not.toHaveBeenCalled();

    const update = await updateSupplierInvoice(actor(), {
      id: "inv-1",
      notes: "Prøver å endre",
    });
    expect(update.ok).toBe(false);
    if (!update.ok) {
      expect(update.details).toMatchObject({
        code: INVOICE_ERROR_CODES.invoiceLocked,
      });
    }
  });

  it("overganger til APPROVED og reviderer", async () => {
    mocks.prisma.supplierInvoice.findFirst.mockResolvedValue(
      invoiceFixture({ status: "MATCHED" }),
    );
    const result = await transitionSupplierInvoice(actor(), "inv-1", {
      status: "APPROVED",
    });
    expect(result).toEqual({ ok: true, data: { id: "inv-1", status: "APPROVED" } });
    expect(mocks.prisma.supplierInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "APPROVED" } }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "purchasing.invoice.status_changed" }),
    );
  });

  it("rekjører matching og oppdaterer status til MATCHED eller DISPUTED", async () => {
    mocks.prisma.supplierInvoice.findFirst.mockResolvedValue(
      invoiceFixture({
        status: "DISPUTED",
        purchaseOrderId: "po-1",
        purchaseOrder: {
          id: "po-1",
          number: "PO-1",
          supplierId: "sup-1",
          departmentId: "dep-a",
        },
        lines: [
          {
            id: "line-1",
            description: "Skrue",
            quantity: 10,
            unitPrice: 100,
            vatRate: 25,
            lineTotal: "1000.00",
            sortOrder: 0,
            purchaseOrderLineId: "pol-1",
            purchaseOrderLine: {
              id: "pol-1",
              orderedQuantity: "10",
              receivedQuantity: "10",
              unitCost: "100",
              inventoryItem: { sku: "SKU-1", name: "Skrue" },
            },
          },
        ],
      }),
    );
    const result = await matchSupplierInvoice(actor(), "inv-1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe("MATCHED");
      expect(result.data.allMatched).toBe(true);
    }
    expect(mocks.prisma.supplierInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "MATCHED" } }),
    );
  });

  it("henter detalj med avvik per linje", async () => {
    mocks.prisma.supplierInvoice.findFirst.mockResolvedValue(
      invoiceFixture({
        status: "DISPUTED",
        purchaseOrderId: "po-1",
        purchaseOrder: {
          id: "po-1",
          number: "PO-1",
          supplierId: "sup-1",
          departmentId: "dep-a",
        },
        lines: [
          {
            id: "line-1",
            description: "Skrue",
            quantity: 12,
            unitPrice: 100,
            vatRate: 25,
            lineTotal: "1200.00",
            sortOrder: 0,
            purchaseOrderLineId: "pol-1",
            purchaseOrderLine: {
              id: "pol-1",
              orderedQuantity: "10",
              receivedQuantity: "10",
              unitCost: "100",
              inventoryItem: { sku: "SKU-1", name: "Skrue" },
            },
          },
        ],
      }),
    );
    const result = await getSupplierInvoice(actor(), "inv-1");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.lines[0].matchStatus).toBe("DISPUTED");
      expect(result.data.lines[0].matchIssues).toContain("quantityExceeded");
      expect(result.data.invoice.ediitable).toBe(true);
      expect(result.data.availableTransitions).toEqual(["MATCHED", "CREDITED"]);
    }
  });
});
