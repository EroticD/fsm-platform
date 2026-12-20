/**
 * FLD-02: Policy og beregning for automatisk lukking av siste kjøring.
 *
 * Modulen er ren (ingen Prisma- eller Next-importer) slik at scheduler, jobb,
 * felt-UI og tester kan bruke samme regler. Selve lukkingen gjøres av
 * `closeWorkOrderState`, som avslutter returkjøringen på `doneAt` og aldri
 * gjetter hvor lang ulønnet reise var.
 *
 * Regler:
 * - OFF gjør ingenting.
 * - FIXED_TIME lukker etter `autoCloseTime` (Europe/Oslo) samme dag som siste
 *   besøk ble fullført, når alle besøk er DONE og ingen aktiv eller senere
 *   planlagt visitt venter.
 * - AFTER_LAST_VISIT lukker `autoCloseDelayMinutes` etter siste fullførte
 *   besøk, men aldri over midnatt/over natten.
 * - Et oppdrag med åpne, aktive eller enkeltvis ufullførte besøk lukkes aldri.
 * - Hvis neste visitt for samme montør allerede er EN_ROUTE/ON_SITE, eller det
 *   finnes senere planlagte besøk samme dag, lukkes ikke forrige kjøring.
 */

import type { AutoCloseMode, WorkStatus } from "@prisma/client";
import { dateOnlyInOslo } from "@/lib/dates";
import { osloWallTimeToUtc } from "@/lib/business-hours";
import { isClosedStatus } from "@/lib/work-order-status";

export const AUTO_CLOSE_MODES: readonly AutoCloseMode[] = [
  "OFF",
  "FIXED_TIME",
  "AFTER_LAST_VISIT",
];

export const DEFAULT_AUTO_CLOSE_TIME = "23:00";
export const DEFAULT_AUTO_CLOSE_DELAY_MINUTES = 30;
export const MAX_AUTO_CLOSE_DELAY_MINUTES = 24 * 60;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type AutoClosePolicy = {
  mode: AutoCloseMode;
  /** Veggklokketid i Europe/Oslo, format HH:mm. */
  time: string;
  /** Minutter etter siste fullførte besøk for AFTER_LAST_VISIT. */
  delayMinutes: number;
};

export const DEFAULT_AUTO_CLOSE_POLICY: AutoClosePolicy = {
  mode: "FIXED_TIME",
  time: DEFAULT_AUTO_CLOSE_TIME,
  delayMinutes: DEFAULT_AUTO_CLOSE_DELAY_MINUTES,
};

/** Tolker en gyldig HH:mm (00:00–23:59). Returnerer null ved ugyldig verdi. */
export function parseAutoCloseTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const match = TIME_PATTERN.exec(trimmed);
  if (!match) return null;
  return `${match[1]}:${match[2]}`;
}

/** Minutter fra midnatt for en gyldig HH:mm, ellers null. */
export function autoCloseMinutesOfDay(value: unknown): number | null {
  const normalized = parseAutoCloseTime(value);
  if (!normalized) return null;
  const [hour, minute] = normalized.split(":").map(Number);
  return hour * 60 + minute;
}

/** Tolker antall minutter som heltall i 0–1440. */
export function parseAutoCloseDelayMinutes(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isInteger(value) &&
      value >= 0 &&
      value <= MAX_AUTO_CLOSE_DELAY_MINUTES
      ? value
      : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return parsed >= 0 && parsed <= MAX_AUTO_CLOSE_DELAY_MINUTES ? parsed : null;
}

export function parseAutoCloseMode(value: unknown): AutoCloseMode | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return (AUTO_CLOSE_MODES as readonly string[]).includes(normalized)
    ? (normalized as AutoCloseMode)
    : null;
}

/**
 * Normaliserer verdier fra databasen eller et skjema til en trygg policy.
 * Manglende/ugyldige verdier faller tilbake til standarden, slik at en gammel
 * rad aldri kan gi en farlig halvkonfigurasjon.
 */
