/**
 * Felles klasser og statusmapping for regnskapsflatene. Samler utseendet til
 * meldingsflater og statusmerker ett sted, slik at alle regnskapssider matcher
 * resten av plattformen og hverandre.
 */

/** Grønn melding for lagret/bokført/avstemt handling. */
export const successNotice =
  "rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]";

/** Nøytral melding for handlinger uten varig tilstandsendring (f.eks. ignorert). */
export const neutralNotice =
  "rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-4 py-3 text-sm font-bold text-[var(--ink,#101310)]";

/** Seksjonsoverskrift inne i et kort. */
export const sectionTitle = "type-eyebrow text-ink";

/**
 * Bilagsstatus mappet til StatusBadges fargepalett: bokført = fullført,
 * utkast = utkast, reversert = dempet.
 */
export const ENTRY_BADGE_STATUS: Record<string, string> = {
  POSTED: "PAID",
  DRAFT: "DRAFT",
  REVERSED: "CREDITED",
};

/** Bankstatus mappet til StatusBadge: uavstemt = venter, avstemt = fullført. */
export const BANK_BADGE_STATUS: Record<string, string> = {
  UNMATCHED: "WAITING",
  MATCHED: "PAID",
  IGNORED: "CREDITED",
};

/** Status for regnskapsår og kontoer mappet til StatusBadge. */
export const OPEN_CLOSED_BADGE_STATUS: Record<string, string> = {
  OPEN: "OPEN",
  CLOSED: "COMPLETED",
};
