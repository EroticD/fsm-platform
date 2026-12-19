import { dateOnlyInOslo } from "@/lib/dates";

/**
 * Tidsregistrering per arbeidsdag.
 *
 * Montøren følger EN_ROUTE → ON_SITE → DONE på én dag om gangen, og kan ha
 * flere oppdrag samme dag. Tidsstemplene er absolutte og settes bare én gang:
 *
 *   enRouteAt         start på tilkjøring
 *   onSiteAt          start på arbeid
 *   doneAt            arbeidet ferdig
 *   travelFromEndedAt retur-/viderekjøring ferdig
 *
 * Segmentet fra `doneAt` til `travelFromEndedAt` er returkjøring for denne
 * visitten. Når montøren starter EN_ROUTE på neste visitt, lukkes samme
 * segment som tilkjøring for neste visitt. Det er bevisst samme elapsed-tid,
 * ikke to separate reiser.
 *
 * Pauser (`pauses`) og arbeidsøkter (`workSessions`) er valgfrie. Eldre
 * visiter uten økter regner fortsatt arbeidstid som `[onSiteAt, doneAt]`.
 * Pausetid trekkes fra reise- eller arbeidstiden; en aktiv pause (uten
 * `endedAt`) løper til segmentets slutt eller til `now`.
 */

const MINUTE_MS = 60_000;

export type VisitTimePauseFields = {
  /** EN_ROUTE eller ON_SITE. */
  phase: string;
  startedAt: Date;
  endedAt?: Date | null;
};

export type VisitWorkSegmentFields = {
  startedAt: Date;
  endedAt?: Date | null;
  endReason?: string | null;
};

export type VisitTimeFields = {
  enRouteAt: Date | null;
  onSiteAt: Date | null;
  doneAt: Date | null;
  travelFromEndedAt?: Date | null;
  pauses?: VisitTimePauseFields[] | null;
  workSessions?: VisitWorkSegmentFields[] | null;
};

export type VisitTimeMetrics = {
  /** Tilkjøring: `onSiteAt − enRouteAt` minus EN_ROUTE-pauser. */
  travelToMinutes: number | null;
  /** Arbeid: summen av arbeidsøktene minus ON_SITE-pauser. */
  workMinutes: number | null;
  /** Retur-/viderekjøring: `travelFromEndedAt − doneAt`. */
  travelFromMinutes: number | null;
  /** Tilkjøring + arbeid + returkjøring. */
  totalMinutes: number | null;
  /** Bakoverkompatibelt alias for `travelToMinutes`. */
  travelMinutes: number | null;
  /** Har dagen fått minst ett tidsstempel? */
  started: boolean;
  /** Er arbeidet fullført? */
  completed: boolean;
};

export type TimeTotals = {
  travelToMinutes: number;
  workMinutes: number;
  travelFromMinutes: number;
  /** Alle tre segmentene. Reisetid er alltid inkludert. */
  totalMinutes: number;
  /** Sum reisetid (til + fra) for kompatibilitet med eldre visninger. */
  travelMinutes: number;
  /** Antall økter som inngår i summeringen. */
  sessions: number;
  /** Antall økter med fullført arbeid. */
  completedSessions: number;
  /** Antall økter som er startet, men ikke fullført. */
  ongoingSessions: number;
};

export type DailyTimeSummary = TimeTotals & {
  /** Kalenderdato i Europe/Oslo, YYYY-MM-DD. */
  date: string;
};

export type WorkOrderTimeSummary = TimeTotals & {
  days: DailyTimeSummary[];
};

function validTime(value: Date | null | undefined): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function minutesBetween(start: Date | null, end: Date | null): number | null {
  if (!validTime(start) || !validTime(end)) return null;
  const delta = end.getTime() - start.getTime();
  if (delta < 0) return 0;
  return Math.round(delta / MINUTE_MS);
}

function minutesFromMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.round(ms / MINUTE_MS);
}

