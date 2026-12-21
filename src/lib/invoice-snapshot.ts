// i18n-ignore-file: snapshotet er lagrede dokumentdata, ikke UI-tekst.
/**
 * Uforanderlig snapshot av en faktura eller kreditnota.
 *
 * Snapshotet bygges én gang ved utstedelse og lagres i `snapshotJson`. PDF-en
 * og utskriftsvisningen leser alltid snapshotet når dokumentet er utstedt, slik
 * at senere endringer i kunde, merkevare eller linjer ikke endrer et allerede
 * utstedt regnskapsdokument.
 */

export type SnapshotParty = {
  name: string;
  orgNumber?: string | null;
  vatNumber?: string | null;
  vatRegistered?: boolean | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  country?: string | null;
  email?: string | null;
  phone?: string | null;
  bankAccount?: string | null;
  iban?: string | null;
  bic?: string | null;
};

export type SnapshotLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountPercent: string;
  discountAmount: string;
  lineDiscount: string;
  vatRate: string;
  vatCode: string | null;
  taxRateCode: string | null;
  lineTotal: string;
  lineVat: string;
};

export type SnapshotVatBreakdown = {
  vatRate: string;
  vatCode: string | null;
  taxableAmount: string;
  vatAmount: string;
};

export type DocumentSnapshot = {
  version: 1;
  kind: "invoice" | "credit_note";
  documentNumber: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  exchangeRate: string;
  seller: SnapshotParty;
  buyer: SnapshotParty;
  contactName: string | null;
  lines: SnapshotLine[];
  subtotal: string;
  discountTotal: string;
  vatTotal: string;
  total: string;
  totalNok: string;
  vatBreakdown: SnapshotVatBreakdown[];
  kid: string | null;
  notes: string | null;
  references: {
    quoteNumber: string | null;
    orderNumber: string | null;
    workOrderReference: string | null;
    reportNumber: string | null;
  };
  creditNote?: {
    number: string;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    reason: string | null;
  };
  idempotencyKey?: string | null;
  generatedAt: string;
};

/** Trygt oppslag av lagret snapshot. Ugyldig JSON gir null. */
export function parseDocumentSnapshot(
  value: string | null | undefined,
): DocumentSnapshot | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const snapshot = parsed as Partial<DocumentSnapshot>;
    if (snapshot.version !== 1) return null;
    if (snapshot.kind !== "invoice" && snapshot.kind !== "credit_note") return null;
    if (!snapshot.documentNumber || !Array.isArray(snapshot.lines)) return null;
    return parsed as DocumentSnapshot;
  } catch {
    return null;
  }
}

/** Leser idempotensnøkkelen som eventuelt er lagret i snapshotet. */
export function snapshotIdempotencyKey(
  value: string | null | undefined,
): string | null {
  const snapshot = parseDocumentSnapshot(value);
  return snapshot?.idempotencyKey ?? null;
}

export function partyAddressLines(party: SnapshotParty): string[] {
  const lines: string[] = [];
  if (party.address) lines.push(party.address);
  const cityLine = [party.postalCode, party.city].filter(Boolean).join(" ");
  if (cityLine) lines.push(cityLine);
  if (party.country && party.country !== "NO" && party.country !== "Norge") {
    lines.push(party.country);
  }
  return lines;
}
