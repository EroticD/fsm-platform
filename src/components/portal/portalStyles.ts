/**
 * Felles stilbiter for kundeportalen. Samler kort-, tekst- og meldingsflater
 * og statusmapping slik at alle portalens sider og komponenter matcher
 * hverandre og resten av plattformen (Card, Button, Field, StatusBadge).
 */
import { buttonClassName } from "@/components/ui/Button";

/** Øverste overskrift på en portalseksjon (under shellens h1). */
export const portalPageTitle =
  "type-title-2 break-words text-[var(--ink,#101310)]";

/** Overskrift inne i et kort på portalen. */
export const portalCardTitle =
  "type-title-3 break-words text-[var(--ink,#101310)]";

/** Liten seksjonsetikett over tall og felt. */
export const portalEyebrow = "type-eyebrow text-[var(--muted,#62685f)]";

export const portalMuted = "text-[var(--muted,#62685f)]";

/** Inline lenke med samme understrek som kundeflatene. */
export const portalLink =
  "font-bold text-[var(--ink,#101310)] underline decoration-[var(--signal,#d8ff3e)] decoration-2 underline-offset-4 transition hover:decoration-[var(--ink,#101310)]";

export const successNotice =
  "rounded-xl border border-success-text/25 bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]";

export const warningNotice =
  "rounded-xl border border-warning-text/25 bg-[var(--warning-surface,#fdf5e4)] px-4 py-3 text-sm font-bold text-[var(--warning-text,#7a4f0c)]";

export const errorNotice =
  "rounded-xl border border-alarm/30 bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm font-bold text-[var(--risk-text,#b42318)]";

/** Knapp på den mørke portaltoppen: lys ghost-knapp med samme geometri som Button. */
export const portalHeaderActionClassName = `${buttonClassName({
  variant: "ghost",
  size: "sm",
})} border-paper/30 text-paper hover:bg-paper/10 hover:text-paper`;

/** Bestillingsstatus mappet til StatusBadges arbeidsflytpalett. */
export const BOOKING_BADGE_STATUS: Record<string, string> = {
  pending: "WAITING",
  confirmed: "IN_PROGRESS",
  completed: "COMPLETED",
  cancelled: "CANCELLED",
  expired: "EXPIRED",
};

/** Besøksstatus mappet til StatusBadges arbeidsflytpalett. */
export const VISIT_BADGE_STATUS: Record<string, string> = {
  PLANNED: "PLANNED",
  ASSIGNED: "PLANNED",
  EN_ROUTE: "IN_PROGRESS",
  ON_SITE: "IN_PROGRESS",
  DONE: "COMPLETED",
  CANCELLED: "CANCELLED",
};

/** Avtalestatus mappet til StatusBadges arbeidsflytpalett. */
export const CONTRACT_BADGE_STATUS: Record<string, string> = {
  DRAFT: "DRAFT",
  ACTIVE: "OPEN",
  PAUSED: "WAITING",
  EXPIRED: "EXPIRED",
  TERMINATED: "CANCELLED",
};

/** Utstyrsstatus mappet til StatusBadges arbeidsflytpalett. */
export const EQUIPMENT_BADGE_STATUS: Record<string, string> = {
  ACTIVE: "OPEN",
  OUT_OF_SERVICE: "WAITING",
  RETIRED: "CREDITED",
};