export function departmentAutoClosePolicy(
  department:
    | {
        autoCloseMode?: AutoCloseMode | string | null;
        autoCloseTime?: string | null;
        autoCloseDelayMinutes?: number | null;
      }
    | null
    | undefined,
): AutoClosePolicy {
  const mode =
    department?.autoCloseMode === "OFF" ||
    department?.autoCloseMode === "FIXED_TIME" ||
    department?.autoCloseMode === "AFTER_LAST_VISIT"
      ? department.autoCloseMode
      : DEFAULT_AUTO_CLOSE_POLICY.mode;
  return {
    mode,
    time:
      parseAutoCloseTime(department?.autoCloseTime) ??
      DEFAULT_AUTO_CLOSE_POLICY.time,
    delayMinutes:
      parseAutoCloseDelayMinutes(department?.autoCloseDelayMinutes) ??
      DEFAULT_AUTO_CLOSE_POLICY.delayMinutes,
  };
}

/**
 * Løser inn sendte skjemafelt mot eksisterende verdier.
 *
 * Et felt som ikke er sendt med, eller som har en ugyldig verdi, beholder
 * eksisterende verdi uendret. Det følger plattformregelen om at gammel data
 * ikke skal bli umulig å lagre fordi et annet felt redigeres, og at en
 * ugyldig verdi ikke kan snike seg inn i databasen.
 */
export function resolveAutoClosePolicyInput(
  input: {
    mode?: unknown;
    time?: unknown;
    delayMinutes?: unknown;
  },
  fallback: AutoClosePolicy = DEFAULT_AUTO_CLOSE_POLICY,
): AutoClosePolicy {
  const mode = parseAutoCloseMode(input.mode) ?? fallback.mode;
  const time =
    input.time === undefined || input.time === null || input.time === ""
      ? fallback.time
      : (parseAutoCloseTime(input.time) ?? fallback.time);
  const delayMinutes =
    input.delayMinutes === undefined ||
    input.delayMinutes === null ||
    input.delayMinutes === ""
      ? fallback.delayMinutes
      : (parseAutoCloseDelayMinutes(input.delayMinutes) ??
        fallback.delayMinutes);
  return { mode, time, delayMinutes };
}

export type AutoCloseVisitStatus =
  | "PLANNED"
  | "ASSIGNED"
  | "EN_ROUTE"
  | "ON_SITE"
  | "DONE"
  | "CANCELLED";

export type AutoCloseVisitInfo = {
  id: string;
  workOrderId?: string;
  status: AutoCloseVisitStatus;
  startsAt: Date;
  endsAt?: Date;
  doneAt: Date | null;
  travelFromEndedAt?: Date | null;
  technicianIds?: readonly string[];
};

export type AutoCloseWorkOrderInfo = {
  id: string;
  title?: string;
  status: WorkStatus;
  visits: readonly AutoCloseVisitInfo[];
};

export type AutoCloseReason =
  | "eligible"
  | "policy-off"
  | "invalid-policy"
  | "work-order-closed"
  | "no-visits"
  | "active-visit"
  | "visit-not-done"
  | "overnight"
  | "next-en-route"
  | "later-visit"
  | "not-due"
  | "waiting-for-delay"
  | "after-close-time";

export type AutoCloseDecision = {
  eligible: boolean;
  reason: AutoCloseReason;
  /** Historisk tidspunkt for lukkingen (fast klokkeslett eller doneAt + forsinkelse). */
  closeAt: Date | null;
  lastDoneVisitId: string | null;
  lastDoneAt: Date | null;
};

function baseDecision(
  reason: AutoCloseReason,
  extra: Partial<AutoCloseDecision> = {},
): AutoCloseDecision {
  return {
    eligible: false,
    reason,
    closeAt: null,
    lastDoneVisitId: null,
    lastDoneAt: null,
    ...extra,
  };
}

/**
 * Avgjør om ett oppdrag kan auto-lukkes nå.
 *
 * `otherVisits` er andre ikke-kansellerte besøk i avdelingen, slik at vi ser
 * neste EN_ROUTE eller senere planlagte besøk for de samme montørene. Den
 * rene funksjonen muterer ingenting og brukes også av felt-UI-et for å
 * forklare hvorfor siste kjøring eventuelt ikke er lukket.
 */
