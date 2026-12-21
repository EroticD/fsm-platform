"use client";

import { useActionState, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  formatDateLocalized,
  formatDateTimeLocalized,
} from "@/lib/dates";
import type { PortalBooking } from "@/server/portal";
import AvailabilityBoard, {
  type HeldSlot,
  type SlotPickerSite,
} from "@/components/portal/AvailabilityBoard";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import StatusBadge from "@/components/StatusBadge";
import { brandInset } from "@/components/ui/brandStyles";
import {
  BOOKING_BADGE_STATUS,
  errorNotice,
  portalEyebrow,
  successNotice,
  warningNotice,
} from "@/components/portal/portalStyles";
import {
  cancelBookingAction,
  releaseHoldAction,
  rescheduleBookingAction,
  type BookingChangeState,
} from "./booking-actions";

const INITIAL_STATE: BookingChangeState = { status: "idle" };

const ERROR_KEYS: Record<string, string> = {
  forbidden: "portal.booking.errors.forbidden",
  missing_fields: "portal.booking.errors.missingFields",
  invalid: "portal.booking.errors.invalid",
  not_found: "portal.booking.errors.generic",
  conflict: "portal.booking.errors.conflict",
  deadline_passed: "portal.booking.errors.deadlinePassed",
  error: "portal.booking.errors.generic",
};

