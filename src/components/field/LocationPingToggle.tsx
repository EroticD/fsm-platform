"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type PingState = "idle" | "sharing" | "denied" | "unavailable" | "error";

export type LocationPingLabels = {
  start: string;
  stop: string;
  sharing: string;
  denied: string;
  unavailable: string;
  error: string;
};

/** Minste avstand mellom to ping fra samme enhet. */
const PING_INTERVAL_MS = 20_000;

/** Nøkkel for montørens eget valg om å slå av automatisk deling på enheten. */
const OPT_OUT_KEY = "fsm-location-sharing";

/**
 * Hvem som eier den automatiske delingen i denne nettleserkonteksten.
 * Forsiden og detaljsiden kan begge montere komponenten med autoStart; da skal
 * bare den første starte posisjonsklokken, ikke begge.
 */
let autoWatchOwner: symbol | null = null;

/**
 * Eksplisitt posisjonsdeling for en montør som er EN_ROUTE.
 *
 * Komponenten køer aldri posisjoner. Hvert ping er et ferskt `fetch` med
 * `cache: "no-store"`; er nettverket borte, hoppes punktet over. Da kan ikke
 * en gammel posisjon spilles av senere og gi kunden en falsk ETA.
 */
export default function LocationPingToggle({
  visitId,
  labels,
  autoStart = false,
}: {
  visitId: string;
  labels: LocationPingLabels;
  /**
   * Start delingen automatisk mens visitten er på vei eller på stedet.
   * Montøren kan når som helst stoppe den; valget huskes til neste økt.
   */
  autoStart?: boolean;
}) {
  const [state, setState] = useState<PingState>("idle");
  const watchRef = useRef<number | null>(null);
  const lastSentRef = useRef(0);
  const instanceRef = useRef<symbol>(Symbol("location-ping"));

  const stop = useCallback(() => {
    if (watchRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchRef.current);
    }
    watchRef.current = null;
    lastSentRef.current = 0;
    if (autoWatchOwner === instanceRef.current) autoWatchOwner = null;
    setState("idle");
  }, []);

  const stopByUser = useCallback(() => {
    try {
      window.localStorage.setItem(OPT_OUT_KEY, "off");
    } catch {
      // Uten lagring huskes valget bare i denne økta.
    }
    stop();
  }, [stop]);

  const clearWatch = useCallback(() => {
    if (watchRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchRef.current);
    }
    watchRef.current = null;
  }, []);

  useEffect(() => stop, [stop]);

  function start() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setState("unavailable");
      return;
    }
    try {
      window.localStorage.removeItem(OPT_OUT_KEY);
    } catch {
      // Ignorer utilgjengelig lagring.
    }

    setState("sharing");
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        if (now - lastSentRef.current < PING_INTERVAL_MS) return;

        // Uten nett hoppes punktet over; det legges ikke i noen offline-kø.
        if (!navigator.onLine) return;
        lastSentRef.current = now;

        void fetch("/api/tracking/ping", {
          method: "POST",
          cache: "no-store",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            visitId,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          }),
        })
          .then((response) => {
            if (!response.ok) {
              setState(
                response.status === 401 || response.status === 403
                  ? "denied"
                  : "error",
              );
              clearWatch();
            }
          })
          .catch(() => {
            // Posisjonen er fersk og verdiløs senere; vis feil, ikke replay.
            setState("error");
          });
      },
      (error) => {
        setState(error.code === error.PERMISSION_DENIED ? "denied" : "error");
        clearWatch();
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 },
    );
  }

  // Automatisk start mens oppdraget er aktivt. Montørens «stopp» respekteres:
  // da står OPT_OUT_KEY som «off» og delingen starter ikke igjen av seg selv.
  useEffect(() => {
    if (!autoStart) return;
    if (watchRef.current !== null) return;
    let optedOut = false;
    try {
      optedOut = window.localStorage.getItem(OPT_OUT_KEY) === "off";
    } catch {
      optedOut = false;
    }
    if (optedOut) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    // Utsatt til etter første render: start() setter state, og synkron
    // setState i en effect gir cascading renders (react-hooks-regelen).
    const owner = instanceRef.current;
    const timer = window.setTimeout(() => {
      // En annen montert side (f.eks. detaljsiden) kan ha startet først.
      if (autoWatchOwner !== null && autoWatchOwner !== owner) return;
      autoWatchOwner = owner;
      start();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      if (autoWatchOwner === owner) autoWatchOwner = null;
    };
    // start er en ren funksjon av visitId; vi vil bare vurdere ved mount/endring
    // av autoStart, ikke ved hver render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, visitId]);

  const message =
    state === "denied"
      ? labels.denied
      : state === "unavailable"
        ? labels.unavailable
        : state === "error"
          ? labels.error
          : state === "sharing"
            ? labels.sharing
            : null;

  return (
    <div className="rounded-xl border border-field-line bg-field/65 px-3 py-2">
      <button
        type="button"
        aria-pressed={state === "sharing"}
        onClick={state === "sharing" ? stopByUser : start}
        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-field-line bg-surface/5 px-3 text-sm font-bold text-paper transition hover:border-signal/60 hover:bg-surface/10"
      >
        {state === "sharing" ? labels.stop : labels.start}
      </button>
      {message && (
        <p aria-live="polite" className="mt-1 text-xs font-medium text-paper/75">
          {message}
        </p>
      )}
    </div>
  );
}
