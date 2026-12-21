// i18n-ignore-file: dokumentbygging og PDF-lagring er driftsdata.
import crypto from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { writeUploadFile, readUploadFile } from "@/lib/uploads";
import { storedNameFromUploadUrl } from "@/lib/storage";
import {
  parseDocumentSnapshot,
  type DocumentSnapshot,
  type SnapshotLine,
  type SnapshotParty,
  type SnapshotVatBreakdown,
} from "@/lib/invoice-snapshot";
import { renderInvoicePdf } from "@/lib/invoice-pdf";
import { renderCreditNotePdf } from "@/lib/credit-note-pdf";

export const invoiceSnapshotInclude = {
  lines: {
    orderBy: { sortOrder: "asc" as const },
    include: { taxRate: { select: { code: true, vatCode: true, externalCode: true } } },
  },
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
  department: { select: { name: true } },
  workOrder: { select: { reference: true, title: true } },
  report: { select: { reportNumber: true, name: true } },
  quote: { select: { quoteNumber: true, title: true } },
  salesOrder: { select: { orderNumber: true, title: true } },
} as const;

export type InvoiceSnapshotRow = Prisma.InvoiceGetPayload<{
  include: typeof invoiceSnapshotInclude;
}>;

export const creditNoteSnapshotInclude = {
  lines: {
    orderBy: { sortOrder: "asc" as const },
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
} as const;

export type CreditNoteSnapshotRow = Prisma.CreditNoteGetPayload<{
  include: typeof creditNoteSnapshotInclude;
}>;

type BrandingRow = {
  companyName: string | null;
  orgNumber: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  email: string | null;
  phone: string | null;
  bankAccount: string | null;
  iban: string | null;
  bic: string | null;
  vatRegistered: boolean | null;
} | null;

export async function loadBrandingForDocument(): Promise<BrandingRow> {
  return prisma.branding
    .findFirst({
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
    })
    .catch(() => null);
}

function sellerParty(branding: BrandingRow): SnapshotParty {
  return {
    name: branding?.companyName?.trim() || "Min Bedrift",
    orgNumber: branding?.orgNumber ?? null,
    vatNumber:
      branding?.vatRegistered !== false && branding?.orgNumber
        ? `NO${branding.orgNumber}MVA`
        : null,
    vatRegistered: branding?.vatRegistered ?? true,
    address: branding?.address ?? null,
    postalCode: branding?.postalCode ?? null,
    city: branding?.city ?? null,
    country: branding?.country ?? "NO",
    email: branding?.email ?? null,
    phone: branding?.phone ?? null,
    bankAccount: branding?.bankAccount ?? null,
    iban: branding?.iban ?? null,
    bic: branding?.bic ?? null,
  };
}

function buyerParty(customer: {
  name: string;
  orgNumber: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
}): SnapshotParty {
  return {
    name: customer.name,
    orgNumber: customer.orgNumber ?? null,
    address: customer.address ?? null,
    postalCode: customer.postalCode ?? null,
    city: customer.city ?? null,
    country: "NO",
    email: customer.email ?? null,
    phone: customer.phone ?? null,
  };
}

function decimalText(value: { toString(): string } | number | string | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  const number = Number(value.toString());
  if (!Number.isFinite(number)) return "0.00";
  return number.toFixed(2);
}

function rateText(value: { toString(): string } | number | string | null | undefined): string {
  if (value === null || value === undefined) return "0.00";
  const number = Number(value.toString());
  if (!Number.isFinite(number)) return "0.00";
  return number.toFixed(2);
}

function dateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function buildVatBreakdown(
  lines: Array<{
    vatRate: { toString(): string };
    lineTotal: { toString(): string };
    lineVat: { toString(): string };
    taxRate?: { vatCode: string | null } | null;
  }>,
): SnapshotVatBreakdown[] {
  const buckets = new Map<string, { vatCode: string | null; taxable: number; vat: number }>();
  for (const line of lines) {
    const rate = rateText(line.vatRate);
    const bucket = buckets.get(rate) ?? {
      vatCode: line.taxRate?.vatCode ?? null,
      taxable: 0,
      vat: 0,
    };
    bucket.taxable += Number(decimalText(line.lineTotal));
    bucket.vat += Number(decimalText(line.lineVat));
    if (!bucket.vatCode && line.taxRate?.vatCode) bucket.vatCode = line.taxRate.vatCode;
    buckets.set(rate, bucket);
  }
  return [...buckets.entries()]
    .map(([vatRate, value]) => ({
      vatRate,
      vatCode: value.vatCode,
      taxableAmount: value.taxable.toFixed(2),
      vatAmount: value.vat.toFixed(2),
    }))
    .sort((a, b) => Number(b.vatRate) - Number(a.vatRate));
}

export function buildInvoiceSnapshot(
  invoice: InvoiceSnapshotRow,
  branding: BrandingRow,
): DocumentSnapshot {
  const lines: SnapshotLine[] = invoice.lines.map((line) => {
    const quantity = Number(line.quantity.toString());
    const unitPrice = Number(line.unitPrice.toString());
    const gross = quantity * unitPrice;
    const lineTotal = Number(line.lineTotal.toString());
    const lineVat = Number(line.lineVat.toString());
    const explicitDiscount = Number((line.discountAmount ?? 0).toString());
    const percentDiscount = gross * (Number((line.discountPercent ?? 0).toString()) / 100);
    const lineDiscount = Math.max(0, gross - lineTotal);
    return {
      description: line.description,
      quantity: quantity.toFixed(2),
      unit: line.unit,
      unitPrice: unitPrice.toFixed(2),
      discountPercent: rateText(line.discountPercent),
      discountAmount: explicitDiscount.toFixed(2),
      lineDiscount: (lineDiscount > 0 ? lineDiscount : percentDiscount + explicitDiscount).toFixed(2),
      vatRate: rateText(line.vatRate),
      vatCode: line.taxRate?.vatCode ?? null,
      taxRateCode: line.taxRate?.code ?? null,
      lineTotal: lineTotal.toFixed(2),
      lineVat: lineVat.toFixed(2),
    };
  });

  const exchangeRate = Number((invoice.exchangeRate ?? 1).toString());
  const total = Number(decimalText(invoice.total));
  const totalNok = (total * (Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 1)).toFixed(2);

  return {
    version: 1,
    kind: "invoice",
    documentNumber: invoice.invoiceNumber ?? "UTKAST",
    issueDate: dateOnly(invoice.issueDate ?? invoice.createdAt) ?? "",
    dueDate: dateOnly(invoice.dueDate),
    currency: invoice.currency || "NOK",
    exchangeRate: (Number.isFinite(exchangeRate) ? exchangeRate : 1).toFixed(8),
    seller: sellerParty(branding),
    buyer: buyerParty(invoice.customer),
    contactName: invoice.contact?.name ?? null,
    lines,
    subtotal: decimalText(invoice.subtotal),
    discountTotal: decimalText(invoice.discountTotal),
    vatTotal: decimalText(invoice.vatTotal),
    total: decimalText(invoice.total),
    totalNok,
    vatBreakdown: buildVatBreakdown(invoice.lines),
    kid: invoice.kid ?? null,
    notes: invoice.notes ?? null,
    references: {
      quoteNumber: invoice.quote?.quoteNumber ?? invoice.quote?.title ?? null,
      orderNumber: invoice.salesOrder?.orderNumber ?? null,
      workOrderReference: invoice.workOrder?.reference ?? invoice.workOrder?.title ?? null,
      reportNumber: invoice.report?.reportNumber ?? invoice.report?.name ?? null,
    },
    generatedAt: new Date().toISOString(),
  };
}

export function buildCreditNoteSnapshot(
  creditNote: CreditNoteSnapshotRow,
  branding: BrandingRow,
): DocumentSnapshot {
  const invoice = creditNote.invoice;
  const lines: SnapshotLine[] = creditNote.lines.map((line) => {
    const quantity = Number(line.quantity.toString());
    const unitPrice = Number(line.unitPrice.toString());
    const gross = quantity * unitPrice;
    const lineTotal = Number(line.lineTotal.toString());
    const lineVat = Number(line.lineVat.toString());
    return {
      description: line.description,
      quantity: quantity.toFixed(2),
      unit: line.unit,
      unitPrice: unitPrice.toFixed(2),
      discountPercent: "0.00",
      discountAmount: "0.00",
      lineDiscount: Math.max(0, gross - lineTotal).toFixed(2),
      vatRate: rateText(line.vatRate),
      vatCode: line.taxRate?.vatCode ?? null,
      taxRateCode: line.taxRate?.code ?? null,
      lineTotal: lineTotal.toFixed(2),
      lineVat: lineVat.toFixed(2),
    };
  });

  const exchangeRate = Number((creditNote.exchangeRate ?? invoice.exchangeRate ?? 1).toString());
  const total = Number(decimalText(creditNote.total));
  const totalNok = (total * (Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 1)).toFixed(2);

  return {
    version: 1,
    kind: "credit_note",
    documentNumber: creditNote.creditNoteNumber,
    issueDate: dateOnly(creditNote.issuedAt ?? creditNote.createdAt) ?? "",
    dueDate: null,
    currency: creditNote.currency || invoice.currency || "NOK",
    exchangeRate: (Number.isFinite(exchangeRate) ? exchangeRate : 1).toFixed(8),
    seller: sellerParty(branding),
    buyer: buyerParty(invoice.customer),
    contactName: invoice.contact?.name ?? null,
    lines,
    subtotal: decimalText(creditNote.amount),
    discountTotal: "0.00",
    vatTotal: decimalText(creditNote.vatAmount),
    total: decimalText(creditNote.total),
    totalNok,
    vatBreakdown: buildVatBreakdown(creditNote.lines),
    kid: null,
    notes: invoice.notes ?? null,
    references: {
      quoteNumber: invoice.quote?.quoteNumber ?? invoice.quote?.title ?? null,
      orderNumber: invoice.salesOrder?.orderNumber ?? null,
      workOrderReference: invoice.workOrder?.reference ?? invoice.workOrder?.title ?? null,
      reportNumber: invoice.report?.reportNumber ?? invoice.report?.name ?? null,
    },
    creditNote: {
      number: creditNote.creditNoteNumber,
      invoiceNumber: invoice.invoiceNumber ?? null,
      invoiceDate: dateOnly(invoice.issueDate),
      reason: creditNote.reason ?? null,
    },
    generatedAt: new Date().toISOString(),
  };
}

async function storePdf(buffer: Buffer): Promise<{ pdfPath: string; pdfHash: string }> {
  const storedName = `${crypto.randomUUID()}.pdf`;
  await writeUploadFile(storedName, buffer, "application/pdf");
  const pdfHash = crypto.createHash("sha256").update(buffer).digest("hex");
  return { pdfPath: `/uploads/${storedName}`, pdfHash };
}

/**
 * Bygger og lagrer snapshot + PDF for en utstedt faktura. Feiler PDF-rendering
 * (for eksempel manglende font i et minimalt miljø), lagres snapshotet likevel
 * og PDF-en kan genereres på nytt fra snapshotet senere.
 */
export async function generateInvoiceSnapshotAndPdf(
  invoiceId: string,
  options: { locale?: string | null; persist?: boolean } = {},
): Promise<DocumentSnapshot | null> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    include: invoiceSnapshotInclude,
  });
  if (!invoice) return null;
  const branding = await loadBrandingForDocument();
  const snapshot = buildInvoiceSnapshot(invoice, branding);
  let pdfHash: string | null = null;
  let pdfPath: string | null = null;
  let pdfGeneratedAt: Date | null = null;
  try {
    const buffer = await renderInvoicePdf(snapshot, options.locale);
    const stored = await storePdf(buffer);
    pdfHash = stored.pdfHash;
    pdfPath = stored.pdfPath;
    pdfGeneratedAt = new Date();
  } catch (error) {
    logger.error("invoice-pdf: kunne ikke rendre faktura-PDF", {
      invoiceId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  if (options.persist !== false) {
    await prisma.invoice
      .update({
        where: { id: invoiceId },
        data: {
          snapshotJson: JSON.stringify(snapshot),
          ...(pdfPath ? { pdfPath, pdfHash, pdfGeneratedAt } : {}),
        },
      })
      .catch(() => undefined);
  }
  return snapshot;
}

export async function generateCreditNoteSnapshotAndPdf(
  creditNoteId: string,
  options: { locale?: string | null; persist?: boolean } = {},
): Promise<DocumentSnapshot | null> {
  const creditNote = await prisma.creditNote.findUnique({
    where: { id: creditNoteId },
    include: creditNoteSnapshotInclude,
  });
  if (!creditNote) return null;
  const branding = await loadBrandingForDocument();
  const snapshot = buildCreditNoteSnapshot(creditNote, branding);
  const existing = parseDocumentSnapshot(creditNote.snapshotJson);
  if (existing?.idempotencyKey) snapshot.idempotencyKey = existing.idempotencyKey;
  let pdfHash: string | null = null;
  let pdfPath: string | null = null;
  let pdfGeneratedAt: Date | null = null;
  try {
    const buffer = await renderCreditNotePdf(snapshot, options.locale);
    const stored = await storePdf(buffer);
    pdfHash = stored.pdfHash;
    pdfPath = stored.pdfPath;
    pdfGeneratedAt = new Date();
  } catch (error) {
    logger.error("invoice-pdf: kunne ikke rendre kreditnota-PDF", {
      creditNoteId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  if (options.persist !== false) {
    await prisma.creditNote
      .update({
        where: { id: creditNoteId },
        data: {
          snapshotJson: JSON.stringify(snapshot),
          ...(pdfPath ? { pdfPath, pdfHash, pdfGeneratedAt } : {}),
        },
      })
      .catch(() => undefined);
  }
  return snapshot;
}

export async function readStoredPdf(pdfPath: string): Promise<Buffer | null> {
  const storedName =
    storedNameFromUploadUrl(pdfPath) ??
    (pdfPath.startsWith("/uploads/") ? pdfPath.slice("/uploads/".length) : pdfPath);
  if (!storedName || storedName.includes("/") || storedName === "..") return null;
  try {
    return await readUploadFile(storedName);
  } catch {
    return null;
  }
}

export async function renderSnapshotPdf(
  snapshot: DocumentSnapshot,
  locale?: string | null,
): Promise<Buffer> {
  return snapshot.kind === "credit_note"
    ? renderCreditNotePdf(snapshot, locale)
    : renderInvoicePdf(snapshot, locale);
}

export { parseDocumentSnapshot };
