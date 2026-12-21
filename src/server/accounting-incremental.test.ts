import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => {
  const prisma: Record<string, any> = {
    invoice: { findFirst: vi.fn() },
    creditNote: { findFirst: vi.fn() },
    accountingSettings: {
      findUnique: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    accountingSync: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    accountingCreditNoteSync: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    accountingCustomer: { findUnique: vi.fn(), create: vi.fn() },
    accountingPayment: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    auditLog: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    $transaction: vi.fn(),
  };
  return {
    prisma,
    syncInvoice: vi.fn(),
    syncCustomer: vi.fn(),
    recordPayment: vi.fn(),
    syncCreditNote: vi.fn(),
    recordRefund: vi.fn(),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn(async () => undefined) }));
vi.mock("./modules", () => ({
  assertModule: vi.fn(async () => undefined),
  moduleEnabled: vi.fn(async () => true),
}));
vi.mock("./invoices", () => ({
  invoiceScopeFor: vi.fn(() => ({})),
  registerPayment: vi.fn(),
}));
vi.mock("@/lib/accounting/provider", () => ({
  resolveAccountingProviderName: () => "fiken",
  accountingProviderInfo: () => ({
    provider: "fiken",
    mode: "api",
    configured: true,
    settings: { baseUrl: true, company: true, paymentAccounts: true },
  }),
  getAccountingProvider: () => ({
    name: "fiken",
    mode: "api",
    configured: () => true,
    testConnection: async () => ({ ok: true, message: "connected" }),
    syncCustomer: mocks.syncCustomer,
    syncInvoice: mocks.syncInvoice,
    recordPayment: mocks.recordPayment,
    syncCreditNote: mocks.syncCreditNote,
    recordRefund: mocks.recordRefund,
  }),
}));

import {
  syncCreditNoteToAccounting,
  syncInvoiceToAccounting,
} from "./accounting";

const office: ServiceActor = {
  id: "office-1",
  name: "Kontor",
  email: "office@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-a",
  permissions: ["customers.manage"],
  permissionsCustomized: true,
  roleDefinition: null,
};

const settingsRow = {
  id: "default",
  provider: "fiken",
  enabled: true,
  backgroundSync: false,
  vatMappingJson: JSON.stringify({ NO25: "HIGH", "12": "LOW" }),
  lastTestedAt: null,
  lastTestOk: null,
  lastTestError: null,
  lastSyncAt: null,
  lastSyncError: null,
  lastReconcileAt: null,
  lastReconcileError: null,
};

const invoiceRow = {
  id: "inv-1",
  invoiceNumber: "F-2026-00001",
  issueDate: new Date("2026-11-09T00:00:00Z"),
  dueDate: new Date("2026-11-23T00:00:00Z"),
  currency: "NOK",
  exchangeRate: new Prisma.Decimal(1),
  notes: null,
  subtotal: new Prisma.Decimal(200),
  discountTotal: new Prisma.Decimal(0),
  vatTotal: new Prisma.Decimal(50),
  total: new Prisma.Decimal(250),
  customer: {
    id: "cust-1",
    name: "Kunde AS",
    orgNumber: null,
    email: null,
    phone: null,
    address: null,
    postalCode: null,
    city: null,
  },
  lines: [
    {
      description: "Service",
      quantity: new Prisma.Decimal(1),
      unit: "stk",
      unitPrice: new Prisma.Decimal(200),
      discountPercent: new Prisma.Decimal(0),
      discountAmount: new Prisma.Decimal(0),
      vatRate: new Prisma.Decimal(25),
      lineTotal: new Prisma.Decimal(200),
      lineVat: new Prisma.Decimal(50),
      taxRate: { code: "NO25", vatCode: "S", externalCode: "HIGH" },
    },
  ],
  payments: [
    {
      id: "pay-1",
      amount: new Prisma.Decimal(250),
      paidAt: new Date("2026-11-10T00:00:00Z"),
      method: "BANK_TRANSFER",
      reference: null,
      reversedAt: null,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback(mocks.prisma),
  );
  mocks.prisma.accountingSettings.findUnique.mockResolvedValue(settingsRow);
  mocks.prisma.accountingSettings.update.mockResolvedValue(settingsRow);
  mocks.prisma.accountingSettings.upsert.mockResolvedValue(settingsRow);
  mocks.prisma.invoice.findFirst.mockResolvedValue(invoiceRow);
  mocks.prisma.accountingCustomer.findUnique.mockResolvedValue({ externalId: "ext-cust-1" });
  mocks.prisma.accountingPayment.findUnique.mockResolvedValue(null);
  mocks.prisma.accountingPayment.create.mockResolvedValue({ id: "ap-1" });
  mocks.prisma.accountingPayment.update.mockResolvedValue({});
  mocks.prisma.accountingSync.update.mockResolvedValue({ id: "sync-1", status: "SYNCED" });
  mocks.prisma.accountingSync.create.mockResolvedValue({ id: "sync-1", status: "PENDING" });
  mocks.syncInvoice.mockResolvedValue({
    externalId: "ext-inv-1",
    externalNumber: "501",
    mode: "api",
  });
  mocks.recordPayment.mockResolvedValue({
    externalId: "ext-pay-1",
    externalNumber: null,
    mode: "api",
  });
  mocks.syncCreditNote.mockResolvedValue({
    externalId: "ext-cn-1",
    externalNumber: "K-1",
    mode: "api",
  });
});

