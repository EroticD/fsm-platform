import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import SubmitButton from "@/components/SubmitButton";
import { buttonClassName } from "@/components/ui/Button";
import StatusBadge from "@/components/StatusBadge";
import Pagination, { paginationLabels } from "@/components/Pagination";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import ValidatedForm from "@/components/forms/ValidatedForm";
import { formatDateLocalized } from "@/lib/dates";
import { hasPermission } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { requireModulePage } from "@/lib/module-guards";
import {
  listBookingQueue,
  type BookingQueueFilter,
  type BookingQueueItem,
} from "@/server/bookings";
import {
  cancelBookingOfficeAction,
  confirmBookingAction,
} from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("portal.bookingQueue.title") };
}

const FILTERS: BookingQueueFilter[] = [
  "all",
  "pending",
  "confirmed",
  "closed",
];

const STATUS_BADGE: Record<BookingQueueItem["status"], string> = {
  PENDING: "WAITING",
  CONFIRMED: "IN_PROGRESS",
  CANCELLED: "CANCELLED",
  EXPIRED: "CREDITED",
};

const FILTER_CHIP =
  "type-ui inline-flex min-h-11 items-center rounded-full border px-4 transition";
const ACTIVE_CHIP =
  "border-[var(--ink,#101310)] bg-[var(--ink,#101310)] text-[var(--paper,#f2efe6)]";
const INACTIVE_CHIP =
  "border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] text-[var(--ink,#101310)] hover:border-[var(--ink,#101310)]";
const SUCCESS_NOTICE =
  "rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]";

const PLAN_ERROR_KEYS: Record<string, string> = {
  no_technician: "portal.bookingQueue.planErrors.noTechnician",
  technician_unavailable: "portal.bookingQueue.planErrors.unavailable",
  needs_planning: "portal.bookingQueue.planErrors.needsPlanning",
  invalid_time: "portal.bookingQueue.planErrors.invalidTime",
  forbidden: "portal.bookingQueue.planErrors.forbidden",
  not_found: "portal.bookingQueue.planErrors.notFound",
  conflict: "portal.bookingQueue.planErrors.conflict",
  invalid: "portal.bookingQueue.planErrors.invalid",
};

function planErrorKey(error: string): string {
  return PLAN_ERROR_KEYS[error] ?? "portal.bookingQueue.planErrors.error";
}

function filterLabelKey(filter: BookingQueueFilter): string {
  return {
    all: "portal.bookingQueue.filterAll",
    pending: "portal.bookingQueue.filterPending",
    confirmed: "portal.bookingQueue.filterConfirmed",
    closed: "portal.bookingQueue.filterClosed",
  }[filter];
}