export function decideWorkOrderAutoClose(input: {
  policy: AutoClosePolicy;
  now: Date;
  workOrder: AutoCloseWorkOrderInfo;
  /** Andre besøk for samme montører (alle oppdrag i avdelingen). */
  otherVisits?: readonly AutoCloseVisitInfo[];
}): AutoCloseDecision {
  const { policy, now, workOrder } = input;
  const otherVisits = input.otherVisits ?? [];

  if (policy.mode === "OFF") return baseDecision("policy-off");
  if (isClosedStatus(workOrder.status)) {
    return baseDecision("work-order-closed");
  }

  const visits = workOrder.visits.filter(
    (visit) => visit.status !== "CANCELLED",
  );
  if (visits.length === 0) return baseDecision("no-visits");

  const active = visits.find(
    (visit) => visit.status === "EN_ROUTE" || visit.status === "ON_SITE",
  );
  if (active) return baseDecision("active-visit");

  // Alle besøk må være fullført med et faktisk fullføringstidspunkt. Et
  // enkeltvis ufullført besøk blokkerer hele oppdraget.
  if (visits.some((visit) => visit.status !== "DONE" || !visit.doneAt)) {
    return baseDecision("visit-not-done");
  }

  let last: AutoCloseVisitInfo | null = null;
  for (const visit of visits) {
    if (!last || (visit.doneAt?.getTime() ?? 0) > (last.doneAt?.getTime() ?? 0)) {
      last = visit;
    }
  }
  if (!last?.doneAt) return baseDecision("visit-not-done");
  const lastDoneAt = last.doneAt;
  const lastDoneVisitId = last.id;

  const lastDate = dateOnlyInOslo(lastDoneAt);
  const today = dateOnlyInOslo(now);

  // Overnatting: et besøk som ble fullført før i dag skal ikke få nattens
  // timer som returkjøring, og vi lukker ikke gamle dager automatisk.
  if (lastDate !== today) {
    return baseDecision("overnight", { lastDoneVisitId, lastDoneAt });
  }

  // Hvis en av montørene på oppdraget har et aktivt besøk eller et senere
  // planlagt besøk samme dag, er dette ikke siste kjøring. Neste EN_ROUTE
  // lukker forrige kjøring på sitt eget tidspunkt.
  const technicianIds = new Set(
    visits.flatMap((visit) => Array.from(visit.technicianIds ?? [])),
  );
  if (technicianIds.size > 0) {
    const blocking = otherVisits.find((visit) => {
      if (visit.status === "CANCELLED") return false;
      if (!(visit.technicianIds ?? []).some((id) => technicianIds.has(id))) {
        return false;
      }
      if (visit.status === "EN_ROUTE" || visit.status === "ON_SITE") {
        return true;
      }
      if (
        (visit.status === "PLANNED" || visit.status === "ASSIGNED") &&
        dateOnlyInOslo(visit.startsAt) === today
      ) {
        return true;
      }
      return false;
    });
    if (blocking) {
      const reason: AutoCloseReason =
        blocking.status === "EN_ROUTE" || blocking.status === "ON_SITE"
          ? "next-en-route"
          : "later-visit";
      return baseDecision(reason, { lastDoneVisitId, lastDoneAt });
    }
  }

  if (policy.mode === "FIXED_TIME") {
    const minutes = autoCloseMinutesOfDay(policy.time);
    if (minutes === null) {
      return baseDecision("invalid-policy", { lastDoneVisitId, lastDoneAt });
    }
    const closeAt = osloWallTimeToUtc(today, minutes);
    if (now.getTime() < closeAt.getTime()) {
      return baseDecision("not-due", {
        closeAt,
        lastDoneVisitId,
        lastDoneAt,
      });
    }
    // Et besøk som ble fullført etter dagens faste klokkeslett kan ikke få en
    // tilbakedatert lukking; da kreves manuell avslutning/retting.
    if (lastDoneAt.getTime() > closeAt.getTime()) {
      return baseDecision("after-close-time", {
        closeAt,
        lastDoneVisitId,
        lastDoneAt,
      });
    }
    return {
      eligible: true,
      reason: "eligible",
      closeAt,
      lastDoneVisitId,
      lastDoneAt,
    };
  }

  // AFTER_LAST_VISIT
  const delayMinutes = parseAutoCloseDelayMinutes(policy.delayMinutes);
  if (delayMinutes === null) {
    return baseDecision("invalid-policy", { lastDoneVisitId, lastDoneAt });
  }
  const closeAt = new Date(lastDoneAt.getTime() + delayMinutes * 60_000);
  // Forsinkelsen må ikke krysse midnatt; natt er ikke returkjøring.
  if (dateOnlyInOslo(closeAt) !== lastDate) {
    return baseDecision("overnight", {
      closeAt,
      lastDoneVisitId,
      lastDoneAt,
    });
  }
  if (now.getTime() < closeAt.getTime()) {
    return baseDecision("waiting-for-delay", {
      closeAt,
      lastDoneVisitId,
      lastDoneAt,
    });
  }
  return {
    eligible: true,
    reason: "eligible",
    closeAt,
    lastDoneVisitId,
    lastDoneAt,
  };
}

