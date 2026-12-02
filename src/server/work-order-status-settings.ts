// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger.
import { WorkStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import {
  DEFAULT_WORK_ORDER_STATUS_CONFIG,
  isOpenStatus,
  setWorkOrderStatusConfig,
  statusCategory,
  statusKeysByCategory,
  type WorkOrderStatusCategory,
  type WorkOrderStatusConfig,
} from "@/lib/work-order-status";
import {
  can,
  fail,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

type StatusGlobal = typeof globalThis & {
  __fsmWorkOrderStatusCache?: {
    expiresAt: number;
    config: WorkOrderStatusConfig;
    defaultStatus: WorkStatus;
    customStatuses: WorkOrderCustomStatusRow[];
  };
};

const CACHE_TTL_MS = 10_000;

export type WorkOrderStatusRow = {
  status: WorkStatus;
  category: WorkOrderStatusCategory;
  sortOrder: number;
  isActive: boolean;
};

/** Én egendefinert status slik den vises i innstillinger og velgere. */
export type WorkOrderCustomStatusRow = {
  id: string;
  label: string;
  category: WorkOrderStatusCategory;
  sortOrder: number;
  isActive: boolean;
};

export type WorkOrderStatusSettingsView = {
  rows: WorkOrderStatusRow[];
  defaultStatus: WorkStatus;
  updatedAt: Date | null;
  customStatuses: WorkOrderCustomStatusRow[];
};

function defaults(): WorkOrderStatusSettingsView {
  return {
    rows: (Object.values(WorkStatus) as WorkStatus[])
      .map((status) => ({
        status,
        category: DEFAULT_WORK_ORDER_STATUS_CONFIG[status].category,
        sortOrder: DEFAULT_WORK_ORDER_STATUS_CONFIG[status].sortOrder,
        isActive: DEFAULT_WORK_ORDER_STATUS_CONFIG[status].isActive,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder),
    defaultStatus: "PENDING",
    updatedAt: null,
    customStatuses: [],
  };
}

/**
 * Leser alle egendefinerte statuser. Mangler tabellen (eldre database) eller
 * er den utilgjengelig, returneres en tom liste i stedet for å velte siden.
 */
async function loadCustomStatusRows(): Promise<WorkOrderCustomStatusRow[]> {
  try {
    const rows = await prisma.workOrderCustomStatus.findMany({
      orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    });
    return rows.map((row) => ({
      id: row.id,
      label: row.label,
      category: row.category as WorkOrderStatusCategory,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    }));
  } catch {
    return [];
  }
}

/**
 * Leser statusoppsettet med kort prosesscache. Faller tilbake til standard
 * dersom tabellen ikke er migrert eller midlertidig utilgjengelig.
 */
export async function loadWorkOrderStatusConfig(
  options: { fresh?: boolean } = {},
): Promise<WorkOrderStatusSettingsView> {
  const scope = globalThis as StatusGlobal;
  const cached = scope.__fsmWorkOrderStatusCache;
  if (!options.fresh && cached && cached.expiresAt > Date.now()) {
    return {
      ...defaults(),
      rows: (Object.values(WorkStatus) as WorkStatus[]).map((status) => ({
        status,
        category: cached.config[status].category,
        sortOrder: cached.config[status].sortOrder,
        isActive: cached.config[status].isActive,
      })),
      defaultStatus: cached.defaultStatus,
      customStatuses: cached.customStatuses,
    };
  }

  try {
    const [rows, settings, customStatuses] = await Promise.all([
      prisma.workOrderStatusSetting.findMany(),
      prisma.workOrderSettings.findUnique({ where: { id: "default" } }),
      loadCustomStatusRows(),
    ]);
    if (rows.length === 0) {
      const fallback = defaults();
      applyConfig(fallback.rows, fallback.defaultStatus);
      scope.__fsmWorkOrderStatusCache = {
        expiresAt: Date.now() + CACHE_TTL_MS,
        config: toConfig(fallback.rows),
        defaultStatus: fallback.defaultStatus,
        customStatuses,
      };
      return { ...fallback, customStatuses };
    }
    const mapped: WorkOrderStatusRow[] = rows.map((row) => ({
      status: row.status,
      category: row.category as WorkOrderStatusCategory,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    }));
    const view: WorkOrderStatusSettingsView = {
      rows: mapped.sort((a, b) => a.sortOrder - b.sortOrder),
      defaultStatus: settings?.defaultStatus ?? "PENDING",
      updatedAt: settings?.updatedAt ?? null,
      customStatuses,
    };
    applyConfig(view.rows, view.defaultStatus);
    scope.__fsmWorkOrderStatusCache = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      config: toConfig(view.rows),
      defaultStatus: view.defaultStatus,
      customStatuses: view.customStatuses,
    };
    return view;
  } catch {
    const fallback = defaults();
    applyConfig(fallback.rows, fallback.defaultStatus);
    return fallback;
  }
}

function toConfig(rows: WorkOrderStatusRow[]): WorkOrderStatusConfig {
  const config = { ...DEFAULT_WORK_ORDER_STATUS_CONFIG };
  for (const row of rows) {
    config[row.status] = {
      category: row.category,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    };
  }
  return config;
}

function applyConfig(
  rows: WorkOrderStatusRow[],
  defaultStatus: WorkStatus,
): void {
  setWorkOrderStatusConfig(toConfig(rows));
  // Standardstatusen brukes av createWorkOrder; den ligger i egen tabell.
  void defaultStatus;
}

export function invalidateWorkOrderStatusCache(): void {
  (globalThis as StatusGlobal).__fsmWorkOrderStatusCache = undefined;
}

export async function getWorkOrderStatusSettings(
  actor: ServiceActor | null | undefined,
): Promise<ServiceResult<WorkOrderStatusSettingsView>> {
  if (!canManageStatusSettings(actor)) return fail("forbidden");
  return ok(await loadWorkOrderStatusConfig({ fresh: true }));
}

export type SaveWorkOrderStatusInput = {
  defaultStatus: unknown;
  statuses: Array<{
    status: unknown;
    category: unknown;
    sortOrder: unknown;
    isActive: unknown;
  }>;
};

const CATEGORIES = new Set(["OPEN", "PLANNED", "CLOSED"]);
const ALL_STATUSES = new Set(Object.values(WorkStatus));

/** Lagrer funksjon, rekkefølge og aktivering for hver innebygde status. */
export async function saveWorkOrderStatusSettings(
  actor: ServiceActor | null | undefined,
  input: SaveWorkOrderStatusInput,
): Promise<ServiceResult<WorkOrderStatusSettingsView>> {
  if (!canManageStatusSettings(actor)) return fail("forbidden");

  const rows: WorkOrderStatusRow[] = [];
  for (const item of input.statuses) {
    const status = String(item.status ?? "");
    const category = String(item.category ?? "");
    if (!ALL_STATUSES.has(status as WorkStatus) || !CATEGORIES.has(category)) {
      return fail("invalid");
    }
    const sortOrder = Number.parseInt(String(item.sortOrder ?? "0"), 10);
    rows.push({
      status: status as WorkStatus,
      category: category as WorkOrderStatusCategory,
      sortOrder:
        Number.isFinite(sortOrder) && sortOrder >= 0
          ? Math.min(9999, sortOrder)
          : 0,
      isActive: item.isActive === true || item.isActive === "true" || item.isActive === "on",
    });
  }

  // Alle innebygde statuser må være med, ellers ville en manglende rad få
  // standardfunksjon og skjule en administrativ endring.
  if (rows.length !== ALL_STATUSES.size) return fail("invalid");
  if (!rows.some((row) => row.category === "OPEN")) return fail("invalid");
  if (!rows.some((row) => row.category === "CLOSED")) return fail("invalid");

  const defaultStatus = String(input.defaultStatus ?? "");
  if (!ALL_STATUSES.has(defaultStatus as WorkStatus)) return fail("invalid");
  const defaultCategory = rows.find((row) => row.status === defaultStatus)?.category;
  if (defaultCategory === "CLOSED") return fail("invalid");

  await prisma.$transaction(async (tx) => {
    for (const row of rows) {
      await tx.workOrderStatusSetting.upsert({
        where: { status: row.status },
        create: {
          status: row.status,
          category: row.category,
          sortOrder: row.sortOrder,
          isActive: row.isActive,
          updatedById: actor.id,
        },
        update: {
          category: row.category,
          sortOrder: row.sortOrder,
          isActive: row.isActive,
          updatedById: actor.id,
        },
      });
    }
    await tx.workOrderSettings.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        defaultStatus: defaultStatus as WorkStatus,
        updatedById: actor.id,
      },
      update: {
        defaultStatus: defaultStatus as WorkStatus,
        updatedById: actor.id,
      },
    });
    await audit(tx, {
      entityType: "WorkOrderSettings",
      entityId: "default",
      action: "Oppdaterte oppdragsstatuser og lukkefunksjon",
      actor: toAuditActor(actor),
      metadata: {
        defaultStatus,
        categories: Object.fromEntries(rows.map((row) => [row.status, row.category])),
        active: rows.filter((row) => row.isActive).map((row) => row.status),
      },
    });
  });

  invalidateWorkOrderStatusCache();
  return ok(await loadWorkOrderStatusConfig({ fresh: true }));
}

