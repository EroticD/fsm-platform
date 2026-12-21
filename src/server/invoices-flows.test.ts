import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => {
  const prisma: Record<string, any> = {
    invoice: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      create: vi.fn(),
    },
    invoiceLine: { deleteMany: vi.fn(), createMany: vi.fn() },
    billingSettings: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    payment: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    creditNote: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    creditNoteLine: { createMany: vi.fn() },
    refund: {
      findMany: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    department: { findFirst: vi.fn() },
    customer: { findFirst: vi.fn() },
    contact: { findFirst: vi.fn() },
    quote: { findFirst: vi.fn() },
    workOrder: { findFirst: vi.fn() },
    report: { findFirst: vi.fn() },
    salesOrder: { findFirst: vi.fn() },
    taxRate: { findMany: vi.fn() },
    currency: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  };
  return {
    prisma,
    audit: vi.fn(),
    notifyUser: vi.fn(),
    enqueueInvoiceSentEmail: vi.fn(),
    enqueuePaymentReceivedEmail: vi.fn(),
    generateInvoiceSnapshotAndPdf: vi.fn(),
    generateCreditNoteSnapshotAndPdf: vi.fn(),
    moduleEnabled: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({
  assertModule: vi.fn(async () => undefined),
  moduleEnabled: mocks.moduleEnabled,
}));
vi.mock("@/server/notifications", () => ({ notifyUser: mocks.notifyUser }));
vi.mock("@/server/email-outbox", () => ({
  enqueueInvoiceSentEmail: mocks.enqueueInvoiceSentEmail,
  enqueuePaymentReceivedEmail: mocks.enqueuePaymentReceivedEmail,
}));
vi.mock("@/server/field-policy", () => ({
  loadFieldPolicyMatrix: vi.fn(async () => ({
    billingAmounts: { ADMIN: "full", OFFICE: "full", TECHNICIAN: "none", USER: "none", CUSTOMER: "full" },
    customerContact: { ADMIN: "full", OFFICE: "full", TECHNICIAN: "full", USER: "full", CUSTOMER: "full" },
  })),
}));
vi.mock("@/server/portal-access", () => ({ resolvePortalAccess: vi.fn() }));
vi.mock("@/server/quotes", () => ({ quoteScopeFor: vi.fn(() => ({})) }));
vi.mock("@/lib/departments", () => ({ getDefaultDepartmentId: vi.fn(async () => "dep-a") }));
vi.mock("./invoice-pdf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./invoice-pdf")>();
  return {
    ...actual,
    generateInvoiceSnapshotAndPdf: mocks.generateInvoiceSnapshotAndPdf,
    generateCreditNoteSnapshotAndPdf: mocks.generateCreditNoteSnapshotAndPdf,
  };
});

import { validateKid } from "@/lib/kid";
import {
  createInvoice,
  listInvoices,
  markOverdueInvoices,
  registerCreditNote,
  registerPayment,
  reversePayment,
  sendInvoice,
} from "./invoices";

const office: ServiceActor = {
  id: "office-1",
  name: "Kontor",
  email: "office@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-a",
  permissions: ["customers.manage", "customers.view"],
  permissionsCustomized: true,
  roleDefinition: null,
};

function dec(value: number) {
  return new Prisma.Decimal(value);
}

function reset() {
  vi.clearAllMocks();
  mocks.moduleEnabled.mockResolvedValue(false);
  mocks.prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback(mocks.prisma),
  );
  mocks.prisma.$queryRaw.mockResolvedValue([]);
  mocks.prisma.taxRate.findMany.mockResolvedValue([]);
  mocks.prisma.currency.findUnique.mockResolvedValue(null);
  mocks.prisma.billingSettings.findUnique.mockResolvedValue({
    id: "default",
    vatRate: dec(25),
    invoiceDueDays: 14,
    quoteValidityDays: 30,
    approvalTokenTtlHours: 72,
    invoicePrefix: "F",
    nextInvoiceNumber: 1,
    creditNotePrefix: "K",
    nextCreditNoteNumber: 1,
    dunningEnabled: true,
    firstReminderDays: 3,
    secondReminderDays: 10,
    collectionNoticeDays: 14,
    reminderFee: dec(0),
    lateInterestRate: dec(0),
  });
  mocks.prisma.billingSettings.update.mockResolvedValue({
    invoicePrefix: "F",
    nextInvoiceNumber: 2,
    creditNotePrefix: "K",
    nextCreditNoteNumber: 2,
  });
  mocks.prisma.billingSettings.upsert.mockResolvedValue({
    id: "default",
    vatRate: dec(25),
    invoiceDueDays: 14,
  });
  mocks.prisma.user.findMany.mockResolvedValue([{ id: "user-1" }]);
  mocks.prisma.auditLog = { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) };
  mocks.prisma.invoiceLine.deleteMany.mockResolvedValue({ count: 0 });
  mocks.prisma.invoiceLine.createMany.mockResolvedValue({ count: 0 });
  mocks.prisma.creditNoteLine.createMany.mockResolvedValue({ count: 0 });
  mocks.generateInvoiceSnapshotAndPdf.mockResolvedValue(null);
  mocks.generateCreditNoteSnapshotAndPdf.mockResolvedValue(null);
  mocks.notifyUser.mockResolvedValue(undefined);
  mocks.enqueueInvoiceSentEmail.mockResolvedValue({ queued: true });
  mocks.enqueuePaymentReceivedEmail.mockResolvedValue({ queued: true });
}

