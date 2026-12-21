// i18n-ignore-file: revisjonshandlinger er lagrede driftsdata, ikke UI-tekst.
import { Prisma, PaymentMethod, RefundMethod, type InvoiceStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { getDefaultDepartmentId } from "@/lib/departments";
import { addDaysUtc, parseDateOnly, todayUtc, toDateOnly } from "@/lib/dates";
import { LIMITS, cleanMarkdown, cleanText } from "@/lib/sanitize";
import { toCsv } from "@/lib/csv";
import { generateKid } from "@/lib/kid";
import {
  MAX_LINES,
  MAX_QUANTITY,
  MAX_UNIT_PRICE,
  calculateDocument,
  deriveInvoiceStatus,
  normalizeCurrency,
  normalizeDiscountAmount,
  normalizeDiscountPercent,
  normalizeExchangeRate,
  normalizeVatRate,
  parseMoney,
  payableAmount,
  roundMoney,
  type RawLine,
} from "@/lib/billing";
import {
  BILLING_AMOUNT_FIELDS,
  CUSTOMER_CONTACT_FIELDS,
  fieldAccess,
  redactRecord,
  type FieldPolicyMatrix,
} from "@/lib/field-rbac";
import { parseDocumentSnapshot, snapshotIdempotencyKey } from "@/lib/invoice-snapshot";
import { loadFieldPolicyMatrix } from "./field-policy";
import { resolvePortalAccess } from "./portal-access";
import { quoteScopeFor } from "./quotes";
import { assertModule } from "./modules";
import { notifyUser } from "./notifications";
import {
  enqueueInvoiceSentEmail,
  enqueuePaymentReceivedEmail,
} from "./email-outbox";
import {
  buildInvoiceSnapshot,
  buildCreditNoteSnapshot,
  generateCreditNoteSnapshotAndPdf,
  generateInvoiceSnapshotAndPdf,
  invoiceSnapshotInclude,
  loadBrandingForDocument,
  parseDocumentSnapshot as parseSnapshot,
  readStoredPdf,
  renderSnapshotPdf,
  type InvoiceSnapshotRow,
} from "./invoice-pdf";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceFailure,
  type ServiceResult,
} from "./actor";
import type { ErrorCode } from "@/lib/error-codes";

/**
 * Fakturatjenesten.
 *
 * Ingen ekstern betalingsleverandør er koblet på i v1. Betalinger registreres
 * manuelt (bankoverføring, kontant eller annet), og kunden kan se status i
 * kundeportalen. Alle totaler regnes om på serveren. Utstedte dokumenter
 * fryses i et snapshot med PDF og KID.
 */

export const INVOICE_STATUSES = [
  "DRAFT",
  "SENT",
  "PARTIALLY_PAID",
  "PAID",
  "OVERDUE",
  "CREDITED",
] as const;

export type InvoiceStatusValue = (typeof INVOICE_STATUSES)[number];
export const PAYMENT_METHODS = ["BANK_TRANSFER", "CASH", "OTHER", "ONLINE"] as const;
export type PaymentMethodValue = (typeof PAYMENT_METHODS)[number];

export const REFUND_METHODS = ["BANK_TRANSFER", "CARD", "VIPPS", "OTHER"] as const;
export type RefundMethodValue = (typeof REFUND_METHODS)[number];

export const REFUND_STATUSES = ["PENDING", "PAID", "FAILED", "CANCELLED"] as const;
export type RefundStatusValue = (typeof REFUND_STATUSES)[number];

const ACTIVE_INVOICE_STATUSES = ["DRAFT", "SENT", "PARTIALLY_PAID", "PAID", "OVERDUE"] as const;

export function isInvoiceStatus(value: string): value is InvoiceStatusValue {
  return (INVOICE_STATUSES as readonly string[]).includes(value);
}

export function isPaymentMethod(value: string): value is PaymentMethodValue {
  return (PAYMENT_METHODS as readonly string[]).includes(value);
}

export function isRefundMethod(value: string): value is RefundMethodValue {
  return (REFUND_METHODS as readonly string[]).includes(value);
}

export function isRefundStatus(value: string): value is RefundStatusValue {
  return (REFUND_STATUSES as readonly string[]).includes(value);
}

export type InvoiceInput = {
  customerId?: unknown;
  contactId?: unknown;
  workOrderId?: unknown;
  reportId?: unknown;
  quoteId?: unknown;
  salesOrderId?: unknown;
  departmentId?: unknown;
  issueDate?: unknown;
  dueDate?: unknown;
  notes?: unknown;
  vatRate?: unknown;
  currency?: unknown;
  exchangeRate?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  lines?: unknown;
};

export type InvoiceListFilters = {
  status?: InvoiceStatusValue | null;
  overdue?: boolean;
  customerId?: string;
  query?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

function id(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function optionalId(value: unknown): string | null {
  return id(value) || null;
}

export function invoiceScopeFor(actor: ServiceActor): Prisma.InvoiceWhereInput {
  if (!actor.isActive) return { id: { in: [] } };
  if (actor.role === "ADMIN") return {};
  if (actor.role === "CUSTOMER") {
    return {
      customerId: actor.customerId ?? "__none__",
      status: { in: ["SENT", "PARTIALLY_PAID", "PAID", "OVERDUE", "CREDITED"] },
    };
  }
  if (
    !can(actor, "customers.view") &&
    !can(actor, "customers.manage") &&
    !can(actor, "workorders.view")
  ) {
    return { id: { in: [] } };
  }
  if (!actor.departmentId) return { id: { in: [] } };
  return {
    departmentId: actor.departmentId,
    department: { isActive: true },
  };
}

function canManageInvoices(actor: ServiceActor): boolean {
  return actor.isActive && (isAdminActor(actor) || can(actor, "customers.manage"));
}

function requireManage(actor: ServiceActor): ServiceFailure | null {
  if (!canManageInvoices(actor)) return fail("forbidden");
  return null;
}

/**
 * Feltnivå-RBAC for fakturabeløp. ADMIN/OFFICE og kunden selv ser alt;
 * montører og andre interne uten eksplisitt feltilgang får maskerte beløp.
 */
function redactInvoiceAmounts<T extends object>(
  actor: ServiceActor,
  invoice: T,
  customerId: string | null,
  matrix: FieldPolicyMatrix,
  ownerId?: string | null,
): T {
  return redactRecord(actor, invoice, {
    group: "billingAmounts",
    fields: BILLING_AMOUNT_FIELDS,
    customerId,
    ownerId,
    matrix,
  }) as T;
}

export async function getBillingSettings() {
  const existing = await prisma.billingSettings.findUnique({
    where: { id: "default" },
  });
  if (existing) return existing;
  return prisma.billingSettings.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });
}

type NormalizedLine = {
  description: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxRateId: string | null;
};

type TaxRateInfo = {
  id: string;
  code: string;
  rate: Prisma.Decimal;
  vatCode: string;
};

async function loadTaxRateMap(): Promise<Map<string, TaxRateInfo>> {
  try {
    const rows = await prisma.taxRate.findMany({
      select: { id: true, code: true, rate: true, vatCode: true },
    });
    return new Map(rows.map((row) => [row.id, row]));
  } catch {
    return new Map();
  }
}

function normalizeLines(
  raw: unknown,
  fallbackVatRate: unknown,
  taxRates: Map<string, TaxRateInfo> = new Map(),
): NormalizedLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) return null;
  const result: NormalizedLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const line = entry as Record<string, unknown>;
    const description = cleanText(line.description, { maxLength: LIMITS.title });
    const quantity = parseMoney(line.quantity);
    const unitPrice = parseMoney(line.unitPrice);
    if (!description || !quantity || !unitPrice) return null;
    if (quantity.lte(0) || quantity.gt(MAX_QUANTITY)) return null;
    if (unitPrice.lt(0) || unitPrice.gt(MAX_UNIT_PRICE)) return null;
    const requestedTaxRateId = typeof line.taxRateId === "string" ? line.taxRateId.trim() : "";
    const taxRate = requestedTaxRateId ? taxRates.get(requestedTaxRateId) : undefined;
    const vatRate = taxRate
      ? new Prisma.Decimal(taxRate.rate)
      : new Prisma.Decimal(
          normalizeVatRate(line.vatRate, Number(normalizeVatRate(fallbackVatRate))),
        );
    result.push({
      description,
      quantity,
      unit: cleanText(line.unit, { maxLength: LIMITS.short }) || "stk",
      unitPrice,
      vatRate,
      discountPercent: normalizeDiscountPercent(line.discountPercent),
      discountAmount: normalizeDiscountAmount(line.discountAmount),
      taxRateId: taxRate?.id ?? null,
    });
  }
  return result;
}

function toRawLines(lines: NormalizedLine[]): RawLine[] {
  return lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    vatRate: line.vatRate,
    discountPercent: line.discountPercent,
    discountAmount: line.discountAmount,
    taxRateId: line.taxRateId,
  }));
}

async function resolveDepartment(
  actor: ServiceActor,
  requested: unknown,
  workOrderDepartmentId: string | null,
  customerDepartmentId: string | null,
): Promise<string | null> {
  if (!isAdminActor(actor)) {
    if (!actor.departmentId) return null;
    const department = await prisma.department.findFirst({
      where: { id: actor.departmentId, isActive: true },
      select: { id: true },
    });
    return department?.id ?? null;
  }
  for (const candidate of [optionalId(requested), workOrderDepartmentId, customerDepartmentId]) {
    if (!candidate) continue;
    const department = await prisma.department.findFirst({
      where: { id: candidate, isActive: true },
      select: { id: true },
    });
    if (department) return department.id;
  }
  return getDefaultDepartmentId();
}

function invoiceNumberFor(prefix: string, sequence: number, issueDate: Date): string {
  const year = issueDate.getUTCFullYear();
  return `${prefix}-${year}-${String(sequence).padStart(5, "0")}`;
}

async function allocateInvoiceNumber(
  tx: Prisma.TransactionClient,
  issueDate: Date,
): Promise<string> {
  const settings = await tx.billingSettings.update({
    where: { id: "default" },
    data: { nextInvoiceNumber: { increment: 1 } },
    select: { invoicePrefix: true, nextInvoiceNumber: true },
  });
  return invoiceNumberFor(
    cleanText(settings.invoicePrefix, { maxLength: 20 }) || "F",
    settings.nextInvoiceNumber - 1,
    issueDate,
  );
}

async function allocateCreditNoteNumber(
  tx: Prisma.TransactionClient,
  issuedAt: Date,
): Promise<string> {
  const settings = await tx.billingSettings.update({
    where: { id: "default" },
    data: { nextCreditNoteNumber: { increment: 1 } },
    select: { creditNotePrefix: true, nextCreditNoteNumber: true },
  });
  return invoiceNumberFor(
    cleanText(settings.creditNotePrefix, { maxLength: 20 }) || "K",
    settings.nextCreditNoteNumber - 1,
    issuedAt,
  );
}

