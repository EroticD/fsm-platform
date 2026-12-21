import type { ReactNode } from "react";
import type { VisitStatus } from "@prisma/client";
import Icon from "@/components/icons";
import { buttonClassName } from "@/components/ui/Button";
import { controlClassName } from "@/components/ui/controlStyles";
import { setRouteSequence } from "./actions";
import {
  dateOnlyInOslo,
  formatDateLocalized,
  formatDateRangeLocalized,
  parseDateOnly,
} from "@/lib/dates";
import { formatDurationMinutes } from "@/lib/duration";
import { VISIT_STATUS_LABEL_KEYS } from "@/lib/visit-status";
import {
  summarizeWorkOrderTime,
  visitTimeMetrics,
} from "@/lib/visit-time";

type Translate = (
  key: string,
  values?: Record<string, string | number | Date>,
) => string;

export type DaySummaryPause = {
  phase: string;
  startedAt: Date;
  endedAt: Date | null;
};

export type DaySummaryWorkSession = {
  startedAt: Date;
  endedAt: Date | null;
  endReason?: string | null;
};

export type DaySummaryVisit = {
  id: string;
  startsAt: Date;
  routeSequence: number | null;
  status: VisitStatus;
  enRouteAt: Date | null;
  onSiteAt: Date | null;
  doneAt: Date | null;
  travelFromEndedAt: Date | null;
  timePauses?: DaySummaryPause[];
  workSessions?: DaySummaryWorkSession[];
};

const VISIT_STATUS_TONES: Record<string, string> = {
  PLANNED:
    "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--ink,#101310)]",
  ASSIGNED:
    "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  EN_ROUTE:
    "border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_22%,transparent)] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)]",
  ON_SITE:
    "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]",
  DONE:
    "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  CANCELLED:
    "border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]",
};

const TIME_STAMPS = [
  { field: "enRouteAt", labelKey: "orders.detail.time.enRouteAt" },
  { field: "onSiteAt", labelKey: "orders.detail.time.onSiteAt" },
  { field: "doneAt", labelKey: "orders.detail.time.doneAt" },
  {
    field: "travelFromEndedAt",
    labelKey: "orders.detail.time.travelFromEndedAt",
  },
] as const;