beforeEach(reset);

describe("fakturaflyt – utstedelse", () => {
  it("markOverdue bruker now-datoen i stedet for veggklokken", async () => {
    mocks.moduleEnabled.mockResolvedValue(true);
    mocks.prisma.invoice.findMany.mockResolvedValue([
      { id: "inv-1", invoiceNumber: "F-2026-00001" },
    ]);
    mocks.prisma.invoice.updateMany.mockResolvedValue({ count: 1 });

    const now = new Date("2026-06-01T12:00:00.000Z");
    const marked = await markOverdueInvoices(now);

    expect(marked).toBe(1);
    const where = mocks.prisma.invoice.findMany.mock.calls[0][0].where;
    expect(where.dueDate.lt.toISOString().slice(0, 10)).toBe("2026-06-01");
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        retentionClass: "ACCOUNTING_5Y",
        metadata: { overdueAt: now.toISOString() },
      }),
    );
  });

  it("sender med sendingsdato som utstedelsesdato, ny forfall og gyldig KID", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue({
      id: "inv-1",
      status: "DRAFT",
      invoiceNumber: null,
      issueDate: new Date("2025-01-01T00:00:00Z"),
      dueDate: new Date("2025-01-15T00:00:00Z"),
      total: dec(250),
    });
    mocks.prisma.invoice.updateMany.mockResolvedValue({ count: 1 });
    mocks.prisma.invoice.findUnique.mockResolvedValue({
      id: "inv-1",
      invoiceNumber: "F-2026-00001",
      customerId: "cust-1",
      contactId: null,
      currency: "NOK",
      total: dec(250),
      dueDate: new Date("2026-12-21T00:00:00Z"),
      customer: { name: "Kunde AS" },
    });

    const result = await sendInvoice(office, "inv-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.alreadySent).toBe(false);

    const data = mocks.prisma.invoice.updateMany.mock.calls[0][0].data;
    const today = new Date();
    const expectedIssue = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );
    expect(data.issueDate.getTime()).toBe(expectedIssue.getTime());
    expect(data.dueDate.getTime()).toBe(expectedIssue.getTime() + 14 * 86_400_000);
    expect(data.kid).toMatch(/^\d{15}$/);
    expect(validateKid(data.kid)).toBe(true);
    expect(mocks.generateInvoiceSnapshotAndPdf).toHaveBeenCalledWith("inv-1");
    expect(mocks.enqueueInvoiceSentEmail).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ retentionClass: "ACCOUNTING_5Y" }),
    );
  });

  it("kopierer ordrelinjer når fakturaen lages fra en salgsordre uten egne linjer", async () => {
    mocks.prisma.salesOrder.findFirst.mockResolvedValue({
      id: "so-1",
      orderNumber: "SO-2026-0001",
      title: "Ordre",
      status: "CONFIRMED",
      customerId: "cust-1",
      contactId: null,
      departmentId: "dep-a",
      quote: null,
      currency: "NOK",
      exchangeRate: dec(1),
      lines: [
        {
          description: "Ordrelinje",
          quantity: dec(2),
          unit: "stk",
          unitPrice: dec(150),
          vatRate: dec(25),
          discountPercent: dec(0),
          discountAmount: dec(0),
          taxRateId: null,
        },
      ],
    });
    mocks.prisma.customer.findFirst.mockResolvedValue({ id: "cust-1", departmentId: "dep-a" });
    mocks.prisma.department.findFirst.mockResolvedValue({ id: "dep-a" });
    mocks.prisma.invoice.findFirst.mockResolvedValue(null);
    mocks.prisma.invoice.create.mockResolvedValue({ id: "inv-new" });

    const result = await createInvoice(office, { salesOrderId: "so-1" });
    expect(result).toMatchObject({ ok: true, data: { id: "inv-new" } });
    const created = mocks.prisma.invoice.create.mock.calls[0][0].data;
    expect(created.salesOrderId).toBe("so-1");
    expect(created.subtotal.toFixed(2)).toBe("300.00");
    expect(created.vatTotal.toFixed(2)).toBe("75.00");
    expect(created.total.toFixed(2)).toBe("375.00");
    const lines = mocks.prisma.invoiceLine.createMany.mock.calls[0][0].data;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ description: "Ordrelinje", unit: "stk" });
  });

  it("sperrer mot aktiv faktura på samme tilbud", async () => {
    mocks.prisma.taxRate.findMany.mockResolvedValue([]);
    mocks.prisma.quote.findFirst.mockResolvedValue({
      id: "q-1",
      quoteNumber: "T-1",
      title: "Tilbud",
      status: "ACCEPTED",
      customerId: "cust-1",
      contactId: null,
      departmentId: "dep-a",
      workOrderId: null,
      currency: "NOK",
      exchangeRate: dec(1),
      convertedSalesOrder: null,
      lines: [
        {
          description: "Service",
          quantity: dec(1),
          unit: "stk",
          unitPrice: dec(100),
          vatRate: dec(25),
          discountPercent: dec(0),
          discountAmount: dec(0),
          taxRateId: null,
        },
      ],
    });
    mocks.prisma.customer.findFirst.mockResolvedValue({ id: "cust-1", departmentId: "dep-a" });
    mocks.prisma.department.findFirst.mockResolvedValue({ id: "dep-a" });
    mocks.prisma.invoice.findFirst.mockResolvedValue({ id: "existing", invoiceNumber: "F-1" });

    const result = await createInvoice(office, { quoteId: "q-1" });
    expect(result).toMatchObject({
      ok: false,
      reason: "conflict",
      details: { code: "invoice.duplicate" },
    });
    expect(mocks.prisma.invoice.create).not.toHaveBeenCalled();
  });
});