export default async function BookingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    side?: string;
    bookingError?: string;
    ok?: string;
  }>;
}) {
  await requireModulePage("booking");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "workorders.view")) redirect("/");

  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const filter: BookingQueueFilter = (
    FILTERS as readonly string[]
  ).includes(params.status ?? "")
    ? (params.status as BookingQueueFilter)
    : "all";
  const page = Math.max(1, Number(params.side ?? "1") || 1);

  const result = await listBookingQueue(user, { filter, page });
  if (!result.ok) redirect("/");
  const queue = result.data;

  const hrefWith = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams();
    if (filter !== "all") next.set("status", filter);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const qs = next.toString();
    return `/bookinger${qs ? `?${qs}` : ""}`;
  };

  return (
    <PageShell>
      <div className="space-y-4">
        <PageHeader
          title={t("portal.bookingQueue.title")}
          subtitle={t("portal.bookingQueue.desc")}
          icon={<Icon name="clipboard" className="h-5 w-5" />}
        />

        {params.bookingError && (
          <ErrorBanner message={t(planErrorKey(params.bookingError))} />
        )}
        {params.ok === "confirmed" && (
          <p role="status" className={SUCCESS_NOTICE}>
            {t("portal.bookingQueue.planSuccess")}
          </p>
        )}
        {params.ok === "already" && (
          <p role="status" className={SUCCESS_NOTICE}>
            {t("portal.bookingQueue.alreadyConfirmed")}
          </p>
        )}

        <nav
          aria-label={t("portal.bookingQueue.title")}
          className="flex flex-wrap gap-2"
        >
          {FILTERS.map((value) => (
            <Link
              key={value}
              href={
                value === "all"
                  ? "/bookinger"
                  : `/bookinger?status=${value}`
              }
              aria-current={filter === value ? "page" : undefined}
              className={`${FILTER_CHIP} ${
                filter === value ? ACTIVE_CHIP : INACTIVE_CHIP
              }`}
            >
              {t(filterLabelKey(value))}
            </Link>
          ))}
        </nav>

        {queue.items.length === 0 ? (
          <EmptyState
            title={t("portal.bookingQueue.empty")}
            description={t("portal.bookingQueue.desc")}
          />
        ) : (
          <div className="space-y-3">
            {queue.items.map((booking) => (
              <Card
                as="article"
                key={booking.id}
                id={`booking-${booking.id}`}
                className="scroll-mt-4 space-y-3 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="type-title-3 text-[var(--ink,#101310)]">
                      {booking.workOrder.title}
                    </h2>
                    <p className="type-meta text-[var(--muted,#62685f)]">
                      {t("portal.bookingQueue.reference")}: {booking.reference}
                    </p>
                  </div>
                  <StatusBadge
                    status={STATUS_BADGE[booking.status]}
                    label={t(`portal.bookingQueue.status.${booking.status}`)}
                  />
                </div>

                <dl className="type-meta grid gap-1 text-[var(--muted,#62685f)] sm:grid-cols-2">
                  <div>
                    <dt className="inline font-bold text-[var(--ink,#101310)]">
                      {t("portal.bookingQueue.customer")}:{" "}
                    </dt>
                    <dd className="inline">{booking.customerName}</dd>
                  </div>
                  <div>
                    <dt className="inline font-bold text-[var(--ink,#101310)]">
                      {t("portal.bookingQueue.requested")}:{" "}
                    </dt>
                    <dd className="inline">
                      {formatDateLocalized(booking.requestedDate, locale)}
                      {booking.requestedFrom && booking.requestedTo
                        ? ` ${booking.requestedFrom}–${booking.requestedTo}`
                        : ""}
                    </dd>
                  </div>
                  {booking.siteName && (
                    <div>
                      <dt className="inline font-bold text-[var(--ink,#101310)]">
                        {t("portal.bookingQueue.site")}:{" "}
                      </dt>
                      <dd className="inline">{booking.siteName}</dd>
                    </div>
                  )}
                  {booking.serviceType && (
                    <div>
                      <dt className="inline font-bold text-[var(--ink,#101310)]">
                        {t("portal.bookingQueue.service")}:{" "}
                      </dt>
                      <dd className="inline">
                        {t(
                          `portal.bookingWizard.services.${booking.serviceType}`,
                          { fallback: booking.serviceType },
                        )}
                      </dd>
                    </div>
                  )}
                  {booking.preferredTechnicianName && (
                    <div>
                      <dt className="inline font-bold text-[var(--ink,#101310)]">
                        {t("portal.bookingQueue.technician")}:{" "}
                      </dt>
                      <dd className="inline">
                        {booking.preferredTechnicianName}
                      </dd>
                    </div>
                  )}
                </dl>

                {booking.status === "PENDING" && (
                  <div className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-3">
                    {booking.requestedFrom &&
                      booking.requestedTo &&
                      booking.availableTechnicians.length === 0 && (
                        <p className="type-meta text-[var(--warning-text,#7a4f0c)]">
                          {t("portal.bookingQueue.noTechnician")}
                        </p>
                      )}

                    {booking.technicians.length === 0 ? (
                      <p className="type-meta text-[var(--warning-text,#7a4f0c)]">
                        {t("portal.bookingQueue.noStaff")}
                      </p>
                    ) : (
                      <ValidatedForm
                        action={confirmBookingAction}
                        className="space-y-3"
                      >
                        <input
                          type="hidden"
                          name="bookingId"
                          value={booking.id}
                        />
                        <input
                          type="hidden"
                          name="workOrderId"
                          value={booking.workOrder.id}
                        />
                        <input
                          type="hidden"
                          name="filter"
                          value={filter === "all" ? "" : filter}
                        />
                        <input
                          type="hidden"
                          name="side"
                          value={page > 1 ? String(page) : ""}
                        />
                        <p className="type-meta text-[var(--muted,#62685f)]">
                          {t("portal.bookingQueue.planHint")}
                        </p>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <Field
                            id={`date-${booking.id}`}
                            label={t("portal.bookingQueue.plannedDate")}
                          >
                            <Input
                              id={`date-${booking.id}`}
                              type="date"
                              name="date"
                              required
                              defaultValue={booking.requestedDate}
                            />
                          </Field>
                          <Field
                            id={`from-${booking.id}`}
                            label={t("portal.bookingQueue.startTime")}
                          >
                            <Input
                              id={`from-${booking.id}`}
                              type="time"
                              lang="en-GB"
                              name="from"
                              required
                              defaultValue={booking.requestedFrom}
                            />
                          </Field>
                          <Field
                            id={`to-${booking.id}`}
                            label={t("portal.bookingQueue.endTime")}
                          >
                            <Input
                              id={`to-${booking.id}`}
                              type="time"
                              lang="en-GB"
                              name="to"
                              required
                              defaultValue={booking.requestedTo}
                            />
                          </Field>
                        </div>
                        <div className="flex flex-wrap items-end gap-2">
                          <Field
                            id={`technician-${booking.id}`}
                            label={t("portal.bookingQueue.chooseTechnician")}
                            className="min-w-48 flex-1"
                          >
                            <Select
                              id={`technician-${booking.id}`}
                              name="technicianId"
                              required
                              defaultValue={
                                booking.availableTechnicians[0]?.id ??
                                booking.technicians[0]?.id ??
                                ""
                              }
                            >
                              {booking.technicians.map((technician) => (
                                <option key={technician.id} value={technician.id}>
                                  {technician.name ?? technician.id}
                                </option>
                              ))}
                            </Select>
                          </Field>
                          <SubmitButton
                            className={buttonClassName({ variant: "primary" })}
                          >
                            {t("portal.bookingQueue.planAndConfirm")}
                          </SubmitButton>
                        </div>
                      </ValidatedForm>
                    )}

                    <form action={cancelBookingOfficeAction}>
                      <input
                        type="hidden"
                        name="bookingId"
                        value={booking.id}
                      />
                      <SubmitButton
                        className={buttonClassName({
                          variant: "danger-outline",
                        })}
                      >
                        {t("portal.bookingQueue.cancel")}
                      </SubmitButton>
                    </form>
                  </div>
                )}

                {booking.status === "CONFIRMED" && (
                  <form
                    action={cancelBookingOfficeAction}
                    className="border-t border-[var(--line,#dedcd1)] pt-3"
                  >
                    <input type="hidden" name="bookingId" value={booking.id} />
                    <SubmitButton
                      className={buttonClassName({
                        variant: "danger-outline",
                      })}
                    >
                      {t("portal.bookingQueue.cancel")}
                    </SubmitButton>
                  </form>
                )}
              </Card>
            ))}
          </div>
        )}

        <Pagination
          page={queue.page}
          totalPages={queue.totalPages}
          hrefFor={(targetPage) =>
            hrefWith({ side: targetPage > 1 ? String(targetPage) : null })
          }
          labels={paginationLabels(t)}
        />
      </div>
    </PageShell>
  );
}
