import { NextResponse } from "next/server";
import { auditRequestContext, auditStandalone } from "@/lib/audit";
import type { EhfParty } from "@/lib/ehf";
import { attachmentDisposition } from "@/lib/http";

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

type CustomerRow = {
  name: string;
  orgNumber: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
};

/** Selgerparten bygges fra merkevaren; tomme felt utelates i XML-en. */
export function sellerFromBranding(branding: BrandingRow): EhfParty {
  return {
    name: branding?.companyName?.trim() || "Min Bedrift",
    orgNumber: branding?.orgNumber ?? null,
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

/** Kjøperparten bygges fra kundekortet. */
export function buyerFromCustomer(customer: CustomerRow): EhfParty {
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

export function safeFilePart(value: string): string {
  const cleaned = String(value ?? "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "dokument";
}

/** XML-nedlasting med trygt filnavn og ingen delt mellomlagring. */
export function ehfXmlResponse(xml: string, fileName: string): NextResponse {
  return new NextResponse(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": attachmentDisposition(fileName),
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Best effort revisjonsspor for EHF-eksport. En loggfeil skal aldri velte
 * nedlastingen; eksporten er lesende og endrer ikke fakturaen.
 */
export async function logEhfExport(input: {
  actor: {
    id: string;
    name?: string | null;
    email?: string | null;
    departmentId?: string | null;
  };
  entityType: "Invoice" | "CreditNote";
  entityId: string;
  action: string;
  metadata: Record<string, unknown>;
}): Promise<void> {
  try {
    await auditStandalone({
      entityType: input.entityType,
      entityId: input.entityId,
      action: input.action,
      actor: {
        id: input.actor.id,
        name: input.actor.name ?? null,
        email: input.actor.email ?? null,
        departmentId: input.actor.departmentId ?? null,
      },
      actionCode: "invoice.exported",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { format: "ehf", ...input.metadata },
      context: await auditRequestContext(),
    });
  } catch (error) {
    console.error("[audit] kunne ikke logge EHF-eksport", {
      entityId: input.entityId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
