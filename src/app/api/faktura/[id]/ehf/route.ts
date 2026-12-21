import { internalApiError } from "@/lib/api-errors";
import { buildInvoiceEhfXml } from "@/lib/ehf";
import { moduleApiGuard } from "@/lib/module-guards";
import { hasPermission } from "@/lib/permissions";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { invoiceScopeFor } from "@/server/invoices";
import {
  buyerFromCustomer,
  ehfXmlResponse,
  logEhfExport,
  safeFilePart,
  sellerFromBranding,
} from "../../_ehf";

export const runtime = "nodejs";

/**
 * EHF Billing 3.0 XML for én faktura.
 *
 * Krever innlogget bruker med fakturarettighet (`customers.manage` eller
 * administrator) og samme avdelings-/kundeomfang som fakturasiden. Kladder
 * uten fakturanummer kan ikke eksporteres.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await moduleApiGuard("invoicing");
  if (guard) return guard;

  const user = await getCurrentUser();
  if (!user?.isActive) return internalApiError("forbidden", 403);
  if (!hasPermission(user, "customers.manage")) {
    return internalApiError("forbidden", 403);
  }

  const { id } = await params;
  const invoice = await prisma.invoice.findFirst({
    where: { id, AND: [invoiceScopeFor(user)] },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: { taxRate: { select: { vatCode: true } } },
      },
      customer: {
        select: {
          name: true,
          orgNumber: true,
          address: true,
          postalCode: true,
          city: true,
          email: true,
          phone: true,
        },
      },
    },
  });
  if (!invoice) return internalApiError("not_found", 404);
  if (!invoice.invoiceNumber) {
    return internalApiError("conflict", 409, {
      messageKey: "errors.api.conflict",
    });
  }

  const branding = await prisma.branding.findFirst({
    select: {
      companyName: true,
      orgNumber: true,
      address: true,
      postalCode: true,
      city: true,
      country: true,
      email: true,
      phone: true,
      bankAccount: true,
      iban: true,
      bic: true,
      vatRegistered: true,
    },
  });

  try {
    const xml = buildInvoiceEhfXml({
      invoiceNumber: invoice.invoiceNumber,
      issueDate: invoice.issueDate ?? invoice.createdAt,
      dueDate: invoice.dueDate,
      currency: invoice.currency,
      seller: sellerFromBranding(branding),
      buyer: buyerFromCustomer(invoice.customer),
      kid: invoice.kid,
      reference: invoice.invoiceNumber,
      notes: invoice.notes,
      lines: invoice.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        discountPercent: line.discountPercent,
        discountAmount: line.discountAmount,
        vatRate: line.vatRate,
        vatCode: line.taxRate?.vatCode ?? null,
        lineTotal: line.lineTotal,
        lineVat: line.lineVat,
      })),
    });

    await logEhfExport({
      actor: user,
      entityType: "Invoice",
      entityId: invoice.id,
      action: `Eksporterte EHF for faktura ${invoice.invoiceNumber}`.slice(0, 200),
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        currency: invoice.currency,
      },
    });

    return ehfXmlResponse(
      xml,
      `faktura-${safeFilePart(invoice.invoiceNumber)}.xml`,
    );
  } catch {
    return internalApiError("validation_error", 422, {
      messageKey: "errors.api.validation",
    });
  }
}