async function writeInvoiceLines(
  tx: Prisma.TransactionClient,
  invoiceId: string,
  calculated: ReturnType<typeof calculateDocument>,
): Promise<void> {
  await tx.invoiceLine.deleteMany({ where: { invoiceId } });
  if (calculated.lines.length === 0) return;
  await tx.invoiceLine.createMany({
    data: calculated.lines.map((line) => ({
      invoiceId,
      sortOrder: line.sortOrder,
      description: line.description,
      quantity: new Prisma.Decimal(line.quantity),
      unit: line.unit,
      unitPrice: new Prisma.Decimal(line.unitPrice),
      discountPercent: new Prisma.Decimal(line.discountPercent),
      discountAmount: new Prisma.Decimal(line.discountAmount),
      vatRate: new Prisma.Decimal(line.vatRate),
      taxRateId: line.taxRateId,
      lineTotal: new Prisma.Decimal(line.lineTotal),
      lineVat: new Prisma.Decimal(line.lineVat),
    })),
  });
}

type SourceContext = {
  customerId: string;
  contactId: string | null;
  workOrderId: string | null;
  reportId: string | null;
  quoteId: string | null;
  salesOrderId: string | null;
  departmentId: string | null;
  sourceLabel: string;
  quoteLines?: NormalizedLine[];
  salesOrderLines?: NormalizedLine[];
  currency?: string;
  exchangeRate?: Prisma.Decimal;
};

type SourceError = { error: "invalid" | "not_found" | "conflict" };

function sourceDepartmentAllowed(actor: ServiceActor, departmentId: string | null): boolean {
  if (isAdminActor(actor)) return true;
  if (!actor.departmentId || !departmentId) return false;
  return actor.departmentId === departmentId;
}

async function resolveSource(
  actor: ServiceActor,
  input: InvoiceInput,
  taxRates: Map<string, TaxRateInfo> = new Map(),
): Promise<SourceContext | SourceError> {
  const quoteId = optionalId(input.quoteId);
  const workOrderId = optionalId(input.workOrderId);
  const reportId = optionalId(input.reportId);
  const salesOrderId = optionalId(input.salesOrderId);
  let customerId = optionalId(input.customerId);
  let contactId = optionalId(input.contactId);
  let resolvedWorkOrderId = workOrderId;
  let resolvedSalesOrderId = salesOrderId;
  let departmentId: string | null = null;
  let sourceLabel = "manuell faktura";
  let quoteLines: NormalizedLine[] | undefined;
  let salesOrderLines: NormalizedLine[] | undefined;
  let currency: string | undefined;
  let exchangeRate: Prisma.Decimal | undefined;
  const requiresCompletedWorkOrder = Boolean(workOrderId || reportId);

  if (quoteId) {
    const quote = await prisma.quote.findFirst({
      where: { id: quoteId, AND: [quoteScopeFor(actor)] },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        convertedSalesOrder: { select: { id: true, orderNumber: true } },
      },
    });
    if (!quote) return { error: "not_found" };
    if (!sourceDepartmentAllowed(actor, quote.departmentId)) return { error: "not_found" };
    if (quote.status !== "ACCEPTED") return { error: "conflict" };
    if (quote.customerId) {
      if (customerId && customerId !== quote.customerId) return { error: "invalid" };
      customerId = quote.customerId;
    }
    if (!customerId) return { error: "invalid" };
    contactId = contactId ?? quote.contactId;
    departmentId = quote.departmentId;
    resolvedWorkOrderId = resolvedWorkOrderId ?? quote.workOrderId;
    resolvedSalesOrderId =
      resolvedSalesOrderId ?? quote.convertedSalesOrder?.id ?? null;
    sourceLabel = `tilbud ${quote.quoteNumber ?? quote.title}`;
    currency = quote.currency;
    exchangeRate = new Prisma.Decimal(quote.exchangeRate);
    quoteLines = quote.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      vatRate: line.vatRate,
      discountPercent: line.discountPercent,
      discountAmount: line.discountAmount,
      taxRateId: line.taxRateId,
    }));
  }

  if (reportId) {
    const report = await prisma.report.findFirst({
      where: { id: reportId, deletedAt: null },
      select: {
        id: true,
        name: true,
        templateTitle: true,
        workOrderId: true,
        workOrder: {
          select: {
            id: true,
            title: true,
            status: true,
            customerId: true,
            contactId: true,
            departmentId: true,
            salesOrderId: true,
          },
        },
      },
    });
    if (!report) return { error: "not_found" };
    if (!sourceDepartmentAllowed(actor, report.workOrder.departmentId)) {
      return { error: "not_found" };
    }
    if (resolvedWorkOrderId && resolvedWorkOrderId !== report.workOrderId) return { error: "invalid" };
    if (report.workOrder.status !== "COMPLETED") return { error: "conflict" };
    resolvedWorkOrderId = report.workOrderId;
    resolvedSalesOrderId = resolvedSalesOrderId ?? report.workOrder.salesOrderId;
    customerId = customerId ?? report.workOrder.customerId;
    contactId = contactId ?? report.workOrder.contactId;
    departmentId = departmentId ?? report.workOrder.departmentId;
    sourceLabel = `rapport ${report.name ?? report.templateTitle ?? report.id}`;
  }

  if (resolvedWorkOrderId) {
    const workOrder = await prisma.workOrder.findFirst({
      where: { id: resolvedWorkOrderId, deletedAt: null },
      select: {
        id: true,
        title: true,
        status: true,
        customerId: true,
        contactId: true,
        departmentId: true,
        salesOrderId: true,
      },
    });
    if (!workOrder) return { error: "not_found" };
    if (!sourceDepartmentAllowed(actor, workOrder.departmentId)) {
      return { error: "not_found" };
    }
    if (requiresCompletedWorkOrder && workOrder.status !== "COMPLETED") {
      return { error: "conflict" };
    }
    if (customerId && workOrder.customerId && customerId !== workOrder.customerId) {
      return { error: "invalid" };
    }
    customerId = customerId ?? workOrder.customerId;
    contactId = contactId ?? workOrder.contactId;
    departmentId = departmentId ?? workOrder.departmentId;
    if (!reportId) sourceLabel = `oppdrag ${workOrder.title}`;
  }

  if (resolvedSalesOrderId) {
    const salesOrder = await prisma.salesOrder.findFirst({
      where: { id: resolvedSalesOrderId },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        quote: { select: { id: true, quoteNumber: true } },
      },
    });
    if (!salesOrder) return { error: "not_found" };
    if (!sourceDepartmentAllowed(actor, salesOrder.departmentId)) {
      return { error: "not_found" };
    }
    if (salesOrder.status === "CANCELLED") return { error: "conflict" };
    if (customerId && salesOrder.customerId && customerId !== salesOrder.customerId) {
      return { error: "invalid" };
    }
    customerId = customerId ?? salesOrder.customerId;
    contactId = contactId ?? salesOrder.contactId;
    departmentId = departmentId ?? salesOrder.departmentId;
    if (!quoteId && salesOrder.quote?.id) {
      resolvedWorkOrderId = resolvedWorkOrderId ?? null;
    }
    currency = currency ?? salesOrder.currency;
    exchangeRate = exchangeRate ?? new Prisma.Decimal(salesOrder.exchangeRate);
    salesOrderLines = salesOrder.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      vatRate: line.vatRate,
      discountPercent: line.discountPercent,
      discountAmount: line.discountAmount,
      taxRateId: line.taxRateId,
    }));
    if (!quoteId && !workOrderId && !reportId) {
      sourceLabel = `ordre ${salesOrder.orderNumber}`;
    }
  }

  if (!customerId) return { error: "invalid" };
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true, departmentId: true },
  });
  if (!customer) return { error: "not_found" };
  if (contactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: contactId, customerId },
      select: { id: true },
    });
    if (!contact) return { error: "invalid" };
  }

  const resolvedDepartmentId = await resolveDepartment(
    actor,
    input.departmentId,
    departmentId,
    customer.departmentId,
  );
  if (!resolvedDepartmentId) return { error: "invalid" };

  return {
    customerId,
    contactId,
    workOrderId: resolvedWorkOrderId,
    reportId,
    quoteId,
    salesOrderId: resolvedSalesOrderId,
    departmentId: resolvedDepartmentId,
    sourceLabel,
    quoteLines,
    salesOrderLines,
    currency,
    exchangeRate,
  };
}

async function findActiveDuplicateInvoice(
  tx: Prisma.TransactionClient,
  source: SourceContext,
  excludeInvoiceId?: string,
): Promise<{ id: string; invoiceNumber: string | null } | null> {
  const or: Prisma.InvoiceWhereInput[] = [];
  if (source.quoteId) or.push({ quoteId: source.quoteId });
  if (source.workOrderId) or.push({ workOrderId: source.workOrderId });
  if (source.reportId) or.push({ reportId: source.reportId });
  if (source.salesOrderId) or.push({ salesOrderId: source.salesOrderId });
  if (or.length === 0) return null;
  return tx.invoice.findFirst({
    where: {
      AND: [
        { OR: or },
        { status: { in: [...ACTIVE_INVOICE_STATUSES] } },
        ...(excludeInvoiceId ? [{ id: { not: excludeInvoiceId } }] : []),
      ],
    },
    select: { id: true, invoiceNumber: true },
  });
}

async function resolveCurrencyAndRate(
  requestedCurrency: unknown,
  requestedRate: unknown,
  fallbackCurrency?: string,
  fallbackRate?: Prisma.Decimal | null,
): Promise<{ currency: string; exchangeRate: Prisma.Decimal }> {
  const rawCurrency =
    requestedCurrency !== undefined && requestedCurrency !== null && String(requestedCurrency).trim() !== ""
      ? requestedCurrency
      : fallbackCurrency;
  const currency = normalizeCurrency(rawCurrency ?? "NOK");
  if (currency === "NOK") {
    return { currency, exchangeRate: new Prisma.Decimal(1) };
  }
  if (requestedRate !== undefined && requestedRate !== null && String(requestedRate).trim() !== "") {
    const parsed = parseMoney(requestedRate);
    if (parsed && parsed.gt(0)) {
      return { currency, exchangeRate: normalizeExchangeRate(parsed) };
    }
  }
  if (fallbackRate && fallbackRate.gt(0)) {
    return { currency, exchangeRate: normalizeExchangeRate(fallbackRate) };
  }
  try {
    const row = await prisma.currency.findUnique({ where: { code: currency } });
    if (row?.exchangeRateToNok && new Prisma.Decimal(row.exchangeRateToNok).gt(0)) {
      return { currency, exchangeRate: normalizeExchangeRate(row.exchangeRateToNok) };
    }
  } catch {
    // Faller tilbake til kurs 1.
  }
  return { currency, exchangeRate: new Prisma.Decimal(1) };
}

export type InvoiceListItem = {
  id: string;
  invoiceNumber: string | null;
  status: InvoiceStatus;
  issueDate: Date | null;
  dueDate: Date | null;
  total: Prisma.Decimal;
  paidTotal: Prisma.Decimal;
  creditedTotal: Prisma.Decimal;
  outstanding: Prisma.Decimal;
  currency: string;
  createdById: string | null;
  customer: { id: string; name: string };
  workOrder: { id: string; title: string } | null;
  lines: Array<{ description: string }>;
};

