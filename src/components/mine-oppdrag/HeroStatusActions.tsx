"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon, { type IconName } from "@/components/icons";
import { VISIT_STATUS_TRANSITIONS, canTransitionVisit } from "@/lib/visit-status";
import type { VisitStatus } from "@prisma/client";
import { updateVisitStatusAction } from "@/app/kalender/dispatch/actions";

/** De tre statusene montøren registrerer fra «Neste jobb»-kortet. */
export const HERO_STATUS_STEPS = ["EN_ROUTE", "ON_SITE", "DONE"] as const;

export type HeroStatusStep = (typeof HERO_STATUS_STEPS)[number];
export type HeroStepState = "done" | "next" | "locked";

export type HeroStatusLabels = {
  title: string;
  enRoute: string;
  onSite: string;
  done: string;
  pending: string;
  error: string;
  current: string;
  locked: string;
};

const STEP_LABEL: Record<HeroStatusStep, keyof HeroStatusLabels> = {
  EN_ROUTE: "enRoute",
  ON_SITE: "onSite",
  DONE: "done",
};

const STEP_ICON: Record<HeroStatusStep, IconName> = {
  EN_ROUTE: "route",
  ON_SITE: "pin",
  DONE: "check",
};

const STEP_INDEX: Record<HeroStatusStep, number> = {
  EN_ROUTE: 2,
  ON_SITE: 3,
  DONE: 4,
};

/**
 * Visningsnavnet på oppdragets egen status når heltekortet viser det.
 *
 * `workOrderStatusLabel` er den ferdig beregnede etiketten fra
 * `workOrderStatusDisplayLabel` (egen status eller oversatt innebygd).
 * `customStatus` er reserveveien for kallere som bare har den egendefinerte
 * raden. Tomme verdier gir ingen linje, slik at eksisterende kort er uendret.
 */
export function heroWorkOrderStatusLabel(
  workOrderStatusLabel?: string | null,
  customStatus?: { label?: string | null } | null,
): string | null {
  const computed = workOrderStatusLabel?.trim();
  if (computed) return computed;
  const custom = customStatus?.label?.trim();
  return custom || null;
}

/**
 * Statusene som allerede er nådd. Speiler visittens tilstandsmaskin, men bare
 * for å vise hvilke steg som er gjort – lovligheten avgjøres av
 * `canTransitionVisit`.
 */
const REACHED_INDEX: Record<string, number> = {
  EN_ROUTE: 2,
  ON_SITE: 3,
  DONE: 4,
};

export function heroStepState(
  status: string,
  step: HeroStatusStep,
): HeroStepState {
  if (status === "CANCELLED") return "locked";
  const reached = REACHED_INDEX[status];
  if (reached !== undefined && reached >= STEP_INDEX[step]) return "done";
  if (
    !Object.prototype.hasOwnProperty.call(VISIT_STATUS_TRANSITIONS, status)
  ) {
    // Ukjent/ny status: bare første steg kan prøves. Serveren avviser resten.
    return step === "EN_ROUTE" ? "next" : "locked";
  }
  return canTransitionVisit(status as VisitStatus, step) ? "next" : "locked";
}

const BUTTON_BASE =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-black transition";

const BUTTON_TONE: Record<HeroStepState, string> = {
  done: "border border-signal/40 bg-signal/10 text-signal",
  next: "signal-button",
  locked: "border border-[var(--field-line)] bg-surface/5 text-paper/45",
};

/**
 * Ren fremstilling av statusknappene. Skilt ut slik at tester kan rendres
 * statisk med pending- og feiltilstand uten en nettleser.
 */