describe("fakturaflyt – betaling og reversering", () => {
  const sentInvoice = {
    id: "inv-1",
    status: "SENT",
    total: dec(125),
    paidTotal: dec(0),
    creditedTotal: dec(0),
    dueDate: new Date("2030-01-01T00:00:00Z"),
    issueDate: new Date("2029-12-01T00:00:00Z"),
  };

  it("varsler ikke ved delbetaling, men ved full betaling", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue(sentInvoice);
    mocks.prisma.payment.create.mockResolvedValue({ id: "pay-1" });
    mocks.prisma.invoice.update.mockResolvedValue({});
    mocks.prisma.invoice.findUnique.mockResolvedValue({
      id: "inv-1",
      invoiceNumber: "F-1",
      departmentId: "dep-a",
      customerId: "cust-1",
      contactId: null,
      currency: "NOK",
      total: dec(125),
      customer: { name: "Kunde AS" },
    });

    const partial = await registerPayment(office, "inv-1", {
      amount: "50.00",
      idempotencyKey: "part-1",
    });
    expect(partial.ok).toBe(true);
    expect(mocks.notifyUser).not.toHaveBeenCalled();
    expect(mocks.enqueuePaymentReceivedEmail).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mocks.prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
      callback(mocks.prisma),
    );
    mocks.prisma.$queryRaw.mockResolvedValue([]);
    mocks.prisma.invoice.findFirst.mockResolvedValue(sentInvoice);
    mocks.prisma.payment.create.mockResolvedValue({ id: "pay-2" });
    mocks.prisma.invoice.update.mockResolvedValue({});
    mocks.prisma.invoice.findUnique.mockResolvedValue({
      id: "inv-1",
      invoiceNumber: "F-1",
      departmentId: "dep-a",
      customerId: "cust-1",
      contactId: null,
      currency: "NOK",
      total: dec(125),
      customer: { name: "Kunde AS" },
    });
    mocks.prisma.user.findMany.mockResolvedValue([{ id: "user-1" }]);
    mocks.notifyUser.mockResolvedValue(undefined);
    mocks.enqueuePaymentReceivedEmail.mockResolvedValue({ queued: true });

    const full = await registerPayment(office, "inv-1", {
      amount: "125.00",
      idempotencyKey: "full-1",
    });
    expect(full.ok).toBe(true);
    if (full.ok) expect(full.data.status).toBe("PAID");
    expect(mocks.notifyUser).toHaveBeenCalledTimes(1);
    expect(mocks.enqueuePaymentReceivedEmail).toHaveBeenCalledTimes(1);
  });

  it("reverserer betaling og oppdaterer paidTotal/outstanding/status", async () => {
    mocks.prisma.payment.findFirst.mockResolvedValue({
      id: "pay-1",
      invoiceId: "inv-1",
      amount: dec(50),
      reversedAt: null,
      invoice: {
        id: "inv-1",
        status: "PARTIALLY_PAID",
        total: dec(125),
        paidTotal: dec(100),
        creditedTotal: dec(0),
        dueDate: new Date("2030-01-01T00:00:00Z"),
        issueDate: new Date("2029-12-01T00:00:00Z"),
      },
    });
    mocks.prisma.payment.update.mockResolvedValue({});
    mocks.prisma.invoice.update.mockResolvedValue({});

    const result = await reversePayment(office, "pay-1", { reason: "Feilført" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.status).toBe("PARTIALLY_PAID");
      expect(result.data.alreadyReversed).toBe(false);
    }
    expect(mocks.prisma.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ reversalReason: "Feilført" }),
      }),
    );
    const invoiceUpdate = mocks.prisma.invoice.update.mock.calls[0][0].data;
    expect(invoiceUpdate.paidTotal.toFixed(2)).toBe("50.00");
    expect(invoiceUpdate.outstanding.toFixed(2)).toBe("75.00");
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ retentionClass: "ACCOUNTING_5Y" }),
    );
  });
});