export async function listInvoices(
  actor: ServiceActor,
  options: InvoiceListFilters = {},
): Promise<ServiceResult<{ invoices: InvoiceListItem[]; total: number }>> {
  if (!actor.isActive) return fail("forbidden");
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, options.pageSize ?? 25));
  const query = cleanText(options.query, { maxLength: 100 });
  const from = options.from ? parseDateOnly(options.from) : null;
  const to = options.to ? parseDateOnly(options.to) : null;
  const where: Prisma.InvoiceWhereInput = {
    AND: [
      invoiceScopeFor(actor),
      options.status ? { status: options.status } : {},
      options.overdue ? { status: { in: ["SENT", "PARTIALLY_PAID", "OVERDUE"] }, dueDate: { lt: todayUtc() } } : {},
      options.customerId ? { customerId: options.customerId } : {},
      from ? { issueDate: { gte: from } } : {},
      to ? { issueDate: { lte: to } } : {},
      query
        ? {
            OR: [
              { invoiceNumber: { contains: query, mode: "insensitive" } },
              { customer: { name: { contains: query, mode: "insensitive" } } },
              { workOrder: { title: { contains: query, mode: "insensitive" } } },
              { lines: { some: { description: { contains: query, mode: "insensitive" } } } },
            ],
          }
        : {},
    ],
  };
  const [invoices, total, matrix] = await Promise.all([
    prisma.invoice.findMany({
      where,
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        invoiceNumber: true,
        status: true,
        issueDate: true,
        dueDate: true,
        total: true,
        paidTotal: true,
        creditedTotal: true,
        outstanding: true,
        currency: true,
        createdById: true,
        customer: { select: { id: true, name: true } },
        workOrder: { select: { id: true, title: true } },
        lines: { orderBy: { sortOrder: "asc" }, take: 1, select: { description: true } },
      },
    }),
    prisma.invoice.count({ where }),
    loadFieldPolicyMatrix(),
  ]);
  return ok({
    invoices: invoices.map((invoice) =>
      redactInvoiceAmounts(
        actor,
        invoice,
        invoice.customer.id,
        matrix,
        invoice.createdById ?? null,
      ),
    ),
    total,
  });
}

export async function getInvoice(actor: ServiceActor, invoiceId: string) {
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");
  const [invoice, matrix] = await Promise.all([
    prisma.invoice.findFirst({
      where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
      include: {
        lines: {
          orderBy: { sortOrder: "asc" },
          include: { taxRate: { select: { id: true, code: true, name: true, rate: true, vatCode: true } } },
        },
        payments: { orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }] },
        creditNotes: {
          orderBy: { issuedAt: "desc" },
          include: {
            lines: {
              orderBy: { sortOrder: "asc" },
              include: { taxRate: { select: { code: true, vatCode: true } } },
            },
            refunds: { orderBy: { createdAt: "desc" } },
          },
        },
        dunningEvents: { orderBy: { sentAt: "desc" }, take: 50 },
        accountingSyncs: { orderBy: { updatedAt: "desc" }, take: 1 },
        customer: {
          select: {
            id: true,
            name: true,
            customerNumber: true,
            orgNumber: true,
            email: true,
            phone: true,
            address: true,
            postalCode: true,
            city: true,
          },
        },
        contact: { select: { id: true, name: true, email: true, phone: true } },
        department: { select: { id: true, name: true } },
        workOrder: { select: { id: true, title: true, reference: true, status: true } },
        report: { select: { id: true, name: true, reportNumber: true } },
        quote: { select: { id: true, quoteNumber: true, title: true } },
        salesOrder: { select: { id: true, orderNumber: true, title: true } },
      },
    }),
    loadFieldPolicyMatrix(),
  ]);
  if (!invoice) return fail("not_found");
  const contact = invoice.contact
    ? redactRecord(actor, invoice.contact, {
        group: "customerContact",
        fields: CUSTOMER_CONTACT_FIELDS,
        customerId: invoice.customerId,
        matrix,
      })
    : null;
  return ok({
    ...redactInvoiceAmounts(
      actor,
      invoice,
      invoice.customerId,
      matrix,
      invoice.createdById,
    ),
    customer: redactRecord(actor, invoice.customer, {
      group: "customerContact",
      fields: CUSTOMER_CONTACT_FIELDS,
      customerId: invoice.customerId,
      matrix,
    }),
    contact,
  });
}

export async function createInvoice(
  actor: ServiceActor,
  input: InvoiceInput,
): Promise<ServiceResult<{ id: string }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;

  const taxRates = await loadTaxRateMap();
  const source = await resolveSource(actor, input, taxRates);
  if ("error" in source) return fail(source.error);

  const settings = await getBillingSettings();
  const vatRate = normalizeVatRate(input.vatRate, Number(settings.vatRate));
  const provided = Array.isArray(input.lines) ? input.lines : [];
  const rawLines = provided.length > 0 ? provided : source.quoteLines ?? source.salesOrderLines;
  const lines = normalizeLines(rawLines, vatRate, taxRates);
  if (!lines) return fail("invalid");

  const issueDateInput = id(input.issueDate);
  const issueDate = issueDateInput ? parseDateOnly(issueDateInput) : todayUtc();
  if (!issueDate) return fail("invalid");
  const dueDateInput = id(input.dueDate);
  const dueDate = dueDateInput
    ? parseDateOnly(dueDateInput)
    : addDaysUtc(issueDate, Math.max(0, Math.min(365, settings.invoiceDueDays)));
  if (!dueDate || dueDate < issueDate) return fail("invalid");

  const { currency, exchangeRate } = await resolveCurrencyAndRate(
    input.currency,
    input.exchangeRate,
    source.currency ?? "NOK",
    source.exchangeRate ?? null,
  );
  const discountPercent = normalizeDiscountPercent(input.discountPercent);
  const discountAmount = normalizeDiscountAmount(input.discountAmount);
  const calculated = calculateDocument(toRawLines(lines), vatRate, {
    discountPercent,
    discountAmount,
    currency,
    exchangeRate,
  });
  try {
    const created = await prisma.$transaction(async (tx) => {
      const duplicate = await findActiveDuplicateInvoice(tx, source);
      if (duplicate) return { conflict: true as const };
      const invoice = await tx.invoice.create({
        data: {
          status: "DRAFT",
          customerId: source.customerId,
          contactId: source.contactId,
          departmentId: source.departmentId!,
          workOrderId: source.workOrderId ?? undefined,
          reportId: source.reportId ?? undefined,
          quoteId: source.quoteId ?? undefined,
          salesOrderId: source.salesOrderId ?? undefined,
          currency,
          exchangeRate,
          subtotal: new Prisma.Decimal(calculated.subtotal),
          discountPercent,
          discountAmount,
          discountTotal: new Prisma.Decimal(calculated.discountTotal),
          vatTotal: new Prisma.Decimal(calculated.vatTotal),
          total: new Prisma.Decimal(calculated.total),
          outstanding: new Prisma.Decimal(calculated.total),
          vatRate: new Prisma.Decimal(vatRate),
          issueDate,
          dueDate,
          notes: cleanMarkdown(input.notes) || null,
          createdById: actor.id,
          createdByName: actor.name || actor.email || null,
        },
        select: { id: true },
      });
      await writeInvoiceLines(tx, invoice.id, calculated);
      await audit(tx, {
        entityType: "Invoice",
        entityId: invoice.id,
        action: `Opprettet fakturakladd fra ${source.sourceLabel}`.slice(0, 200),
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          customerId: source.customerId,
          workOrderId: source.workOrderId,
          quoteId: source.quoteId,
          salesOrderId: source.salesOrderId,
          total: calculated.total,
          currency,
          discountTotal: calculated.discountTotal,
        },
      });
      return { id: invoice.id };
    });
    if ("conflict" in created) {
      return fail("conflict", { code: "invoice.duplicate" satisfies ErrorCode });
    }
    return ok({ id: created.id });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("conflict", { code: "invoice.duplicate" satisfies ErrorCode });
    throw error;
  }
}

/** Redigerer en fakturakladd. Sendte fakturaer er frosne. */
export async function updateInvoice(
  actor: ServiceActor,
  invoiceId: string,
  input: InvoiceInput,
): Promise<ServiceResult<{ id: string }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(invoiceId);
  const current = await prisma.invoice.findFirst({
    where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
    select: {
      id: true,
      status: true,
      customerId: true,
      workOrderId: true,
      reportId: true,
      quoteId: true,
      salesOrderId: true,
    },
  });
  if (!current) return fail("not_found");
  if (current.status !== "DRAFT") return fail("conflict", { code: "invoice.locked" satisfies ErrorCode });

  const taxRates = await loadTaxRateMap();
  const source = await resolveSource(actor, {
    ...input,
    customerId: input.customerId ?? current.customerId,
    workOrderId: input.workOrderId ?? current.workOrderId,
    reportId: input.reportId ?? current.reportId,
    quoteId: input.quoteId ?? current.quoteId,
    salesOrderId: input.salesOrderId ?? current.salesOrderId,
  }, taxRates);
  if ("error" in source) return fail(source.error);
  const settings = await getBillingSettings();
  const vatRate = normalizeVatRate(input.vatRate, Number(settings.vatRate));
  const lines = normalizeLines(input.lines, vatRate, taxRates);
  if (!lines) return fail("invalid");

  const issueDateInput = id(input.issueDate);
  const issueDate = issueDateInput ? parseDateOnly(issueDateInput) : todayUtc();
  if (!issueDate) return fail("invalid");
  const dueDateInput = id(input.dueDate);
  const dueDate = dueDateInput
    ? parseDateOnly(dueDateInput)
    : addDaysUtc(issueDate, Math.max(0, Math.min(365, settings.invoiceDueDays)));
  if (!dueDate || dueDate < issueDate) return fail("invalid");

  const { currency, exchangeRate } = await resolveCurrencyAndRate(
    input.currency,
    input.exchangeRate,
    source.currency ?? "NOK",
    source.exchangeRate ?? null,
  );
  const discountPercent = normalizeDiscountPercent(input.discountPercent);
  const discountAmount = normalizeDiscountAmount(input.discountAmount);
  const calculated = calculateDocument(toRawLines(lines), vatRate, {
    discountPercent,
    discountAmount,
    currency,
    exchangeRate,
  });
  let conflicted = false;
  await prisma.$transaction(async (tx) => {
    const duplicate = await findActiveDuplicateInvoice(tx, source, cleanId);
    if (duplicate) {
      conflicted = true;
      return;
    }
    const updated = await tx.invoice.updateMany({
      where: { id: cleanId, status: "DRAFT" },
      data: {
        customerId: source.customerId,
        contactId: source.contactId,
        departmentId: source.departmentId!,
        workOrderId: source.workOrderId ?? undefined,
        reportId: source.reportId ?? undefined,
        quoteId: source.quoteId ?? undefined,
        salesOrderId: source.salesOrderId ?? undefined,
        currency,
        exchangeRate,
        subtotal: new Prisma.Decimal(calculated.subtotal),
        discountPercent,
        discountAmount,
        discountTotal: new Prisma.Decimal(calculated.discountTotal),
        vatTotal: new Prisma.Decimal(calculated.vatTotal),
        total: new Prisma.Decimal(calculated.total),
        outstanding: new Prisma.Decimal(calculated.total),
        vatRate: new Prisma.Decimal(vatRate),
        issueDate,
        dueDate,
        notes: cleanMarkdown(input.notes) || null,
      },
    });
    if (updated.count === 0) return;
    await writeInvoiceLines(tx, cleanId, calculated);
    await audit(tx, {
      entityType: "Invoice",
      entityId: cleanId,
      action: "Oppdaterte fakturakladden",
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        total: calculated.total,
        vatRate,
        currency,
        discountTotal: calculated.discountTotal,
      },
    });
  });
  if (conflicted) return fail("conflict", { code: "invoice.duplicate" satisfies ErrorCode });
  return ok({ id: cleanId });
}