function visitStatusBadge(status: VisitStatus, t: Translate): ReactNode {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 type-meta leading-4 ${
        VISIT_STATUS_TONES[status] ??
        "border-[var(--line,#dedcd1)] bg-surface"
      }`}
    >
      {t(VISIT_STATUS_LABEL_KEYS[status])}
    </span>
  );
}

/**
 * Kompakt, skrivebeskyttet «Dager og tid»-sammendrag for kontoret.
 *
 * Hver kalenderdag er én intern arbeidsøkt. Kontoret planlegger datoene på
 * oppdraget; felten registrerer de faktiske tidspunktene. Derfor viser denne
 * flaten bare status, tidsstempler og summer – ingen visittskjemaer.
 */
export function renderDayTimeSummary({
  visits,
  workOrderId,
  scheduledFor,
  scheduledTo,
  locale,
  t,
}: {
  visits: DaySummaryVisit[];
  workOrderId: string;
  scheduledFor: Date | null;
  scheduledTo: Date | null;
  locale: string;
  t: Translate;
}): ReactNode {
  if (visits.length === 0) {
    const range = formatDateRangeLocalized(
      scheduledFor,
      scheduledTo,
      locale,
      t("orders.detail.noDate"),
    );
    return (
      <div className="rounded-xl border border-dashed border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-4">
        <p className="type-ui text-[var(--ink,#101310)]">
          {t("orders.detail.time.empty")}
        </p>
        <p className="type-meta mt-1 font-medium text-[var(--muted,#62685f)]">
          {t("orders.detail.time.emptyHint", { range })}
        </p>
        <a
          href={`/oppdrag/${workOrderId}/rediger#office-edit-scheduled-for`}
          className={`${buttonClassName({ variant: "secondary", size: "sm" })} mt-3`}
        >
          {t("orders.detail.time.editDates")}
        </a>
      </div>
    );
  }

  const withTimeInputs = <
    T extends {
      timePauses?: DaySummaryPause[];
      workSessions?: DaySummaryWorkSession[];
    },
  >(
    visit: T,
  ) => ({
    ...visit,
    pauses: visit.timePauses ?? [],
    workSessions: visit.workSessions ?? [],
  });

  const total = summarizeWorkOrderTime(visits.map(withTimeInputs));
  const rows = [...visits].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
  );

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[var(--ink,#101310)] bg-[var(--paper,#f2efe6)] p-3 sm:p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="type-eyebrow text-[var(--muted,#62685f)]">
              {t("orders.detail.time.orderTotal")}
            </p>
            <p className="type-title-2 type-tabular mt-0.5 text-[var(--ink,#101310)]">
              {formatDurationMinutes(total.totalMinutes, locale)}
            </p>
          </div>
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("orders.detail.time.completedDays", {
              done: total.completedSessions,
              total: total.sessions,
            })}
          </p>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
          <div className="rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5">
            <dt className="type-micro font-bold text-[var(--muted,#62685f)]">
              {t("orders.detail.time.work")}
            </dt>
            <dd className="type-ui type-tabular text-[var(--ink,#101310)]">
              {formatDurationMinutes(total.workMinutes, locale)}
            </dd>
          </div>
          <div className="rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5">
            <dt className="type-micro font-bold text-[var(--muted,#62685f)]">
              {t("orders.detail.time.travelTo")}
            </dt>
            <dd className="type-ui type-tabular text-[var(--ink,#101310)]">
              {formatDurationMinutes(total.travelToMinutes, locale)}
            </dd>
          </div>
          <div className="rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5">
            <dt className="type-micro font-bold text-[var(--muted,#62685f)]">
              {t("orders.detail.time.travelFrom")}
            </dt>
            <dd className="type-ui type-tabular text-[var(--ink,#101310)]">
              {formatDurationMinutes(total.travelFromMinutes, locale)}
            </dd>
          </div>
        </dl>
        <p className="type-micro mt-2 flex items-center gap-1 font-medium text-[var(--muted,#62685f)]">
          <Icon name="clock" className="h-3.5 w-3.5 shrink-0" />
          {t("orders.detail.time.totalIncludesTravel")}
        </p>
      </div>

      <div
        data-workorder-route-sequence
        className="overflow-x-auto rounded-xl border border-[var(--line,#dedcd1)]"
      >
        <table className="office-table min-w-[44rem]">
          <thead>
            <tr>
              <th scope="col">
                {t("orders.detail.time.day")}
              </th>
              <th scope="col">
                {t("orders.detail.time.routeSequence")}
              </th>
              <th scope="col">
                {t("orders.detail.time.status")}
              </th>
              <th scope="col">
                {t("orders.detail.time.timestamps")}
              </th>
              <th scope="col" className="text-right">
                {t("orders.detail.time.work")}
              </th>
              <th scope="col" className="text-right">
                {t("orders.detail.time.travelTo")}
              </th>
              <th scope="col" className="text-right">
                {t("orders.detail.time.travelFrom")}
              </th>
              <th scope="col" className="text-right">
                {t("orders.detail.time.total")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((visit) => {
              const metrics = visitTimeMetrics(withTimeInputs(visit));
              const date = parseDateOnly(dateOnlyInOslo(visit.startsAt));
              const stamps = TIME_STAMPS.filter(
                (stamp) => visit[stamp.field] instanceof Date,
              );
              return (
                <tr key={visit.id}>
                  <th
                    scope="row"
                    className="whitespace-nowrap font-bold text-[var(--ink,#101310)]"
                  >
                    {formatDateLocalized(date, locale, {
                      weekday: "short",
                      day: "numeric",
                      month: "short",
                    })}
                  </th>
                  <td className="px-3 py-2">
                    <form action={setRouteSequence} className="flex items-center gap-1.5">
                      <input type="hidden" name="workOrderId" value={workOrderId} />
                      <input type="hidden" name="visitId" value={visit.id} />
                      <label className="sr-only" htmlFor={`route-sequence-${visit.id}`}>
                        {t("orders.detail.time.routeSequence")}
                      </label>
                      <input
                        id={`route-sequence-${visit.id}`}
                        name="routeSequence"
                        type="number"
                        min={1}
                        max={9999}
                        defaultValue={visit.routeSequence ?? ""}
                        placeholder={t("orders.detail.time.routeSequenceAuto")}
                        className={controlClassName("h-9 w-16 px-1.5 py-0 text-center type-ui type-tabular")}
                      />
                      <button
                        type="submit"
                        className={buttonClassName({ variant: "secondary", size: "sm" })}
                      >
                        {t("orders.detail.time.routeSequenceSave")}
                      </button>
                    </form>
                    <p className="type-micro mt-1 max-w-[10rem] leading-4 text-[var(--muted,#62685f)]">
                      {t("orders.detail.time.routeSequenceHint")}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    {visitStatusBadge(visit.status, t)}
                  </td>
                  <td className="px-3 py-2">
                    {stamps.length === 0 ? (
                      <span className="type-meta text-[var(--muted,#62685f)]">
                        {t("orders.detail.time.notStarted")}
                      </span>
                    ) : (
                      <span className="flex flex-wrap gap-1">
                        {stamps.map((stamp) => (
                          <span
                            key={stamp.field}
                            className="type-micro inline-flex items-center gap-1 rounded-full bg-[var(--surface,#fffdf8)] px-1.5 py-0.5 font-bold tabular-nums text-[var(--ink,#101310)]"
                          >
                            <span className="font-medium text-[var(--muted,#62685f)]">
                              {t(stamp.labelKey)}
                            </span>
                            {formatDateLocalized(
                              visit[stamp.field],
                              locale,
                              { timeStyle: "short", hourCycle: "h23" },
                            )}
                          </span>
                        ))}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">
                    {formatDurationMinutes(metrics.workMinutes, locale)}
                  </td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">
                    {formatDurationMinutes(metrics.travelToMinutes, locale)}
                  </td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">
                    {formatDurationMinutes(metrics.travelFromMinutes, locale)}
                  </td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">
                    {formatDurationMinutes(metrics.totalMinutes, locale)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
