import { redirect } from "next/navigation";
import { statusKeysByCategory } from "@/lib/work-order-status";
import { WORK_ORDER_STATUS_LABEL_KEYS } from "@/lib/work-order-status-colors";
import { revalidatePath } from "next/cache";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import type { Prisma, WorkStatus } from "@prisma/client";
import { readableTextColor } from "@/lib/colors";
import prisma from "@/lib/prisma";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import {
  addDaysUtc,
  formatDateLocalized,
  formatDateRangeLocalized,
  intlLocale,
  parseDateOnly,
  todayInOslo,
} from "@/lib/dates";
import { effectiveAddress } from "@/lib/geocode";
import { haversineKm } from "@/lib/geo";
import { scheduledTodayWhere } from "@/lib/work-order-date-where";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { workOrderScope } from "@/lib/access";
import { idSchema } from "@/lib/schemas/common";
import * as workOrderService from "@/server/work-orders";
import StatusBadge from "@/components/StatusBadge";
import LogoutButton from "@/components/LogoutButton";
import NavigateLink from "@/components/NavigateLink";
import SubmitButton from "@/components/SubmitButton";
import CustomerToast from "@/components/customer/CustomerToast";
import Icon from "@/components/icons";
import FieldLiveStatus from "@/components/field/FieldLiveStatus";
import FieldProgressRing from "@/components/field/FieldProgressRing";
import FieldStatLink from "@/components/field/FieldStatLink";
import FieldModeStrip from "@/components/field/FieldModeStrip";
import LocationPingToggle from "@/components/field/LocationPingToggle";
import TodayWarmup from "@/components/mine-oppdrag/TodayWarmup";
import HeroStatusActions from "@/components/mine-oppdrag/HeroStatusActions";
import CalendarFeedSettings from "@/components/CalendarFeedSettings";
import { moduleEnabled } from "@/server/modules";
import {
  loadWorkOrderStatusConfig,
  workOrderStatusDisplayLabel,
} from "@/server/work-order-status-settings";
import { isValidCoordinates } from "@/lib/maps-links";

/** Feltportalen viser de nærmeste oppdragene, ikke hele historikken. */
const LIST_PAGE_SIZE = 25;
const LIST_MAX_LIMIT = 200;

function listLimit(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return LIST_PAGE_SIZE;
  return Math.min(LIST_MAX_LIMIT, Math.max(LIST_PAGE_SIZE, parsed));
}

/**
 * Felles utvalg for alle kortene. Kontaktpersonen hører med, slik at montøren
 * kan ringe oppdragskontakten – ikke bare kundens hovedtelefon. Kladden er
 * brukerens egen, og hentes bare for de oppdragene som faktisk vises.
 */
function listSelect(userId: string) {
  return {
    id: true,
    title: true,
    reference: true,
    orderNumber: true,
    status: true,
    customStatusId: true,
    customStatus: { select: { id: true, label: true } },
    department: { select: { trackingEnabled: true } },
    address: true,
    postalCode: true,
    city: true,
    scheduledFor: true,
    scheduledTo: true,
    latitude: true,
    longitude: true,
    customer: {
      select: {
        id: true,
        name: true,
        phone: true,
        address: true,
        postalCode: true,
        city: true,
      },
    },
    contact: { select: { id: true, name: true, phone: true, email: true } },
    tags: { select: { id: true, name: true, color: true } },
    visits: {
      where: { status: { not: "CANCELLED" as const } },
      orderBy: { startsAt: "asc" as const },
      select: {
        id: true,
        startsAt: true,
        endsAt: true,
        allDay: true,
        status: true,
      },
    },
    templates: {
      select: { id: true, title: true },
      orderBy: { title: "asc" as const },
    },
    reportDrafts: {
      where: { userId },
      orderBy: { updatedAt: "desc" as const },
      take: 1,
      select: { templateId: true, updatedAt: true },
    },
  } as const;
}

type ListWorkOrder = Prisma.WorkOrderGetPayload<{
  select: ReturnType<typeof listSelect>;
}>;

type CardTone = "default" | "overdue" | "available" | "history";
type CardSurface = "dark" | "paper";

/** Field Pulse-flatene. */
const DARK_APP = "field-app";

const CARD_TONES: Record<CardTone, string> = {
  default: "field-card transition hover:brightness-110",
  overdue: "field-card ring-1 ring-risk/30 transition hover:brightness-110",
  available:
    "field-card ring-1 ring-signal/25 transition hover:brightness-110",
  history: "field-sheet transition hover:brightness-105",
};

const PAPER_CARD_TONES: Record<CardTone, string> = {
  default: "field-sheet transition hover:brightness-105",
  overdue: "field-sheet ring-1 ring-risk/25 transition hover:brightness-105",
  available:
    "field-sheet ring-1 ring-signal/25 transition hover:brightness-105",
  history: "field-sheet transition hover:brightness-105",
};

const BADGE_TONES = {
  risk: "bg-risk text-ink",
  signal: "bg-signal text-ink",
  neutral: "bg-surface/10 text-paper/85",
} as const;

type ListVisit = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  status: string;
};

type TimeLabelSource = {
  scheduledFor?: Date | null;
  visits?: readonly ListVisit[] | null;
};

function activeVisits(visits: readonly ListVisit[] | null | undefined) {
  return (visits ?? []).filter((visit) => visit.status !== "CANCELLED");
}

/**
 * Tiden som vises på feltkortet. En tidsstyrt visitt er sannheten; heldags-
 * visiter viser «Hele dagen». Uten en tidsstyrt visitt dikter vi ikke opp en
 * oppmøtetid – da står det «Tid ikke satt».
 */
function workOrderTimeLabel(
  workOrder: TimeLabelSource,
  locale: string,
  labels: { timeNotSet: string; allDay: string },
): string {
  const visits = activeVisits(workOrder.visits);
  const timedVisit = visits.find((visit) => !visit.allDay);
  if (timedVisit) {
    return (
      formatDateLocalized(timedVisit.startsAt, locale, { timeStyle: "short", hourCycle: "h23" }) ||
      labels.timeNotSet
    );
  }
  if (visits.some((visit) => visit.allDay)) return labels.allDay;
  return labels.timeNotSet;
}