async function runLedgerPosting(
  kind: "invoice" | "creditNote" | "payment" | "paymentReversal" | "refund",
  entityId: string,
): Promise<void> {
  try {
    const modules = await import("./modules");
    const moduleEnabled = (modules as { moduleEnabled?: (key: string) => Promise<boolean> }).moduleEnabled;
    if (typeof moduleEnabled !== "function") return;
    if (!(await moduleEnabled(ACCOUNTING_MODULE))) return;
    const ledger = await import("./ledger-posting");
    if (kind === "invoice") await ledger.postInvoiceIssued(entityId);
    else if (kind === "creditNote") await ledger.postCreditNoteIssued(entityId);
    else if (kind === "payment") await ledger.postPaymentReceived(entityId);
    else if (kind === "paymentReversal") await ledger.postPaymentReversed(entityId);
    else if (kind === "refund") await ledger.postRefundPaid(entityId);
  } catch (error) {
    console.error("[ledger] bokføring feilet", {
      kind,
      entityId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Sender fakturaen og tildeler et unikt, løpende fakturanummer. */
export async function sendInvoice(
  actor: ServiceActor,
  invoiceId: string,
): Promise<ServiceResult<{ invoiceNumber: string; alreadySent: boolean }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");

  try {
    const result = await prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
        select: {
          id: true,
          status: true,
          invoiceNumber: true,
          issueDate: true,
          dueDate: true,
          total: true,
          createdAt: true,
        },
      });
      if (!invoice) return fail("not_found");

      // Idempotent: gjentatt «send» skal gi samme nummer, ikke et nytt.
      if (invoice.invoiceNumber) {
        return ok({ invoiceNumber: invoice.invoiceNumber, alreadySent: true });
      }
      if (invoice.status !== "DRAFT") return fail("conflict", { code: "invoice.notDraft" satisfies ErrorCode });

      const settings = await tx.billingSettings.findUnique({
        where: { id: "default" },
        select: { invoiceDueDays: true },
      });
      // Utstedelsesdato er sendingsdatoen, men en eksplisitt valgt fakturadato
      // (forskjellig fra kladdens opprettelsesdato) bevares. Gamle standarddatoer
      // fra en kladd som har ligget, skal ikke smitte over på et lovlig dokument.
      const explicitIssueDate =
        invoice.issueDate !== null &&
        invoice.createdAt !== undefined &&
        toDateOnly(invoice.issueDate) !== toDateOnly(invoice.createdAt);
      const issueDate = explicitIssueDate && invoice.issueDate ? invoice.issueDate : todayUtc();
      const dueDate =
        explicitIssueDate && invoice.dueDate
          ? invoice.dueDate
          : addDaysUtc(
              issueDate,
              Math.max(0, Math.min(365, settings?.invoiceDueDays ?? 14)),
            );
      const invoiceNumber = await allocateInvoiceNumber(tx, issueDate);
      const kid = generateKid(invoiceNumber, 15);

      const updated = await tx.invoice.updateMany({
        where: { id: cleanId, status: "DRAFT", invoiceNumber: null },
        data: {
          invoiceNumber,
          status: "SENT",
          issueDate,
          dueDate,
          sentAt: new Date(),
          kid,
        },
      });
      if (updated.count === 0) {
        const current = await tx.invoice.findUnique({
          where: { id: cleanId },
          select: { invoiceNumber: true },
        });
        return ok({ invoiceNumber: current?.invoiceNumber ?? invoiceNumber, alreadySent: true });
      }
      await audit(tx, {
        entityType: "Invoice",
        entityId: cleanId,
        action: `Sendte faktura ${invoiceNumber}`,
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          invoiceNumber,
          total: invoice.total.toFixed(2),
          kid,
          issueDate: toDateOnly(issueDate),
          dueDate: toDateOnly(dueDate),
        },
      });
      return ok({ invoiceNumber, alreadySent: false });
    });

    if (result.ok && !result.data.alreadySent) {
      // Frys dokumentet i et uforanderlig snapshot og lag PDF. Best effort slik
      // at en PDF-feil ikke gjør en utstedt faktura tilbake til kladd.
      await generateInvoiceSnapshotAndPdf(cleanId).catch(() => null);

      const invoice = await prisma.invoice.findUnique({
        where: { id: cleanId },
        select: {
          id: true,
          invoiceNumber: true,
          customerId: true,
          contactId: true,
          currency: true,
          total: true,
          dueDate: true,
          customer: { select: { name: true } },
        },
      });
      if (invoice?.invoiceNumber) {
        await enqueueInvoiceSentEmail({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          customerId: invoice.customerId,
          contactId: invoice.contactId,
          customerName: invoice.customer?.name,
          total: invoice.total,
          currency: invoice.currency,
          dueDate: invoice.dueDate,
        });
      }
      await runLedgerPosting("invoice", cleanId);
    }

    return result;
  } catch (error) {
    if (isUniqueViolation(error)) return fail("conflict", { code: "invoice.duplicateNumber" satisfies ErrorCode });
    throw error;
  }
}

export type PaymentInput = {
  amount: unknown;
  paidAt?: unknown;
  method?: unknown;
  reference?: unknown;
  note?: unknown;
  idempotencyKey?: unknown;
  /** PSP-metadata. Settes bare av betalingswebhooken, aldri av skjemaet. */
  provider?: unknown;
  providerEventId?: unknown;
  providerReference?: unknown;
};

/**
 * Varsler kontoret i fakturaens avdeling når fakturaen blir fullt betalt.
 * Dedupe-nøkkelen gjør gjentatte betalingsforsøk idempotente. Selve
 * push-utsendelsen skjer i den vedvarende utboksen.
 */
async function notifyInvoicePaid(invoiceId: string): Promise<void> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      invoiceNumber: true,
      departmentId: true,
    },
  });
  if (!invoice?.departmentId) return;

  const recipients = await prisma.user.findMany({
    where: {
      departmentId: invoice.departmentId,
      role: { in: ["ADMIN", "OFFICE"] },
      isActive: true,
    },
    select: { id: true },
    take: 100,
  });

  const invoiceNumber = invoice.invoiceNumber ?? invoice.id.slice(-8);
  for (const recipient of recipients) {
    await notifyUser({
      userId: recipient.id,
      type: "INVOICE_PAID",
      titleKey: "push.notifications.invoicePaid.title",
      bodyKey: "push.notifications.invoicePaid.body",
      params: { invoiceNumber },
      href: `/faktura/${invoice.id}`,
      sourceLabel: `Faktura ${invoiceNumber}`,
      dedupeKey: `invoice-paid:${invoice.id}:${recipient.id}`,
    }).catch(() => undefined);
  }
}

