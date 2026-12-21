import {
  FIELD_STATUS_LABEL_KEYS,
  type FieldStatusKey,
} from "@/lib/dashboard-field-status";

type Translator = (key: string, values?: Record<string, string | number>) => string;

const NEUTRAL =
  "border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] text-[var(--ink,#101310)]";

const STATUS_STYLES: Record<FieldStatusKey, string> = {
  ON_SITE:
    "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]",
  EN_ROUTE:
    "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  ASSIGNED: NEUTRAL,
  DONE:
    "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  ABSENT:
    "border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]",
  AVAILABLE:
    "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--muted,#62685f)]",
};

/** Liten statuspill for feltstatus, med samme anatomi som `StatusBadge`. */
export default function FieldStatusBadge({
  status,
  t,
}: {
  status: FieldStatusKey;
  t: Translator;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 type-meta leading-4 ${
        STATUS_STYLES[status] ?? NEUTRAL
      }`}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {t(FIELD_STATUS_LABEL_KEYS[status])}
    </span>
  );
}
