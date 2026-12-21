"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { addDaysUtc, formatDateLocalized, parseDateOnly, toDateOnly } from "@/lib/dates";
import type {
  PortalAvailabilityDay,
  PortalAvailabilitySlot,
} from "@/server/availability";
import Button from "@/components/ui/Button";
import { brandInset } from "@/components/ui/brandStyles";
import { errorNotice, portalEyebrow, successNotice } from "@/components/portal/portalStyles";
import {
  holdSlotAction,
  loadAvailabilityAction,
  releaseHoldAction,
} from "@/app/kundeportal/booking-actions";

export type SlotPickerSite = {
  id: string;
  name: string;
  address: string | null;
};

export type HeldSlot = {
  token: string;
  expiresAt: string;
  date: string;
  from: string;
  to: string;
  technicianId: string;
  technicianName: string;
  siteId: string | null;
};

const WEEK = 7;

function secondsUntil(expiresAt: string): number {
  return Math.max(
    0,
    Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000),
  );
}

function stripDates(anchor: string): string[] {
  const parsed = parseDateOnly(anchor);
  if (!parsed) return [];
  return Array.from({ length: WEEK }, (_, index) =>
    toDateOnly(addDaysUtc(parsed, index)),
  );
}

/**
 * Ekte slotvelger: dato → ledige halvtimer per montør → kort reservasjon.
 *
 * Komponenten erstatter den gamle dagbretten. Den henter bare én dato om
 * gangen, slik at kundeportalen ikke laster hele 60-dagers horisonten.
 */