/** Sorterer på første visittstart, med oppdragets dato som fallback. */
function visitSortKey(workOrder: TimeLabelSource): number {
  const visits = activeVisits(workOrder.visits);
  const timedVisit = visits.find((visit) => !visit.allDay);
  const firstVisit = timedVisit ?? visits[0];
  if (firstVisit) return firstVisit.startsAt.getTime();
  return workOrder.scheduledFor?.getTime() ?? Number.MAX_SAFE_INTEGER;
}

function sortByVisitStart<T extends TimeLabelSource & { id?: string }>(
  workOrders: T[],
): T[] {
  return [...workOrders].sort(
    (first, second) =>
      visitSortKey(first) - visitSortKey(second) ||
      (first.id ?? "").localeCompare(second.id ?? ""),
  );
}

type RoutePoint = { latitude: number; longitude: number };

/**
 * Kjørerute mellom dagens geokodede oppdrag, i planlagt rekkefølge. Mangler
 * ett eller flere oppdrag koordinater, finnes ingen pålitelig rute – da
 * returneres null i stedet for en oppdiktet avstand.
 */
function routeDistanceKm(
  points: Array<{ latitude: number | null; longitude: number | null }>,
): number | null {
  const coords = points.filter(
    (point): point is RoutePoint =>
      typeof point.latitude === "number" &&
      typeof point.longitude === "number" &&
      Number.isFinite(point.latitude) &&
      Number.isFinite(point.longitude),
  );
  if (coords.length < 2) return null;

  let total = 0;
  for (let index = 1; index < coords.length; index += 1) {
    total += haversineKm(coords[index - 1], coords[index]);
  }
  return total;
}

function formatRouteDistance(km: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  }).format(km);
}

export async function generateMetadata(): Promise<Metadata> {
  const [t, user] = await Promise.all([
    getTranslations("common"),
    getCurrentUser(),
  ]);
  return {
    title:
      user?.role === "TECHNICIAN"
        ? t("nav.today")
        : t("metadata.routes.mineOppdrag"),
  };
}

function dayContext() {
  const startOfToday = parseDateOnly(todayInOslo()) ?? new Date();
  return { startOfToday, endOfToday: addDaysUtc(startOfToday, 1) };
}

/**
 * Én seksjon i prioritetsstakken. Antallet er totalen fra databasen, mens
 * listen kan være avkortet, slik at «vis flere» bare vises når det finnes mer.
 */
