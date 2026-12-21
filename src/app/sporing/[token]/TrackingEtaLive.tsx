"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { formatDateTimeLocalized } from "@/lib/dates";
import type { TrackingEtaSource } from "@/server/tracking";
import { errorNotice, portalEyebrow } from "@/components/portal/portalStyles";

const POLL_INTERVAL_MS = 30_000;
/** Samme grense som `LOCATION_PING_FRESH_MS` på serveren. */
const LOCATION_FRESH_MS = 10 * 60_000;

export type TrackingEtaSnapshot = {
  status: string;
  etaSource: TrackingEtaSource;
  etaMinutes: number | null;
  estimatedArrivalAt: string | null;
  plannedStartsAt: string;
  lastUpdatedAt: string | null;
  pingAgeMinutes: number | null;
  stale: boolean;
  hasLivePosition: boolean;
};

/**
 * Oppdaterer ETA-en uten å laste hele siden på nytt. Komponenten får bare
 * tider og tilstand – aldri navn, adresse eller koordinater.
 *
 * Et gammelt ping vises som «sist kjente posisjon», ikke som live. Da faller
 * vi tilbake til den planlagte tiden fra kalenderen.
 */
export default function TrackingEtaLive({
  token,
  locale,
  initial,
}: {
  token: string;
  locale: string;
  initial: TrackingEtaSnapshot;
}) {
  const t = useTranslations("common");
  const [snapshot, setSnapshot] = useState<TrackingEtaSnapshot>(initial);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const refresh = async () => {
      setNowMs(Date.now());
      try {
        const response = await fetch(
          `/api/tracking/${encodeURIComponent(token)}/eta`,
          { cache: "no-store", headers: { accept: "application/json" } },
        );
        if (!response.ok) return;
        const data = (await response.json()) as Partial<TrackingEtaSnapshot>;
        if (!cancelled && data && typeof data.etaSource === "string") {
          setSnapshot((current) => ({ ...current, ...data }));
        }
      } catch {
        // Nettverksfeil skal ikke skjule den forrige, gyldige tilstanden.
      }
    };

    timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [token]);

  // Selv om polling skulle feile, skal en gammel posisjon aldri fremstå som
  // live. Vi regner alderen på nytt i nettleseren også.
  const lastUpdatedMs = snapshot.lastUpdatedAt
    ? Date.parse(snapshot.lastUpdatedAt)
    : Number.NaN;
  const clockStale =
    Number.isFinite(lastUpdatedMs) && nowMs - lastUpdatedMs > LOCATION_FRESH_MS;
  const stale = snapshot.stale || clockStale;
  const pingAgeMinutes = Math.max(
    snapshot.pingAgeMinutes ?? 0,
    Number.isFinite(lastUpdatedMs)
      ? Math.floor((nowMs - lastUpdatedMs) / 60_000)
      : 0,
  );
  const liveEta = !stale ? snapshot.etaMinutes : null;

  const arrival = snapshot.estimatedArrivalAt
    ? formatDateTimeLocalized(snapshot.estimatedArrivalAt, locale)
    : null;
  const planned = formatDateTimeLocalized(snapshot.plannedStartsAt, locale);
  const lastUpdated = snapshot.lastUpdatedAt
    ? formatDateTimeLocalized(snapshot.lastUpdatedAt, locale)
    : null;

  if (snapshot.status === "ON_SITE") {
    return (
      <p className="type-ui mt-3 border-t border-line pt-3 text-ink">
        {t("tracking.public.onSite")}
      </p>
    );
  }

  return (
    <div className="mt-3 space-y-3 border-t border-line pt-3">
      {liveEta !== null ? (
        <div aria-live="polite">
          <p className={portalEyebrow}>{t("tracking.public.etaLabel")}</p>
          <p className="type-title-2 mt-1 tabular-nums text-ink">
            {t("tracking.public.etaMinutes", {
              count: liveEta,
            })}
          </p>
          {arrival && (
            <p className="type-meta mt-1 text-muted">
              {t("tracking.public.etaArrival", { time: arrival })}
            </p>
          )}
        </div>
      ) : (
        <div aria-live="polite">
          <p className={portalEyebrow}>{t("tracking.public.plannedLabel")}</p>
          <p className="type-title-3 mt-1 tabular-nums text-ink">
            {t("tracking.public.plannedTime", { time: planned })}
          </p>
        </div>
      )}

      {stale && (
        <p role="status" className={errorNotice}>
          {t("tracking.public.stalePosition", {
            minutes: pingAgeMinutes,
          })}
        </p>
      )}

      {snapshot.etaSource === "planned" &&
        snapshot.hasLivePosition &&
        !stale && (
          <p className="type-meta text-muted">
            {t("tracking.public.livePositionNoRoute")}
          </p>
        )}

      {snapshot.etaSource === "planned" && !snapshot.hasLivePosition && (
        <p className="type-meta text-muted">
          {t("tracking.public.etaUnavailable")}
        </p>
      )}

      <p className="type-meta text-muted">
        {lastUpdated
          ? stale
            ? t("tracking.public.lastKnownPosition", { time: lastUpdated })
            : t("tracking.public.lastUpdated", { time: lastUpdated })
          : t("tracking.public.noPosition")}
      </p>
      <p className="type-micro text-muted">
        {t("tracking.public.refreshHint")}
      </p>
    </div>
  );
}
