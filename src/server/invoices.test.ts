import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

const mocks = vi.hoisted(() => ({
  prisma: {
    invoice: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
    },
  },
  loadFieldPolicyMatrix: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/server/field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));
vi.mock("@/server/modules", () => ({
  assertModule: vi.fn(async () => undefined),
  readModuleStates: vi.fn(async () => ({
    core: true,
    equipment: true,
    reports: true,
    documents: true,
  })),
}));
vi.mock("@/server/email-outbox", () => ({
  enqueueInvoiceSentEmail: vi.fn(async () => undefined),
  enqueuePaymentReceivedEmail: vi.fn(async () => undefined),
}));
vi.mock("@/server/notifications", () => ({
  notifyUser: vi.fn(async () => undefined),
}));
vi.mock("@/server/portal-access", () => ({
  resolvePortalAccess: vi.fn(),
}));
vi.mock("@/server/quotes", () => ({
  quoteScopeFor: vi.fn(() => ({})),
}));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => undefined),
  auditStandalone: vi.fn(async () => undefined),
}));
vi.mock("@/lib/departments", () => ({
  getDefaultDepartmentId: vi.fn(async () => "dep-a"),
}));

import {
  exportInvoicesCsv,
  getInvoice,
  listInvoices,
} from "./invoices";

const officePermissions = ["customers.view", "customers.manage"];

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

function dec(value: number) {
  return { toFixed: (digits: number) => value.toFixed(digits) };
}

function invoiceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "inv-1",
    invoiceNumber: "F-100",
    status: "SENT",
    issueDate: null,
    dueDate: null,
    currency: "NOK",
    subtotal: dec(100),
    vatTotal: dec(25),
    total: dec(125),
    paidTotal: dec(0),
    creditedTotal: dec(0),
    outstanding: dec(125),
    createdById: "actor-1",
    customerId: "cust-1",
    customer: {
      id: "cust-1",
      name: "Acme AS",
      customerNumber: "K-100",
      orgNumber: "999888777",
      email: "post@acme.test",
      phone: "12345678",
    },
    contact: {
      id: "contact-1",
      name: "Kontakt",
      email: "kontakt@acme.test",
      phone: "91234567",
    },
    workOrder: null,
    quote: null,
    lines: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadFieldPolicyMatrix.mockResolvedValue(
    structuredClone(DEFAULT_FIELD_POLICY_MATRIX),
  );
});

describe("fakturatjenesten – feltpolicy", () => {
  it("beholder beløpene for OFFICE med standardmatrisen", async () => {
    mocks.prisma.invoice.findFirst.mockResolvedValue(invoiceRow());

    const result = await getInvoice(actor(), "inv-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(
      (
        result.data.total as unknown as { toFixed: (digits: number) => string }
      ).toFixed(2),
    ).toBe("125.00");
    expect(
      (result.data as { redactedFields?: string[] }).redactedFields,
    ).toBeUndefined();
  });

  it("maskerer beløp når den lagrede matrisen setter OFFICE til «none»", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.billingAmounts.OFFICE = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);
    mocks.prisma.invoice.findFirst.mockResolvedValue(invoiceRow());

    const result = await getInvoice(actor(), "inv-1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.total).toBeNull();
    expect(result.data.outstanding).toBeNull();
    expect(
      (result.data as { redactedFields?: string[] }).redactedFields,
    ).toEqual(expect.arrayContaining(["total", "outstanding"]));
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("maskerer beløp i listen med avvikende matrise", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.billingAmounts.OFFICE = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);
    mocks.prisma.invoice.findMany.mockResolvedValue([invoiceRow()]);
    mocks.prisma.invoice.count.mockResolvedValue(1);

    const result = await listInvoices(actor(), {});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.invoices[0].total).toBeNull();
    expect(result.data.invoices[0].outstanding).toBeNull();
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("lar «own» gjelde egne rader i CSV-eksporten", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.billingAmounts.OFFICE = "own";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);
    mocks.prisma.invoice.findMany.mockResolvedValue([
      invoiceRow({
        invoiceNumber: "F-1",
        createdById: "actor-1",
        subtotal: dec(111),
        vatTotal: dec(1),
        total: dec(112),
        paidTotal: dec(0),
        creditedTotal: dec(0),
        outstanding: dec(112),
      }),
      invoiceRow({
        invoiceNumber: "F-2",
        createdById: "other-actor",
        subtotal: dec(222),
        vatTotal: dec(2),
        total: dec(224),
        paidTotal: dec(0),
        creditedTotal: dec(0),
        outstanding: dec(224),
      }),
    ]);

    const result = await exportInvoicesCsv(actor(), {});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.csv).toContain("111.00");
    expect(result.data.csv).toContain("112.00");
    expect(result.data.csv).not.toContain("222.00");
    expect(result.data.csv).not.toContain("224.00");
    expect(result.data.csv).toContain("••••");
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("skjuler alle beløp i CSV-eksporten når matrisen sier «none»", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.billingAmounts.OFFICE = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);
    mocks.prisma.invoice.findMany.mockResolvedValue([invoiceRow()]);

    const result = await exportInvoicesCsv(actor(), {});

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.csv).not.toContain("125.00");
    expect(result.data.csv).toContain("••••");
  });
});