export async function resetWorkOrderStatusSettings(
  actor: ServiceActor | null | undefined,
): Promise<ServiceResult<WorkOrderStatusSettingsView>> {
  const view = defaults();
  return saveWorkOrderStatusSettings(actor, {
    defaultStatus: view.defaultStatus,
    statuses: view.rows.map((row) => ({
      status: row.status,
      category: row.category,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    })),
  });
}

/** Standardstatus for nye oppdrag, med fallback til PENDING. */
export async function getDefaultWorkOrderStatus(): Promise<WorkStatus> {
  const view = await loadWorkOrderStatusConfig();
  return view.defaultStatus;
}

// ---------------------------------------------------------------------------
// Egendefinerte statuser
// ---------------------------------------------------------------------------

/**
 * En egen status er et visningslag: den har alltid en kategori, og når den
 * velges skrives den innebygde statusen som hører til kategorien. Denne
 * oversettelsen er ren og testbar.
 */
const CUSTOM_CATEGORY_FALLBACK_STATUS: Record<
  WorkOrderStatusCategory,
  WorkStatus
> = {
  OPEN: "OPEN",
  PLANNED: "PLANNED",
  // En lukket egen status fullfører oppdraget. Kansellering er en egen,
  // bekreftet handling og skal aldri kunne skje ved et uhell via en etikett.
  CLOSED: "COMPLETED",
};

