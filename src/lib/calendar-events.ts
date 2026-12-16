import { formatAddress, workOrderAddress } from "@/lib/address";
import {
  addDaysUtc,
  dateOnlyInOslo,
  parseDateOnly,
  toDateOnly,
} from "@/lib/dates";
import { workOrderStatusColor } from "@/lib/work-order-status-colors";

export type CalendarEventExtendedProps = {
  address: string;
  /** Oppdragets tittel, slik at klienten kan vise den også utenom hendelsen. */
  title?: string;
  /** Kundenavn, brukt i verktøytips og tastaturalternativet. */
  customer?: string;
  /** Oppdragsstatus. Styrer fargen og legendens telling. */
  status?: string;
  /**
   * Egendefinert visningsnavn for oppdragsstatusen når oppdraget har det.
   * `status` beholder enum-verdien slik at farge, filter og telling virker.
   */
  statusLabel?: string;
  /** Visittens egen status (PLANNED, ON_SITE, DONE …). */
  visitStatus?: string;
  workOrderId?: string;
  /** Navnene på montørene som er satt på visitten. */
  technicians?: string[];
};

export type CalendarEventData = {
  id: string;
  title: string;
  start: string;
  /** Eksklusiv sluttdato for heldagshendelser, ISO-tidspunkt ellers. */
  end?: string;
  allDay: boolean;
  /** Statusfarge, slik at måneds- og ukevisning viser samme informasjon. */
  color: string;
  /** Lukkede oppdrag/visiter kan ikke flyttes, selv om kalenderen er redigerbar. */
  editable: boolean;
  startEditable: boolean;
  durationEditable: boolean;
  extendedProps: CalendarEventExtendedProps;
};

/**
 * FullCalendar-innstillinger for redigering. Kalenderen skal aldri tilby
 * dra-og-slipp eller resize til en bruker som ikke kan lagre endringen.
 */
export function calendarEditingOptions(canEdit: boolean) {
  return {
    editable: canEdit,
    droppable: canEdit,
    eventDurationEditable: canEdit,
  };
}

/** Korteste tidsstyrte hendelse som fortsatt får plass til status og adresse. */
const SHORT_EVENT_THRESHOLD_MS = 30 * 60_000;

/**
 * Tidsstyrte hendelser under 30 minutter er for lave til at hele
 * innholdsbunken (tid, status, tittel og adresse) er lesbar. Kalenderen skjuler
 * derfor de sekundære linjene for disse, men beholder tittel og klokkeslett.
 */
export function isShortTimedEvent(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
): boolean {
  if (!start || !end) return false;
  const startMs = (start instanceof Date ? start : new Date(start)).getTime();
  const endMs = (end instanceof Date ? end : new Date(end)).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return false;
  if (endMs <= startMs) return false;
  return endMs - startMs < SHORT_EVENT_THRESHOLD_MS;
}

type WorkOrderForCalendar = {
  id: string;
  title: string;
  status: string;
  /** Egendefinert status når oppdraget viser et eget navn. */
  customStatus?: { label?: string | null } | null;
  scheduledFor: Date | null;
  scheduledTo: Date | null;
  customer: {
    address: string | null;
    postalCode: string | null;
    city: string | null;
  } | null;
};

/** Egendefinert statusnavn, hvis oppdraget har et ikke-tomt navn. */
function customStatusLabel(
  customStatus: { label?: string | null } | null | undefined,
): string | undefined {
  const label = customStatus?.label?.trim();
  return label || undefined;
}

/**
 * Gjør et oppdrag om til en FullCalendar-hendelse.
 *
 * Eldre oppdrag kan mangle visiter (backfill dekker de fleste). Kalenderen
 * bruker visiter som kilde, men denne hjelperen beholdes for kompatibilitet og
 * for kallere som bare har oppdragets avledede datoperiode.
 *
 * `scheduledTo` er inklusiv siste dag, mens FullCalendar vil ha en eksklusiv
 * sluttdato. Derfor legges det på én dag når oppdraget varer over flere dager.
 * Éndagsoppdrag får ingen `end`, slik at de ikke tegnes som en strek over to
 * dager.
 */
export function toCalendarEvent(wo: WorkOrderForCalendar): CalendarEventData | null {
  if (!wo.scheduledFor) return null;

  const start = toDateOnly(wo.scheduledFor);
  const lastDay = toDateOnly(wo.scheduledTo);
  let end: string | undefined;

  if (lastDay && lastDay > start) {
    const lastDayDate = parseDateOnly(lastDay);
    if (lastDayDate) end = toDateOnly(addDaysUtc(lastDayDate, 1));
  }

  // Samme sperre som updateWorkOrderDate: fullførte og kansellerte oppdrag
  // kan ikke flyttes. FullCalendar får derfor redigering av per hendelse.
  const movable = wo.status !== "COMPLETED" && wo.status !== "CANCELLED";
  const statusLabel = customStatusLabel(wo.customStatus);

  return {
    id: wo.id,
    title: wo.title,
    start,
    end,
    allDay: true,
    color: workOrderStatusColor(wo.status),
    editable: movable,
    startEditable: movable,
    durationEditable: movable,
    extendedProps: {
      address: formatAddress(workOrderAddress(wo)),
      title: wo.title,
      status: wo.status,
      ...(statusLabel ? { statusLabel } : {}),
      workOrderId: wo.id,
    },
  };
}

