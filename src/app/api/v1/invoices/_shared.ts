import { apiError } from "@/lib/api-response";
import { toDateOnly } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import type { ServiceActor, ServiceResult } from "@/server/actor";
import type { getInvoice, InvoiceListItem } from "@/server/invoices";

export type InvoiceDetail = NonNullable<
  Awaited<ReturnType<typeof getInvoice>> extends ServiceResult<infer T>
    ? T
    : never
>;

/** Lesetilgang følger samme regel som `invoiceScopeFor` i tjenestelaget. */
export function canReadInvoices(actor: ServiceActor): boolean {
  return (
    actor.role === "CUSTOMER" ||
    hasPermission(actor, "customers.view") ||
    hasPermission(actor, "customers.manage") ||
    hasPermission(actor, "workorders.view")
  );
}

export function canManageInvoices(actor: ServiceActor): boolean {
  return actor.role === "ADMIN" || hasPermission(actor, "customers.manage");
}

function decimal(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "object" &&
    value !== null &&
    "toFixed" in value &&
    typeof (value as { toFixed?: unknown }).toFixed === "function"
  ) {
    return (value as { toFixed: (digits: number) => string }).toFixed(2);
  }
  return String(value);
}

function dateOnly(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return toDateOnly(value) || null;
  if (typeof value === "string") return value.slice(0, 10) || null;
  return null;
}

function isoDateTime(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  return null;
}

export function serializeInvoiceList(invoice: InvoiceListItem) {
  const redactedFields = (invoice as { redactedFields?: string[] }).redactedFields;
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    issueDate: dateOnly(invoice.issueDate),
    dueDate: dateOnly(invoice.dueDate),
    currency: invoice.currency,
    total: decimal(invoice.total),
    paidTotal: decimal(invoice.paidTotal),
    creditedTotal: decimal(invoice.creditedTotal),
    outstanding: decimal(invoice.outstanding),
    customer: invoice.customer,
    workOrder: invoice.workOrder,
    description: invoice.lines[0]?.description ?? null,
    ...(redactedFields ? { redactedFields } : {}),
  };
}

/**
 * Serialiserer fakturaen med lagrede, serverberegnede beløp som
 * desimalstrenger. Maskerte felt fra feltnivå-RBAC forblir `null`.
 */
export function serializeInvoiceDetail(invoice: InvoiceDetail) {
  const redactedFields = (invoice as unknown as { redactedFields?: string[] })
    .redactedFields;
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    currency: invoice.currency,
    exchangeRate: decimal(invoice.exchangeRate),
    subtotal: decimal(invoice.subtotal),
    discountPercent: decimal(invoice.discountPercent),
    discountAmount: decimal(invoice.discountAmount),
    discountTotal: decimal(invoice.discountTotal),
    vatTotal: decimal(invoice.vatTotal),
    total: decimal(invoice.total),
    paidTotal: decimal(invoice.paidTotal),
    creditedTotal: decimal(invoice.creditedTotal),
    outstanding: decimal(invoice.outstanding),
    vatRate: decimal(invoice.vatRate),
    issueDate: dateOnly(invoice.issueDate),
    dueDate: dateOnly(invoice.dueDate),
    notes: invoice.notes,
    kid: invoice.kid,
    customer: invoice.customer ?? null,
    contact: invoice.contact ?? null,
    department: invoice.department,
    workOrder: invoice.workOrder ?? null,
    report: invoice.report ?? null,
    quote: invoice.quote ?? null,
    lines: invoice.lines.map((line) => ({
      id: line.id,
      sortOrder: line.sortOrder,
      description: line.description,
      quantity: decimal(line.quantity),
      unit: line.unit,
      unitPrice: decimal(line.unitPrice),
      discountPercent: decimal(line.discountPercent),
      discountAmount: decimal(line.discountAmount),
      vatRate: decimal(line.vatRate),
      lineTotal: decimal(line.lineTotal),
      lineVat: decimal(line.lineVat),
    })),
    payments: invoice.payments.map((payment) => ({
      id: payment.id,
      amount: decimal(payment.amount),
      paidAt: dateOnly(payment.paidAt),
      method: payment.method,
      reference: payment.reference,
      note: payment.note,
      createdAt: isoDateTime(payment.createdAt),
      reversedAt: isoDateTime(payment.reversedAt),
      reversalReason: payment.reversalReason,
    })),
    creditNotes: invoice.creditNotes.map((creditNote) => ({
      id: creditNote.id,
      creditNoteNumber: creditNote.creditNoteNumber,
      amount: decimal(creditNote.amount),
      vatAmount: decimal(creditNote.vatAmount),
      total: decimal(creditNote.total),
      reason: creditNote.reason,
      issuedAt: dateOnly(creditNote.issuedAt),
      currency: creditNote.currency,
    })),
    sentAt: isoDateTime(invoice.sentAt),
    paidAt: isoDateTime(invoice.paidAt),
    creditedAt: isoDateTime(invoice.creditedAt),
    createdAt: isoDateTime(invoice.createdAt),
    updatedAt: isoDateTime(invoice.updatedAt),
    ...(redactedFields ? { redactedFields } : {}),
  };
}

export function invoiceError(reason: string, details?: unknown) {
  switch (reason) {
    case "forbidden":
      return apiError("forbidden", 403, {
        messageKey: "errors.api.forbidden",
      });
    case "not_found":
      return apiError("not_found", 404, {
        messageKey: "errors.api.notFound",
      });
    case "conflict":
      return apiError("conflict", 409, {
        messageKey: "errors.api.conflict",
        details,
      });
    case "invalid":
    case "missing_fields":
      return apiError("validation_error", 422, {
        messageKey: "errors.api.validation",
        details,
      });
    default:
      return apiError("server_error", 500, {
        messageKey: "errors.api.serverError",
      });
  }
}
