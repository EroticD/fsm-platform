import { LIMITS, cleanText } from "@/lib/sanitize";

/**
 * Felles, rene regler for masseoperasjoner (OPS-07).
 *
 * Modulen har ingen Prisma-, økt- eller Next-avhengigheter, slik at både
 * klientkomponenten (handlingsvalg og forhåndsvisning) og tjenestelaget på
 * serveren bruker nøyaktig samme oppsett av hvilke handlinger som finnes,
 * hvilke verdier som er lovlige og hvordan en enkelt rad vurderes.
 *
 * Tilgang til databasen og autorisasjon ligger i `src/server/bulk-operations.ts`.
 */

export const BULK_ENTITIES = ["customer", "equipment", "workOrder"] as const;
export type BulkEntity = (typeof BULK_ENTITIES)[number];

export const BULK_ACTIONS = [
  "archive",
  "restore",
  "assign",
  "addTags",
  "removeTags",
  "status",
  "priority",
] as const;
export type BulkAction = (typeof BULK_ACTIONS)[number];

/**
 * Hvilke handlinger som gir mening per entitet, ut fra feltene som faktisk
 * finnes i datamodellen:
 * - Kunde: arkiv/gjenoppretting (myk sletting) og ansvarlig montør.
 * - Utstyr (Product): arkiv/gjenoppretting/status og prioritet (criticality).
 * - Oppdrag: arkiv/gjenoppretting, montør, tags og status.
 *
 * Tags finnes bare på WorkOrder, og utstyr har ingen eier felt; derfor er de
 * handlingene bevisst ikke tilgjengelige for de andre entitetene.
 */
export const BULK_ACTIONS_BY_ENTITY: Record<
  BulkEntity,
  readonly BulkAction[]
> = {
  customer: ["archive", "restore", "assign"],
  equipment: ["archive", "restore", "status", "priority"],
  workOrder: ["archive", "restore", "assign", "addTags", "removeTags", "status"],
};

export const EQUIPMENT_STATUS_VALUES = [
  "ACTIVE",
  "OUT_OF_SERVICE",
  "RETIRED",
] as const;
export type EquipmentStatusValue = (typeof EQUIPMENT_STATUS_VALUES)[number];

