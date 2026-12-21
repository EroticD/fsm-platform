/**
 * Felles Field Pulse-klasser for feltappen.
 *
 * Feltflatene er mørke (`--field`, `--field-card`, `--field-line`) med papirark
 * (`field-sheet`) for skjema og lister. Klassen samler knapper, kort, seksjons-
 * labels, statusmerker og feilflater slik at alle feltkomponenter bruker samme
 * tokens og samme trykkflate-regler (44 px sekundær, 64 px CTA).
 */

/** Rotflate for feltappen. */
export const FIELD_APP = "field-app";

/** Mørkt kort på feltflaten. */
export const FIELD_PANEL =
  "field-card shadow-[0_20px_50px_rgba(0,0,0,0.28)]";

/** Papirark med luft rundt innholdet. */
export const FIELD_SHEET_CARD =
  "field-sheet p-4 shadow-[0_18px_40px_rgba(0,0,0,0.18)] sm:p-6";

/** Papirark i en litt tettere variant (skjema og seksjoner). */
export const FIELD_SHEET_PANEL =
  "field-sheet p-4 shadow-[0_18px_40px_rgba(0,0,0,0.18)] sm:p-5";

/** Primær CTA inne i et feltkort (44 px signalflate, én per flate). */
export const FIELD_PRIMARY_BUTTON = "signal-button min-h-11 text-sm shadow-sm";

/** Sekundær handling på mørk feltflate (56 px trykkflate). */
export const FIELD_SECONDARY_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-field-line bg-surface/5 px-3 py-2 text-sm font-bold text-paper no-underline transition hover:border-signal/60 hover:bg-surface/10 disabled:cursor-not-allowed disabled:opacity-60";

/** Kompakt verktøyknapp i felttoppen (44 px). */
export const FIELD_HEADER_BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-field-line bg-field-card px-3 text-xs font-bold text-paper/85 shadow-sm transition hover:bg-surface/10 disabled:cursor-not-allowed disabled:opacity-60";

/** Hurtighandling i heroen: minst 44 px og aldri brettet på mobil. */
export const FIELD_QUICK_ACTION =
  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-field-line bg-surface/5 px-3 text-sm font-bold text-paper no-underline shadow-sm transition hover:border-signal/60 hover:bg-surface/10";

/** Destruktiv/avbrytende handling på mørk feltflate. */
export const FIELD_DANGER_BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-alarm/40 bg-alarm/10 px-3 py-2 text-sm font-bold text-alarm transition hover:bg-alarm/15";

/** Skjemakontroll på mørk feltflate (søk i toppen og lignende). */
export const FIELD_DARK_CONTROL =
  "min-h-11 min-w-0 rounded-xl border border-field-line bg-field px-3 text-sm font-bold text-paper outline-none transition placeholder:text-paper/65! focus:border-signal";

/** Seksjonslabel på mørk feltflate (eyebrow-field: 12/16 800, +0,20em). */
export const FIELD_SECTION_LABEL =
  "text-2xs font-extrabold uppercase tracking-[0.2em] text-paper/60";

/** Statusmerke på mørk feltflate: prikk/ikon + tekst, aldri farge alene. */
export const FIELD_STATUS_BASE =
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold";
export const FIELD_STATUS_NEUTRAL =
  "border-field-line bg-surface/10 text-paper/85";
export const FIELD_STATUS_SIGNAL =
  "border-signal/30 bg-signal/10 text-signal";
export const FIELD_STATUS_RISK = "border-alarm/40 bg-alarm/10 text-alarm";
export const FIELD_STATUS_WARNING =
  "border-warning-border/60 bg-warning/10 text-warning-border";

/** Feil- og varselflater på mørk feltflate. */
export const FIELD_ERROR_BOX =
  "rounded-xl border border-alarm/40 bg-alarm/10 px-3 py-2 font-bold text-alarm";
export const FIELD_WARNING_BOX =
  "rounded-xl border border-warning-border/60 bg-warning/10 px-3 py-2 font-bold text-warning-border";

/** Seksjonslabel på papirark. */
export const PAPER_SECTION_LABEL = "type-eyebrow text-muted";

/** Skjemalabel på papirark (12/16 700). */
export const PAPER_FIELD_LABEL = "mb-2 block type-eyebrow text-muted";

/** Statusmerke på papirark. */
export const PAPER_STATUS_PILL =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-2xs font-bold leading-4";
export const PAPER_STATUS_NEUTRAL = "border-line bg-surface text-ink";
export const PAPER_STATUS_SIGNAL = "border-ink bg-signal text-ink";
export const PAPER_STATUS_SUCCESS =
  "border-success-border bg-success-surface text-success-text";
export const PAPER_STATUS_WARNING =
  "border-warning-border bg-warning-surface text-warning-text";
export const PAPER_STATUS_RISK = "border-alarm/30 bg-risk-surface text-risk";

/** Feil- og varselflater på papirark. */
export const PAPER_ERROR_BOX =
  "rounded-xl border-2 border-alarm bg-risk-surface px-4 py-3 text-sm font-bold text-risk";
export const PAPER_WARNING_BOX =
  "rounded-xl border-2 border-warning-border bg-warning-surface px-4 py-3 text-sm font-bold text-warning-text";
export const PAPER_INFO_BOX =
  "rounded-xl border-2 border-info-border bg-info-surface px-4 py-3 text-sm font-medium text-info";
