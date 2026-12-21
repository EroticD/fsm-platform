// i18n-ignore-file: API-feil og filnavn er driftsdata, ikke UI-tekst.
import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { toDateOnly } from "@/lib/dates";
import { attachmentDisposition, inlineDisposition } from "@/lib/http";
import { moduleApiGuard } from "@/lib/module-guards";
import prisma from "@/lib/prisma";
import { renderQuotePdf, type QuotePdfData, type QuotePdfParty } from "@/lib/quote-pdf";
import { getRequestLocale } from "@/lib/request-locale";
import { getCurrentUser } from "@/lib/session";
import {
  getQuote,
  parseQuoteSnapshot,
  vatBreakdownFromLines,
  type QuoteDetail,
  type QuoteSnapshot,
} from "@/server/quotes";

export const runtime = "nodejs";

const BRANDING_SELECT = {
  companyName: true,
  logoUrl: true,
  orgNumber: true,
  address: true,
  postalCode: true,
  city: true,
  country: true,
  email: true,
  phone: true,
  website: true,
  bankAccount: true,
  iban: true,
  bic: true,
  invoiceFooter: true,
  vatRegistered: true,
} as const;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function partyFromRecord(
  record: Record<string, unknown> | null | undefined,
  fallbackName = "",
): QuotePdfParty {
  const source = record ?? {};
  return {
    name: text(source.name) ?? text(source.companyName) ?? fallbackName,
    orgNumber: text(source.orgNumber),
    address: text(source.address),
    postalCode: text(source.postalCode),
    city: text(source.city),
    country: text(source.country),
    email: text(source.email),
    phone: text(source.phone),
    website: text(source.website),
    bankAccount: text(source.bankAccount),
    iban: text(source.iban),
    bic: text(source.bic),
    vatRegistered:
      typeof source.vatRegistered === "boolean" ? source.vatRegistered : null,
  };
}

function dataFromSnapshot(
  snapshot: QuoteSnapshot,
  fallbackSeller: QuotePdfParty,
): QuotePdfData {
  const seller = snapshot.seller
    ? partyFromRecord(snapshot.seller, fallbackSeller.name)
    : fallbackSeller;
  const buyer = partyFromRecord(snapshot.customer, snapshot.customerName ?? "");
  if (!buyer.name && snapshot.customerName) buyer.name = snapshot.customerName;
  const contact = snapshot.contact ?? {};
  const lines = (snapshot.lines ?? []).map((line) => ({
    description: line.description,
    quantity: line.quantity ?? "0",
    unit: line.unit ?? "stk",
    unitPrice: line.unitPrice ?? "0",
    vatRate: line.vatRate ?? "0",
    discountPercent: line.discountPercent ?? "0",
    discountAmount: line.discountAmount ?? "0",
    lineTotal: line.lineTotal ?? "0",
    lineVat: line.lineVat ?? "0",
  }));
  const vatBreakdown =
    Array.isArray(snapshot.vatBreakdown) && snapshot.vatBreakdown.length > 0
      ? snapshot.vatBreakdown
      : vatBreakdownFromLines(lines);
  return {
    quoteNumber: snapshot.quoteNumber ?? null,
    title: snapshot.title,
    status: snapshot.status,
    version: snapshot.version,
    seller,
    buyer,
    contactName: text(contact.name),
    contactEmail: text(contact.email),
    contactPhone: text(contact.phone),
    departmentName: snapshot.department?.name ?? null,
    currency: snapshot.currency ?? "NOK",
    exchangeRate: snapshot.exchangeRate ?? "1",
    subtotal: snapshot.subtotal ?? "0",
    discountPercent: snapshot.discountPercent ?? "0",
    discountAmount: snapshot.discountAmount ?? "0",
    discountTotal: snapshot.discountTotal ?? "0",
    vatTotal: snapshot.vatTotal ?? "0",
    total: snapshot.total ?? "0",
    totalNok: snapshot.totalNok ?? snapshot.total ?? "0",
    vatRate: snapshot.vatRate ?? "0",
    validUntil: snapshot.validUntil ?? null,
    notes: snapshot.notes ?? null,
    termsFooter:
      typeof snapshot.terms?.invoiceFooter === "string"
        ? snapshot.terms.invoiceFooter
        : null,
    lines,
    vatBreakdown,
    acceptedBy: snapshot.acceptedBy ?? null,
    acceptedComment: snapshot.acceptedComment ?? null,
    acceptedAt: snapshot.acceptedAt ?? null,
    rejectedBy: snapshot.rejectedBy ?? null,
    rejectedReason: snapshot.rejectedReason ?? null,
    rejectedAt: snapshot.rejectedAt ?? null,
  };
}