describe("inkrementell regnskapssynk", () => {
  it("synker nye betalinger selv når fakturaen allerede er synkronisert", async () => {
    mocks.prisma.accountingSync.findUnique.mockResolvedValue({
      id: "sync-1",
      invoiceId: "inv-1",
      provider: "fiken",
      status: "SYNCED",
      externalInvoiceId: "ext-inv-1",
      externalInvoiceNumber: "501",
      externalCustomerId: "ext-cust-1",
    });

    const result = await syncInvoiceToAccounting(office, "inv-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      alreadySynced: true,
      paymentsSynced: 1,
      paymentFailures: 0,
    });
    expect(mocks.syncInvoice).not.toHaveBeenCalled();
    expect(mocks.recordPayment).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.accountingPayment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentId: "pay-1",
          idempotencyKey: "accounting-payment:fiken:pay-1",
        }),
      }),
    );
  });

  it("sender MVA-kodekartet fra TaxRate.externalCode til leverandøren", async () => {
    mocks.prisma.accountingSync.findUnique.mockResolvedValue(null);
    await syncInvoiceToAccounting(office, "inv-1");
    expect(mocks.syncInvoice).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            vatCode: "S",
            externalVatCode: "HIGH",
            taxRateCode: "NO25",
          }),
        ],
      }),
    );
  });
});

describe("kreditnotasynk", () => {
  it("bruker AccountingCreditNoteSync og synker kreditnotaen idempotent", async () => {
    mocks.prisma.accountingSync.findUnique.mockResolvedValue({
      id: "sync-1",
      invoiceId: "inv-1",
      provider: "fiken",
      status: "SYNCED",
      externalInvoiceId: "ext-inv-1",
      externalCustomerId: "ext-cust-1",
    });
    mocks.prisma.creditNote.findFirst.mockResolvedValue({
      id: "cn-1",
      creditNoteNumber: "K-2026-00001",
      invoiceId: "inv-1",
      amount: new Prisma.Decimal(100),
      vatAmount: new Prisma.Decimal(25),
      total: new Prisma.Decimal(125),
      reason: "Rabatt",
      issuedAt: new Date("2026-11-11T00:00:00Z"),
      currency: "NOK",
      exchangeRate: new Prisma.Decimal(1),
      invoice: {
        id: "inv-1",
        invoiceNumber: "F-2026-00001",
        currency: "NOK",
        customer: invoiceRow.customer,
      },
      lines: [
        {
          description: "Service",
          quantity: new Prisma.Decimal(1),
          unit: "stk",
          unitPrice: new Prisma.Decimal(100),
          vatRate: new Prisma.Decimal(25),
          lineTotal: new Prisma.Decimal(100),
          lineVat: new Prisma.Decimal(25),
          taxRate: { code: "NO25", vatCode: "S", externalCode: "HIGH" },
        },
      ],
      refunds: [],
    });
    mocks.prisma.accountingCreditNoteSync.findUnique.mockResolvedValue(null);
    mocks.prisma.accountingCreditNoteSync.create.mockResolvedValue({
      id: "cns-1",
      status: "PENDING",
    });
    mocks.prisma.accountingCreditNoteSync.update.mockResolvedValue({
      id: "cns-1",
      status: "SYNCED",
      externalId: "ext-cn-1",
    });

    const result = await syncCreditNoteToAccounting(office, "cn-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      provider: "fiken",
      status: "SYNCED",
      externalId: "ext-cn-1",
      alreadySynced: false,
    });
    expect(mocks.syncCreditNote).toHaveBeenCalledWith(
      expect.objectContaining({
        creditNoteNumber: "K-2026-00001",
        externalInvoiceId: "ext-inv-1",
      }),
    );
    expect(mocks.prisma.accountingCreditNoteSync.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          creditNoteId: "cn-1",
          idempotencyKey: "accounting-credit-note:fiken:cn-1",
        }),
      }),
    );
  });
});