function PrioritySection({
  id,
  title,
  count,
  empty,
  tone,
  children,
}: {
  id: string;
  title: string;
  count: number;
  empty: string;
  tone: keyof typeof BADGE_TONES;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-6 space-y-3"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <h2
          id={`${id}-title`}
          className="text-sm font-black uppercase tracking-[0.18em] text-paper/80"
        >
          {title}
        </h2>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-black ${BADGE_TONES[tone]}`}
        >
          {count}
        </span>
      </div>
      {count === 0 ? (
        <p className="field-card px-4 py-3 text-sm font-medium text-paper/70">
          {empty}
        </p>
      ) : (
        children
      )}
    </section>
  );
}

function PaperSheet({
  id,
  title,
  count,
  hint,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id ? `${id}-title` : undefined}
      className="field-sheet scroll-mt-6 p-4 shadow-[0_22px_50px_rgba(0,0,0,0.22)] sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id={id ? `${id}-title` : undefined}
          className="text-lg font-black tracking-tight text-ink"
        >
          {title}
        </h2>
        {typeof count === "number" && (
          <span className="rounded-full bg-surface/60 px-2.5 py-1 text-xs font-black text-ink">
            {count}
          </span>
        )}
      </div>
      {hint && <p className="mt-1 text-xs font-medium text-muted">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default async function TechnicianDashboard({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    a?: string;
    u?: string;
    h?: string;
    claimed?: string;
    error?: string;
  }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "workorders.view")) redirect("/");

  const t = await getTranslations("common");
  const locale = await getLocale();
  const resolvedParams = await searchParams;
  const searchQuery = resolvedParams.q?.trim() || "";
  const accessScope = workOrderScope(user);
  // Teknikere skal kunne abonnere på sin egen kalender (les-only).
  const [calendarFeedEnabled, statusConfig] = await Promise.all([
    moduleEnabled("calendar"),
    loadWorkOrderStatusConfig(),
  ]);
  const canClaim = hasPermission(user, "workorders.update");
  const canUpdateStatus = hasPermission(user, "workorders.update");
  const assignedLimit = listLimit(resolvedParams.a);
  const unassignedLimit = listLimit(resolvedParams.u);
  const historyLimit = listLimit(resolvedParams.h);
  const { startOfToday, endOfToday } = dayContext();

  const searchOr: Prisma.WorkOrderWhereInput = searchQuery
    ? {
        OR: [
          { title: { contains: searchQuery, mode: "insensitive" } },
          { reference: { contains: searchQuery, mode: "insensitive" } },
          { orderNumber: { contains: searchQuery, mode: "insensitive" } },
          { description: { contains: searchQuery, mode: "insensitive" } },
          {
            customer: {
              name: { contains: searchQuery, mode: "insensitive" },
            },
          },
          {
            customer: {
              city: { contains: searchQuery, mode: "insensitive" },
            },
          },
          {
            customer: {
              address: { contains: searchQuery, mode: "insensitive" },
            },
          },
          {
            contact: {
              name: { contains: searchQuery, mode: "insensitive" },
            },
          },
        ],
      }
    : {};

  const openStatus: Prisma.WorkOrderWhereInput = {
    status: { notIn: statusKeysByCategory("CLOSED") },
  };
  const assignedBase: Prisma.WorkOrderWhereInput = {
    AND: [accessScope, searchOr],
    technicians: { some: { id: user.id } },
    ...openStatus,
  };

  // De fire seksjonene er gjensidig utelukkende: et oppdrag som er forfalt
  // havner aldri i «I dag» eller «Senere» samtidig. Ledige oppdrag er de som
  // fortsatt ikke har noen montør, og kan derfor aldri duplisere de tildelte.
  const overdueWhere: Prisma.WorkOrderWhereInput = {
    AND: [
      assignedBase,
      { scheduledFor: { lt: startOfToday } },
      { OR: [{ scheduledTo: null }, { scheduledTo: { lt: startOfToday } }] },
    ],
  };
  const todayWhere: Prisma.WorkOrderWhereInput = {
    AND: [assignedBase, scheduledTodayWhere(startOfToday, endOfToday)],
  };
  const laterWhere: Prisma.WorkOrderWhereInput = {
    AND: [
      assignedBase,
      {
        OR: [{ scheduledFor: { gte: endOfToday } }, { scheduledFor: null }],
      },
    ],
  };
  const unassignedWhere: Prisma.WorkOrderWhereInput = {
    AND: [accessScope, searchOr],
    technicians: { none: {} },
    ...openStatus,
  };
  const historyWhere: Prisma.WorkOrderWhereInput = {
    AND: [accessScope, searchOr],
    technicians: { some: { id: user.id } },
    status: "COMPLETED",
  };

  // Hent én rad mer enn vi viser, slik at «vis flere» bare dukker opp når det
  // faktisk finnes flere. Totalene vises i overskriftene.
  const [
    overdueRows,
    overdueTotal,
    todayRows,
    todayTotal,
    laterRows,
    laterTotal,
    unassignedRows,
    unassignedTotal,
    completedRows,
    completedTotal,
    todayRouteRows,
  ] = await Promise.all([
    prisma.workOrder.findMany({
      where: overdueWhere,
      select: listSelect(user.id),
      orderBy: { scheduledFor: "asc" },
      take: assignedLimit + 1,
    }),
    prisma.workOrder.count({ where: overdueWhere }),
    prisma.workOrder.findMany({
      where: todayWhere,
      select: listSelect(user.id),
      orderBy: { scheduledFor: "asc" },
      take: assignedLimit + 1,
    }),
    prisma.workOrder.count({ where: todayWhere }),
    prisma.workOrder.findMany({
      where: laterWhere,
      select: listSelect(user.id),
      orderBy: [{ scheduledFor: { sort: "asc", nulls: "last" } }],
      take: assignedLimit + 1,
    }),
    prisma.workOrder.count({ where: laterWhere }),
    prisma.workOrder.findMany({
      where: unassignedWhere,
      select: listSelect(user.id),
      orderBy: [{ scheduledFor: { sort: "asc", nulls: "last" } }],
      take: unassignedLimit + 1,
    }),
    prisma.workOrder.count({ where: unassignedWhere }),
    prisma.workOrder.findMany({
      where: historyWhere,
      select: listSelect(user.id),
      orderBy: { scheduledFor: "desc" },
      take: historyLimit + 1,
    }),
    prisma.workOrder.count({ where: historyWhere }),
    // Ruten skal dekke alle dagens jobber, ikke bare de 25 første kortene.
    prisma.workOrder.findMany({
      where: todayWhere,
      select: {
        id: true,
        scheduledFor: true,
        latitude: true,
        longitude: true,
        visits: {
          where: { status: { not: "CANCELLED" as const } },
          orderBy: { startsAt: "asc" as const },
          select: {
            id: true,
            startsAt: true,
            endsAt: true,
            allDay: true,
            status: true,
          },
        },
      },
      orderBy: [{ scheduledFor: "asc" }, { id: "asc" }],
      take: LIST_MAX_LIMIT,
    }),
  ]);

  // Visitstarten er den reelle rekkefølgen montøren møter dagen i. Eldre
  // oppdrag uten visitt faller tilbake til oppdragets dato.
  const overdueVisible = sortByVisitStart(overdueRows).slice(0, assignedLimit);
  const todayVisible = sortByVisitStart(todayRows).slice(0, assignedLimit);
  const laterVisible = sortByVisitStart(laterRows).slice(0, assignedLimit);
  const unassignedVisible = sortByVisitStart(unassignedRows).slice(
    0,
    unassignedLimit,
  );
  const completedAssigned = sortByVisitStart(completedRows).slice(
    0,
    historyLimit,
  );
  const assignedTotal = overdueTotal + todayTotal + laterTotal;

  const moreHref = (key: "a" | "u" | "h", current: number, total: number) => {
    const params = new URLSearchParams();
    if (searchQuery) params.set("q", searchQuery);
    const next = (limit: number) =>
      Math.min(total, limit + LIST_PAGE_SIZE);
    const a = key === "a" ? next(assignedLimit) : assignedLimit;
    const u = key === "u" ? next(unassignedLimit) : unassignedLimit;
    const h = key === "h" ? next(historyLimit) : historyLimit;
    if (a > LIST_PAGE_SIZE) params.set("a", String(a));
    if (u > LIST_PAGE_SIZE) params.set("u", String(u));
    if (h > LIST_PAGE_SIZE) params.set("h", String(h));
    const query = params.toString();
    return query ? `/mine-oppdrag?${query}` : "/mine-oppdrag";
  };

  /**
   * Selvtilmelding. Klienten kan bare sende et oppdrags-id; autorisasjonen
   * kjøres på nytt her, og tjenestelaget kontrollerer avdeling, aktiv bruker og
   * at målet faktisk er ansatt i oppdragets avdeling. Fullførte/kansellerte
   * oppdrag avvises før tildelingen.
   */
  async function claimWorkOrder(formData: FormData) {
    "use server";
    // Autorisasjonen kjøres på nytt i handlingen, ikke bare ved render.
    const actor = await getCurrentUser();
    if (!actor || !actor.isActive) {
      redirect("/api/auth/signin");
    }
    if (!hasPermission(actor, "workorders.update")) {
      redirect("/mine-oppdrag?error=ikke-tilgang");
    }

    const parsedId = idSchema.safeParse(formData.get("workOrderId"));
    if (!parsedId.success) redirect("/mine-oppdrag?error=ugyldig-data");

    const target = await prisma.workOrder.findFirst({
      where: { id: parsedId.data, ...workOrderScope(actor) },
      select: { id: true, status: true },
    });
    if (!target) redirect("/mine-oppdrag?error=ikke-tilgang");
    if (target.status === "COMPLETED" || target.status === "CANCELLED") {
      redirect("/mine-oppdrag?error=workorder-locked");
    }

    const result = await workOrderService.addTechnician(
      actor,
      target.id,
      actor.id,
    );
    if (!result.ok) {
      redirect(`/mine-oppdrag?error=${encodeURIComponent(result.error)}`);
    }

    revalidatePath("/mine-oppdrag");
    revalidatePath(`/mine-oppdrag/${target.id}`);
    // Montøren skal rett til oppdraget: der ligger beskrivelse, utstyr,
    // tidligere rapporter og skjemaene. Listen er feil destinasjon – den
    // starter på toppen, og kortet kan ligge langt nede eller være avkortet.
    redirect(`/mine-oppdrag/${target.id}`);
  }

  const claimError =
    resolvedParams.error === "ikke-tilgang"
      ? t("orders.fieldList.claimDenied")
      : resolvedParams.error === "workorder-locked"
        ? t("orders.fieldList.claimLocked")
        : resolvedParams.error
          ? t("orders.fieldList.claimError")
          : "";

  const hero = todayVisible[0] ?? laterVisible[0] ?? null;
  const heroIsToday = Boolean(hero && todayVisible[0]?.id === hero.id);
  const todayAfterHero = todayVisible.slice(heroIsToday ? 1 : 0);
  const laterAfterHero =
    hero && !heroIsToday ? laterVisible.slice(1) : laterVisible;
  const todayRemainingCount = Math.max(
    0,
    todayTotal - (heroIsToday ? 1 : 0),
  );
  const laterSheetCount =
    todayRemainingCount +
    Math.max(0, laterTotal - (hero && !heroIsToday ? 1 : 0));
  const heroAddress = hero ? effectiveAddress(hero) : null;
  const heroPhone =
    hero?.contact?.phone?.trim() || hero?.customer?.phone?.trim() || "";
  const heroDraft = hero?.reportDrafts[0];
  const heroTemplateId = heroDraft?.templateId ?? hero?.templates[0]?.id;
  // Hovedlenken går alltid til oppdraget. Skjemaet er en egen, sekundær vei.
  const heroHref = hero ? `/mine-oppdrag/${hero.id}` : "";
  const heroFormHref =
    hero && heroTemplateId
      ? `/mine-oppdrag/${hero.id}/skjema/${heroTemplateId}`
      : "";
  // Samme øktvalg som detaljsiden: første åpne visitt, ellers den siste.
  const heroVisit = hero
    ? (hero.visits.find((visit) => visit.status !== "DONE") ??
      hero.visits.at(-1) ??
      null)
    : null;
  // Egendefinerte statuser er et visningslag over den innebygde statusen.
  const builtinStatusLabel = (status: WorkStatus) =>
    t(WORK_ORDER_STATUS_LABEL_KEYS[status]);
  const displayStatusLabel = (
    wo: Pick<ListWorkOrder, "status" | "customStatus" | "customStatusId">,
  ) =>
    workOrderStatusDisplayLabel(
      wo.status,
      wo.customStatus ??
        statusConfig.customStatuses.find(
          (row) => row.id === wo.customStatusId,
        ) ??
        null,
      builtinStatusLabel,
    );
  const heroStatusLabel = hero ? displayStatusLabel(hero) : "";
  // Automatisk posisjonsdeling starter også fra forsiden, så montøren ikke
  // må åpne detaljsiden. Samme betingelser som der: aktiv reise/ankomst,
  // avdelingen har sporing på, og montøren kan oppdatere oppdraget.
  const heroTrackingActive = Boolean(
    canUpdateStatus &&
      hero?.department?.trackingEnabled &&
      heroVisit &&
      (heroVisit.status === "EN_ROUTE" || heroVisit.status === "ON_SITE"),
  );
  const timeLabels = {
    timeNotSet: t("orders.fieldList.timeNotSet"),
    allDay: t("orders.fieldList.allDay"),
  };
  const heroDateLabel = hero
    ? formatDateLocalized(hero.scheduledFor, locale, {
        weekday: "long",
        day: "numeric",
        month: "long",
      }) || t("orders.fieldList.noDate")
    : "";
  const heroTime = hero ? workOrderTimeLabel(hero, locale, timeLabels) : "";
  const heroDraftTime = heroDraft
    ? formatDateLocalized(heroDraft.updatedAt, locale, { timeStyle: "short", hourCycle: "h23" })
    : "";
  const heroReference = hero?.reference?.trim() || "";
  const heroOrderNumber = hero?.orderNumber?.trim() || "";
  const heroHasMap =
    Boolean(heroAddress?.query) ||
    Boolean(hero && isValidCoordinates(hero.latitude, hero.longitude));
  const routeKm = routeDistanceKm(sortByVisitStart(todayRouteRows));
  const routeDistanceLabel =
    routeKm === null ? "" : formatRouteDistance(routeKm, locale);
  const laterTodayPreview = todayAfterHero.slice(0, 3);
  // Dagens tildelte oppdrag, i den rekkefølgen montøren møter dem. Id-ene går
  // til TodayWarmup, som forhåndshenter detaljsidene mens nettet er der.
  const todayOrderIds = todayVisible.map((wo) => wo.id);
  const refreshParams = new URLSearchParams();
  if (searchQuery) refreshParams.set("q", searchQuery);
  for (const key of ["a", "u", "h"] as const) {
    const value = resolvedParams[key];
    if (value) refreshParams.set(key, value);
  }
  const refreshHref = refreshParams.size
    ? `/mine-oppdrag?${refreshParams.toString()}`
    : "/mine-oppdrag";

  const renderCard = (
    wo: ListWorkOrder,
    tone: CardTone = "default",
    surface: CardSurface = "dark",
  ) => {
    const detailHref = `/mine-oppdrag/${wo.id}`;
    const address = effectiveAddress(wo);
    const hasMap =
      Boolean(address.query) ||
      isValidCoordinates(wo.latitude, wo.longitude);
    const contact = wo.contact;
    const phone = contact?.phone?.trim() || wo.customer?.phone?.trim() || "";
    const draft = wo.reportDrafts[0];
    const draftTime = draft
      ? formatDateLocalized(draft.updatedAt, locale, {
          timeStyle: "short",
          hourCycle: "h23",
        })
      : "";
    const dateLabel =
      formatDateRangeLocalized(wo.scheduledFor, wo.scheduledTo, locale) ||
      t("orders.fieldList.noDate");
    const onPaper = surface === "paper";
    const titleClass = onPaper ? "text-ink" : "text-paper";
    const mutedClass = onPaper ? "text-muted" : "text-paper/70";
    const metaChip = onPaper
      ? "bg-surface/60 text-ink"
      : "bg-surface/[0.07] text-paper/80";
    const phoneClass = onPaper
      ? "border-line bg-surface text-success hover:bg-signal/15"
      : "border-signal/35 bg-signal/10 text-signal hover:bg-signal/20";
    const mapClass = onPaper
      ? "border-line bg-surface text-ink hover:bg-surface/70"
      : "border-[var(--field-line)] bg-surface/5 text-paper/90 hover:border-signal/60";
    const footerClass = onPaper ? "border-line" : "border-[var(--field-line)]";
    const openClass = onPaper ? "text-success" : "text-signal";
    const statusLabel = displayStatusLabel(wo);
    const cardTone = onPaper ? PAPER_CARD_TONES[tone] : CARD_TONES[tone];
    const focusOffset = onPaper
      ? "focus-within:ring-success"
      : "focus-within:ring-signal";

    return (
      <article
        key={wo.id}
        className={`relative isolate rounded-2xl border-2 p-3 shadow-sm transition focus-within:ring-2 focus-within:ring-offset-2 ${focusOffset} ${cardTone}`}
      >
        {/* Tittelen er kortets ekte lenke. En usynlig pseudo-flate strekker
            treffområdet over hele kortet, mens knappene ligger over i eget
            lag – slik blir navnet klikkbart uten lenker inne i lenker. */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <h3
              className={`min-w-0 flex-1 text-[15px] font-black leading-snug ${titleClass}`}
            >
              <Link
                href={detailHref}
                className="block after:absolute after:inset-0 after:z-[1] after:rounded-2xl after:content-['']"
              >
                <span className="line-clamp-2">{wo.title}</span>
              </Link>
            </h3>
            <span className="shrink-0 self-start">
              <StatusBadge status={wo.status} label={statusLabel} />
            </span>
          </div>

          <p
            className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium ${mutedClass}`}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Icon name="building" className="h-3.5 w-3.5 shrink-0 opacity-70" />
              <span className="min-w-0 truncate">
                {wo.customer?.name || t("orders.reportsPage.noCustomer")}
              </span>
            </span>
            <span className={`rounded px-1.5 py-0.5 font-bold ${metaChip}`}>
              {t("orders.list.reference")} {wo.reference}
            </span>
            {wo.orderNumber && (
              <span className={`rounded px-1.5 py-0.5 font-bold ${metaChip}`}>
                {t("orders.list.orderNumber")} {wo.orderNumber}
              </span>
            )}
          </p>

          {contact && (
            <p
              className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium ${mutedClass}`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Icon name="user" className="h-3.5 w-3.5 shrink-0 opacity-70" />
                {contact.name}
              </span>
              {contact.phone && (
                <span className="inline-flex items-center gap-1.5">
                  <Icon
                    name="phone"
                    className="h-3.5 w-3.5 shrink-0 opacity-70"
                  />
                  {contact.phone}
                </span>
              )}
            </p>
          )}

          {address.query && (
            <p
              className={`flex items-start gap-1.5 text-xs font-medium ${mutedClass}`}
            >
              <Icon
                name="pin"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70"
              />
              <span className="min-w-0">{address.query}</span>
            </p>
          )}

          {wo.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {wo.tags.map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold shadow-sm"
                  suppressHydrationWarning
                  style={{
                    backgroundColor: tag.color || "#3b82f6",
                    color: readableTextColor(tag.color || "#3b82f6"),
                  }}
                >
                  <Icon name="flag" className="h-3 w-3" />
                  {tag.name}
                </span>
              ))}
            </div>
          )}

          {draft && (
            <Link
              href={`/mine-oppdrag/${wo.id}/skjema/${draft.templateId}`}
              className="signal-button pointer-events-auto relative z-20 w-fit gap-1.5 text-xs shadow-sm"
            >
              <Icon name="pen" className="h-3.5 w-3.5" />
              {t("orders.fieldList.draftBadge", { time: draftTime })}
              <span aria-hidden>·</span>
              {t("orders.fieldList.draftContinue")}
            </Link>
          )}

          <div className="mt-1 flex flex-wrap items-center gap-2">
            {phone && (
              <a
                href={`tel:${phone}`}
                aria-label={t("orders.fieldList.callPhone", { phone })}
                className={`pointer-events-auto relative z-20 inline-flex min-h-11 items-center gap-1.5 rounded-xl border-2 px-3 text-xs font-bold transition ${phoneClass}`}
              >
                <Icon name="phone" className="h-3.5 w-3.5" />
                {t("orders.fieldList.call")}
              </a>
            )}
            {hasMap && (
              <NavigateLink
                latitude={wo.latitude}
                longitude={wo.longitude}
                address={address.address}
                postalCode={address.postalCode}
                city={address.city}
                label={t("orders.fieldList.navigate")}
                ariaLabel={t("orders.fieldList.navigateAria", {
                  address: address.query || wo.title,
                })}
                newTabLabel={t("orders.fieldList.newTab")}
                className={`pointer-events-auto relative z-20 min-h-11 rounded-xl border-2 px-3 text-xs font-bold no-underline ${mapClass}`}
              />
            )}
            {tone === "available" && canClaim && (
              <form
                action={claimWorkOrder}
                className="pointer-events-auto relative z-20"
              >
                <input type="hidden" name="workOrderId" value={wo.id} />
                <SubmitButton
                  pendingLabel={t("orders.fieldList.takingWorkOrder")}
                  className="signal-button text-sm shadow-sm"
                >
                  {t("orders.fieldList.takeWorkOrder")}
                </SubmitButton>
              </form>
            )}
          </div>

          <div
            className={`mt-1 flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs font-medium ${footerClass} ${mutedClass}`}
          >
            <span className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-bold ${metaChip}`}
              >
                <Icon name="calendar" className="h-3.5 w-3.5 opacity-70" />
                {dateLabel}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-bold tabular-nums ${metaChip}`}
              >
                <Icon name="clock" className="h-3.5 w-3.5 opacity-70" />
                {workOrderTimeLabel(wo, locale, timeLabels)}
              </span>
            </span>
            <span
              className={`inline-flex items-center gap-1 font-black ${openClass}`}
            >
              {t("orders.fieldList.openWorkOrder")}
              <Icon name="chevronRight" className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </article>
    );
  };

  const loadMore = (
    key: "a" | "u" | "h",
    current: number,
    total: number,
    {
      surface = "dark",
      section,
    }: { surface?: CardSurface; section: string },
  ) => {
    // Ankeret ligger på selve «Vis flere»-knappen, slik at en ny side med
    // flere kort ikke kaster montøren tilbake til toppen av listen.
    const anchor = `flere-${section}`;
    return (
      <p id={anchor} className="scroll-mt-6 text-center">
        {total > current && (
          <Link
            href={`${moreHref(key, current, total)}#${anchor}`}
            className={`inline-flex min-h-11 items-center px-5 py-2.5 text-sm font-bold transition hover:brightness-105 ${
              surface === "paper" ? "field-sheet" : "field-card"
            }`}
          >
            {t("orders.fieldList.loadMore", {
              count: Math.min(LIST_PAGE_SIZE, total - current),
            })}
          </Link>
        )}
      </p>
    );
  };

  const todayLabel =
    formatDateLocalized(startOfToday, locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    }) || "";

  return (
    <div
      className={`min-h-screen ${DARK_APP} p-4 pb-32 sm:p-6 sm:pb-12`}
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <TodayWarmup orderIds={todayOrderIds} />

        {resolvedParams.claimed && (
          <CustomerToast message={t("orders.fieldList.claimed")} />
        )}

        {/* STATUSLINJE */}
        <header className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-signal px-2.5 text-2xs font-black uppercase tracking-[0.14em] text-ink">
              <Icon name="shield" className="h-3.5 w-3.5" />
              {t("orders.fieldList.onDuty")}
            </span>
            <FieldLiveStatus
              locale={locale}
              onlineLabel={t("orders.fieldList.liveOnline")}
              offlineLabel={t("orders.fieldList.liveOffline")}
            />
            <span className="inline-flex min-h-8 items-center gap-1.5 text-2xs font-bold text-paper/60">
              <Icon name="calendar" className="h-3.5 w-3.5" />
              {todayLabel}
            </span>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-black tracking-tight text-paper sm:text-3xl">
                {t("orders.fieldList.greeting", {
                  name: user.name || t("orders.detail.roleTechnician"),
                })}
              </h1>
              <p className="mt-1 flex items-center gap-1.5 text-xs font-bold text-paper/70">
                <Icon name="building" className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0">
                  {user.department
                    ? t("orders.fieldList.department", {
                        name: user.department.name,
                      })
                    : t("orders.fieldList.noDepartment")}
                </span>
              </p>
              <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold text-paper/70">
                <span>{t("orders.fieldList.todayCount", { count: todayTotal })}</span>
                <span aria-hidden className="text-paper/30">·</span>
                <span>{t("orders.fieldList.overdueCount", { count: overdueTotal })}</span>
                {routeKm !== null ? (
                  <>
                    <span aria-hidden className="text-paper/30">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Icon name="route" className="h-3.5 w-3.5" />
                      {t("orders.fieldList.routeDistance", {
                        distance: routeDistanceLabel,
                      })}
                    </span>
                  </>
                ) : todayTotal >= 2 ? (
                  <>
                    <span aria-hidden className="text-paper/30">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Icon name="route" className="h-3.5 w-3.5" />
                      {t("orders.fieldList.routePending")}
                    </span>
                  </>
                ) : null}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                href={refreshHref}
                aria-label={t("orders.fieldList.refresh")}
                title={t("orders.fieldList.refresh")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--field-line)] bg-field-card text-paper/80 shadow-sm transition hover:bg-surface/10"
              >
                <Icon name="sync" className="h-4 w-4" />
              </Link>
              <LogoutButton className="min-h-11 shrink-0 rounded-xl border border-[var(--field-line)] bg-field-card px-3 py-2 text-xs font-bold text-paper/85 shadow-sm transition hover:bg-surface/10 disabled:opacity-60">
                {t("orders.fieldList.logOut")}
              </LogoutButton>
            </div>
          </div>
        </header>

        <FieldModeStrip />

        {claimError && (
          <div
            role="alert"
            className="rounded-2xl border-2 border-risk/50 bg-risk/10 p-3 text-sm font-bold text-risk"
          >
            {claimError}
          </div>
        )}

        {/* NESTE JOBB – det viktigste valget på hele skjermen. */}
        {hero ? (
          <section className="field-hero relative overflow-hidden p-5 shadow-[0_24px_70px_rgba(0,0,0,0.35)] sm:p-6">
            <div
              aria-hidden
              className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-signal/15 blur-3xl"
            />
            <div className="relative">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-2xs font-black uppercase tracking-[0.28em] text-signal">
                    {t("orders.fieldList.nextJob")}
                  </p>
                  <p className="mt-1 text-xs font-bold text-paper/70">
                    {heroDateLabel}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="rounded-xl border border-signal/25 bg-field px-3 py-1.5 text-lg font-black leading-none text-signal">
                    {heroTime}
                  </span>
                  {heroIsToday && todayTotal > 0 && (
                    <FieldProgressRing
                      current={1}
                      total={todayTotal}
                      label={t("orders.fieldList.jobPosition", {
                        current: 1,
                        total: todayTotal,
                      })}
                    />
                  )}
                </div>
              </div>

              <h2 className="mt-4 text-2xl font-black leading-tight tracking-tight text-paper sm:text-3xl">
                <Link
                  href={heroHref}
                  className="inline-flex min-h-11 items-center rounded-lg underline-offset-4 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-field"
                >
                  {hero.title}
                </Link>
              </h2>
              <div className="mt-2">
                <StatusBadge status={hero.status} label={heroStatusLabel} />
              </div>
              <p className="mt-2 flex items-start gap-2 text-sm font-bold text-paper/90">
                <Icon
                  name="building"
                  className="mt-0.5 h-4 w-4 shrink-0 text-signal/80"
                />
                <span className="min-w-0">
                  {hero.customer?.name || t("orders.reportsPage.noCustomer")}
                </span>
              </p>
              {heroReference && (
                <p className="mt-1 flex items-center gap-2 text-xs font-bold text-paper/65">
                  <Icon name="file" className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t("orders.detail.reference")} {heroReference}
                  </span>
                </p>
              )}
              {heroOrderNumber && (
                <p className="mt-1 flex items-center gap-2 text-xs font-bold text-paper/65">
                  <Icon name="file" className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t("orders.list.orderNumber")} {heroOrderNumber}
                  </span>
                </p>
              )}
              {heroAddress?.query && (
                <p className="mt-1 flex items-start gap-2 text-sm font-medium text-paper/70">
                  <Icon name="pin" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0">{heroAddress.query}</span>
                </p>
              )}
              {hero.contact && (
                <p className="mt-1 flex items-center gap-2 text-xs font-medium text-paper/55">
                  <Icon name="user" className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0">{hero.contact.name}</span>
                </p>
              )}

              {heroDraft && (
                <Link
                  href={`/mine-oppdrag/${hero.id}/skjema/${heroDraft.templateId}`}
                  className="signal-button mt-3 w-fit gap-1.5 text-xs shadow-sm"
                >
                  <Icon name="pen" className="h-3.5 w-3.5" />
                  {t("orders.fieldList.draftBadge", { time: heroDraftTime })}
                  <span aria-hidden>·</span>
                  {t("orders.fieldList.draftContinue")}
                </Link>
              )}

              <div className="mt-5 space-y-2">
                <Link
                  href={heroHref}
                  className="field-cta w-full justify-between px-5 text-lg shadow-[0_16px_36px_rgba(217,255,67,0.16)]"
                >
                  <span>
                    {heroTemplateId
                      ? t("orders.fieldList.openJobDetails")
                      : t("orders.fieldList.openJob")}
                  </span>
                  <Icon
                    name="arrowRight"
                    className="h-6 w-6"
                    strokeWidth={2.2}
                  />
                </Link>

                {/* Hovedknappen åpner oppdraget: der ligger beskrivelse, utstyr
                    og tidligere rapporter. Skjemaet er en egen, sekundær vei. */}
                {heroFormHref && (
                  <Link
                    href={heroFormHref}
                    title={
                      heroDraft
                        ? t("orders.fieldList.continueForm")
                        : t("orders.fieldList.startForm")
                    }
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[var(--field-line)] bg-surface/5 px-4 text-sm font-black text-paper no-underline transition hover:border-signal/60 hover:bg-surface/10"
                  >
                    <Icon name="file" className="h-4 w-4" />
                    {t("orders.fieldList.toForm")}
                  </Link>
                )}

                {canUpdateStatus && heroVisit && (
                  <HeroStatusActions
                    workOrderId={hero.id}
                    visitId={heroVisit.id}
                    status={heroVisit.status}
                    canUpdate={canUpdateStatus}
                    labels={{
                      title: t("orders.fieldList.heroStatus.title"),
                      enRoute: t("orders.fieldList.heroStatus.enRoute"),
                      onSite: t("orders.fieldList.heroStatus.onSite"),
                      done: t("orders.fieldList.heroStatus.done"),
                      pending: t("orders.fieldList.heroStatus.pending"),
                      error: t("orders.fieldList.heroStatus.error"),
                      current: t("orders.fieldList.heroStatus.current"),
                      locked: t("orders.fieldList.heroStatus.locked"),
                    }}
                  />
                )}

                {heroTrackingActive && heroVisit && (
                  <LocationPingToggle
                    visitId={heroVisit.id}
                    autoStart
                    labels={{
                      start: t("tracking.field.start"),
                      stop: t("tracking.field.stop"),
                      sharing: t("tracking.field.sharing"),
                      denied: t("tracking.field.denied"),
                      unavailable: t("tracking.field.unavailable"),
                      error: t("tracking.field.error"),
                    }}
                  />
                )}

                <div className="flex gap-2">
                  {heroPhone && (
                    <a
                      href={`tel:${heroPhone}`}
                      aria-label={t("orders.fieldList.callPhone", {
                        phone: heroPhone,
                      })}
                      className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border border-[var(--field-line)] bg-surface/5 px-4 text-sm font-black text-paper transition hover:border-signal/60 hover:bg-surface/10"
                    >
                      <Icon name="phone" className="h-4 w-4" />
                      {t("orders.fieldList.call")}
                    </a>
                  )}
                  {heroHasMap && (
                    <NavigateLink
                      latitude={hero.latitude}
                      longitude={hero.longitude}
                      address={heroAddress?.address}
                      postalCode={heroAddress?.postalCode}
                      city={heroAddress?.city}
                      label={t("orders.fieldList.navigate")}
                      ariaLabel={t("orders.fieldList.navigateAria", {
                        address: heroAddress?.query || hero.title,
                      })}
                      newTabLabel={t("orders.fieldList.newTab")}
                      className="min-h-14 flex-1 justify-center rounded-2xl border border-[var(--field-line)] bg-surface/5 px-4 text-sm font-black text-paper no-underline hover:border-signal/60 hover:bg-surface/10"
                    />
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2">
                <FieldStatLink
                  href="#forfalt"
                  icon="alert"
                  value={overdueTotal}
                  label={t("orders.fieldList.priorityOverdueShort")}
                  tone={overdueTotal > 0 ? "risk" : "default"}
                />
                <FieldStatLink
                  href="#ledige"
                  icon="users"
                  value={unassignedTotal}
                  label={t("orders.fieldList.priorityAvailableShort")}
                  tone="signal"
                />
                <FieldStatLink
                  href="#senere"
                  icon="calendar"
                  value={todayTotal}
                  label={t("orders.fieldList.todayPageTitle")}
                />
              </div>
            </div>
          </section>
        ) : (
          <section className="field-card p-6">
            <p className="text-2xs font-black uppercase tracking-[0.28em] text-signal">
              {t("orders.fieldList.nextJob")}
            </p>
            <p className="mt-2 text-xl font-black text-paper">
              {t("orders.fieldList.heroEmpty")}
            </p>
            <p className="mt-1 text-sm font-medium text-paper/70">
              {t("orders.fieldList.heroEmptyHint")}
            </p>
          </section>
        )}

        {/* SENERE I DAG – kompakt forhåndsvisning. Full liste ligger i
            «Dagens kjøreliste» lenger ned, og helten er alltid utelatt. */}
        <PaperSheet
          id="senere-kort"
          title={t("orders.fieldList.laterToday")}
          count={todayRemainingCount}
          hint={t("orders.fieldList.laterPreviewHint")}
        >
          {todayRemainingCount === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm font-medium text-muted">
              {t("orders.fieldList.laterTodayEmpty")}
            </p>
          ) : (
            <div className="space-y-2">
              {laterTodayPreview.map((wo) => {
                const time = workOrderTimeLabel(wo, locale, timeLabels);
                return (
                  <Link
                    key={wo.id}
                    href={`/mine-oppdrag/${wo.id}`}
                    className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface/55 px-3 py-2 no-underline transition hover:bg-surface"
                  >
                    <span className="w-11 shrink-0 text-sm font-black tabular-nums text-ink">
                      {time}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-ink">
                        {wo.title}
                      </span>
                      {wo.customer?.name && (
                        <span className="block truncate text-2xs font-medium text-muted">
                          {wo.customer.name}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0">
                      <StatusBadge
                        status={wo.status}
                        label={displayStatusLabel(wo)}
                      />
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {todayRemainingCount > 0 ? (
              <span className="text-xs font-medium text-muted">
                {t("orders.fieldList.showingCount", {
                  shown: Math.min(
                    laterTodayPreview.length,
                    todayRemainingCount,
                  ),
                  total: todayRemainingCount,
                })}
              </span>
            ) : (
              <span aria-hidden />
            )}
            <a
              href="#senere"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface/60 px-3 text-sm font-bold text-ink no-underline transition hover:bg-surface"
            >
              {t("orders.fieldList.seeDay")}
              <Icon name="arrowRight" className="h-4 w-4" />
            </a>
          </div>
        </PaperSheet>

        {/* SØKEFELT */}
        <div className="field-card p-2">
          <form
            method="GET"
            action="/mine-oppdrag"
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              name="q"
              aria-label={t("orders.fieldList.search")}
              defaultValue={searchQuery}
              placeholder={t("orders.fieldList.searchPlaceholder")}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--field-line)] bg-field px-3 text-sm font-bold text-paper outline-none transition placeholder:text-paper/65! focus:border-signal"
            />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl bg-surface/10 px-5 text-sm font-bold text-paper transition hover:bg-surface/15"
            >
              <Icon name="search" className="h-4 w-4" />
              {t("orders.fieldList.search")}
            </button>
            {searchQuery && (
              <Link
                href="/mine-oppdrag"
                className="flex min-h-11 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--field-line)] px-4 text-sm font-bold text-paper/80 transition hover:bg-surface/10"
              >
                {t("orders.fieldList.reset")}
              </Link>
            )}
          </form>
        </div>

        {/* Tomtilstanden skal aldri påstå at det ikke finnes jobb når det
            ligger ledige oppdrag og venter på en montør. */}
        {assignedTotal === 0 && unassignedTotal > 0 && (
          <div className="field-card ring-1 ring-signal/40 p-4">
            <p className="text-sm font-bold text-signal">
              {t("orders.fieldList.assignedEmptyWithAvailable")}
            </p>
            {canClaim && (
              <a
                href="#ledige"
                className="signal-button mt-2 text-sm shadow-sm"
              >
                {t("orders.fieldList.takeWorkOrderCta")}
              </a>
            )}
          </div>
        )}

        {assignedTotal === 0 && unassignedTotal === 0 && (
          <div className="field-card p-4 text-center">
            <p className="text-sm italic text-paper/70">
              {t("orders.fieldList.noActive")}
            </p>
          </div>
        )}

        {/* PRIORITETSSTAKK: forfalt og ledige er kompakte mørke kort. */}
        <div className="space-y-6">
          <PrioritySection
            id="forfalt"
            title={t("orders.fieldList.priorityOverdueShort")}
            count={overdueTotal}
            empty={t("orders.fieldList.overdueEmpty")}
            tone="risk"
          >
            <div className="space-y-2">
              {overdueVisible.map((wo) => renderCard(wo, "overdue"))}
            </div>
            {loadMore("a", assignedLimit, overdueTotal, { section: "forfalt" })}
          </PrioritySection>

          <PrioritySection
            id="ledige"
            title={t("orders.fieldList.priorityAvailableShort")}
            count={unassignedTotal}
            empty={t("orders.fieldList.availableEmpty")}
            tone="signal"
          >
            <p className="px-1 text-xs font-medium text-paper/70">
              {t("orders.fieldList.availableDescription")}
            </p>
            <div className="space-y-2">
              {unassignedVisible.map((wo) => renderCard(wo, "available"))}
            </div>
            {loadMore("u", unassignedLimit, unassignedTotal, {
              section: "ledige",
            })}
          </PrioritySection>
        </div>

        {/* SENERE I DAG – papirark med resten av dagen og kommende jobber. */}
        <PaperSheet
          id="senere"
          title={t("orders.fieldList.laterTodayFull")}
          count={laterSheetCount}
          hint={t("orders.fieldList.laterTodayHint")}
        >
          {laterSheetCount === 0 ? (
            <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm font-medium text-muted">
              {t("orders.fieldList.laterEmpty")}
            </p>
          ) : (
            <div className="space-y-2">
              {todayAfterHero.map((wo) =>
                renderCard(wo, "default", "paper"),
              )}
              {laterAfterHero.map((wo) =>
                renderCard(wo, "default", "paper"),
              )}
            </div>
          )}
          {loadMore("a", assignedLimit, laterTotal, {
            surface: "paper",
            section: "senere",
          })}
        </PaperSheet>

        {/* HISTORIKK: fullførte oppdrag holdes utenfor prioritetsstakken. */}
        {completedTotal > 0 && (
          <PaperSheet
            id="historikk"
            title={t("orders.fieldList.historyTitle", {
              count: completedTotal,
            })}
          >
            <div className="space-y-2">
              {completedAssigned.map((wo) =>
                renderCard(wo, "history", "paper"),
              )}
            </div>
            {loadMore("h", historyLimit, completedTotal, {
              surface: "paper",
              section: "historikk",
            })}
          </PaperSheet>
        )}

        {calendarFeedEnabled && (
          <section aria-labelledby="kalenderabonnement">
            <h2
              id="kalenderabonnement"
              className="type-eyebrow px-1 text-paper/60"
            >
              {t("orders.fieldList.calendarFeedTitle")}
            </h2>
            <p className="mt-1 px-1 text-xs text-paper/60">
              {t("orders.fieldList.calendarFeedHint")}
            </p>
            <div className="mt-3 field-card p-4">
              <CalendarFeedSettings />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
