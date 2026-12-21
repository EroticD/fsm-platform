import { Prisma } from "@prisma/client";
import { internalApiError } from "@/lib/api-errors";
import { buildCreditNoteEhfXml, type EhfLine } from "@/lib/ehf";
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
} from "../../../_ehf";

export const runtime = "nodejs";

/**
 * EHF Billing 3.0 XML for én kreditnota med referanse til originalfakturaen.
 * Kreditnotaer uten lagrede linjer (eldre rader) får én syntetisk linje fra
 * netto- og MVA-beløpet, slik at dokumentet fortsatt er gyldig EHF.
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
  const creditNote = await prisma.creditNote.findFirst({
    where: { id, AND: [{ invoice: invoiceScopeFor(user) }] },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: { taxRate: { select: { vatCode: true } } },
      },
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          issueDate: true,
          vatRate: true,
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
      },
    },
  });
  if (!creditNote) return internalApiError("not_found", 404);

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

  const amount = new Prisma.Decimal(creditNote.amount);
  const vatAmount = new Prisma.Decimal(creditNote.vatAmount);
  const fallbackRate = amount.gt(0)
    ? vatAmount.mul(100).div(amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    : new Prisma.Decimal(creditNote.invoice.vatRate);

  const lines: EhfLine[] =
    creditNote.lines.length > 0
      ? creditNote.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          vatRate: line.vatRate,
          vatCode: line.taxRate?.vatCode ?? null,
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        }))
      : [
          {
            description:
              creditNote.reason?.trim() ||
              `Kreditnota ${creditNote.creditNoteNumber}`,
            quantity: "1",
            unit: "stk",
            unitPrice: amount.toFixed(2),
            vatRate: fallbackRate.toFixed(2),
            lineTotal: amount.toFixed(2),
            lineVat: vatAmount.toFixed(2),
          },
        ];

  try {
    const xml = buildCreditNoteEhfXml({
      creditNoteNumber: creditNote.creditNoteNumber,
      issueDate: creditNote.issuedAt,
      originalInvoiceNumber:
        creditNote.invoice.invoiceNumber ?? creditNote.invoice.id,
      originalInvoiceDate: creditNote.invoice.issueDate,
      currency: creditNote.currency,
      seller: sellerFromBranding(branding),
      buyer: buyerFromCustomer(creditNote.invoice.customer),
      reason: creditNote.reason,
      lines,
    });

    await logEhfExport({
      actor: user,
      entityType: "CreditNote",
      entityId: creditNote.id,
      action: `Eksporterte EHF for kreditnota ${creditNote.creditNoteNumber}`.slice(
        0,
        200,
      ),
      metadata: {
        creditNoteNumber: creditNote.creditNoteNumber,
        invoiceId: creditNote.invoice.id,
        currency: creditNote.currency,
      },
    });

    return ehfXmlResponse(
      xml,
      `kreditnota-${safeFilePart(creditNote.creditNoteNumber)}.xml`,
    );
  } catch {
    return internalApiError("validation_error", 422, {
      messageKey: "errors.api.validation",
    });
  }
}
