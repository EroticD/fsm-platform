/**
 * Felles klasser og statusmapping for utleggsflatene. Speiler lager- og
 * regnskapsflatene slik at meldinger, seksjonstitler og statusmerker ser like
 * ut over hele kontoret.
 */

/** Grønn melding for lagret/utført handling. */
export const successNotice =
  "rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]";

/** Seksjonsoverskrift inne i et kort. */
export const sectionTitle = "type-eyebrow text-ink";

/** Utleggs- og kjøreturstatus mappet til StatusBadges arbeidsflytpalett. */
export const EXPENSE_BADGE_STATUS: Record<string, string> = {
  DRAFT: "DRAFT",
  PENDING: "WAITING",
  APPROVED: "COMPLETED",
  REJECTED: "REJECTED",
};