/**
 * Summen av overlappende pauseintervaller innenfor `[startMs, endMs]`.
 * Intervallene slås sammen først, slik at to pauser som ligger oppå hverandre
 * aldri trekkes dobbelt. En aktiv pause (uten `endedAt`) regnes fram til
 * vinduets slutt.
 */
function pausedMsInWindow(
  startMs: number,
  endMs: number,
  pauses: VisitTimePauseFields[] | null | undefined,
  phase: string,
): number {
  if (endMs <= startMs || !pauses || pauses.length === 0) return 0;

  const intervals: Array<[number, number]> = [];
  for (const pause of pauses) {
    if (!pause || pause.phase !== phase) continue;
    if (!validTime(pause.startedAt)) continue;
    const rawEnd = validTime(pause.endedAt) ? pause.endedAt : null;
    const pauseStart = Math.max(pause.startedAt.getTime(), startMs);
    const pauseEnd = Math.min(rawEnd ? rawEnd.getTime() : endMs, endMs);
    if (pauseEnd > pauseStart) intervals.push([pauseStart, pauseEnd]);
  }
  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let paused = 0;
  let [currentStart, currentEnd] = intervals[0];
  for (let index = 1; index < intervals.length; index += 1) {
    const [nextStart, nextEnd] = intervals[index];
    if (nextStart <= currentEnd) {
      currentEnd = Math.max(currentEnd, nextEnd);
    } else {
      paused += currentEnd - currentStart;
      currentStart = nextStart;
      currentEnd = nextEnd;
    }
  }
  paused += currentEnd - currentStart;
  return paused;
}

function netMinutes(
  start: Date,
  end: Date,
  pauses: VisitTimePauseFields[] | null | undefined,
  phase: string,
): number {
  const startMs = start.getTime();
  const endMs = end.getTime();
  if (endMs <= startMs) return 0;
  const paused = pausedMsInWindow(startMs, endMs, pauses, phase);
  return minutesFromMs(Math.max(0, endMs - startMs - paused));
}

/** Tilkjøring i minutter: `onSiteAt − enRouteAt` minus EN_ROUTE-pauser. */
export function travelToMinutes(visit: VisitTimeFields): number | null {
  if (!validTime(visit.enRouteAt) || !validTime(visit.onSiteAt)) return null;
  return netMinutes(visit.enRouteAt, visit.onSiteAt, visit.pauses, "EN_ROUTE");
}

/** Bakoverkompatibelt navn for tilkjøring. */
export function travelMinutes(visit: VisitTimeFields): number | null {
  return travelToMinutes(visit);
}

function sessionEnd(
  session: VisitWorkSegmentFields,
  visit: VisitTimeFields,
  now: Date,
): Date | null {
  if (validTime(session.endedAt)) return session.endedAt;
  if (validTime(visit.doneAt)) return visit.doneAt;
  return validTime(now) ? now : null;
}

function workMs(
  visit: VisitTimeFields,
  now: Date,
  legacyEnd: Date | null,
): number | null {
  const sessions = visit.workSessions ?? [];
  if (sessions.length > 0) {
    let total = 0;
    let counted = 0;
    for (const session of sessions) {
      if (!session || !validTime(session.startedAt)) continue;
      const end = sessionEnd(session, visit, now);
      if (!validTime(end)) continue;
      const startMs = session.startedAt.getTime();
      const endMs = Math.max(startMs, end.getTime());
      const paused = pausedMsInWindow(startMs, endMs, visit.pauses, "ON_SITE");
      total += Math.max(0, endMs - startMs - paused);
      counted += 1;
    }
    return counted > 0 ? minutesFromMs(total) : null;
  }

  // Bakoverkompatibilitet: gamle visiter uten arbeidsøkter bruker
  // [onSiteAt, doneAt] minus ON_SITE-pauser.
  if (!validTime(visit.onSiteAt) || !validTime(legacyEnd)) return null;
  return netMinutes(visit.onSiteAt, legacyEnd, visit.pauses, "ON_SITE");
}