/** Samme verdier som WorkStatus-enumet i Prisma. */
export const WORK_STATUS_VALUES = [
  "OPEN",
  "PENDING",
  "PLANNED",
  "WAITING",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;
export type WorkStatusValue = (typeof WORK_STATUS_VALUES)[number];

export const BULK_PRIORITY_VALUES = [1, 2, 3] as const;
export type BulkPriorityValue = (typeof BULK_PRIORITY_VALUES)[number];

export const BULK_MAX_ROWS = 100;
export const BULK_MAX_TAGS = 20;

export type BulkErrorCode =
  | "bulk.errors.invalidRequest"
  | "bulk.errors.unsupportedAction"
  | "bulk.errors.tooManyRows"
  | "bulk.errors.missingValue"
  | "bulk.errors.invalidStatus"
  | "bulk.errors.invalidPriority"
  | "bulk.errors.missingTags"
  | "bulk.errors.tooManyTags"
  | "bulk.errors.invalidTechnician"
  | "bulk.errors.unknownTag";

export const BULK_REJECT_REASONS = [
  "not_found",
  "forbidden",
  "legal_hold",
  "locked",
  "not_archived",
  "invalid_technician",
  "unknown_tag",
  "conflict",
  "unsupported",
  "error",
] as const;
export type BulkRejectReason = (typeof BULK_REJECT_REASONS)[number];

/** Stabile handlingskoder for revisjonsloggen (hash-kjeden). */
export const BULK_ACTION_CODES = {
  customer: {
    archive: "bulk.customer.archived",
    restore: "bulk.customer.restored",
    assign: "bulk.customer.assigned",
  },
  equipment: {
    archive: "bulk.equipment.archived",
    restore: "bulk.equipment.restored",
    status: "bulk.equipment.status.changed",
    priority: "bulk.equipment.priority.changed",
  },
  workOrder: {
    archive: "bulk.workorder.archived",
    restore: "bulk.workorder.restored",
    assign: "bulk.workorder.assigned",
    addTags: "bulk.workorder.tags.added",
    removeTags: "bulk.workorder.tags.removed",
    status: "bulk.workorder.status.changed",
  },
} as const satisfies Record<BulkEntity, Partial<Record<BulkAction, string>>>;

export function bulkActionCode(
  entity: BulkEntity,
  action: BulkAction,
): string {
  const codes = BULK_ACTION_CODES[entity] as Partial<
    Record<BulkAction, string>
  >;
  return codes[action] ?? `bulk.${entity}.${action}`;
}

export type BulkRequest = {
  entity: BulkEntity;
  action: BulkAction;
  ids: string[];
  value: string | null;
  tags: string[];
};

export type NormalizeBulkResult =
  | { ok: true; request: BulkRequest }
  | { ok: false; code: BulkErrorCode };

function isBulkEntity(value: unknown): value is BulkEntity {
  return (
    typeof value === "string" &&
    (BULK_ENTITIES as readonly string[]).includes(value)
  );
}

function isBulkAction(value: unknown): value is BulkAction {
  return (
    typeof value === "string" &&
    (BULK_ACTIONS as readonly string[]).includes(value)
  );
}

export function isActionAllowedForEntity(
  entity: BulkEntity,
  action: BulkAction,
): boolean {
  return BULK_ACTIONS_BY_ENTITY[entity].includes(action);
}

/**
 * Validerer og normaliserer en rå forespørsel fra klienten.
 *
 * Id-er renses og dedupliseres (rekkefølgen bevares), og verdien valideres mot
 * entitetens faktiske enum/område. Ukjente kombinasjoner av entitet og handling
 * avvises med en egen kode, slik at UI-et kan vise en presis melding.
 */
export function normalizeBulkRequest(input: unknown): NormalizeBulkResult {
  const raw =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;
  if (!raw) return { ok: false, code: "bulk.errors.invalidRequest" };

  const entity = raw.entity;
  const action = raw.action;
  if (!isBulkEntity(entity) || !isBulkAction(action)) {
    return { ok: false, code: "bulk.errors.invalidRequest" };
  }
  if (!isActionAllowedForEntity(entity, action)) {
    return { ok: false, code: "bulk.errors.unsupportedAction" };
  }

  const rawIds = Array.isArray(raw.ids) ? raw.ids : [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const value of rawIds) {
    const id = cleanText(value, { maxLength: LIMITS.line });
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  if (ids.length > BULK_MAX_ROWS) {
    return { ok: false, code: "bulk.errors.tooManyRows" };
  }
  if (ids.length === 0) {
    return { ok: false, code: "bulk.errors.invalidRequest" };
  }

  if (action === "assign") {
    const value = cleanText(raw.value, { maxLength: LIMITS.line });
    if (!value) return { ok: false, code: "bulk.errors.missingValue" };
    return {
      ok: true,
      request: { entity, action, ids, value, tags: [] },
    };
  }

  if (action === "status") {
    const value = cleanText(raw.value, { maxLength: 40 });
    const allowed: readonly string[] =
      entity === "equipment" ? EQUIPMENT_STATUS_VALUES : WORK_STATUS_VALUES;
    if (!allowed.includes(value)) {
      return { ok: false, code: "bulk.errors.invalidStatus" };
    }
    return {
      ok: true,
      request: { entity, action, ids, value, tags: [] },
    };
  }

  if (action === "priority") {
    const parsed = Number(cleanText(raw.value, { maxLength: 10 }));
    if (
      !Number.isInteger(parsed) ||
      !(BULK_PRIORITY_VALUES as readonly number[]).includes(parsed)
    ) {
      return { ok: false, code: "bulk.errors.invalidPriority" };
    }
    return {
      ok: true,
      request: { entity, action, ids, value: String(parsed), tags: [] },
    };
  }

  if (action === "addTags" || action === "removeTags") {
    const rawTags = Array.isArray(raw.tags) ? raw.tags : [];
    const seenTags = new Set<string>();
    const tags: string[] = [];
    for (const value of rawTags) {
      const name = cleanText(value, { maxLength: LIMITS.short });
      if (!name || seenTags.has(name)) continue;
      seenTags.add(name);
      tags.push(name);
    }
    if (tags.length === 0) {
      return { ok: false, code: "bulk.errors.missingTags" };
    }
    if (tags.length > BULK_MAX_TAGS) {
      return { ok: false, code: "bulk.errors.tooManyTags" };
    }
    return {
      ok: true,
      request: { entity, action, ids, value: null, tags },
    };
  }

  return {
    ok: true,
    request: { entity, action, ids, value: null, tags: [] },
  };
}

// ---------------------------------------------------------------------------
// Radvurdering (ren funksjon, testbar uten database)
// ---------------------------------------------------------------------------

export type BulkCustomerRow = {
  kind: "customer";
  id: string;
  label: string;
  inScope: boolean;
  deletedAt: Date | null;
  responsibleTechnicianId: string | null;
};

export type BulkEquipmentRow = {
  kind: "equipment";
  id: string;
  label: string;
  inScope: boolean;
  status: string;
  criticality: number;
};

export type BulkWorkOrderRow = {
  kind: "workOrder";
  id: string;
  label: string;
  inScope: boolean;
  status: string;
  deletedAt: Date | null;
  legalHold: boolean;
  hasReportLegalHold: boolean;
  departmentId: string;
  customerId: string | null;
  tagNames: string[];
  technicianIds: string[];
};

export type BulkRowSnapshot =
  | BulkCustomerRow
  | BulkEquipmentRow
  | BulkWorkOrderRow;

export type BulkPlanContext = {
  isAdmin: boolean;
  /** Statuser som er konfigurert som lukket historikk i denne installasjonen. */
  closedStatuses: readonly string[];
  canEditWorkOrders: boolean;
  /** Oppslagsrad for teknikeren som tildeles (allerede validert av serveren). */
  technician: { id: string; departmentId: string | null } | null;
};

export type BulkRowChanges = Record<string, string | number | boolean | null>;

export type BulkRowDecision =
  | { outcome: "ok"; changes: BulkRowChanges }
  | { outcome: "unchanged"; changes: BulkRowChanges }
  | { outcome: "rejected"; reason: BulkRejectReason };

function applied(changes: BulkRowChanges): BulkRowDecision {
  return { outcome: "ok", changes };
}

function unchanged(): BulkRowDecision {
  return { outcome: "unchanged", changes: {} };
}

function rejected(reason: BulkRejectReason): BulkRowDecision {
  return { outcome: "rejected", reason };
}

/**
 * Avgjør om én rad kan endres, allerede har ønsket tilstand, eller må avvises.
 *
 * Funksjonen muterer ingenting og gjør ingen oppslag. Serveren bygger
 * `inScope` (avdeling/kundetilhørighet) og slår opp tekniker/tags først, og
 * kjører deretter samme vurdering på nytt inne i transaksjonen for raden.
 */
export function planBulkRow(
  request: BulkRequest,
  row: BulkRowSnapshot | null | undefined,
  context: BulkPlanContext,
): BulkRowDecision {
  if (!row) return rejected("not_found");
  if (!row.inScope) return rejected("forbidden");

  if (request.entity === "customer") {
    if (row.kind !== "customer") return rejected("error");

    switch (request.action) {
      case "archive":
        if (row.deletedAt) return unchanged();
        return applied({ archived: true });
      case "restore":
        if (!row.deletedAt) return unchanged();
        return applied({ archived: false });
      case "assign":
        if (!request.value) return rejected("unsupported");
        if (row.responsibleTechnicianId === request.value) return unchanged();
        return applied({ responsibleTechnicianId: request.value });
      default:
        return rejected("unsupported");
    }
  }

  if (request.entity === "equipment") {
    if (row.kind !== "equipment") return rejected("error");

    switch (request.action) {
      case "archive":
        if (row.status === "RETIRED") return unchanged();
        return applied({ status: "RETIRED" });
      case "restore":
        if (row.status === "ACTIVE") return unchanged();
        if (row.status === "RETIRED") return applied({ status: "ACTIVE" });
        return rejected("not_archived");
      case "status":
        if (!request.value) return rejected("unsupported");
        if (row.status === request.value) return unchanged();
        return applied({ status: request.value });
      case "priority": {
        const priority = Number(request.value);
        if (!Number.isInteger(priority)) return rejected("unsupported");
        if (row.criticality === priority) return unchanged();
        return applied({ criticality: priority });
      }
      default:
        return rejected("unsupported");
    }
  }

  if (request.entity === "workOrder") {
    if (row.kind !== "workOrder") return rejected("error");

    const closed = context.closedStatuses.includes(row.status);

    switch (request.action) {
      case "archive":
        if (row.deletedAt) return unchanged();
        if (row.legalHold || row.hasReportLegalHold) {
          return rejected("legal_hold");
        }
        if (closed && !context.isAdmin) return rejected("locked");
        return applied({ archived: true });
      case "restore":
        if (!row.deletedAt) return unchanged();
        return applied({ archived: false });
      case "assign": {
        if (row.deletedAt) return rejected("forbidden");
        if (row.legalHold) return rejected("legal_hold");
        if (closed) return rejected("locked");
        const technician = context.technician;
        if (!technician) return rejected("invalid_technician");
        if (technician.departmentId !== row.departmentId) {
          return rejected("invalid_technician");
        }
        if (row.technicianIds.includes(technician.id)) return unchanged();
        return applied({ technicianId: technician.id });
      }
      case "addTags": {
        if (row.deletedAt) return rejected("forbidden");
        if (row.legalHold) return rejected("legal_hold");
        if (closed) return rejected("locked");
        const missing = request.tags.filter(
          (tag) => !row.tagNames.includes(tag),
        );
        if (missing.length === 0) return unchanged();
        return applied({ addTags: missing.join(", ") });
      }
      case "removeTags": {
        if (row.deletedAt) return rejected("forbidden");
        if (row.legalHold) return rejected("legal_hold");
        if (closed) return rejected("locked");
        const present = request.tags.filter((tag) =>
          row.tagNames.includes(tag),
        );
        if (present.length === 0) return unchanged();
        return applied({ removeTags: present.join(", ") });
      }
      case "status": {
        if (!request.value) return rejected("unsupported");
        if (row.deletedAt) return rejected("forbidden");
        if (row.legalHold) return rejected("legal_hold");
        if (row.status === request.value) return unchanged();
        if (closed) return rejected("locked");
        if (request.value === "CANCELLED" && !context.canEditWorkOrders) {
          return rejected("forbidden");
        }
        return applied({ status: request.value });
      }
      default:
        return rejected("unsupported");
    }
  }

  return rejected("unsupported");
}

export type BulkRowOutcome = "ok" | "unchanged" | "rejected";

export type BulkRowResult = {
  id: string;
  label: string;
  outcome: BulkRowOutcome;
  reason?: BulkRejectReason;
  changes?: BulkRowChanges;
};

export type BulkPreview = {
  entity: BulkEntity;
  action: BulkAction;
  value: string | null;
  tags: string[];
  total: number;
  affected: number;
  unchanged: number;
  rejected: number;
  rows: BulkRowResult[];
};

export type BulkExecutionResult = {
  entity: BulkEntity;
  action: BulkAction;
  value: string | null;
  tags: string[];
  total: number;
  succeeded: number;
  unchanged: number;
  rejected: number;
  rows: BulkRowResult[];
};

export type BulkActionResponse<T> =
  | { ok: true; data: T }
  | { ok: false; code: string };

export type BulkActionOptions = {
  entity: BulkEntity;
  actions: readonly BulkAction[];
  assignees: Array<{ id: string; name: string | null }>;
  tags: Array<{ id: string; name: string }>;
};