function dataFromQuote(quote: QuoteDetail, branding: QuotePdfParty): QuotePdfData {
  return {
    quoteNumber: quote.quoteNumber,
    title: quote.title,
    status: quote.status,
    version: quote.version,
    seller: branding,
    buyer: {
      name: quote.customer?.name ?? quote.customerName ?? "",
      orgNumber: quote.customer?.orgNumber ?? null,
      address: quote.customer?.address ?? null,
      postalCode: quote.customer?.postalCode ?? null,
      city: quote.customer?.city ?? null,
      email: quote.customer?.email ?? null,
      phone: quote.customer?.phone ?? null,
    },
    contactName: quote.contact?.name ?? null,
    contactEmail: quote.contact?.email ?? null,
    contactPhone: quote.contact?.phone ?? null,
    departmentName: quote.department?.name ?? null,
    currency: quote.currency ?? "NOK",
    exchangeRate: quote.exchangeRate ? quote.exchangeRate.toFixed(8) : "1.00000000",
    subtotal: quote.subtotal ? quote.subtotal.toFixed(2) : "0.00",
    discountPercent: quote.discountPercent ? quote.discountPercent.toFixed(2) : "0.00",
    discountAmount: quote.discountAmount ? quote.discountAmount.toFixed(2) : "0.00",
    discountTotal: quote.discountTotal ? quote.discountTotal.toFixed(2) : "0.00",
    vatTotal: quote.vatTotal ? quote.vatTotal.toFixed(2) : "0.00",
    total: quote.total ? quote.total.toFixed(2) : "0.00",
    totalNok: quote.totalNok ?? "0.00",
    vatRate: quote.vatRate ? quote.vatRate.toFixed(2) : "0.00",
    validUntil: quote.validUntil ? toDateOnly(quote.validUntil) : null,
    notes: quote.notes,
    termsFooter: null,
    lines: (quote.lines ?? []).map((line) => ({
      description: line.description,
      quantity: line.quantity.toFixed(2),
      unit: line.unit,
      unitPrice: line.unitPrice.toFixed(2),
      vatRate: line.vatRate.toFixed(2),
      discountPercent: line.discountPercent ? line.discountPercent.toFixed(2) : "0.00",
      discountAmount: line.discountAmount ? line.discountAmount.toFixed(2) : "0.00",
      lineTotal: line.lineTotal.toFixed(2),
      lineVat: line.lineVat ? line.lineVat.toFixed(2) : "0.00",
    })),
    vatBreakdown:
      quote.vatBreakdown && quote.vatBreakdown.length > 0
        ? quote.vatBreakdown
        : vatBreakdownFromLines(quote.lines ?? []),
    acceptedBy: quote.acceptedBy,
    acceptedComment: quote.acceptedComment,
    acceptedAt: quote.acceptedAt?.toISOString() ?? null,
    rejectedBy: quote.rejectedBy,
    rejectedReason: quote.rejectedReason,
    rejectedAt: quote.rejectedAt?.toISOString() ?? null,
  };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await moduleApiGuard("quotes");
  if (guard) return guard;

  const user = await getCurrentUser();
  if (!user) return internalApiError("not_authenticated", 401);
  if (!user.isActive) return internalApiError("forbidden", 403);

  const { id } = await params;
  const result = await getQuote(user, id);
  if (!result.ok) {
    return result.reason === "forbidden"
      ? internalApiError("forbidden", 403)
      : internalApiError("not_found", 404);
  }
  const quote = result.data;

  const url = new URL(request.url);
  const versionRaw = url.searchParams.get("version");
  let selectedVersion: number | null = null;
  if (versionRaw !== null && versionRaw.trim() !== "") {
    const parsed = Number.parseInt(versionRaw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return internalApiError("invalid_data", 400);
    }
    selectedVersion = parsed;
  }

  let snapshot: QuoteSnapshot | null = null;
  const versions = quote.versions ?? [];
  if (selectedVersion !== null) {
    const versionRow = versions.find(
      (version) => version.version === selectedVersion,
    );
    if (!versionRow) return internalApiError("not_found", 404);
    snapshot = versionRow.snapshot;
    if (!snapshot && !(quote.status === "DRAFT" && selectedVersion === quote.version)) {
      return internalApiError("not_found", 404);
    }
  } else if (quote.status !== "DRAFT") {
    const current = versions.find(
      (version) => version.version === quote.version,
    );
    snapshot = current?.snapshot ?? null;
  }

  const brandingRow = await prisma.branding.findFirst({ select: BRANDING_SELECT });
  const branding: QuotePdfParty = partyFromRecord(
    brandingRow as Record<string, unknown> | null,
    "Min bedrift",
  );
  const data = snapshot
    ? dataFromSnapshot(snapshot, branding)
    : dataFromQuote(quote, branding);

  let buffer: Buffer;
  try {
    buffer = await renderQuotePdf(data, await getRequestLocale());
  } catch {
    return internalApiError("server_error", 500);
  }

  const safeNumber = (quote.quoteNumber ?? quote.id).replace(/[^A-Za-z0-9._-]/g, "_");
  const fileName = `tilbud-${safeNumber}-v${selectedVersion ?? quote.version}.pdf`;
  const wantsInline =
    url.searchParams.get("inline") === "1" &&
    url.searchParams.get("download") !== "1";

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": wantsInline
        ? inlineDisposition(fileName)
        : attachmentDisposition(fileName),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
