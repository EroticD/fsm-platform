import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import Card from "@/components/ui/Card";
import Button, { buttonClassName } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui";
import { calendarViewHref } from "@/lib/calendar-tabs";
import {
  WORK_ORDER_STATUS_LABEL_KEYS,
  WORK_ORDER_STATUS_ORDER,
} from "@/lib/work-order-status-colors";

type TechnicianOption = { id: string; name: string | null };

/** Filtre for kalendervisningene. Skjemaet er vanlig GET-navigasjon, slik at
 * filtrene ligger i URL-en og kan bokmerkes, deles og overleve refresh uten
 * JavaScript. `vis` og `dato` sendes med som skjulte felt.
 */
export default async function CalendarFilters({
  visParam,
  date,
  technician,
  status,
  unassigned,
  technicians,
  showUnassigned,
}: {
  visParam: string;
  date: string;
  technician: string;
  status: string;
  unassigned: boolean;
  technicians: TechnicianOption[];
  showUnassigned: boolean;
}) {
  const t = await getTranslations("common");
  const statuses = WORK_ORDER_STATUS_ORDER.filter(
    (candidate) => candidate !== "CANCELLED",
  );

  return (
    <Card as="section" className="p-3 sm:p-4">
      <form
        method="get"
        action="/kalender"
        aria-label={t("calendar.filters.title")}
      >
        <input type="hidden" name="vis" value={visParam} />
        <input type="hidden" name="dato" value={date} />

        <div className="mb-3 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-2">
          <Icon name="filter" className="h-4 w-4 text-[var(--ink,#101310)]" />
          <h2 className="type-title-3 text-[var(--ink,#101310)]">
            {t("calendar.filters.title")}
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <Field
            id="calendar-filter-technician"
            label={t("calendar.filters.technician")}
          >
            <Select
              id="calendar-filter-technician"
              name="tekniker"
              defaultValue={technician}
            >
              <option value="">{t("calendar.filters.allTechnicians")}</option>
              {technicians.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name ?? t("calendar.filters.unnamedTechnician")}
                </option>
              ))}
            </Select>
          </Field>

          <Field id="calendar-filter-status" label={t("calendar.filters.status")}>
            <Select
              id="calendar-filter-status"
              name="status"
              defaultValue={status}
            >
              <option value="">{t("calendar.filters.allStatuses")}</option>
              {statuses.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {t(WORK_ORDER_STATUS_LABEL_KEYS[candidate])}
                </option>
              ))}
            </Select>
          </Field>

          {showUnassigned && (
            <label className="type-ui flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 text-[var(--ink,#101310)]">
              <input
                type="checkbox"
                name="ufordelt"
                value="1"
                defaultChecked={unassigned}
                className="h-4 w-4 accent-[var(--ink,#101310)]"
              />
              {t("calendar.filters.unassigned")}
            </label>
          )}

          <div className="flex gap-2 lg:justify-end">
            <Button type="submit" variant="secondary" className="flex-1 lg:flex-none">
              <Icon name="check" className="h-4 w-4" />
              {t("calendar.filters.apply")}
            </Button>
            <Link
              href={calendarViewHref(visParam, { date })}
              className={buttonClassName({ variant: "ghost" })}
            >
              {t("calendar.filters.reset")}
            </Link>
          </div>
        </div>
      </form>
    </Card>
  );
}