export default function AvailabilityBoard({
  sites,
  minDate,
  horizonEnd,
  siteId,
  onSelect,
  onClear,
}: {
  sites: SlotPickerSite[];
  minDate: string;
  horizonEnd: string;
  siteId: string;
  onSelect: (slot: HeldSlot | null) => void;
  onClear?: () => void;
}) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [anchor, setAnchor] = useState(minDate);
  const [selectedDate, setSelectedDate] = useState(minDate);
  const [day, setDay] = useState<PortalAvailabilityDay | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [held, setHeld] = useState<HeldSlot | null>(null);
  const [holdingKey, setHoldingKey] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const dates = useMemo(() => stripDates(anchor), [anchor]);
  const canGoBack = anchor > minDate;
  const canGoForward = anchor < horizonEnd;

  const load = useCallback(
    async (date: string) => {
      const result = await loadAvailabilityAction(date);
      if (result.ok) {
        setDay(result.data);
        setError(null);
      } else {
        setDay(null);
        setError(
          result.reason === "forbidden"
            ? t("portal.bookingWizard.errors.forbidden")
            : t("portal.bookingWizard.errors.loadFailed"),
        );
      }
      setLoading(false);
    },
    [t],
  );

  useEffect(() => {
    // Utsatt til etter render, slik at effekten ikke kaller setState synkront.
    const timer = window.setTimeout(() => {
      void load(selectedDate);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load, selectedDate]);

  useEffect(() => {
    if (!held) return;
    const tick = () => {
      const remaining = secondsUntil(held.expiresAt);
      setRemainingSeconds(remaining);
      if (remaining === 0) {
        setHeld(null);
        onSelect(null);
        onClear?.();
      }
    };
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [held, onSelect, onClear]);

  const chooseDate = (date: string) => {
    if (date < minDate || date > horizonEnd) return;
    if (held) {
      void releaseHoldAction(held.token);
      setHeld(null);
      setRemainingSeconds(0);
      onSelect(null);
      onClear?.();
    }
    setLoading(true);
    setError(null);
    setSelectedDate(date);
  };

  const chooseSlot = async (slot: PortalAvailabilitySlot) => {
    const key = `${slot.technicianId}:${slot.startsAt}`;
    if (holdingKey) return;
    setHoldingKey(key);
    setError(null);
    if (held) {
      await releaseHoldAction(held.token);
      setHeld(null);
      onSelect(null);
    }
    const result = await holdSlotAction({
      date: slot.date,
      from: slot.from,
      to: slot.to,
      technicianId: slot.technicianId,
      siteId: siteId || null,
    });
    setHoldingKey(null);
    if (!result.ok) {
      setError(
        result.reason === "conflict"
          ? t("portal.bookingWizard.errors.slotTaken")
          : t("portal.bookingWizard.errors.holdFailed"),
      );
      void load(selectedDate);
      return;
    }
    const heldSlot: HeldSlot = {
      token: result.data.token,
      expiresAt: result.data.expiresAt,
      date: result.data.date,
      from: result.data.from,
      to: result.data.to,
      technicianId: result.data.technicianId,
      technicianName: result.data.technicianName,
      siteId: result.data.siteId,
    };
    setHeld(heldSlot);
    setRemainingSeconds(secondsUntil(heldSlot.expiresAt));
    onSelect(heldSlot);
  };

  const clearHeld = async () => {
    if (held) await releaseHoldAction(held.token);
    setHeld(null);
    onSelect(null);
    onClear?.();
  };

  const slotsByTechnician = useMemo(() => {
    const map = new Map<
      string,
      { technicianId: string; technicianName: string; slots: PortalAvailabilitySlot[] }
    >();
    for (const slot of day?.slots ?? []) {
      const existing = map.get(slot.technicianId);
      if (existing) existing.slots.push(slot);
      else
        map.set(slot.technicianId, {
          technicianId: slot.technicianId,
          technicianName: slot.technicianName,
          slots: [slot],
        });
    }
    return [...map.values()];
  }, [day]);

  const selectedDateLabel = formatDateLocalized(selectedDate, locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="type-meta flex flex-wrap items-center gap-x-4 gap-y-1 text-muted"
          aria-live="polite"
        >
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full border border-success-text/25 bg-[var(--success-surface,#eef7d6)]"
              aria-hidden="true"
            />
            {t("portal.bookingWizard.legendFree")}
          </span>
          <span>{t("portal.bookingWizard.legendSlot", { minutes: day?.slotMinutes ?? 30 })}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-w-11 px-0"
            onClick={() => {
              const parsed = parseDateOnly(anchor);
              const previous = parsed
                ? toDateOnly(addDaysUtc(parsed, -WEEK))
                : minDate;
              const next = previous < minDate ? minDate : previous;
              setAnchor(next);
              chooseDate(next);
            }}
            disabled={!canGoBack}
            aria-label={t("portal.bookingWizard.previousWeek")}
          >
            ←
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-w-11 px-0"
            onClick={() => {
              const parsed = parseDateOnly(anchor);
              const next = parsed
                ? toDateOnly(addDaysUtc(parsed, WEEK))
                : horizonEnd;
              const clamped = next > horizonEnd ? horizonEnd : next;
              setAnchor(clamped);
              chooseDate(clamped);
            }}
            disabled={!canGoForward}
            aria-label={t("portal.bookingWizard.nextWeek")}
          >
            →
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {dates.map((date) => {
          const active = date === selectedDate;
          const isToday = date === minDate;
          return (
            <button
              key={date}
              type="button"
              onClick={() => chooseDate(date)}
              aria-pressed={active}
              aria-label={formatDateLocalized(date, locale, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
              className={`flex min-h-14 flex-col items-center justify-center rounded-xl border px-1 py-2 text-center transition ${
                active
                  ? "border-ink bg-[var(--signal,#d8ff3e)] text-ink"
                  : "border-line bg-paper text-ink hover:border-ink"
              }`}
            >
              <span className="type-eyebrow leading-tight">
                {formatDateLocalized(date, locale, { weekday: "short" })}
              </span>
              <span className="type-title-3 leading-tight tabular-nums">
                {formatDateLocalized(date, locale, { day: "numeric" })}
              </span>
              {isToday && (
                <span className="type-micro leading-tight">
                  {t("portal.bookingWizard.earliest")}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className={`${brandInset} p-3`}>
        <h3 className="type-title-3 text-ink">
          {t("portal.bookingWizard.dayTitle", { date: selectedDateLabel })}
        </h3>
        {held && (
          <div
            role="status"
            className={`mt-2 flex flex-wrap items-center justify-between gap-2 ${successNotice}`}
          >
            <span>
              {t("portal.bookingWizard.held", {
                technician:
                  held.technicianName || t("portal.availability.unknownName"),
                from: held.from,
                to: held.to,
                minutes: Math.max(0, Math.ceil(remainingSeconds / 60)),
              })}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => void clearHeld()}
            >
              {t("portal.bookingWizard.release")}
            </Button>
          </div>
        )}
        {loading ? (
          <p className="type-meta mt-2 text-muted">
            {t("portal.bookingWizard.loading")}
          </p>
        ) : error ? (
          <p role="alert" className={`mt-2 ${errorNotice}`}>
            {error}
          </p>
        ) : slotsByTechnician.length === 0 ? (
          <div className="type-meta mt-2 space-y-1 text-muted">
            <p className="font-bold text-ink">{t("portal.bookingWizard.noSlots")}</p>
            <p>{t("portal.bookingWizard.tryAnotherDay")}</p>
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {slotsByTechnician.map((technician) => (
              <div key={technician.technicianId}>
                <p className={portalEyebrow}>
                  {technician.technicianName ||
                    t("portal.availability.unknownName")}
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {technician.slots.map((slot) => {
                    const key = `${slot.technicianId}:${slot.startsAt}`;
                    const active =
                      held?.technicianId === slot.technicianId &&
                      held?.from === slot.from;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => void chooseSlot(slot)}
                        disabled={Boolean(holdingKey)}
                        aria-pressed={active}
                        className={`type-ui inline-flex min-h-11 items-center justify-center rounded-full border px-3 tabular-nums transition ${
                          active
                            ? "border-ink bg-ink text-paper"
                            : "border-success-text/25 bg-[var(--success-surface,#eef7d6)] text-ink hover:border-ink hover:bg-surface"
                        } disabled:cursor-wait`}
                      >
                        {slot.from}–{slot.to}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        {day?.unconfiguredPolicy && (
          <p className="type-meta mt-3 text-muted">
            {t("portal.bookingWizard.unconfiguredPolicy", {
              count: day.unconfiguredTechnicianCount,
            })}
          </p>
        )}
        {day && !day.businessHoursConfigured && (
          <p className="type-meta mt-1 text-muted">
            {t("portal.bookingWizard.defaultBusinessHours")}
          </p>
        )}
      </div>

      {sites.length > 0 && (
        <p className="type-meta text-muted">
          {t("portal.bookingWizard.siteHint")}
        </p>
      )}
    </div>
  );
}