/**
 * Hvilken innebygd status en egen status skal skrive.
 *
 * Har oppdraget allerede en status i samme kategori, beholder vi den. Da
 * beholder et oppdrag som står i WAITING («venter») den presise interne
 * statusen når brukeren velger en egen etikett i samme kategori.
 */
export function statusForCustomCategory(
  category: WorkOrderStatusCategory,
  currentStatus: WorkStatus,
): WorkStatus {
  if (statusCategory(currentStatus) === category) return currentStatus;
  return CUSTOM_CATEGORY_FALLBACK_STATUS[category];
}

export type ParsedStatusSelection =
  | { kind: "builtin"; status: WorkStatus }
  | { kind: "custom"; customStatusId: string };

const CUSTOM_VALUE_PREFIX = "custom:";

/**
 * Leser verdien fra statusvelgeren. Innebygde statuser sendes som sin egen
 * enum-verdi; egne statuser sendes som `custom:<id>`. Da holder det med ett
 * skjema felt, og serveren kan aldri få en enum-status og en egen status som
 * peker på hver sin kategori.
 */
export function parseStatusSelection(
  raw: unknown,
): ParsedStatusSelection | null {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return null;
  if (value.startsWith(CUSTOM_VALUE_PREFIX)) {
    const customStatusId = value.slice(CUSTOM_VALUE_PREFIX.length).trim();
    return customStatusId ? { kind: "custom", customStatusId } : null;
  }
  return ALL_STATUSES.has(value as WorkStatus)
    ? { kind: "builtin", status: value as WorkStatus }
    : null;
}

export type StatusSelectionResolution =
  | {
      ok: true;
      status: WorkStatus;
      customStatusId: string | null;
      customStatusLabel: string | null;
    }
  | { ok: false; reason: "invalid" | "inactive" };

/**
 * Validerer et statusvalg mot databasen. Egne statuser er globale, så det er
 * nok at statusen finnes og er aktiv; avdelingssperren håndheves på oppdraget.
 */
export async function resolveWorkOrderStatusSelection(
  raw: unknown,
  currentStatus: WorkStatus,
): Promise<StatusSelectionResolution> {
  const parsed = parseStatusSelection(raw);
  if (!parsed) return { ok: false, reason: "invalid" };
  if (parsed.kind === "builtin") {
    return {
      ok: true,
      status: parsed.status,
      customStatusId: null,
      customStatusLabel: null,
    };
  }

  const custom = await prisma.workOrderCustomStatus.findUnique({
    where: { id: parsed.customStatusId },
    select: { id: true, label: true, category: true, isActive: true },
  });
  if (!custom) return { ok: false, reason: "invalid" };
  if (!custom.isActive) return { ok: false, reason: "inactive" };

  return {
    ok: true,
    status: statusForCustomCategory(
      custom.category as WorkOrderStatusCategory,
      currentStatus,
    ),
    customStatusId: custom.id,
    customStatusLabel: custom.label,
  };
}

/** Egne statuser som kan tilbys for et oppdrag i en gitt tilstand. */
export function selectableCustomStatuses(
  from: WorkStatus,
  isAdmin: boolean,
  statuses: WorkOrderCustomStatusRow[],
): WorkOrderCustomStatusRow[] {
  if (!isOpenStatus(from) && !isAdmin) return [];
  return statuses.filter((row) => row.isActive);
}