describe("fakturaflyt – kreditnota med blandede satser og refusjon", () => {
  const mixedInvoice = {
    id: "inv-1",
    status: "PAID",
    total: dec(237),
    paidTotal: dec(237),
    creditedTotal: dec(0),
    vatRate: dec(25),
    currency: "NOK",
    exchangeRate: dec(1),
    dueDate: new Date("2030-01-01T00:00:00Z"),
    issueDate: new Date("2029-12-01T00:00:00Z"),
    lines: [
      {
        id: "line-1",
        description: "Høy sats",
        quantity: dec(1),
        unit: "stk",
        unitPrice: dec(100),
        vatRate: dec(25),
        taxRateId: null,
        lineTotal: dec(100),
        lineVat: dec(25),
      },
      {
        id: "line-2",
        description: "Lav sats",
        quantity: dec(1),
        unit: "stk",
        unitPrice: dec(100),
        vatRate: dec(12),
        taxRateId: null,
        lineTotal: dec(100),
        lineVat: dec(12),
      },
    ],
  };

  it("fordeler delkreditt pro rata med MVA per linje og lager PENDING refusjon", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue(mixedInvoice);
    mocks.prisma.creditNote.findMany.mockResolvedValue([]);
    mocks.prisma.creditNote.create.mockResolvedValue({ id: "cn-1" });
    mocks.prisma.refund.findMany.mockResolvedValue([]);
    mocks.prisma.refund.create.mockResolvedValue({ id: "refund-1" });
    mocks.prisma.invoice.update.mockResolvedValue({});

    const result = await registerCreditNote(office, "inv-1", {
      amount: "118.50",
      reason: "Delvis kreditt",
      idempotencyKey: "cn-key-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.duplicate).toBe(false);
    expect(result.data.refundAmount).toBe("118.50");

    const created = mocks.prisma.creditNote.create.mock.calls[0][0].data;
    expect(created.amount.toFixed(2)).toBe("100.00");
    expect(created.vatAmount.toFixed(2)).toBe("18.50");
    expect(created.total.toFixed(2)).toBe("118.50");
    const lines = mocks.prisma.creditNoteLine.createMany.mock.calls[0][0].data;
    expect(lines).toHaveLength(2);
    expect(lines.map((line: { lineVat: Prisma.Decimal }) => line.lineVat.toFixed(2)).sort()).toEqual([
      "12.50",
      "6.00",
    ]);
    expect(mocks.prisma.refund.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amount: expect.anything(),
          status: "PENDING",
        }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ retentionClass: "ACCOUNTING_5Y" }),
    );
  });

  it("er idempotent på idempotencyKey lagret i snapshotet", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue(mixedInvoice);
    mocks.prisma.creditNote.findMany.mockResolvedValue([
      {
        id: "cn-existing",
        creditNoteNumber: "K-2026-00001",
        snapshotJson: JSON.stringify({
          version: 1,
          kind: "credit_note",
          documentNumber: "K-2026-00001",
          lines: [],
          idempotencyKey: "same-key",
        }),
      },
    ]);

    const result = await registerCreditNote(office, "inv-1", {
      amount: "50.00",
      idempotencyKey: "same-key",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.duplicate).toBe(true);
    expect(result.data.creditNoteNumber).toBe("K-2026-00001");
    expect(mocks.prisma.creditNote.create).not.toHaveBeenCalled();
  });
});

describe("fakturaflyt – liste", () => {
  it("henter createdById slik at felt-RBAC «own» kan vurderes", async () => {
    mocks.prisma.invoice.findMany.mockResolvedValue([]);
    mocks.prisma.invoice.count.mockResolvedValue(0);
    await listInvoices(office, {});
    const select = mocks.prisma.invoice.findMany.mock.calls[0][0].select;
    expect(select.createdById).toBe(true);
  });
});
