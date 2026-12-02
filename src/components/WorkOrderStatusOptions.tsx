import type { WorkStatus } from "@prisma/client";
import type { WorkOrderCustomStatusRow } from "@/server/work-order-status-settings";
import type { WorkOrderStatusCategory } from "@/lib/work-order-status";
import { statusCategory } from "@/lib/work-order-status";

/**
 * Valg gruppert etter funksjon (åpen, planlagt, lukket).
 *
 * Innebygde statuser sender enum-verdien sin. Egne statuser sendes som
 * `custom:<id>`; serveren oversetter kategorien til riktig innebygd status.
 * Komponenten rendrer bare `<optgroup>`-ene, slik at den kan brukes inni en
 * hvilken som helst `<select>` (inkludert UI-Select).
 */
const GROUP_ORDER: WorkOrderStatusCategory[] = ["OPEN", "PLANNED", "CLOSED"];

export default function WorkOrderStatusOptions({
  statusOptions,
  customStatuses,
  statusLabels,
  currentCustomStatusId,
  groupLabels,
}: {
  statusOptions: readonly WorkStatus[];
  customStatuses: readonly WorkOrderCustomStatusRow[];
  statusLabels: Record<WorkStatus, string>;
  /** Skjules i listen; dagens valg vises som en egen, deaktivert rad. */
  currentCustomStatusId?: string | null;
  groupLabels: Record<WorkOrderStatusCategory, string>;
}) {
  const custom = customStatuses.filter(
    (row) => row.isActive && row.id !== currentCustomStatusId,
  );

  return (
    <>
      {GROUP_ORDER.map((category) => {
        const builtins = statusOptions.filter(
          (status) => statusCategory(status) === category,
        );
        const own = custom.filter((row) => row.category === category);
        if (builtins.length === 0 && own.length === 0) return null;

        return (
          <optgroup key={category} label={groupLabels[category]}>
            {builtins.map((status) => (
              <option key={status} value={status}>
                {statusLabels[status]}
              </option>
            ))}
            {own.map((row) => (
              <option key={row.id} value={`custom:${row.id}`}>
                {row.label}
              </option>
            ))}
          </optgroup>
        );
      })}
    </>
  );
}