/**
 * Teksten som skal vises for et oppdrag: eget navn når det er satt, ellers
 * den oversatte innebygde statusen. Fargen/ikonet styres fortsatt av enum.
 */
export function workOrderStatusDisplayLabel(
  status: WorkStatus,
  customStatus: { label: string } | null | undefined,
  translate: (status: WorkStatus) => string,
): string {
  const label = customStatus?.label.trim();
  return label ? label : translate(status);
}

function canManageStatusSettings(
  actor: ServiceActor | null | undefined,
): actor is ServiceActor {
  return Boolean(
    actor?.isActive &&
      (can(actor, "settings.manage") || actor.role === "ADMIN"),
  );
}

export type CreateCustomStatusInput = {
  label: unknown;
  category: unknown;
  sortOrder: unknown;
};

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/** Oppretter en egen status. Navnet trimmes og må være unikt. */
export async function createWorkOrderCustomStatus(
  actor: ServiceActor | null | undefined,
  input: CreateCustomStatusInput,
): Promise<ServiceResult<WorkOrderCustomStatusRow>> {
  if (!canManageStatusSettings(actor)) return fail("forbidden");

  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!label || label.length > 60) return fail("invalid");
  const category = String(input.category ?? "");
  if (!CATEGORIES.has(category)) return fail("invalid");
  const parsedSortOrder = Number.parseInt(String(input.sortOrder ?? "0"), 10);
  const sortOrder =
    Number.isFinite(parsedSortOrder) && parsedSortOrder >= 0
      ? Math.min(9999, parsedSortOrder)
      : 0;

  const duplicate = await prisma.workOrderCustomStatus.findFirst({
    where: { label: { equals: label, mode: "insensitive" } },
    select: { id: true },
  });
  if (duplicate) return fail("conflict");

  let created: {
    id: string;
    label: string;
    category: WorkOrderStatusCategory;
    sortOrder: number;
    isActive: boolean;
  };
  try {
    created = await prisma.$transaction(async (tx) => {
      const row = await tx.workOrderCustomStatus.create({
        data: {
          label,
          category: category as WorkOrderStatusCategory,
          sortOrder,
        },
      });
      await audit(tx, {
        entityType: "WorkOrderCustomStatus",
        entityId: row.id,
        action: "Opprettet egen oppdragsstatus",
        actor: toAuditActor(actor),
        metadata: { label: row.label, category: row.category, sortOrder },
      });
      return row;
    });
  } catch (error) {
    // Unik-indeksen er siste skanse ved samtidige opprettelser.
    if (isUniqueViolation(error)) return fail("conflict");
    throw error;
  }

  invalidateWorkOrderStatusCache();
  return ok({
    id: created.id,
    label: created.label,
    category: created.category as WorkOrderStatusCategory,
    sortOrder: created.sortOrder,
    isActive: created.isActive,
  });
}

/**
 * Aktiverer eller deaktiverer en egen status.
 *
 * Oppdrag som allerede bruker statusen beholder navnet; den skjules bare fra
 * velgeren. Historikken skal ikke endres av en innstilling.
 */
export async function setWorkOrderCustomStatusActive(
  actor: ServiceActor | null | undefined,
  id: unknown,
  isActive: unknown,
): Promise<ServiceResult<WorkOrderCustomStatusRow>> {
  if (!canManageStatusSettings(actor)) return fail("forbidden");

  const customStatusId = typeof id === "string" ? id.trim() : "";
  if (!customStatusId) return fail("invalid");
  const nextActive = isActive === true || isActive === "true" || isActive === "on";

  const existing = await prisma.workOrderCustomStatus.findUnique({
    where: { id: customStatusId },
    select: { id: true, label: true },
  });
  if (!existing) return fail("not_found");

  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.workOrderCustomStatus.update({
      where: { id: customStatusId },
      data: { isActive: nextActive },
    });
    await audit(tx, {
      entityType: "WorkOrderCustomStatus",
      entityId: updated.id,
      action: nextActive
        ? "Aktiverte egen oppdragsstatus"
        : "Deaktiverte egen oppdragsstatus",
      actor: toAuditActor(actor),
      metadata: { label: updated.label, isActive: nextActive },
    });
    return updated;
  });

  invalidateWorkOrderStatusCache();
  return ok({
    id: row.id,
    label: row.label,
    category: row.category as WorkOrderStatusCategory,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
  });
}

/** Alle statuser i en kategori, brukt av lister og filtre. */
export function workOrderStatusesInCategory(
  category: WorkOrderStatusCategory,
): WorkStatus[] {
  return statusKeysByCategory(category);
}