type VisitForCalendar = {
  id: string;
  workOrderId: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  status: string;
  /** Faktiske arbeidstider fra feltflyten. */
  enRouteAt?: Date | null;
  onSiteAt?: Date | null;
  doneAt?: Date | null;
  travelFromEndedAt?: Date | null;
  technicians: Array<{
    user: { name: string | null; email?: string | null };
  }>;
  workOrder: {
    id: string;
    title: string;
    status: string;
    /** Egendefinert status når oppdraget viser et eget navn. */
    customStatus?: { label?: string | null } | null;
    customer: {
      name?: string | null;
      address: string | null;
      postalCode: string | null;
      city: string | null;
    } | null;
  };
};

function isClosedVisitStatus(status: string): boolean {
  return status === "DONE" || status === "CANCELLED";
}

function isClosedWorkOrderStatus(status: string): boolean {
  return status === "COMPLETED" || status === "CANCELLED";
}

/**
 * Gjør en visitt om til én FullCalendar-hendelse.
 *
 * Når montøren har registrert faktisk arbeid (`onSiteAt` og/eller `doneAt`),
 * vises dagen som en tidsstyrt hendelse med reell varighet. Da ser kontoret
 * hvor lenge arbeidet faktisk varte, ikke bare den planlagte arbeidsdagen.
 * En dag som ennå ikke er startet, vises som heldagsdato.
 *
 * Tidsstyrte planlagte visiter beholder klokkeslettet (`allDay: false`) og
 * sendes som ISO-tidspunkt, slik at nettleseren viser dem i sin lokale
 * tidssone. Heldagsvisiter sendes som rene datoer med eksklusiv sluttdato, slik
 * FullCalendar forventer. Datoene regnes i Europe/Oslo, fordi visittene lagres
 * som Oslo-midnatt og sommertid ellers kan flytte en dag.
 *
 * En visitt uten gyldig tidsrom gir ingen hendelse. Vi lager aldri en
 * syntetisk tid for et oppdrag som mangler visitt.
 */
export function toVisitCalendarEvent(
  visit: VisitForCalendar,
  options: { now?: Date } = {},
): CalendarEventData | null {
  if (
    !(visit.startsAt instanceof Date) ||
    !(visit.endsAt instanceof Date) ||
    Number.isNaN(visit.startsAt.getTime()) ||
    Number.isNaN(visit.endsAt.getTime()) ||
    visit.endsAt.getTime() <= visit.startsAt.getTime()
  ) {
    return null;
  }

  const now = options.now ?? new Date();
  const hasActualTime = Boolean(
    visit.enRouteAt || visit.onSiteAt || visit.doneAt || visit.travelFromEndedAt,
  );
  let start: string;
  let end: string;
  let allDay = visit.allDay;

  if (hasActualTime) {
    // Fullført jobb viser total tid: tilkjøring, arbeid og retur/viderekjøring.
    // Er returkjøringen ikke avsluttet ennå, stopper hendelsen ved doneAt.
    const actualStart = visit.enRouteAt ?? visit.onSiteAt ?? visit.startsAt;
    const actualEnd =
      visit.travelFromEndedAt ?? visit.doneAt ?? now;
    if (
      Number.isNaN(actualStart.getTime()) ||
      Number.isNaN(actualEnd.getTime()) ||
      actualEnd.getTime() <= actualStart.getTime()
    ) {
      return null;
    }
    start = actualStart.toISOString();
    end = actualEnd.toISOString();
    allDay = false;
  } else if (visit.allDay) {
    start = dateOnlyInOslo(visit.startsAt);
    const lastDay = dateOnlyInOslo(
      new Date(visit.endsAt.getTime() - 1),
    );
    const parsedLastDay = parseDateOnly(lastDay);
    if (!parseDateOnly(start) || !parsedLastDay) return null;
    end = toDateOnly(addDaysUtc(parsedLastDay, 1));
  } else {
    start = visit.startsAt.toISOString();
    end = visit.endsAt.toISOString();
  }

  const movable =
    !isClosedWorkOrderStatus(visit.workOrder.status) &&
    !isClosedVisitStatus(visit.status);

  const technicians = visit.technicians
    .map(
      (technician) =>
        technician.user.name || technician.user.email || "",
    )
    .filter((name) => name.length > 0);
  const statusLabel = customStatusLabel(visit.workOrder.customStatus);

  return {
    id: visit.id,
    title: visit.workOrder.title,
    start,
    end,
    allDay,
    color: workOrderStatusColor(visit.workOrder.status),
    editable: movable,
    startEditable: movable,
    durationEditable: movable,
    extendedProps: {
      address: formatAddress(workOrderAddress(visit.workOrder)),
      title: visit.workOrder.title,
      customer: visit.workOrder.customer?.name ?? "",
      status: visit.workOrder.status,
      ...(statusLabel ? { statusLabel } : {}),
      visitStatus: visit.status,
      workOrderId: visit.workOrder.id,
      technicians,
    },
  };
}