async function lockInvoiceRow(
  tx: Prisma.TransactionClient,
  invoiceId: string,
): Promise<void> {
  const client = tx as unknown as {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  if (typeof client.$queryRaw !== "function") return;
  await client.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${invoiceId} FOR UPDATE`;
}

/** Registrerer en manuell betaling. Delbetaling er normalen, ikke unntaket. */
export async function registerPayment(
  actor: ServiceActor,
  invoiceId: string,
  input: PaymentInput,
): Promise<ServiceResult<{ paymentId: string; duplicate: boolean; status: InvoiceStatusValue }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");

  const amount = parseMoney(input.amount);
  if (!amount || amount.lte(0)) return fail("invalid");
  const paidAtInput = id(input.paidAt);
  const paidAt = paidAtInput ? parseDateOnly(paidAtInput) : todayUtc();
  if (!paidAt) return fail("invalid");
  const methodText = cleanText(input.method, { maxLength: 30 }).toUpperCase() || "BANK_TRANSFER";
  if (!isPaymentMethod(methodText)) return fail("invalid");
  const method = methodText as PaymentMethodValue;
  const reference = cleanText(input.reference, { maxLength: LIMITS.line }) || null;
  const note = cleanText(input.note, { maxLength: LIMITS.text }) || null;
  const idempotencyKey = cleanText(input.idempotencyKey, { maxLength: 100 }) || null;
  const provider = cleanText(input.provider, { maxLength: 30 }).toLowerCase() || null;
  const providerEventId = cleanText(input.providerEventId, { maxLength: 200 }) || null;
  const providerReference = cleanText(input.providerReference, { maxLength: 200 }) || null;

  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockInvoiceRow(tx, cleanId);
      const invoice = await tx.invoice.findFirst({
        where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
        select: {
          id: true,
          status: true,
          total: true,
          paidTotal: true,
          creditedTotal: true,
          dueDate: true,
          issueDate: true,
        },
      });
      if (!invoice) return fail("not_found");

      if (idempotencyKey) {
        const existing = await tx.payment.findFirst({
          where: { invoiceId: cleanId, idempotencyKey },
          select: { id: true },
        });
        if (existing) {
          return ok({
            paymentId: existing.id,
            duplicate: true,
            status: invoice.status as InvoiceStatusValue,
          });
        }
      }

      if (!["SENT", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status)) {
        return fail("conflict", { code: "invoice.notPayable" satisfies ErrorCode });
      }
      const outstanding = payableAmount(invoice);
      if (amount.gt(outstanding)) return fail("conflict", { code: "invoice.amountTooHigh" satisfies ErrorCode });

      const payment = await tx.payment.create({
        data: {
          invoiceId: cleanId,
          amount,
          paidAt,
          method: method as PaymentMethod,
          reference,
          note,
          idempotencyKey,
          provider,
          providerEventId,
          providerReference,
          createdById: actor.id,
        },
        select: { id: true },
      });

      const paidTotal = roundMoney(new Prisma.Decimal(invoice.paidTotal).add(amount));
      const outstandingAfter = roundMoney(
        new Prisma.Decimal(invoice.total)
          .sub(paidTotal)
          .sub(invoice.creditedTotal),
      );
      const nextStatus = deriveInvoiceStatus(
        {
          total: invoice.total,
          paidTotal,
          creditedTotal: invoice.creditedTotal,
          dueDate: invoice.dueDate,
          issueDate: invoice.issueDate,
        },
        "SENT",
        todayUtc(),
      );

      await tx.invoice.update({
        where: { id: cleanId },
        data: {
          paidTotal,
          outstanding: outstandingAfter.isNegative() ? new Prisma.Decimal(0) : outstandingAfter,
          status: nextStatus,
          paidAt: nextStatus === "PAID" ? new Date() : null,
        },
      });
      await audit(tx, {
        entityType: "Invoice",
        entityId: cleanId,
        action: `Registrerte betaling på faktura ${cleanId}`.slice(0, 200),
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          paymentId: payment.id,
          amount: amount.toFixed(2),
          method,
          paidAt: toDateOnly(paidAt),
          status: nextStatus,
          ...(provider ? { provider } : {}),
          ...(providerReference ? { providerReference } : {}),
        },
      });
      return ok({ paymentId: payment.id, duplicate: false, status: nextStatus });
    });

    // Kvittering sendes bare når fakturaen faktisk er fullt betalt, og bare
    // for den transaksjonen som skrev betalingen (ikke idempotente gjentak).
    if (result.ok && !result.data.duplicate) {
      if (result.data.status === "PAID") {
        const invoice = await prisma.invoice.findUnique({
          where: { id: cleanId },
          select: {
            id: true,
            invoiceNumber: true,
            customerId: true,
            contactId: true,
            currency: true,
            total: true,
            customer: { select: { name: true } },
          },
        });
        if (invoice?.invoiceNumber) {
          await enqueuePaymentReceivedEmail({
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            customerId: invoice.customerId,
            contactId: invoice.contactId,
            customerName: invoice.customer?.name,
            amount: invoice.total,
            currency: invoice.currency,
          });
        }
        // Pushvarsel kun ved faktisk full betaling, aldri ved delbetaling.
        await notifyInvoicePaid(cleanId).catch(() => undefined);
      }
      await runLedgerPosting("payment", result.data.paymentId);
    }
    return result;
  } catch (error) {
    if (isUniqueViolation(error) && idempotencyKey) {
      const existing = await prisma.payment.findFirst({
        where: { invoiceId: cleanId, idempotencyKey },
        select: { id: true },
      });
      if (existing) {
        const invoice = await prisma.invoice.findUnique({
          where: { id: cleanId },
          select: { status: true },
        });
        return ok({
          paymentId: existing.id,
          duplicate: true,
          status: (invoice?.status ?? "SENT") as InvoiceStatusValue,
        });
      }
    }
    throw error;
  }
}

export async function reversePayment(
  actor: ServiceActor,
  paymentId: string,
  input: { reason?: unknown } = {},
): Promise<ServiceResult<{ paymentId: string; status: InvoiceStatusValue; alreadyReversed: boolean }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanPaymentId = id(paymentId);
  if (!cleanPaymentId) return fail("not_found");
  const reason = cleanText(input.reason, { maxLength: LIMITS.text });
  if (!reason) return fail("invalid");

  const result = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { id: cleanPaymentId, invoice: invoiceScopeFor(actor) },
      select: {
        id: true,
        invoiceId: true,
        amount: true,
        reversedAt: true,
        invoice: {
          select: {
            id: true,
            status: true,
            total: true,
            paidTotal: true,
            creditedTotal: true,
            dueDate: true,
            issueDate: true,
          },
        },
      },
    });
    if (!payment) return fail("not_found");
    if (payment.reversedAt) {
      return ok({
        paymentId: payment.id,
        status: payment.invoice.status as InvoiceStatusValue,
        alreadyReversed: true,
      });
    }
    await lockInvoiceRow(tx, payment.invoiceId);
    const invoice = payment.invoice;
    const reversedAt = new Date();
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        reversedAt,
        reversedById: actor.id,
        reversedByName: actor.name || actor.email || null,
        reversalReason: reason,
      },
    });
    const paidTotal = roundMoney(
      new Prisma.Decimal(invoice.paidTotal).sub(payment.amount).lt(0)
        ? new Prisma.Decimal(0)
        : new Prisma.Decimal(invoice.paidTotal).sub(payment.amount),
    );
    const outstanding = roundMoney(
      new Prisma.Decimal(invoice.total).sub(paidTotal).sub(invoice.creditedTotal),
    );
    const nextStatus: InvoiceStatusValue =
      new Prisma.Decimal(invoice.creditedTotal).greaterThanOrEqualTo(invoice.total)
        ? "CREDITED"
        : deriveInvoiceStatus(
            {
              total: invoice.total,
              paidTotal,
              creditedTotal: invoice.creditedTotal,
              dueDate: invoice.dueDate,
              issueDate: invoice.issueDate,
            },
            "SENT",
            todayUtc(),
          );
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidTotal,
        outstanding: outstanding.isNegative() ? new Prisma.Decimal(0) : outstanding,
        status: nextStatus,
        paidAt: nextStatus === "PAID" ? invoice.status === "PAID" ? new Date() : new Date() : null,
      },
    });
    await audit(tx, {
      entityType: "Invoice",
      entityId: invoice.id,
      action: `Reverserte betaling ${payment.id}`.slice(0, 200),
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        paymentId: payment.id,
        amount: payment.amount.toFixed(2),
        reason,
        status: nextStatus,
      },
    });
    return ok({ paymentId: payment.id, status: nextStatus, alreadyReversed: false });
  });
  if (result.ok && !result.data.alreadyReversed) {
    await runLedgerPosting("paymentReversal", result.data.paymentId);
  }
  return result;
}

type CreditLineDraft = {
  invoiceLineId: string | null;
  description: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  taxRateId: string | null;
  lineTotal: Prisma.Decimal;
  lineVat: Prisma.Decimal;
};

function buildCreditLinesFromAmount(
  invoice: {
    total: Prisma.Decimal;
    vatRate: Prisma.Decimal;
    lines: Array<{
      id: string;
      description: string;
      quantity: Prisma.Decimal;
      unit: string;
      unitPrice: Prisma.Decimal;
      vatRate: Prisma.Decimal;
      taxRateId: string | null;
      lineTotal: Prisma.Decimal;
      lineVat: Prisma.Decimal;
    }>;
  },
  targetTotal: Prisma.Decimal,
): { lines: CreditLineDraft[]; total: Prisma.Decimal } | null {
  const sourceLines = invoice.lines;
  if (sourceLines.length === 0) {
    const rate = new Prisma.Decimal(invoice.vatRate);
    const net = roundMoney(targetTotal.div(rate.div(100).add(1)));
    const vat = roundMoney(targetTotal.sub(net));
    return {
      lines: [
        {
          invoiceLineId: null,
          description: `Kreditnota (${rate.toFixed(2)} % MVA)`,
          quantity: new Prisma.Decimal(1),
          unit: "stk",
          unitPrice: net,
          vatRate: rate,
          taxRateId: null,
          lineTotal: net,
          lineVat: vat,
        },
      ],
      total: targetTotal,
    };
  }
  const lineGross = sourceLines.map((line) =>
    roundMoney(new Prisma.Decimal(line.lineTotal).add(line.lineVat)),
  );
  const totalGross = lineGross.reduce((sum, value) => sum.add(value), new Prisma.Decimal(0));
  const full = targetTotal.greaterThanOrEqualTo(totalGross.sub(new Prisma.Decimal("0.005")));
  const lines: CreditLineDraft[] = [];
  let allocated = new Prisma.Decimal(0);
  sourceLines.forEach((line, index) => {
    const gross = lineGross[index];
    let share: Prisma.Decimal;
    if (full) {
      share = gross;
    } else if (index === sourceLines.length - 1) {
      share = roundMoney(targetTotal.sub(allocated));
    } else if (totalGross.gt(0)) {
      share = roundMoney(targetTotal.mul(gross).div(totalGross));
    } else {
      share = new Prisma.Decimal(0);
    }
    if (share.lt(0)) share = new Prisma.Decimal(0);
    if (share.gt(gross)) share = gross;
    allocated = allocated.add(share);
    if (share.lte(0)) return;
    const rate = new Prisma.Decimal(line.vatRate);
    if (full) {
      lines.push({
        invoiceLineId: line.id,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        vatRate: rate,
        taxRateId: line.taxRateId,
        lineTotal: line.lineTotal,
        lineVat: line.lineVat,
      });
      return;
    }
    const net = roundMoney(share.div(rate.div(100).add(1)));
    const vat = roundMoney(share.sub(net));
    lines.push({
      invoiceLineId: line.id,
      description: line.description,
      quantity: new Prisma.Decimal(1),
      unit: line.unit || "stk",
      unitPrice: net,
      vatRate: rate,
      taxRateId: line.taxRateId,
      lineTotal: net,
      lineVat: vat,
    });
  });
  const total = lines.reduce(
    (sum, line) => sum.add(line.lineTotal).add(line.lineVat),
    new Prisma.Decimal(0),
  );
  return { lines, total: roundMoney(total) };
}

function buildCreditLinesFromInput(
  raw: unknown,
  invoice: {
    lines: Array<{
      id: string;
      description: string;
      quantity: Prisma.Decimal;
      unit: string;
      unitPrice: Prisma.Decimal;
      vatRate: Prisma.Decimal;
      taxRateId: string | null;
    }>;
  },
  taxRates: Map<string, TaxRateInfo>,
): CreditLineDraft[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) return null;
  const result: CreditLineDraft[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as Record<string, unknown>;
    const sourceLineId = typeof row.invoiceLineId === "string" ? row.invoiceLineId : "";
    const sourceLine = sourceLineId
      ? invoice.lines.find((line) => line.id === sourceLineId)
      : undefined;
    const description =
      cleanText(row.description, { maxLength: LIMITS.title }) ||
      sourceLine?.description ||
      "";
    if (!description) return null;
    const quantity = parseMoney(row.quantity ?? sourceLine?.quantity ?? 1);
    const unitPrice = parseMoney(row.unitPrice ?? sourceLine?.unitPrice ?? 0);
    if (!quantity || quantity.lte(0) || quantity.gt(MAX_QUANTITY)) return null;
    if (!unitPrice || unitPrice.lt(0) || unitPrice.gt(MAX_UNIT_PRICE)) return null;
    const requestedTaxRateId =
      typeof row.taxRateId === "string" ? row.taxRateId.trim() : sourceLine?.taxRateId ?? "";
    const taxRate = requestedTaxRateId ? taxRates.get(requestedTaxRateId) : undefined;
    const vatRate = taxRate
      ? new Prisma.Decimal(taxRate.rate)
      : new Prisma.Decimal(
          normalizeVatRate(row.vatRate ?? sourceLine?.vatRate ?? 25, 25),
        );
    const lineTotal = roundMoney(quantity.mul(unitPrice));
    const lineVat = roundMoney(lineTotal.mul(vatRate).div(100));
    result.push({
      invoiceLineId: sourceLine?.id ?? null,
      description,
      quantity,
      unit: cleanText(row.unit, { maxLength: LIMITS.short }) || sourceLine?.unit || "stk",
      unitPrice,
      vatRate,
      taxRateId: taxRate?.id ?? sourceLine?.taxRateId ?? null,
      lineTotal,
      lineVat,
    });
  }
  return result;
}

export type CreditNoteInput = {
  amount?: unknown;
  lines?: unknown;
  reason?: unknown;
  issuedAt?: unknown;
  idempotencyKey?: unknown;
  refundMethod?: unknown;
  refundReference?: unknown;
  refundNote?: unknown;
};

/** Kreditnota. Støtter hele/deler av både ubetalt og betalt faktura. */
export async function registerCreditNote(
  actor: ServiceActor,
  invoiceId: string,
  input: CreditNoteInput,
): Promise<ServiceResult<{
  creditNoteId: string;
  creditNoteNumber: string;
  status: InvoiceStatusValue;
  duplicate?: boolean;
  refundId?: string | null;
  refundAmount?: string | null;
}>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");
  const hasLines = Array.isArray(input.lines) && input.lines.length > 0;
  const requestedAmount = parseMoney(input.amount);
  if (!hasLines && (!requestedAmount || requestedAmount.lte(0))) return fail("invalid");
  const reason = cleanText(input.reason, { maxLength: LIMITS.text }) || null;
  const issuedAtInput = id(input.issuedAt);
  const issuedAt = issuedAtInput ? parseDateOnly(issuedAtInput) : todayUtc();
  if (!issuedAt) return fail("invalid");
  const idempotencyKey = cleanText(input.idempotencyKey, { maxLength: 100 }) || null;
  const refundMethodText =
    cleanText(input.refundMethod, { maxLength: 30 }).toUpperCase() || "BANK_TRANSFER";
  const refundMethod = isRefundMethod(refundMethodText)
    ? (refundMethodText as RefundMethod)
    : RefundMethod.BANK_TRANSFER;
  const refundReference = cleanText(input.refundReference, { maxLength: LIMITS.line }) || null;
  const refundNote = cleanText(input.refundNote, { maxLength: LIMITS.text }) || null;
  const taxRates = await loadTaxRateMap();

  try {
    const result = await prisma.$transaction(async (tx) => {
      await lockInvoiceRow(tx, cleanId);
      const invoice = await tx.invoice.findFirst({
        where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
        select: {
          id: true,
          status: true,
          total: true,
          paidTotal: true,
          creditedTotal: true,
          vatRate: true,
          currency: true,
          exchangeRate: true,
          dueDate: true,
          issueDate: true,
          lines: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              description: true,
              quantity: true,
              unit: true,
              unitPrice: true,
              vatRate: true,
              taxRateId: true,
              lineTotal: true,
              lineVat: true,
            },
          },
        },
      });
      if (!invoice) return fail("not_found");

      if (idempotencyKey) {
        const existingNotes = await tx.creditNote.findMany({
          where: { invoiceId: cleanId },
          select: { id: true, creditNoteNumber: true, snapshotJson: true },
        });
        const match = existingNotes.find(
          (note) => snapshotIdempotencyKey(note.snapshotJson) === idempotencyKey,
        );
        if (match) {
          return ok({
            creditNoteId: match.id,
            creditNoteNumber: match.creditNoteNumber,
            status: invoice.status as InvoiceStatusValue,
            duplicate: true,
            refundId: null,
            refundAmount: null,
          });
        }
      }

      if (!["SENT", "PARTIALLY_PAID", "PAID", "OVERDUE"].includes(invoice.status)) {
        return fail("conflict", { code: "invoice.notCreditable" satisfies ErrorCode });
      }
      const available = roundMoney(
        new Prisma.Decimal(invoice.total).sub(invoice.creditedTotal),
      );
      if (available.lte(0)) {
        return fail("conflict", { code: "invoice.notCreditable" satisfies ErrorCode });
      }

      let lines: CreditLineDraft[] | null = null;
      let total: Prisma.Decimal | null = null;
      if (hasLines) {
        lines = buildCreditLinesFromInput(input.lines, invoice, taxRates);
        if (!lines || lines.length === 0) return fail("invalid");
        total = lines.reduce(
          (sum, line) => sum.add(line.lineTotal).add(line.lineVat),
          new Prisma.Decimal(0),
        );
        total = roundMoney(total);
      } else if (requestedAmount) {
        if (requestedAmount.gt(available)) {
          return fail("conflict", { code: "invoice.amountTooHigh" satisfies ErrorCode });
        }
        const built = buildCreditLinesFromAmount(invoice, requestedAmount);
        if (!built) return fail("invalid");
        lines = built.lines;
        total = built.total;
      }
      if (!lines || !total || total.lte(0)) return fail("invalid");
      if (total.gt(available)) {
        return fail("conflict", { code: "invoice.amountTooHigh" satisfies ErrorCode });
      }

      const net = roundMoney(
        lines.reduce((sum, line) => sum.add(line.lineTotal), new Prisma.Decimal(0)),
      );
      const vatAmount = roundMoney(total.sub(net));
      const creditNoteNumber = await allocateCreditNoteNumber(tx, issuedAt);
      const markerSnapshot = JSON.stringify({
        version: 1,
        kind: "credit_note",
        documentNumber: creditNoteNumber,
        issueDate: toDateOnly(issuedAt),
        lines: [],
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });
      const creditNote = await tx.creditNote.create({
        data: {
          creditNoteNumber,
          invoiceId: cleanId,
          amount: net,
          vatAmount,
          total,
          reason,
          issuedAt,
          currency: invoice.currency,
          exchangeRate: invoice.exchangeRate,
          snapshotJson: markerSnapshot,
          createdById: actor.id,
          createdByName: actor.name || actor.email || null,
        },
        select: { id: true },
      });
      await tx.creditNoteLine.createMany({
        data: lines.map((line, index) => ({
          creditNoteId: creditNote.id,
          invoiceLineId: line.invoiceLineId,
          sortOrder: index,
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          vatRate: line.vatRate,
          taxRateId: line.taxRateId,
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        })),
      });

      const creditedTotal = roundMoney(new Prisma.Decimal(invoice.creditedTotal).add(total));
      const outstanding = roundMoney(
        new Prisma.Decimal(invoice.total).sub(invoice.paidTotal).sub(creditedTotal),
      );
      const nextStatus: InvoiceStatusValue =
        creditedTotal.greaterThanOrEqualTo(invoice.total)
          ? "CREDITED"
          : deriveInvoiceStatus(
              {
                total: invoice.total,
                paidTotal: invoice.paidTotal,
                creditedTotal,
                dueDate: invoice.dueDate,
                issueDate: invoice.issueDate,
              },
              "SENT",
              todayUtc(),
            );

      await tx.invoice.update({
        where: { id: cleanId },
        data: {
          creditedTotal,
          outstanding: outstanding.isNegative() ? new Prisma.Decimal(0) : outstanding,
          status: nextStatus,
          creditedAt: nextStatus === "CREDITED" ? new Date() : null,
        },
      });

      // Betalt del av kreditnotaen registreres som en PENDING refusjon.
      let refundId: string | null = null;
      let refundAmount: Prisma.Decimal | null = null;
      if (new Prisma.Decimal(invoice.paidTotal).gt(0)) {
        const existingRefunds = await tx.refund.findMany({
          where: { invoiceId: cleanId, status: { not: "CANCELLED" } },
          select: { amount: true },
        });
        const refunded = existingRefunds.reduce(
          (sum, row) => sum.add(row.amount),
          new Prisma.Decimal(0),
        );
        const refundable = roundMoney(
          new Prisma.Decimal(invoice.paidTotal).sub(refunded),
        );
        const amountToRefund = refundable.gt(total)
          ? total
          : refundable.gt(0)
            ? refundable
            : new Prisma.Decimal(0);
        if (amountToRefund.gt(0)) {
          const refund = await tx.refund.create({
            data: {
              creditNoteId: creditNote.id,
              invoiceId: cleanId,
              amount: amountToRefund,
              method: refundMethod,
              status: "PENDING",
              reference: refundReference,
              note: refundNote,
              createdById: actor.id,
              createdByName: actor.name || actor.email || null,
            },
            select: { id: true },
          });
          refundId = refund.id;
          refundAmount = amountToRefund;
        }
      }

      await audit(tx, {
        entityType: "Invoice",
        entityId: cleanId,
        action: `Registrerte kreditnota ${creditNoteNumber}`,
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          creditNoteId: creditNote.id,
          creditNoteNumber,
          total: total.toFixed(2),
          vatAmount: vatAmount.toFixed(2),
          status: nextStatus,
          ...(refundId && refundAmount
            ? { refundId, refundAmount: refundAmount.toFixed(2) }
            : {}),
        },
      });
      return ok({
        creditNoteId: creditNote.id,
        creditNoteNumber,
        status: nextStatus,
        duplicate: false,
        refundId,
        refundAmount: refundAmount ? refundAmount.toFixed(2) : null,
      });
    });
    if (result.ok && !result.data.duplicate) {
      await generateCreditNoteSnapshotAndPdf(result.data.creditNoteId).catch(() => null);
      await runLedgerPosting("creditNote", result.data.creditNoteId);
    }
    return result;
  } catch (error) {
    if (isUniqueViolation(error)) return fail("conflict", { code: "invoice.duplicateNumber" satisfies ErrorCode });
    throw error;
  }
}

export async function getCreditNote(actor: ServiceActor, creditNoteId: string) {
  const cleanId = id(creditNoteId);
  if (!cleanId) return fail("not_found");
  const [creditNote, matrix] = await Promise.all([
    prisma.creditNote.findFirst({
      where: { id: cleanId, invoice: invoiceScopeFor(actor) },
      include: {
        lines: {
          orderBy: { sortOrder: "asc" },
          include: { taxRate: { select: { code: true, vatCode: true } } },
        },
        refunds: { orderBy: { createdAt: "desc" } },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            customerId: true,
            customer: { select: { id: true, name: true } },
            workOrder: { select: { reference: true, title: true } },
            quote: { select: { quoteNumber: true, title: true } },
            salesOrder: { select: { orderNumber: true, title: true } },
            report: { select: { reportNumber: true, name: true } },
          },
        },
      },
    }),
    loadFieldPolicyMatrix(),
  ]);
  if (!creditNote) return fail("not_found");
  return ok(
    redactInvoiceAmounts(
      actor,
      creditNote,
      creditNote.invoice.customerId,
      matrix,
    ),
  );
}

export async function registerRefund(
  actor: ServiceActor,
  creditNoteId: string,
  input: {
    amount?: unknown;
    method?: unknown;
    reference?: unknown;
    note?: unknown;
    status?: unknown;
  },
): Promise<ServiceResult<{ id: string; status: RefundStatusValue }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(creditNoteId);
  if (!cleanId) return fail("not_found");
  const amount = parseMoney(input.amount);
  if (!amount || amount.lte(0)) return fail("invalid");
  const methodText = cleanText(input.method, { maxLength: 30 }).toUpperCase() || "BANK_TRANSFER";
  if (!isRefundMethod(methodText)) return fail("invalid");
  const statusText = cleanText(input.status, { maxLength: 30 }).toUpperCase() || "PENDING";
  if (!isRefundStatus(statusText)) return fail("invalid");
  const reference = cleanText(input.reference, { maxLength: LIMITS.line }) || null;
  const note = cleanText(input.note, { maxLength: LIMITS.text }) || null;

  const creditNote = await prisma.creditNote.findFirst({
    where: { id: cleanId, invoice: invoiceScopeFor(actor) },
    select: {
      id: true,
      invoiceId: true,
      total: true,
      invoice: { select: { id: true, paidTotal: true } },
      refunds: { where: { status: { not: "CANCELLED" } }, select: { amount: true } },
    },
  });
  if (!creditNote) return fail("not_found");
  const existing = creditNote.refunds.reduce(
    (sum, row) => sum.add(row.amount),
    new Prisma.Decimal(0),
  );
  const maxRefund = roundMoney(new Prisma.Decimal(creditNote.total).sub(existing));
  if (amount.gt(maxRefund)) {
    return fail("conflict", { code: "invoice.amountTooHigh" satisfies ErrorCode });
  }
  const status = statusText as RefundStatusValue;
  const refund = await prisma.$transaction(async (tx) => {
    const created = await tx.refund.create({
      data: {
        creditNoteId: creditNote.id,
        invoiceId: creditNote.invoiceId,
        amount,
        method: methodText as RefundMethod,
        status,
        reference,
        note,
        paidAt: status === "PAID" ? todayUtc() : null,
        createdById: actor.id,
        createdByName: actor.name || actor.email || null,
      },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "CreditNote",
      entityId: creditNote.id,
      action: `Registrerte refusjon ${created.id}`.slice(0, 200),
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        refundId: created.id,
        amount: amount.toFixed(2),
        method: methodText,
        status,
      },
    });
    return created;
  });
  if (status === "PAID") await runLedgerPosting("refund", refund.id);
  return ok({ id: refund.id, status });
}

export async function updateRefundStatus(
  actor: ServiceActor,
  refundId: string,
  input: {
    status?: unknown;
    method?: unknown;
    reference?: unknown;
    note?: unknown;
    paidAt?: unknown;
  },
): Promise<ServiceResult<{ id: string; status: RefundStatusValue }>> {
  await assertModule("invoicing");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(refundId);
  if (!cleanId) return fail("not_found");
  const statusText = cleanText(input.status, { maxLength: 30 }).toUpperCase();
  if (!isRefundStatus(statusText)) return fail("invalid");
  const status = statusText as RefundStatusValue;
  const methodText = cleanText(input.method, { maxLength: 30 }).toUpperCase();
  if (methodText && !isRefundMethod(methodText)) return fail("invalid");
  const reference = input.reference !== undefined
    ? cleanText(input.reference, { maxLength: LIMITS.line }) || null
    : undefined;
  const note = input.note !== undefined
    ? cleanText(input.note, { maxLength: LIMITS.text }) || null
    : undefined;
  const paidAtInput = id(input.paidAt);
  const paidAt = paidAtInput ? parseDateOnly(paidAtInput) : null;
  if (paidAtInput && !paidAt) return fail("invalid");

  const result = await prisma.$transaction(async (tx) => {
    const refund = await tx.refund.findFirst({
      where: { id: cleanId, invoice: invoiceScopeFor(actor) },
      select: {
        id: true,
        creditNoteId: true,
        invoiceId: true,
        amount: true,
        status: true,
        method: true,
        reference: true,
        note: true,
        paidAt: true,
      },
    });
    if (!refund) return fail("not_found");
    if (refund.status === "PAID" && status !== "PAID") {
      return fail("conflict", { code: "invoice.locked" satisfies ErrorCode });
    }
    if (refund.status === status) {
      return ok({ id: refund.id, status: refund.status as RefundStatusValue });
    }
    const updated = await tx.refund.update({
      where: { id: refund.id },
      data: {
        status,
        ...(methodText ? { method: methodText as RefundMethod } : {}),
        ...(reference !== undefined ? { reference } : {}),
        ...(note !== undefined ? { note } : {}),
        paidAt: status === "PAID" ? paidAt ?? todayUtc() : null,
      },
      select: { id: true, status: true },
    });
    await audit(tx, {
      entityType: "CreditNote",
      entityId: refund.creditNoteId,
      action: `Oppdaterte refusjon ${refund.id} til ${status}`.slice(0, 200),
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        refundId: refund.id,
        invoiceId: refund.invoiceId,
        from: refund.status,
        to: status,
        amount: refund.amount.toFixed(2),
      },
    });
    return ok({ id: updated.id, status: updated.status as RefundStatusValue });
  });
  if (result.ok && result.data.status === "PAID") {
    await runLedgerPosting("refund", result.data.id);
  }
  return result;
}

export async function getInvoicePdf(
  actor: ServiceActor,
  invoiceId: string,
  locale?: string | null,
): Promise<ServiceResult<{ buffer: Buffer; fileName: string }>> {
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");
  const invoice = await prisma.invoice.findFirst({
    where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      snapshotJson: true,
      pdfPath: true,
      pdfHash: true,
    },
  });
  if (!invoice) return fail("not_found");
  if (!invoice.invoiceNumber) {
    return fail("conflict", { code: "invoice.notDraft" satisfies ErrorCode });
  }
  if (invoice.pdfPath) {
    const buffer = await readStoredPdf(invoice.pdfPath);
    if (buffer) {
      return ok({ buffer, fileName: `faktura-${safeFilePart(invoice.invoiceNumber)}.pdf` });
    }
  }
  let snapshot = parseSnapshot(invoice.snapshotJson);
  if (!snapshot) {
    await generateInvoiceSnapshotAndPdf(cleanId, { locale, persist: true }).catch(() => null);
    const refreshed = await prisma.invoice.findFirst({
      where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
      select: { snapshotJson: true, pdfPath: true, invoiceNumber: true },
    });
    if (!refreshed) return fail("not_found");
    if (refreshed.pdfPath) {
      const buffer = await readStoredPdf(refreshed.pdfPath);
      if (buffer) {
        return ok({
          buffer,
          fileName: `faktura-${safeFilePart(refreshed.invoiceNumber ?? cleanId)}.pdf`,
        });
      }
    }
    snapshot = parseSnapshot(refreshed.snapshotJson);
  }
  if (!snapshot) return fail("conflict", { code: "invoice.notDraft" satisfies ErrorCode });
  const buffer = await renderSnapshotPdf(snapshot, locale);
  return ok({ buffer, fileName: `faktura-${safeFilePart(invoice.invoiceNumber ?? cleanId)}.pdf` });
}

export async function getCreditNotePdf(
  actor: ServiceActor,
  creditNoteId: string,
  locale?: string | null,
): Promise<ServiceResult<{ buffer: Buffer; fileName: string }>> {
  const cleanId = id(creditNoteId);
  if (!cleanId) return fail("not_found");
  const creditNote = await prisma.creditNote.findFirst({
    where: { id: cleanId, invoice: invoiceScopeFor(actor) },
    select: {
      id: true,
      creditNoteNumber: true,
      snapshotJson: true,
      pdfPath: true,
      pdfHash: true,
    },
  });
  if (!creditNote) return fail("not_found");
  if (creditNote.pdfPath) {
    const buffer = await readStoredPdf(creditNote.pdfPath);
    if (buffer) {
      return ok({
        buffer,
        fileName: `kreditnota-${safeFilePart(creditNote.creditNoteNumber)}.pdf`,
      });
    }
  }
  let snapshot = parseSnapshot(creditNote.snapshotJson);
  if (!snapshot) {
    await generateCreditNoteSnapshotAndPdf(cleanId, { locale, persist: true }).catch(() => null);
    const refreshed = await prisma.creditNote.findFirst({
      where: { id: cleanId, invoice: invoiceScopeFor(actor) },
      select: { snapshotJson: true, pdfPath: true, creditNoteNumber: true },
    });
    if (!refreshed) return fail("not_found");
    if (refreshed.pdfPath) {
      const buffer = await readStoredPdf(refreshed.pdfPath);
      if (buffer) {
        return ok({
          buffer,
          fileName: `kreditnota-${safeFilePart(refreshed.creditNoteNumber)}.pdf`,
        });
      }
    }
    snapshot = parseSnapshot(refreshed.snapshotJson);
  }
  if (!snapshot) return fail("not_found");
  const buffer = await renderSnapshotPdf(snapshot, locale);
  return ok({
    buffer,
    fileName: `kreditnota-${safeFilePart(creditNote.creditNoteNumber)}.pdf`,
  });
}

export async function getInvoicePrintSnapshot(
  actor: ServiceActor,
  invoiceId: string,
) {
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");
  const invoice = await prisma.invoice.findFirst({
    where: { id: cleanId, AND: [invoiceScopeFor(actor)] },
    include: invoiceSnapshotInclude,
  });
  if (!invoice) return fail("not_found");
  const stored = parseDocumentSnapshot(invoice.snapshotJson);
  if (stored) {
    return ok({
      snapshot: stored,
      isSnapshot: true,
      invoiceId: invoice.id,
      status: invoice.status,
      customerId: invoice.customerId,
    });
  }
  const branding = await loadBrandingForDocument();
  const snapshot = buildInvoiceSnapshot(invoice as InvoiceSnapshotRow, branding);
  return ok({
    snapshot,
    isSnapshot: false,
    invoiceId: invoice.id,
    status: invoice.status,
    customerId: invoice.customerId,
  });
}

export async function getCreditNotePrintSnapshot(
  actor: ServiceActor,
  creditNoteId: string,
) {
  const cleanId = id(creditNoteId);
  if (!cleanId) return fail("not_found");
  const creditNote = await prisma.creditNote.findFirst({
    where: { id: cleanId, invoice: invoiceScopeFor(actor) },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: { taxRate: { select: { code: true, vatCode: true, externalCode: true } } },
      },
      invoice: {
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              orgNumber: true,
              email: true,
              phone: true,
              address: true,
              postalCode: true,
              city: true,
            },
          },
          contact: { select: { name: true } },
          workOrder: { select: { reference: true, title: true } },
          report: { select: { reportNumber: true, name: true } },
          quote: { select: { quoteNumber: true, title: true } },
          salesOrder: { select: { orderNumber: true, title: true } },
        },
      },
    },
  });
  if (!creditNote) return fail("not_found");
  const stored = parseDocumentSnapshot(creditNote.snapshotJson);
  if (stored) {
    return ok({
      snapshot: stored,
      isSnapshot: true,
      creditNoteId: creditNote.id,
      invoiceId: creditNote.invoiceId,
    });
  }
  const branding = await loadBrandingForDocument();
  const snapshot = buildCreditNoteSnapshot(creditNote, branding);
  return ok({
    snapshot,
    isSnapshot: false,
    creditNoteId: creditNote.id,
    invoiceId: creditNote.invoiceId,
  });
}

function safeFilePart(value: string): string {
  const cleaned = String(value ?? "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "dokument";
}

/** Sender fakturaer med forfalt dato over i OVERDUE. Idempotent. */
export async function markOverdueInvoices(now = new Date(), limit = 500): Promise<number> {
  const { moduleEnabled } = await import("./modules");
  if (!(await moduleEnabled("invoicing"))) return 0;
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const candidates = await prisma.invoice.findMany({
    where: {
      status: { in: ["SENT", "PARTIALLY_PAID"] },
      dueDate: { lt: today },
    },
    orderBy: { dueDate: "asc" },
    take: Math.max(1, Math.min(2000, limit)),
    select: { id: true, invoiceNumber: true },
  });
  let marked = 0;
  for (const invoice of candidates) {
    const changed = await prisma.$transaction(async (tx) => {
      const updated = await tx.invoice.updateMany({
        where: { id: invoice.id, status: { in: ["SENT", "PARTIALLY_PAID"] } },
        data: { status: "OVERDUE" },
      });
      if (updated.count === 0) return false;
      await audit(tx, {
        entityType: "Invoice",
        entityId: invoice.id,
        action: `Faktura ${invoice.invoiceNumber ?? invoice.id} er forfalt`,
        actor: { id: "system", name: "System", email: null, departmentId: null },
        retentionClass: "ACCOUNTING_5Y",
        metadata: { overdueAt: now.toISOString() },
      });
      return true;
    });
    if (changed) marked += 1;
  }
  return marked;
}

/**
 * Regnskapseksport som CSV. Funksjonen er lesende og derfor idempotent; like
 * filtre gir byte-identisk fil så lenge dataene ikke er endret.
 */
export async function exportInvoicesCsv(
  actor: ServiceActor,
  options: InvoiceListFilters = {},
): Promise<ServiceResult<{ filename: string; csv: string; count: number }>> {
  await assertModule("invoicing");
  if (!actor.isActive) return fail("forbidden");
  if (!isAdminActor(actor) && !can(actor, "customers.manage")) {
    return fail("forbidden");
  }
  const limit = 5000;
  const query = cleanText(options.query, { maxLength: 100 });
  const from = options.from ? parseDateOnly(options.from) : null;
  const to = options.to ? parseDateOnly(options.to) : null;
  const where: Prisma.InvoiceWhereInput = {
    AND: [
      invoiceScopeFor(actor),
      options.status ? { status: options.status } : {},
      options.overdue ? { status: { in: ["SENT", "PARTIALLY_PAID", "OVERDUE"] }, dueDate: { lt: todayUtc() } } : {},
      options.customerId ? { customerId: options.customerId } : {},
      from ? { issueDate: { gte: from } } : {},
      to ? { issueDate: { lte: to } } : {},
      query
        ? {
            OR: [
              { invoiceNumber: { contains: query, mode: "insensitive" } },
              { customer: { name: { contains: query, mode: "insensitive" } } },
              { workOrder: { title: { contains: query, mode: "insensitive" } } },
              { lines: { some: { description: { contains: query, mode: "insensitive" } } } },
            ],
          }
        : {},
    ],
  };
  const [invoices, matrix] = await Promise.all([
    prisma.invoice.findMany({
      where,
      orderBy: [{ issueDate: "asc" }, { invoiceNumber: "asc" }, { id: "asc" }],
      take: limit,
      select: {
        invoiceNumber: true,
        status: true,
        issueDate: true,
        dueDate: true,
        currency: true,
        subtotal: true,
        vatTotal: true,
        total: true,
        paidTotal: true,
        creditedTotal: true,
        outstanding: true,
        createdById: true,
        customer: { select: { id: true, name: true, customerNumber: true, orgNumber: true } },
        workOrder: { select: { reference: true } },
        quote: { select: { quoteNumber: true } },
      },
    }),
    loadFieldPolicyMatrix(),
  ]);
  const amountsVisible = (invoice: {
    customer: { id: string };
    createdById: string | null;
  }): boolean =>
    !fieldAccess(
      actor,
      "billingAmounts",
      { customerId: invoice.customer.id, ownerId: invoice.createdById },
      matrix,
    ).masked;
  const amount = (
    visible: boolean,
    value: { toFixed: (digits: number) => string },
  ): string => (visible ? value.toFixed(2) : "••••");
  const header = [
    "Fakturanummer",
    "Status",
    "Kundenummer",
    "Kunde",
    "Org.nr.",
    "Fakturadato",
    "Forfallsdato",
    "Valuta",
    "Netto",
    "MVA",
    "Totalt",
    "Betalt",
    "Kreditert",
    "Utestående",
    "Oppdrag",
    "Tilbud",
  ];
  const rows = invoices.map((invoice) => {
    const visible = amountsVisible(invoice);
    return [
      invoice.invoiceNumber ?? "",
      invoice.status,
      invoice.customer.customerNumber ?? "",
      invoice.customer.name,
      invoice.customer.orgNumber ?? "",
      invoice.issueDate ? toDateOnly(invoice.issueDate) : "",
      invoice.dueDate ? toDateOnly(invoice.dueDate) : "",
      invoice.currency,
      amount(visible, invoice.subtotal),
      amount(visible, invoice.vatTotal),
      amount(visible, invoice.total),
      amount(visible, invoice.paidTotal),
      amount(visible, invoice.creditedTotal),
      amount(visible, invoice.outstanding),
      invoice.workOrder?.reference ?? "",
      invoice.quote?.quoteNumber ?? "",
    ];
  });
  return ok({
    filename: `fakturaer-${toDateOnly(todayUtc())}.csv`,
    csv: toCsv(header, rows),
    count: invoices.length,
  });
}

/** Portalens fakturaliste. Bare kundens egne, sendte fakturaer. */
export async function getPortalInvoices(
  actor: ServiceActor,
  options: { page?: number; pageSize?: number } = {},
): Promise<ServiceResult<{
  invoices: Array<{
    id: string;
    invoiceNumber: string | null;
    status: InvoiceStatusValue;
    issueDate: Date | null;
    dueDate: Date | null;
    total: Prisma.Decimal;
    paidTotal: Prisma.Decimal;
    outstanding: Prisma.Decimal;
    currency: string;
    paymentStatus: string;
    paymentProvider: string | null;
    paymentLinkUrl: string | null;
  }>;
  total: number;
  page: number;
  totalPages: number;
}>> {
  const access = await resolvePortalAccess(actor);
  if (!access.ok) return access;
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.max(1, Math.min(50, options.pageSize ?? 20));
  const where: Prisma.InvoiceWhereInput = {
    customerId: access.data.customerId,
    status: { in: ["SENT", "PARTIALLY_PAID", "PAID", "OVERDUE", "CREDITED"] },
  };
  const [invoices, total, matrix] = await Promise.all([
    prisma.invoice.findMany({
      where,
      orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        invoiceNumber: true,
        status: true,
        issueDate: true,
        dueDate: true,
        total: true,
        paidTotal: true,
        outstanding: true,
        currency: true,
        paymentStatus: true,
        paymentProvider: true,
        paymentLinkUrl: true,
      },
    }),
    prisma.invoice.count({ where }),
    loadFieldPolicyMatrix(),
  ]);
  return ok({
    invoices: invoices.map((invoice) => ({
      ...redactInvoiceAmounts(
        actor,
        invoice,
        access.data.customerId,
        matrix,
      ),
      status: invoice.status as InvoiceStatusValue,
    })),
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}

/** Portalens detaljvisning. Krysskundeoppslag avvises av kundefilteret. */
export async function getPortalInvoice(actor: ServiceActor, invoiceId: string) {
  const access = await resolvePortalAccess(actor);
  if (!access.ok) return access;
  const cleanId = id(invoiceId);
  if (!cleanId) return fail("not_found");
  const [invoice, matrix] = await Promise.all([
    prisma.invoice.findFirst({
      where: {
        id: cleanId,
        customerId: access.data.customerId,
        status: { in: ["SENT", "PARTIALLY_PAID", "PAID", "OVERDUE", "CREDITED"] },
      },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        customer: { select: { name: true, customerNumber: true, orgNumber: true, address: true, postalCode: true, city: true } },
        contact: { select: { name: true, email: true } },
        workOrder: { select: { reference: true, title: true } },
      },
    }),
    loadFieldPolicyMatrix(),
  ]);
  if (!invoice) return fail("not_found");
  return ok(
    redactInvoiceAmounts(actor, invoice, access.data.customerId, matrix),
  );
}

export type BillingSettingsInput = {
  vatRate?: unknown;
  invoiceDueDays?: unknown;
  quoteValidityDays?: unknown;
  approvalTokenTtlHours?: unknown;
  invoicePrefix?: unknown;
  creditNotePrefix?: unknown;
  dunningEnabled?: unknown;
  firstReminderDays?: unknown;
  secondReminderDays?: unknown;
  collectionNoticeDays?: unknown;
  reminderFee?: unknown;
  lateInterestRate?: unknown;
};

function parseBooleanInput(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (["true", "1", "on", "yes"].includes(text)) return true;
    if (["false", "0", "off", "no"].includes(text)) return false;
  }
  return fallback;
}

export async function updateBillingSettings(
  actor: ServiceActor,
  input: BillingSettingsInput,
): Promise<ServiceResult<{ updated: true }>> {
  await assertModule("invoicing");
  if (!isAdminActor(actor) || !can(actor, "settings.manage")) return fail("forbidden");
  const vatRate = normalizeVatRate(input.vatRate, 25);
  const invoiceDueDays = clampInt(input.invoiceDueDays, 0, 365, 14);
  const quoteValidityDays = clampInt(input.quoteValidityDays, 1, 3650, 30);
  const approvalTokenTtlHours = clampInt(input.approvalTokenTtlHours, 1, 720, 72);
  const invoicePrefix = cleanText(input.invoicePrefix, { maxLength: 20 }) || "F";
  const creditNotePrefix = cleanText(input.creditNotePrefix, { maxLength: 20 }) || "K";
  const dunningEnabled = parseBooleanInput(input.dunningEnabled, true);
  const firstReminderDays = clampInt(input.firstReminderDays, 0, 365, 3);
  const secondReminderDays = clampInt(
    input.secondReminderDays,
    firstReminderDays,
    365,
    Math.max(firstReminderDays, 10),
  );
  // Inkassovarsel skal alltid ha minst 14 dagers frist.
  const collectionNoticeDays = clampInt(input.collectionNoticeDays, 14, 365, 14);
  const reminderFeeParsed = parseMoney(input.reminderFee);
  const reminderFee = reminderFeeParsed && reminderFeeParsed.gte(0) ? reminderFeeParsed : new Prisma.Decimal(0);
  const interestParsed = parseMoney(input.lateInterestRate);
  const lateInterestRate =
    interestParsed && interestParsed.gte(0) && interestParsed.lte(100)
      ? interestParsed
      : new Prisma.Decimal(0);

  await prisma.$transaction(async (tx) => {
    const before = await tx.billingSettings.findUnique({
      where: { id: "default" },
      select: {
        vatRate: true,
        invoiceDueDays: true,
        quoteValidityDays: true,
        approvalTokenTtlHours: true,
        invoicePrefix: true,
        creditNotePrefix: true,
        dunningEnabled: true,
        firstReminderDays: true,
        secondReminderDays: true,
        collectionNoticeDays: true,
        reminderFee: true,
        lateInterestRate: true,
      },
    });

    await tx.billingSettings.upsert({
      where: { id: "default" },
      update: {
        vatRate: new Prisma.Decimal(vatRate),
        invoiceDueDays,
        quoteValidityDays,
        approvalTokenTtlHours,
        invoicePrefix,
        creditNotePrefix,
        dunningEnabled,
        firstReminderDays,
        secondReminderDays,
        collectionNoticeDays,
        reminderFee,
        lateInterestRate,
        updatedById: actor.id,
      },
      create: {
        id: "default",
        vatRate: new Prisma.Decimal(vatRate),
        invoiceDueDays,
        quoteValidityDays,
        approvalTokenTtlHours,
        invoicePrefix,
        creditNotePrefix,
        dunningEnabled,
        firstReminderDays,
        secondReminderDays,
        collectionNoticeDays,
        reminderFee,
        lateInterestRate,
        updatedById: actor.id,
      },
    });
    const previousValues: Record<string, string | number | boolean> | null = before
      ? {
          vatRate: Number(before.vatRate),
          invoiceDueDays: before.invoiceDueDays,
          quoteValidityDays: before.quoteValidityDays,
          approvalTokenTtlHours: before.approvalTokenTtlHours,
          invoicePrefix: before.invoicePrefix,
          creditNotePrefix: before.creditNotePrefix,
          dunningEnabled: before.dunningEnabled,
          firstReminderDays: before.firstReminderDays,
          secondReminderDays: before.secondReminderDays,
          collectionNoticeDays: before.collectionNoticeDays,
          reminderFee: Number(before.reminderFee),
          lateInterestRate: Number(before.lateInterestRate),
        }
      : null;
    const currentValues: Record<string, string | number | boolean> = {
      vatRate: Number(vatRate),
      invoiceDueDays,
      quoteValidityDays,
      approvalTokenTtlHours,
      invoicePrefix,
      creditNotePrefix,
      dunningEnabled,
      firstReminderDays,
      secondReminderDays,
      collectionNoticeDays,
      reminderFee: Number(reminderFee),
      lateInterestRate: Number(lateInterestRate),
    };
    const changes: Record<string, { from: string | number | boolean; to: string | number | boolean }> = {};
    if (previousValues) {
      for (const [field, to] of Object.entries(currentValues)) {
        const from = previousValues[field];
        if (from !== to) changes[field] = { from, to };
      }
    }

    await audit(tx, {
      entityType: "BillingSettings",
      entityId: "default",
      action: "Oppdaterte faktureringsinnstillingene",
      actor: toAuditActor(actor),
      actionCode: "billing.settings.updated",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        invoicePrefix,
        creditNotePrefix,
        ...(Object.keys(changes).length > 0 ? { changes } : {}),
      },
    });
  });
  return ok({ updated: true });
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}