function EventList({ booking }: { booking: PortalBooking }) {
  const t = useTranslations("common");
  const locale = useLocale();
  const labels: Record<PortalBooking["events"][number]["type"], string> = {
    CREATED: t("portal.bookingRequests.event.CREATED"),
    CONFIRMED: t("portal.bookingRequests.event.CONFIRMED"),
    RESCHEDULED: t("portal.bookingRequests.event.RESCHEDULED"),
    CANCELLED: t("portal.bookingRequests.event.CANCELLED"),
    EXPIRED: t("portal.bookingRequests.event.EXPIRED"),
  };

  return (
    <ol className="type-meta space-y-1 text-muted">
      {booking.events.map((event) => (
        <li key={event.id} className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-bold text-ink">{labels[event.type]}</span>
          <time dateTime={event.createdAt}>
            {formatDateTimeLocalized(event.createdAt, locale)}
          </time>
          {event.requestedDate && event.requestedFrom && event.requestedTo && (
            <span>
              {t("portal.bookingRequests.event.window", {
                date: formatDateLocalized(event.requestedDate, locale),
                from: event.requestedFrom,
                to: event.requestedTo,
              })}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function BookingRequestCard({
  booking,
  minDate,
  minLeadHours,
  horizonEnd,
  sites,
}: {
  booking: PortalBooking;
  minDate: string;
  minLeadHours: number;
  horizonEnd: string;
  sites: SlotPickerSite[];
}) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const rescheduleFormRef = useRef<HTMLFormElement>(null);
  const [rescheduleDate, setRescheduleDate] = useState(booking.requestedDate);
  const [rescheduleFrom, setRescheduleFrom] = useState(booking.requestedFrom);
  const [rescheduleTo, setRescheduleTo] = useState(booking.requestedTo);
  const [rescheduleHeld, setRescheduleHeld] = useState<HeldSlot | null>(null);

  const [cancelState, cancelAction, cancelPending] = useActionState(
    cancelBookingAction,
    INITIAL_STATE,
  );
  const [rescheduleState, rescheduleAction, reschedulePending] = useActionState(
    async (previous: BookingChangeState, formData: FormData) => {
      const result = await rescheduleBookingAction(previous, formData);
      if (result.status === "success") {
        setRescheduleDate(String(formData.get("requestedDate") ?? ""));
        setRescheduleFrom(String(formData.get("requestedFrom") ?? ""));
        setRescheduleTo(String(formData.get("requestedTo") ?? ""));
        setRescheduleHeld(null);
        rescheduleFormRef.current?.reset();
        setShowReschedule(false);
      }
      return result;
    },
    INITIAL_STATE,
  );

  const expired = booking.displayStatus === "expired";
  const cancelled =
    booking.displayStatus === "cancelled" || cancelState.status === "success";
  const closed = cancelled || expired;
  const isConfirmed = booking.displayStatus === "confirmed";
  const inProgress = booking.workOrder.status === "IN_PROGRESS";
  const canCancel = booking.canCancel && !closed;
  const canReschedule = booking.canReschedule && !closed;
  const hasTimeWindow = Boolean(rescheduleFrom && rescheduleTo);
  const rescheduleLeadInvalid =
    !isConfirmed &&
    rescheduleDate !== "" &&
    rescheduleDate < minDate;
  const rescheduleWindowInvalid =
    !isConfirmed && hasTimeWindow && rescheduleTo <= rescheduleFrom;
  const canSubmitReschedule = isConfirmed
    ? !reschedulePending && rescheduleHeld !== null
    : !reschedulePending &&
      rescheduleDate !== "" &&
      !rescheduleLeadInvalid &&
      !rescheduleWindowInvalid;
  const changeError =
    cancelState.status === "error"
      ? cancelState
      : rescheduleState.status === "error"
        ? rescheduleState
        : null;
  const shownStatus = expired
    ? "expired"
    : cancelled
      ? "cancelled"
      : booking.displayStatus;

  return (
    <article className={`${brandInset} space-y-3 p-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="type-ui break-words text-ink">
            {booking.workOrder.title}
          </p>
          <p className="type-meta text-muted">
            {t("portal.bookingRequests.reference", {
              reference: booking.reference,
            })}
          </p>
        </div>
        <StatusBadge
          status={BOOKING_BADGE_STATUS[shownStatus] ?? shownStatus}
          label={t(`portal.bookingRequests.status.${shownStatus}`)}
        />
      </div>

      <dl className="type-meta grid gap-1 text-muted sm:grid-cols-2">
        {isConfirmed ? (
          <div>
            <dt className="inline font-bold text-ink">
              {t("portal.bookingRequests.confirmedLabel")}{" "}
            </dt>
            <dd className="inline">
              {formatDateLocalized(booking.requestedDate, locale)}
              {booking.requestedFrom && booking.requestedTo
                ? ` ${t("portal.bookingRequests.window", {
                    from: booking.requestedFrom,
                    to: booking.requestedTo,
                  })}`
                : ""}
            </dd>
          </div>
        ) : (
          <div>
            <dt className="inline font-bold text-ink">
              {t("portal.bookingRequests.requestedLabel")}{" "}
            </dt>
            <dd className="inline">
              {formatDateLocalized(booking.requestedDate, locale)}
              {booking.requestedFrom && booking.requestedTo
                ? ` ${t("portal.bookingRequests.window", {
                    from: booking.requestedFrom,
                    to: booking.requestedTo,
                  })}`
                : ""}
            </dd>
          </div>
        )}
        {booking.serviceType && (
          <div>
            <dt className="inline font-bold text-ink">
              {t("portal.bookingWizard.serviceLabel")}{" "}
            </dt>
            <dd className="inline">
              {t(
                `portal.bookingWizard.services.${booking.serviceType}`,
                { fallback: booking.serviceType },
              )}
            </dd>
          </div>
        )}
        {booking.siteName && (
          <div>
            <dt className="inline font-bold text-ink">
              {t("portal.bookingWizard.siteLabel")}{" "}
            </dt>
            <dd className="inline">{booking.siteName}</dd>
          </div>
        )}
        {booking.equipmentLabel && (
          <div>
            <dt className="inline font-bold text-ink">
              {t("portal.bookingRequests.equipmentLabel")}{" "}
            </dt>
            <dd className="inline">{booking.equipmentLabel}</dd>
          </div>
        )}
        {booking.preferredTechnicianName && (
          <div>
            <dt className="inline font-bold text-ink">
              {t("portal.bookingRequests.technicianLabel")}{" "}
            </dt>
            <dd className="inline">{booking.preferredTechnicianName}</dd>
          </div>
        )}
        <div>
          <dt className="inline font-bold text-ink">
            {t("portal.bookingRequests.contactLabel")}{" "}
          </dt>
          <dd className="inline">
            {booking.contactName} · {booking.contactPhone}
          </dd>
        </div>
        <div>
          <dt className="inline font-bold text-ink">
            {t("portal.bookingRequests.createdLabel")}{" "}
          </dt>
          <dd className="inline">
            {formatDateTimeLocalized(booking.createdAt, locale)}
          </dd>
        </div>
      </dl>

      <div className="border-t border-line pt-2">
        <p className={portalEyebrow}>
          {t("portal.bookingRequests.historyTitle")}
        </p>
        <EventList booking={booking} />
      </div>

      {changeError && (
        <ErrorBanner
          message={t(ERROR_KEYS[changeError.reason] ?? "portal.booking.errors.generic")}
        />
      )}
      {cancelState.status === "success" && (
        <p role="status" className={successNotice}>
          {t(
            cancelState.visitInProgress
              ? "portal.bookingRequests.cancelInProgressSuccess"
              : "portal.bookingRequests.cancelSuccess",
          )}
        </p>
      )}
      {rescheduleState.status === "success" && (
        <p role="status" className={successNotice}>
          {t("portal.bookingRequests.rescheduleSuccess")}
        </p>
      )}

      {!closed &&
        booking.displayStatus !== "completed" &&
        (canCancel || canReschedule) && (
          <div className="space-y-3 border-t border-line pt-3">
            {isConfirmed && inProgress && (
              <p className={warningNotice}>
                {t("portal.bookingRequests.inProgressNotice")}
              </p>
            )}
            {canReschedule && (
              <p className="type-meta text-muted">
                {t("portal.bookingRequests.deadline", {
                  date: formatDateTimeLocalized(booking.changeDeadline, locale),
                })}
              </p>
            )}
            {!isConfirmed && !canReschedule && (
              <p className="type-meta text-muted">
                {t("portal.bookingRequests.pendingCancelNote")}
              </p>
            )}

            {!confirmCancel ? (
              <div className="flex flex-wrap gap-2">
                {canReschedule && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      if (showReschedule && rescheduleHeld) {
                        void releaseHoldAction(rescheduleHeld.token);
                        setRescheduleHeld(null);
                      }
                      setShowReschedule((current) => !current);
                    }}
                    aria-expanded={showReschedule}
                  >
                    {t("portal.bookingRequests.rescheduleButton")}
                  </Button>
                )}
                {canCancel && (
                  <Button
                    type="button"
                    variant="danger-outline"
                    onClick={() => setConfirmCancel(true)}
                  >
                    {t(
                      isConfirmed
                        ? "portal.bookingRequests.cancelConfirmedButton"
                        : "portal.bookingRequests.cancelButton",
                    )}
                  </Button>
                )}
              </div>
            ) : (
              <form
                action={cancelAction}
                className="space-y-2 rounded-xl border border-alarm/30 bg-[var(--risk-surface,#fdf4f2)] p-3"
              >
                <input type="hidden" name="bookingId" value={booking.id} />
                <p className="type-ui leading-5 text-[var(--risk-text,#b42318)]">
                  {t(
                    isConfirmed
                      ? inProgress
                        ? "portal.bookingRequests.cancelInProgressConfirm"
                        : "portal.bookingRequests.cancelConfirmedConfirm"
                      : "portal.bookingRequests.cancelConfirm",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="submit"
                    variant="danger"
                    pending={cancelPending}
                  >
                    {cancelPending
                      ? t("portal.bookingRequests.cancelPending")
                      : t("portal.bookingRequests.cancelConfirmButton")}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setConfirmCancel(false)}
                  >
                    {t("portal.bookingRequests.keepButton")}
                  </Button>
                </div>
              </form>
            )}

            {showReschedule && canReschedule && (
              <form
                ref={rescheduleFormRef}
                action={rescheduleAction}
                className="space-y-3 rounded-xl border border-line bg-surface p-3"
              >
                <input type="hidden" name="bookingId" value={booking.id} />
                <p className="type-ui text-ink">
                  {t("portal.bookingRequests.rescheduleTitle")}
                </p>
                {isConfirmed ? (
                  <div className="space-y-3">
                    <AvailabilityBoard
                      sites={sites}
                      minDate={minDate}
                      horizonEnd={horizonEnd}
                      siteId=""
                      onSelect={setRescheduleHeld}
                      onClear={() => setRescheduleHeld(null)}
                    />
                    {rescheduleHeld && (
                      <p role="status" className={successNotice}>
                        {t("portal.bookingWizard.selectedSlot", {
                          technician:
                            rescheduleHeld.technicianName ||
                            t("portal.availability.unknownName"),
                          date: formatDateLocalized(rescheduleHeld.date, locale),
                          from: rescheduleHeld.from,
                          to: rescheduleHeld.to,
                        })}
                      </p>
                    )}
                    <input
                      type="hidden"
                      name="requestedDate"
                      value={rescheduleHeld?.date ?? ""}
                    />
                    <input
                      type="hidden"
                      name="requestedFrom"
                      value={rescheduleHeld?.from ?? ""}
                    />
                    <input
                      type="hidden"
                      name="requestedTo"
                      value={rescheduleHeld?.to ?? ""}
                    />
                    <input
                      type="hidden"
                      name="technicianId"
                      value={rescheduleHeld?.technicianId ?? ""}
                    />
                    <input
                      type="hidden"
                      name="holdToken"
                      value={rescheduleHeld?.token ?? ""}
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Field
                      id={`reschedule-date-${booking.id}`}
                      label={t("portal.booking.dateLabel")}
                      required
                    >
                      <Input
                        id={`reschedule-date-${booking.id}`}
                        type="date"
                        name="requestedDate"
                        required
                        min={minDate}
                        max={horizonEnd}
                        value={rescheduleDate}
                        onChange={(event) => setRescheduleDate(event.target.value)}
                      />
                    </Field>
                    <p className="type-meta text-muted">
                      {t("portal.bookingWizard.timeInDescription")}
                    </p>
                  </div>
                )}
                {rescheduleLeadInvalid && (
                  <p role="alert" className={errorNotice}>
                    {t("portal.bookingRequests.leadTimeError", {
                      hours: minLeadHours,
                    })}
                  </p>
                )}
                {rescheduleWindowInvalid && (
                  <p role="alert" className={errorNotice}>
                    {t("portal.booking.windowError")}
                  </p>
                )}
                <Button
                  type="submit"
                  disabled={!canSubmitReschedule}
                  pending={reschedulePending}
                >
                  {reschedulePending
                    ? t("portal.bookingRequests.reschedulePending")
                    : t("portal.bookingRequests.rescheduleSubmit")}
                </Button>
              </form>
            )}
          </div>
        )}
    </article>
  );
}

/** Kundens bestillinger med status, frist og endringshistorikk. */
export default function BookingRequests({
  bookings,
  minDate,
  minLeadHours,
  horizonEnd,
  sites,
  summary,
}: {
  bookings: PortalBooking[];
  minDate: string;
  minLeadHours: number;
  horizonEnd: string;
  sites: SlotPickerSite[];
  summary?: string;
}) {
  const t = useTranslations("common");

  return (
    <section className="mt-6 space-y-3 border-t border-line pt-5">
      <div>
        <h3 className="type-title-3 text-ink">
          {t("portal.bookingRequests.title")}
        </h3>
        <p className="type-meta text-muted">
          {t("portal.bookingRequests.desc")}
        </p>
        {summary && (
          <p className="type-meta mt-1 font-bold text-muted">{summary}</p>
        )}
      </div>
      {bookings.length === 0 ? (
        <EmptyState
          variant="plain"
          title={t("portal.bookingRequests.empty")}
        />
      ) : (
        <div className="space-y-3">
          {bookings.map((booking) => (
            <BookingRequestCard
              key={booking.id}
              booking={booking}
              minDate={minDate}
              minLeadHours={minLeadHours}
              horizonEnd={horizonEnd}
              sites={sites}
            />
          ))}
        </div>
      )}
    </section>
  );
}