export function HeroStatusActionsView({
  labels,
  status,
  canUpdate,
  pendingStep,
  error,
  onSelect,
  workOrderStatusLabel,
  customStatus,
}: {
  labels: HeroStatusLabels;
  status: string;
  canUpdate: boolean;
  pendingStep: HeroStatusStep | null;
  error: string | null;
  onSelect: (step: HeroStatusStep) => void;
  /** Ferdig beregnet visningsnavn for oppdragets status. */
  workOrderStatusLabel?: string | null;
  /** Egendefinert status når oppdraget har ett eget navn. */
  customStatus?: { label?: string | null } | null;
}) {
  if (!canUpdate) return null;

  const displayStatusLabel = heroWorkOrderStatusLabel(
    workOrderStatusLabel,
    customStatus,
  );

  return (
    <div
      role="group"
      aria-label={labels.title}
      aria-busy={pendingStep !== null}
      className="mt-3 space-y-2"
    >
      {displayStatusLabel && (
        <p
          data-work-order-status-label
          className="text-2xs font-black uppercase tracking-[0.14em] text-paper/70"
        >
          {displayStatusLabel}
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        {HERO_STATUS_STEPS.map((step) => {
          const state = heroStepState(status, step);
          const isPending = pendingStep === step;
          const disabled = state !== "next" || pendingStep !== null;

          return (
            <button
              key={step}
              type="button"
              data-status={step}
              data-state={state}
              disabled={disabled}
              aria-disabled={disabled}
              aria-pressed={state === "done"}
              title={
                state === "done"
                  ? labels.current
                  : state === "locked"
                    ? labels.locked
                    : undefined
              }
              onClick={() => onSelect(step)}
              className={`${BUTTON_BASE} ${BUTTON_TONE[state]} disabled:cursor-not-allowed`}
            >
              <Icon
                name={state === "done" ? "check" : STEP_ICON[step]}
                className="h-4 w-4 shrink-0"
                strokeWidth={2}
              />
              <span>
                {isPending ? labels.pending : labels[STEP_LABEL[step]]}
              </span>
            </button>
          );
        })}
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl border border-risk/40 bg-risk/10 px-3 py-2 text-xs font-bold text-risk"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Statusknapper for heltekortet. Bruker de samme serverhandlingene som
 * oppdragssiden: `visits.setVisitStatus` via den resultatreturnerende
 * dispatch-actionen (den feltinterne handlingen redirecter til detaljsiden).
 *
 * Etter vellykket registrering hentes heltekortet på nytt med `router.refresh`.
 * Ved feil vises en kort, lokalisert melding i kortet – aldri rå exception.
 */
export default function HeroStatusActions({
  workOrderId,
  visitId,
  status,
  canUpdate,
  labels,
  workOrderStatusLabel,
  customStatus,
}: {
  workOrderId: string;
  visitId: string;
  status: string;
  canUpdate: boolean;
  labels: HeroStatusLabels;
  workOrderStatusLabel?: string | null;
  customStatus?: { label?: string | null } | null;
}) {
  const router = useRouter();
  const [pendingStep, setPendingStep] = useState<HeroStatusStep | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Låser synkront, før React rekker å rendre «pending», så et dobbeltklikk
  // aldri sender to registreringer for samme steg.
  const busy = useRef(false);

  function select(step: HeroStatusStep) {
    if (!canUpdate || busy.current) return;
    if (heroStepState(status, step) !== "next") return;

    busy.current = true;
    setError(null);
    setPendingStep(step);

    void (async () => {
      try {
        const formData = new FormData();
        formData.set("workOrderId", workOrderId);
        formData.set("visitId", visitId);
        formData.set("status", step);
        const result = await updateVisitStatusAction(formData);
        if (!result.ok) {
          setError(labels.error);
          return;
        }
        router.refresh();
      } catch {
        setError(labels.error);
      } finally {
        busy.current = false;
        setPendingStep(null);
      }
    })();
  }

  return (
    <HeroStatusActionsView
      labels={labels}
      status={status}
      canUpdate={canUpdate}
      pendingStep={pendingStep}
      error={error}
      onSelect={select}
      workOrderStatusLabel={workOrderStatusLabel}
      customStatus={customStatus}
    />
  );
}
