import StatusBadge from "@/components/StatusBadge";

const STATUS_LABEL_KEYS: Record<string, string> = {
  OPEN: "statusOpen",
  PENDING: "statusPending",
  PLANNED: "statusPlanned",
  IN_PROGRESS: "statusInProgress",
  WAITING: "statusWaiting",
  COMPLETED: "statusCompleted",
  CANCELLED: "statusCancelled",
};

export function statusLabel(
  t: (key: string) => string,
  status: string,
): string {
  return t(STATUS_LABEL_KEYS[status] ?? "statusOpen");
}

/**
 * Dashbordets statuspille delegerer til den felles `StatusBadge`, slik at
 * arbeidsflytstatusene ser identiske ut på tavle, kø og oppdragsliste.
 */
export default function StatusPill({
  status,
  label,
  className = "",
}: {
  status: string;
  label: string;
  className?: string;
}) {
  return (
    <span className={className}>
      <StatusBadge status={status} label={label} />
    </span>
  );
}