/** Arbeidstid i minutter: sum av arbeidsøkter (eller `doneAt − onSiteAt`). */
export function workMinutes(
  visit: VisitTimeFields,
  now = new Date(),
): number | null {
  return workMs(visit, now, validTime(visit.doneAt) ? visit.doneAt : null);
}

/** Retur-/viderekjøring i minutter: `travelFromEndedAt − doneAt`. */
export function travelFromMinutes(visit: VisitTimeFields): number | null {
  return minutesBetween(visit.doneAt, visit.travelFromEndedAt ?? null);
}

/**
 * Arbeidstid mens dagen pågår. Brukes av kalenderen når bare `onSiteAt` er
 * satt, og gir ellers samme tall som `workMinutes`. En aktiv økt løper til
 * `now`, en avbrutt økt stopper ved sitt eget `endedAt`, og en aktiv pause
 * trekkes fra fram til `now`.
 */
export function ongoingWorkMinutes(
  visit: VisitTimeFields,
  now = new Date(),
): number | null {
  return workMs(
    visit,
    now,
    validTime(visit.doneAt) ? visit.doneAt : validTime(now) ? now : null,
  );
}

export function visitTimeMetrics(
  visit: VisitTimeFields,
  now?: Date,
): VisitTimeMetrics {
  const travelTo = travelToMinutes(visit);
  const work = now ? ongoingWorkMinutes(visit, now) : workMinutes(visit);
  const travelFrom = travelFromMinutes(visit);
  const parts = [travelTo, work, travelFrom].filter(
    (value): value is number => value !== null,
  );
  return {
    travelToMinutes: travelTo,
    travelMinutes: travelTo,
    workMinutes: work,
    travelFromMinutes: travelFrom,
    totalMinutes:
      parts.length > 0
        ? parts.reduce((sum, value) => sum + value, 0)
        : null,
    started: Boolean(visit.enRouteAt || visit.onSiteAt || visit.doneAt),
    completed: Boolean(visit.doneAt),
  };
}

/** Summerer en liste arbeidsøkter. Ukjente deler telles som 0. */
export function summarizeVisitTimes(visits: VisitTimeFields[]): TimeTotals {
  let travelTo = 0;
  let work = 0;
  let travelFrom = 0;
  let completedSessions = 0;
  let ongoingSessions = 0;

  for (const visit of visits) {
    const to = travelToMinutes(visit);
    const workValue = workMinutes(visit);
    const from = travelFromMinutes(visit);
    if (to !== null) travelTo += to;
    if (workValue !== null) work += workValue;
    if (from !== null) travelFrom += from;
    if (visit.doneAt) completedSessions += 1;
    else if (visit.enRouteAt || visit.onSiteAt) ongoingSessions += 1;
  }

  return {
    travelToMinutes: travelTo,
    workMinutes: work,
    travelFromMinutes: travelFrom,
    totalMinutes: travelTo + work + travelFrom,
    travelMinutes: travelTo + travelFrom,
    sessions: visits.length,
    completedSessions,
    ongoingSessions,
  };
}

/**
 * Per-dagssammendrag gruppert på visittens startdag i Europe/Oslo. En
 * flerdagers arbeidsordre gir dermed én rad per arbeidsdag.
 */
export function summarizeVisitDays(
  visits: Array<VisitTimeFields & { startsAt: Date }>,
): DailyTimeSummary[] {
  const groups = new Map<string, VisitTimeFields[]>();
  for (const visit of visits) {
    const date = dateOnlyInOslo(visit.startsAt);
    const group = groups.get(date) ?? [];
    group.push(visit);
    groups.set(date, group);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, group]) => ({ date, ...summarizeVisitTimes(group) }));
}

/** Samlet arbeids- og reisetid for et oppdrag, med per-dag-radene. */
export function summarizeWorkOrderTime(
  visits: Array<VisitTimeFields & { startsAt: Date }>,
): WorkOrderTimeSummary {
  return {
    ...summarizeVisitTimes(visits),
    days: summarizeVisitDays(visits),
  };
}
