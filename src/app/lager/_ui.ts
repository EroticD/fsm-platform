/**
 * Felles klasser og statusmapping for lager- og innkjøpsflatene. Samler
 * meldingsflater, seksjonstitler og statusfarger ett sted, slik at alle
 * sidene i området matcher hverandre og resten av plattformen.
 */

/** Grønn melding for lagret/utført handling. */
export const successNotice =
  "rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]";

/** Seksjonsoverskrift inne i et kort. */
export const sectionTitle = "type-eyebrow text-ink";

/** Liten advarselspill for lav beholdning (ikke arbeidsflytstatus). */
export const lowStockBadge =
  "rounded-full border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_22%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-2 py-0.5 text-2xs font-bold text-[var(--warning-text,#7a4f0c)]";

/** Innkjøpsordrestatus mappet til StatusBadges arbeidsflytpalett. */
export const PURCHASE_ORDER_BADGE_STATUS: Record<string, string> = {
  DRAFT: "DRAFT",
  ORDERED: "IN_PROGRESS",
  PARTIALLY_RECEIVED: "WAITING",
  RECEIVED: "COMPLETED",
  CANCELLED: "CANCELLED",
};

/** Leverandørfakturastatus mappet til StatusBadges faktura- og arbeidsflytpalett. */
export const SUPPLIER_INVOICE_BADGE_STATUS: Record<string, string> = {
  OPEN: "OPEN",
  MATCHED: "WAITING",
  APPROVED: "COMPLETED",
  PAID: "PAID",
  DISPUTED: "REJECTED",
  CREDITED: "CREDITED",
};

/** Status per fakturalinje ved matching mot bestilling. */
export const INVOICE_LINE_BADGE_STATUS: Record<string, string> = {
  MATCHED: "COMPLETED",
  UNMATCHED: "WAITING",
  DISPUTED: "REJECTED",
};

/** Leverandørreturstatus mappet til StatusBadges arbeidsflytpalett. */
export const SUPPLIER_RETURN_BADGE_STATUS: Record<string, string> = {
  DRAFT: "DRAFT",
  SENT: "SENT",
  CREDITED: "CREDITED",
  CANCELLED: "CANCELLED",
};

/** Reservasjonsstatus mappet til StatusBadges arbeidsflytpalett. */
export const RESERVATION_BADGE_STATUS: Record<string, string> = {
  ACTIVE: "IN_PROGRESS",
  RELEASED: "CREDITED",
  CONSUMED: "COMPLETED",
};

/** Seriestatus i sporbarhet mappet til StatusBadges arbeidsflytpalett. */
export const TRACKING_STATUS_BADGE_STATUS: Record<string, string> = {
  IN_STOCK: "OPEN",
  RESERVED: "WAITING",
  CONSUMED: "COMPLETED",
  RETURNED: "CREDITED",
  SCRAPPED: "CANCELLED",
};

/** Varetellingsstatus mappet til StatusBadges arbeidsflytpalett. */
export const STOCK_COUNT_BADGE_STATUS: Record<string, string> = {
  DRAFT: "DRAFT",
  COUNTING: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  LOCKED: "COMPLETED",
  CANCELLED: "CANCELLED",
};
