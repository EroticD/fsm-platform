import { apiError } from "@/lib/api-response";
import { toDateOnly } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import type { ServiceActor } from "@/server/actor";
import type { QuoteDetail, QuoteListItem } from "@/server/quotes";

/** Lesetilgang følger samme regel som `quoteScopeFor` i tjenestelaget. */
export function canReadQuotes(actor: ServiceActor): boolean {
  return (
    actor.role === "CUSTOMER" ||
    hasPermission(actor, "customers.view") ||
    hasPermission(actor, "customers.manage") ||
    hasPermission(actor, "workorders.view")
  );
}

export function canManageQuotes(actor: ServiceActor): boolean {
  return actor.role === "ADMIN" || hasPermission(actor, "customers.manage");
}

function decimal(value: { toString(): string } | string | number | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  return String(value);
}

function dateOnly(value: Date | null | undefined): string | null {
  return value ? toDateOnly(value) || null : null;
}

export function serializeQuoteList(
  quote: QuoteListItem,
) {
  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    title: quote.title,
    status: quote.status,
    version: quote.version,
    currency: quote.currency,
    exchangeRate: decimal(quote.exchangeRate),
    subtotal: decimal(quote.subtotal),
    discountPercent: decimal(quote.discountPercent),
    discountAmount: decimal(quote.discountAmount),
    discountTotal: decimal(quote.discountTotal),
    vatTotal: decimal(quote.vatTotal),
    total: decimal(quote.total),
    vatRate: decimal(quote.vatRate),
    totalNok: quote.totalNok,
    validUntil: dateOnly(quote.validUntil),
    customer: quote.customer,
    versions: (quote.versions ?? []).map((version) => ({
      id: version.id,
      version: version.version,
      status: version.status,
      title: version.title,
      subtotal: decimal(version.subtotal),
      vatTotal: decimal(version.vatTotal),
      total: decimal(version.total),
      vatRate: decimal(version.vatRate),
      validUntil: dateOnly(version.validUntil),
      notes: version.notes,
      createdAt: version.createdAt.toISOString(),
      createdByName: version.createdByName,
      snapshot: version.snapshot,
    })),
    updatedAt: quote.updatedAt.toISOString(),
  };
}

/**
 * Serialiserer et tilbud. Alle beløp kommer fra de lagrede, serverberegnede
 * feltene – aldri fra klienten – og sendes som desimalstrenger for å unngå
 * flyttallstap i integrasjonen.
 */
export function serializeQuoteDetail(quote: QuoteDetail) {
  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    title: quote.title,
    status: quote.status,
    version: quote.version,
    currency: quote.currency,
    exchangeRate: decimal(quote.exchangeRate),
    subtotal: decimal(quote.subtotal),
    discountPercent: decimal(quote.discountPercent),
    discountAmount: decimal(quote.discountAmount),
    discountTotal: decimal(quote.discountTotal),
    vatTotal: decimal(quote.vatTotal),
    total: decimal(quote.total),
    totalNok: quote.totalNok,
    vatRate: decimal(quote.vatRate),
    vatBreakdown: quote.vatBreakdown,
    validUntil: dateOnly(quote.validUntil),
    notes: quote.notes,
    customer: quote.customer ?? null,
    customerName: quote.customerName,
    contact: quote.contact ?? null,
    workOrder: quote.workOrder ?? null,
    contract: quote.contract ?? null,
    product: quote.product ?? null,
    department: quote.department,
    lines: quote.lines.map((line) => ({
      id: line.id,
      sortOrder: line.sortOrder,
      description: line.description,
      quantity: decimal(line.quantity),
      unit: line.unit,
      unitPrice: decimal(line.unitPrice),
      discountPercent: decimal(line.discountPercent),
      discountAmount: decimal(line.discountAmount),
      vatRate: decimal(line.vatRate),
      taxRateId: line.taxRateId,
      lineTotal: decimal(line.lineTotal),
      lineVat: decimal(line.lineVat),
    })),
    versions: quote.versions.map((version) => ({
      id: version.id,
      version: version.version,
      status: version.status,
      title: version.title,
      subtotal: decimal(version.subtotal),
      vatTotal: decimal(version.vatTotal),
      total: decimal(version.total),
      vatRate: decimal(version.vatRate),
      validUntil: dateOnly(version.validUntil),
      notes: version.notes,
      createdById: version.createdById,
      createdByName: version.createdByName,
      createdAt: version.createdAt.toISOString(),
      snapshotJson: version.snapshotJson ?? null,
      snapshot: version.snapshot,
    })),
    invoices: quote.invoices.map((invoice) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      total: decimal(invoice.total),
    })),
    sentAt: quote.sentAt?.toISOString() ?? null,
    acceptedAt: quote.acceptedAt?.toISOString() ?? null,
    acceptedBy: quote.acceptedBy,
    acceptedComment: quote.acceptedComment,
    rejectedAt: quote.rejectedAt?.toISOString() ?? null,
    rejectedBy: quote.rejectedBy,
    rejectedReason: quote.rejectedReason,
    convertedWorkOrderId: quote.convertedWorkOrderId,
    createdAt: quote.createdAt.toISOString(),
    updatedAt: quote.updatedAt.toISOString(),
  };
}

export function quoteError(
  error: string,
  keys: { forbidden: string; notFound: string; conflict: string; validation: string },
) {
  switch (error) {
    case "forbidden":
      return apiError("forbidden", 403, { messageKey: keys.forbidden });
    case "not_found":
      return apiError("not_found", 404, { messageKey: keys.notFound });
    case "conflict":
      return apiError("conflict", 409, { messageKey: keys.conflict });
    case "invalid":
    case "missing_fields":
      return apiError("validation_error", 422, { messageKey: keys.validation });
    default:
      return apiError("server_error", 500, {
        messageKey: "errors.api.quotes.serverError",
      });
  }
}