export type DepartmentAutoCloseDueReason =
  | "due"
  | "off"
  | "invalid-policy"
  | "not-due"
  | "already-ran";

/**
 * Idempotens for avdelingskjøringen.
 *
 * `autoCloseLastRunAt` lagres etter en sjekk. For FIXED_TIME er avdelingen
 * ferdig kjørt for dagen når siste kjøring ligger etter dagens faste
 * klokkeslett. For begge modi hoppes en kjøring over hvis samme tidspunkt
 * (eller et senere) allerede er registrert, slik at to samtidige kall med
 * samme `now` ikke gjør arbeidet to ganger.
 */
export function departmentAutoCloseDueReason(input: {
  policy: AutoClosePolicy;
  lastRunAt: Date | null | undefined;
  now: Date;
}): DepartmentAutoCloseDueReason {
  const { policy, lastRunAt, now } = input;
  if (policy.mode === "OFF") return "off";
  if (lastRunAt && lastRunAt.getTime() >= now.getTime()) {
    return "already-ran";
  }

  if (policy.mode === "FIXED_TIME") {
    const minutes = autoCloseMinutesOfDay(policy.time);
    if (minutes === null) return "invalid-policy";
    const today = dateOnlyInOslo(now);
    const closeAt = osloWallTimeToUtc(today, minutes);
    if (now.getTime() < closeAt.getTime()) return "not-due";
    if (
      lastRunAt &&
      dateOnlyInOslo(lastRunAt) === today &&
      lastRunAt.getTime() >= closeAt.getTime()
    ) {
      return "already-ran";
    }
    return "due";
  }

  return "due";
}

export type FieldAutoCloseHint =
  | { code: "off" }
  | { code: "scheduled-fixed"; time: string }
  | { code: "scheduled-delay"; delayMinutes: number }
  | { code: "open-visits" }
  | { code: "active-visit" }
  | { code: "manual" };

/**
 * Kort forklaring til felt-UI-et for et oppdrag med en fullført visitt som
 * fortsatt venter på avsluttet kjøring. Teksten sier hva som skjer automatisk,
 * eller hvorfor det ikke skjer.
 */
export function fieldAutoCloseHint(input: {
  policy: AutoClosePolicy;
  now: Date;
  workOrder: AutoCloseWorkOrderInfo;
}): FieldAutoCloseHint {
  const { policy, now, workOrder } = input;
  if (policy.mode === "OFF") return { code: "off" };

  const visits = workOrder.visits.filter(
    (visit) => visit.status !== "CANCELLED",
  );
  if (visits.some((v) => v.status === "EN_ROUTE" || v.status === "ON_SITE")) {
    return { code: "active-visit" };
  }
  if (visits.some((visit) => visit.status !== "DONE" || !visit.doneAt)) {
    return { code: "open-visits" };
  }

  let lastDoneAt: Date | null = null;
  for (const visit of visits) {
    if (visit.doneAt && (!lastDoneAt || visit.doneAt > lastDoneAt)) {
      lastDoneAt = visit.doneAt;
    }
  }
  if (!lastDoneAt) return { code: "manual" };

  if (policy.mode === "FIXED_TIME") {
    const minutes = autoCloseMinutesOfDay(policy.time);
    if (minutes === null) return { code: "manual" };
    const today = dateOnlyInOslo(now);
    const closeAt = osloWallTimeToUtc(today, minutes);
    if (
      dateOnlyInOslo(lastDoneAt) !== today ||
      lastDoneAt.getTime() > closeAt.getTime()
    ) {
      return { code: "manual" };
    }
    return { code: "scheduled-fixed", time: policy.time };
  }

  const delayMinutes = parseAutoCloseDelayMinutes(policy.delayMinutes);
  if (delayMinutes === null) return { code: "manual" };
  const closeAt = new Date(lastDoneAt.getTime() + delayMinutes * 60_000);
  if (dateOnlyInOslo(closeAt) !== dateOnlyInOslo(lastDoneAt)) {
    return { code: "manual" };
  }
  return { code: "scheduled-delay", delayMinutes };
}
