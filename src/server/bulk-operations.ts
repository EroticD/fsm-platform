// i18n-ignore-file: revisjonshandlinger lagres som stabile norske data og
// oversettes ved visning i audit-actions.ts. Varseltekstene følger mønsteret
// fra work-orders.ts (dedupe-nøkler og href er stabile data).
import type {
  EquipmentStatus,
  Prisma,
  WorkStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  audit,
  auditStandalone,
  auditRequestContext,
  type AuditRequestContext,
} from "@/lib/audit";
import { staffWhere } from "@/lib/access";
import { isClosedStatus } from "@/lib/work-order-status";
import { closeWorkOrderState } from "@/lib/work-order-status-action";
import { logServerError } from "@/lib/log-context";
import {
  bulkActionCode,
  normalizeBulkRequest,
  planBulkRow,
  WORK_STATUS_VALUES,
  type BulkCustomerRow,
  type BulkEntity,
  type BulkEquipmentRow,
  type BulkExecutionResult,
  type BulkPlanContext,
  type BulkPreview,
  type BulkRequest,
  type BulkRowDecision,
  type BulkRowResult,
  type BulkRowSnapshot,
  type BulkWorkOrderRow,
  type BulkAction,
} from "@/lib/bulk-operations";
import { notifyUser } from "./notifications";
import { enqueueWorkOrderAssignedEmail } from "./email-outbox";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceFailure,
  type ServiceResult,
} from "./actor";

/**
 * Masseoperasjoner for kunder, utstyr og oppdrag (OPS-07).
 *
 * All autorisasjon skjer her på serveren: først en overordnet rettighetsvurdering
 * for entitet + handling, deretter en scope-vurdering per rad (avdeling for
 * oppdrag, slettet kunde for utstyr). Ugyldige, ukjente eller utilgjengelige
 * rader avslås per rad, slik at resten av utvalget fortsatt kan fullføres.
 *
 * Hver endring skrives i samme transaksjon som revisjonsraden, med en egen
 * stabil actionCode for masseoperasjoner. Avviste rader logges med
 * outcome: DENIED (eller ERROR ved teknisk feil), og uendrede rader er
 * idempotente og logges ikke.
 */

type Db = Prisma.TransactionClient;

type TechnicianInfo = {
  id: string;
  name: string | null;
  email: string | null;
  locale: string | null;
  departmentId: string | null;
};

type PlannedRow = {
  id: string;
  label: string;
  snapshot: BulkRowSnapshot | null;
  decision: BulkRowDecision;
};

type CustomerRaw = {
  id: string;
  name: string;
  deletedAt: Date | null;
  responsibleTechnicianId: string | null;
};

type EquipmentRaw = {
  id: string;
  model: string;
  status: EquipmentStatus;
  criticality: number;
  customer: { deletedAt: Date | null };
};

type WorkOrderRaw = {
  id: string;
  title: string;
  status: WorkStatus;
  deletedAt: Date | null;
  legalHold: boolean;
  departmentId: string;
  customerId: string | null;
  department: { isActive: boolean };
  tags: Array<{ name: string }>;
  technicians: Array<{ id: string }>;
  reports: Array<{ id: string }>;
};

function entityTypeFor(entity: BulkEntity): "Customer" | "Product" | "WorkOrder" {
  if (entity === "customer") return "Customer";
  if (entity === "equipment") return "Product";
  return "WorkOrder";
}

function entityNoun(entity: BulkEntity): string {
  if (entity === "customer") return "kunde";
  if (entity === "equipment") return "utstyr";
  return "oppdrag";
}

/**
 * Overordnet rettighetsvurdering. Speiler enkelthandlingenes regler:
 * - Kunde: arkiv/gjenoppretting er administrator-only (som delete/restoreCustomer),
 *   tildeling krever customers.manage.
 * - Utstyr: alt krever equipment.manage (som updateEquipment).
 * - Oppdrag: arkiv krever workorders.delete, gjenoppretting er admin-only,
 *   tildeling krever workorders.assign, tags krever workorders.edit og
 *   status krever workorders.update.
 */
function checkPermission(
  actor: ServiceActor,
  entity: BulkEntity,
  action: BulkAction,
): ServiceFailure | null {
  if (!actor?.isActive) return fail("forbidden");

  if (entity === "customer") {
    if (action === "archive" || action === "restore") {
      return isAdminActor(actor) ? null : fail("forbidden");
    }
    if (action === "assign") {
      return can(actor, "customers.manage") ? null : fail("forbidden");
    }
    return fail("forbidden");
  }

  if (entity === "equipment") {
    return can(actor, "equipment.manage") ? null : fail("forbidden");
  }

  if (action === "archive") {
    return can(actor, "workorders.delete") ? null : fail("forbidden");
  }
  if (action === "restore") {
    return isAdminActor(actor) ? null : fail("forbidden");
  }
  if (action === "assign") {
    return can(actor, "workorders.assign") ? null : fail("forbidden");
  }
  if (action === "addTags" || action === "removeTags") {
    return can(actor, "workorders.edit") ? null : fail("forbidden");
  }
  if (action === "status") {
    return can(actor, "workorders.update") ? null : fail("forbidden");
  }
  return fail("forbidden");
}

function closedStatuses(): string[] {
  return WORK_STATUS_VALUES.filter((status) =>
    isClosedStatus(status as WorkStatus),
  );
}

async function loadCustomerRows(
  db: Db,
  ids: string[],
): Promise<CustomerRaw[]> {
  if (ids.length === 0) return [];
  return db.customer.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      deletedAt: true,
      responsibleTechnicianId: true,
    },
  });
}

async function loadEquipmentRows(
  db: Db,
  ids: string[],
): Promise<EquipmentRaw[]> {
  if (ids.length === 0) return [];
  return db.product.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      model: true,
      status: true,
      criticality: true,
      customer: { select: { deletedAt: true } },
    },
  });
}

async function loadWorkOrderRows(
  db: Db,
  ids: string[],
): Promise<WorkOrderRaw[]> {
  if (ids.length === 0) return [];
  return db.workOrder.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      title: true,
      status: true,
      deletedAt: true,
      legalHold: true,
      departmentId: true,
      customerId: true,
      department: { select: { isActive: true } },
      tags: { select: { name: true } },
      technicians: { select: { id: true } },
      reports: {
        where: { legalHold: true },
        select: { id: true },
        take: 1,
      },
    },
  });
}

function customerSnapshot(
  action: BulkAction,
  row: CustomerRaw,
): BulkCustomerRow {
  // Kunder er ikke avdelingssperret i dagens kundeliste. En mykt slettet kunde
  // er bare synlig i administratorens arkiv; tildeling av ansvarlig skal
  // aldri treffe en slettet kunde, mens arkiv/gjenoppretting håndterer
  // tilstanden i selve planen (idempotent).
  const inScope = action === "assign" ? row.deletedAt === null : true;
  return {
    kind: "customer",
    id: row.id,
    label: row.name,
    inScope,
    deletedAt: row.deletedAt,
    responsibleTechnicianId: row.responsibleTechnicianId,
  };
}

function equipmentSnapshot(
  row: EquipmentRaw,
): BulkEquipmentRow {
  return {
    kind: "equipment",
    id: row.id,
    label: row.model,
    // Samme scope som equipmentScopeFor: utstyr hos en mykt slettet kunde er
    // ikke synlig eller redigerbart.
    inScope: row.customer.deletedAt === null,
    status: row.status,
    criticality: row.criticality,
  };
}

function workOrderBaseScope(
  actor: ServiceActor,
  row: WorkOrderRaw,
): boolean {
  if (!actor.isActive) return false;
  if (actor.role === "ADMIN") return true;
  if (actor.role === "CUSTOMER") {
    return Boolean(actor.customerId && actor.customerId === row.customerId);
  }
  if (!actor.departmentId) return false;
  return row.departmentId === actor.departmentId && row.department.isActive;
}

function workOrderSnapshot(
  actor: ServiceActor,
  action: BulkAction,
  row: WorkOrderRaw,
): BulkWorkOrderRow {
  const base = workOrderBaseScope(actor, row);
  // Arkiv og gjenoppretting må kunne se raden selv om deletedAt er satt;
  // tilstanden håndteres i planen. Øvrige handlinger krever aktiv rad.
  const inScope =
    base &&
    (action === "archive" || action === "restore"
      ? true
      : row.deletedAt === null);
  return {
    kind: "workOrder",
    id: row.id,
    label: row.title,
    inScope,
    status: row.status,
    deletedAt: row.deletedAt,
    legalHold: row.legalHold,
    hasReportLegalHold: row.reports.length > 0,
    departmentId: row.departmentId,
    customerId: row.customerId,
    tagNames: row.tags.map((tag) => tag.name),
    technicianIds: row.technicians.map((technician) => technician.id),
  };
}

type PlanResult = {
  rows: PlannedRow[];
  technician: TechnicianInfo | null;
  context: BulkPlanContext;
};

function buildSnapshots(
  actor: ServiceActor,
  request: BulkRequest,
  data: {
    customers?: CustomerRaw[];
    equipment?: EquipmentRaw[];
    workOrders?: WorkOrderRaw[];
  },
): Map<string, BulkRowSnapshot> {
  const snapshots = new Map<string, BulkRowSnapshot>();
  if (request.entity === "customer") {
    for (const row of data.customers ?? []) {
      snapshots.set(row.id, customerSnapshot(request.action, row));
    }
  } else if (request.entity === "equipment") {
    for (const row of data.equipment ?? []) {
      snapshots.set(row.id, equipmentSnapshot(row));
    }
  } else {
    for (const row of data.workOrders ?? []) {
      snapshots.set(row.id, workOrderSnapshot(actor, request.action, row));
    }
  }
  return snapshots;
}

async function fetchSnapshotsForIds(
  db: Db,
  actor: ServiceActor,
  request: BulkRequest,
  ids: string[],
): Promise<Map<string, BulkRowSnapshot>> {
  if (request.entity === "customer") {
    return buildSnapshots(actor, request, {
      customers: await loadCustomerRows(db, ids),
    });
  }
  if (request.entity === "equipment") {
    return buildSnapshots(actor, request, {
      equipment: await loadEquipmentRows(db, ids),
    });
  }
  return buildSnapshots(actor, request, {
    workOrders: await loadWorkOrderRows(db, ids),
  });
}

/**
 * Slår opp valgte rader, validerer delte referanser (tekniker/tags) og
 * planlegger hver rad. Returnerer også teknikerraden slik at utførelsen kan
 * bruke navn/e-post i revisjon og varsling uten nye oppslag.
 */
async function loadAndPlan(
  actor: ServiceActor,
  request: BulkRequest,
): Promise<
  ServiceResult<PlanResult>
> {
  let technician: TechnicianInfo | null = null;

  if (request.action === "assign") {
    const technicianId = request.value ?? "";
    if (request.entity === "customer") {
      technician = await prisma.user.findFirst({
        where: { id: technicianId, isActive: true, role: { not: "CUSTOMER" } },
        select: {
          id: true,
          name: true,
          email: true,
          locale: true,
          departmentId: true,
        },
      });
    } else {
      technician = await prisma.user.findFirst({
        where: { id: technicianId, ...staffWhere() },
        select: {
          id: true,
          name: true,
          email: true,
          locale: true,
          departmentId: true,
        },
      });
    }
    if (!technician) {
      return fail("invalid", { code: "bulk.errors.invalidTechnician" });
    }
  }

  if (
    request.entity === "workOrder" &&
    request.action === "removeTags"
  ) {
    const existing = await prisma.tag.findMany({
      where: { name: { in: request.tags } },
      select: { name: true },
    });
    if (existing.length !== request.tags.length) {
      return fail("invalid", { code: "bulk.errors.unknownTag" });
    }
  }

  const snapshots = await fetchSnapshotsForIds(
    prisma,
    actor,
    request,
    request.ids,
  );

  const context: BulkPlanContext = {
    isAdmin: isAdminActor(actor),
    closedStatuses: closedStatuses(),
    canEditWorkOrders: can(actor, "workorders.edit"),
    technician: technician
      ? { id: technician.id, departmentId: technician.departmentId }
      : null,
  };

  const rows: PlannedRow[] = request.ids.map((id) => {
    const snapshot = snapshots.get(id) ?? null;
    return {
      id,
      label: snapshot?.label ?? id,
      snapshot,
      decision: planBulkRow(request, snapshot, context),
    };
  });

  return ok({ rows, technician, context });
}

function toRowResult(planned: PlannedRow): BulkRowResult {
  const { decision } = planned;
  if (decision.outcome === "rejected") {
    return {
      id: planned.id,
      label: planned.label,
      outcome: "rejected",
      reason: decision.reason,
    };
  }
  return {
    id: planned.id,
    label: planned.label,
    outcome: decision.outcome,
    changes: decision.changes,
  };
}

function countOutcomes(rows: BulkRowResult[]) {
  return {
    ok: rows.filter((row) => row.outcome === "ok").length,
    unchanged: rows.filter((row) => row.outcome === "unchanged").length,
    rejected: rows.filter((row) => row.outcome === "rejected").length,
  };
}

/** Forhåndsvisning: samme vurdering som utførelsen, uten skriving eller logg. */
export async function previewBulkOperation(
  actor: ServiceActor,
  input: unknown,
): Promise<ServiceResult<BulkPreview>> {
  if (!actor?.isActive) return fail("forbidden");

  const normalized = normalizeBulkRequest(input);
  if (!normalized.ok) return fail("invalid", { code: normalized.code });
  const request = normalized.request;

  const denied = checkPermission(actor, request.entity, request.action);
  if (denied) return denied;

  const loaded = await loadAndPlan(actor, request);
  if (!loaded.ok) return loaded;

  const rows = loaded.data.rows.map(toRowResult);
  const counts = countOutcomes(rows);
  return ok({
    entity: request.entity,
    action: request.action,
    value: request.value,
    tags: request.tags,
    total: rows.length,
    affected: counts.ok,
    unchanged: counts.unchanged,
    rejected: counts.rejected,
    rows,
  });
}

// ---------------------------------------------------------------------------
// Utførelse
// ---------------------------------------------------------------------------

function successActionText(
  request: BulkRequest,
  row: BulkRowSnapshot,
  decision: Extract<BulkRowDecision, { outcome: "ok" }>,
  technicianName: string | null,
): string {
  const label = row.label;
  const value = request.value ?? "";

  if (request.entity === "customer") {
    if (request.action === "archive") {
      return `Masseoperasjon: arkiverte kunden «${label}»`;
    }
    if (request.action === "restore") {
      return `Masseoperasjon: gjenopprettet kunden «${label}»`;
    }
    return `Masseoperasjon: tildelte ${
      technicianName || "ansvarlig"
    } som ansvarlig for kunden «${label}»`;
  }

  if (request.entity === "equipment") {
    if (request.action === "archive") {
      return `Masseoperasjon: arkiverte utstyret «${label}»`;
    }
    if (request.action === "restore") {
      return `Masseoperasjon: gjenopprettet utstyret «${label}»`;
    }
    if (request.action === "priority") {
      return `Masseoperasjon: endret prioritet på utstyret «${label}» til ${value}`;
    }
    return `Masseoperasjon: endret status på utstyret «${label}» til ${value}`;
  }

  if (request.action === "archive") {
    return `Masseoperasjon: arkiverte oppdraget «${label}»`;
  }
  if (request.action === "restore") {
    return `Masseoperasjon: gjenopprettet oppdraget «${label}»`;
  }
  if (request.action === "assign") {
    return `Masseoperasjon: tildelte ${
      technicianName || "montør"
    } som montør på oppdraget «${label}»`;
  }
  if (request.action === "addTags") {
    const tags = String(decision.changes.addTags ?? "");
    return `Masseoperasjon: la til tags på oppdraget «${label}»: ${tags}`;
  }
  if (request.action === "removeTags") {
    const tags = String(decision.changes.removeTags ?? "");
    return `Masseoperasjon: fjernet tags fra oppdraget «${label}»: ${tags}`;
  }
  return `Masseoperasjon: endret status på oppdraget «${label}» til ${value}`;
}

type AppliedOutcome =
  | { outcome: "ok" }
  | { outcome: "rejected"; reason: string };

/**
 * Skriver én rad og revisjonsraden i samme transaksjon. Raden er allerede
 * vurdert på nytt mot ferske data inne i transaksjonen.
 */
async function applyMutation(
  tx: Db,
  actor: ServiceActor,
  request: BulkRequest,
  planned: PlannedRow,
  decision: Extract<BulkRowDecision, { outcome: "ok" }>,
  auditContext: AuditRequestContext,
  technician: TechnicianInfo | null,
): Promise<AppliedOutcome> {
  const row = planned.snapshot;
  if (!row) return { outcome: "rejected", reason: "not_found" };

  const extra: Record<string, string | number | boolean | null> = {};

  if (request.entity === "customer" && row.kind === "customer") {
    if (request.action === "archive") {
      const deletedAt = new Date();
      await tx.customer.update({
        where: { id: row.id },
        data: { deletedAt, deletedBy: actor.name || actor.id },
      });
      const portalUsers = await tx.user.updateMany({
        where: { customerId: row.id, role: "CUSTOMER" },
        data: {
          isActive: false,
          sessionVersion: { increment: 1 },
          calendarTokenHash: null,
          calendarTokenCreatedAt: null,
          calendarTokenLastUsedAt: null,
        },
      });
      extra.softDeleted = true;
      extra.deactivatedPortalUsers = portalUsers.count;
    } else if (request.action === "restore") {
      await tx.customer.update({
        where: { id: row.id },
        data: { deletedAt: null, deletedBy: null },
      });
    } else if (request.action === "assign") {
      await tx.customer.update({
        where: { id: row.id },
        data: { responsibleTechnicianId: request.value },
      });
    }
  } else if (request.entity === "equipment" && row.kind === "equipment") {
    if (request.action === "priority") {
      await tx.product.update({
        where: { id: row.id },
        data: { criticality: Number(request.value) },
      });
    } else {
      const status = String(decision.changes.status ?? "") as EquipmentStatus;
      await tx.product.update({
        where: { id: row.id },
        data: { status },
      });
    }
  } else if (request.entity === "workOrder" && row.kind === "workOrder") {
    if (request.action === "archive") {
      await tx.workOrder.update({
        where: { id: row.id },
        data: {
          deletedAt: new Date(),
          deletedBy: actor.name || actor.email || actor.id,
        },
      });
      extra.softDeleted = true;
    } else if (request.action === "restore") {
      await tx.workOrder.update({
        where: { id: row.id },
        data: { deletedAt: null, deletedBy: null },
      });
    } else if (request.action === "assign") {
      const technicianId = technician?.id ?? request.value;
      if (!technicianId) return { outcome: "rejected", reason: "invalid_technician" };
      await tx.workOrder.update({
        where: { id: row.id },
        data: { technicians: { connect: { id: technicianId } } },
      });
      const visits = await tx.visit.findMany({
        where: { workOrderId: row.id },
        select: { id: true },
        orderBy: { sequence: "asc" },
      });
      if (visits.length > 0) {
        await tx.visitTechnician.createMany({
          data: visits.map((visit) => ({
            visitId: visit.id,
            userId: technicianId,
          })),
          skipDuplicates: true,
        });
      }
      extra.technicianId = technicianId;
    } else if (request.action === "addTags") {
      const missing = request.tags.filter(
        (tag) => !row.tagNames.includes(tag),
      );
      await tx.workOrder.update({
        where: { id: row.id },
        data: {
          tags: {
            connectOrCreate: missing.map((name) => ({
              where: { name },
              create: { name },
            })),
          },
        },
      });
      extra.tagsAdded = missing.join(", ");
    } else if (request.action === "removeTags") {
      const present = request.tags.filter((tag) =>
        row.tagNames.includes(tag),
      );
      await tx.workOrder.update({
        where: { id: row.id },
        data: {
          tags: {
            disconnect: present.map((name) => ({ name })),
          },
        },
      });
      extra.tagsRemoved = present.join(", ");
    } else if (request.action === "status") {
      const to = request.value as WorkStatus;
      const updated = await tx.workOrder.updateMany({
        where: { id: row.id, status: row.status as WorkStatus },
        data: { status: to, customStatusId: null },
      });
      if (updated.count === 0) {
        return { outcome: "rejected", reason: "conflict" };
      }
      if (isClosedStatus(to)) {
        await closeWorkOrderState(tx, {
          workOrderId: row.id,
          cancelled: to === "CANCELLED",
        });
      }
      extra.from = row.status;
      extra.to = to;
    }
  }

  const actionText = successActionText(
    request,
    row,
    decision,
    technician?.name ?? null,
  );

  await audit(tx, {
    entityType: entityTypeFor(request.entity),
    entityId: planned.id,
    action: actionText,
    actor: toAuditActor(actor),
    actionCode: bulkActionCode(request.entity, request.action),
    metadata: {
      bulk: true,
      entity: request.entity,
      action: request.action,
      value: request.value,
      tags: request.tags,
      changes: decision.changes,
      ...extra,
    } as Prisma.InputJsonValue,
    departmentId:
      request.entity === "workOrder" && row.kind === "workOrder"
        ? row.departmentId
        : undefined,
    context: auditContext,
  });

  return { outcome: "ok" };
}

async function auditRejectedRow(
  actor: ServiceActor,
  request: BulkRequest,
  row: { id: string; label: string; departmentId?: string | null },
  reason: string,
  outcome: "DENIED" | "ERROR",
  auditContext: AuditRequestContext,
): Promise<void> {
  try {
    await auditStandalone({
      entityType: entityTypeFor(request.entity),
      entityId: row.id,
      action: `Masseoperasjon avvist for ${entityNoun(
        request.entity,
      )} «${row.label}»: ${reason}`,
      actor: toAuditActor(actor),
      actionCode: bulkActionCode(request.entity, request.action),
      outcome,
      metadata: {
        bulk: true,
        entity: request.entity,
        action: request.action,
        reason,
      } as Prisma.InputJsonValue,
      departmentId: row.departmentId ?? undefined,
      context: auditContext,
    });
  } catch (error) {
    await logServerError(
      "Kunne ikke skrive revisjonslogg for avvist masseoperasjon",
      error,
      { entity: request.entity, action: request.action, id: row.id },
    );
  }
}

/**
 * Utfører operasjonen rad for rad. Hver rad får sin egen transaksjon, slik at
 * én feil eller avvisning aldri ruller tilbake de andre radene (delvis
 * suksess). Rader som allerede har ønsket tilstand telles som `unchanged` og
 * skrives verken i databasen eller revisjonsloggen.
 */
export async function executeBulkOperation(
  actor: ServiceActor,
  input: unknown,
): Promise<ServiceResult<BulkExecutionResult>> {
  if (!actor?.isActive) return fail("forbidden");

  const normalized = normalizeBulkRequest(input);
  if (!normalized.ok) return fail("invalid", { code: normalized.code });
  const request = normalized.request;

  const denied = checkPermission(actor, request.entity, request.action);
  if (denied) return denied;

  const loaded = await loadAndPlan(actor, request);
  if (!loaded.ok) return loaded;

  const { rows: plannedRows, technician, context } = loaded.data;
  const auditContext = await auditRequestContext();
  const results: BulkRowResult[] = [];

  for (const planned of plannedRows) {
    if (planned.decision.outcome === "unchanged") {
      results.push(toRowResult(planned));
      continue;
    }

    if (planned.decision.outcome === "rejected") {
      await auditRejectedRow(
        actor,
        request,
        {
          id: planned.id,
          label: planned.label,
          departmentId:
            planned.snapshot?.kind === "workOrder"
              ? planned.snapshot.departmentId
              : null,
        },
        planned.decision.reason,
        "DENIED",
        auditContext,
      );
      results.push(toRowResult(planned));
      continue;
    }

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        // Vurder raden på nytt mot ferske data i samme transaksjon, slik at en
        // samtidig statusendring, bevaringsplikt eller sletting ikke
        // overstyres av et utdatert forhåndsvisningsbilde.
        const snapshots = await fetchSnapshotsForIds(
          tx,
          actor,
          request,
          [planned.id],
        );
        const snapshot = snapshots.get(planned.id) ?? null;
        const freshDecision = planBulkRow(request, snapshot, context);

        if (freshDecision.outcome === "unchanged") {
          return {
            outcome: "unchanged" as const,
            result: {
              id: planned.id,
              label: snapshot?.label ?? planned.label,
              outcome: "unchanged" as const,
              changes: freshDecision.changes,
            },
          };
        }
        if (freshDecision.outcome === "rejected") {
          return {
            outcome: "rejected" as const,
            result: {
              id: planned.id,
              label: snapshot?.label ?? planned.label,
              outcome: "rejected" as const,
              reason: freshDecision.reason,
            },
          };
        }

        const freshPlanned: PlannedRow = {
          id: planned.id,
          label: snapshot?.label ?? planned.label,
          snapshot,
          decision: freshDecision,
        };
        const applied = await applyMutation(
          tx,
          actor,
          request,
          freshPlanned,
          freshDecision,
          auditContext,
          technician,
        );
        if (applied.outcome === "rejected") {
          return {
            outcome: "rejected" as const,
            result: {
              id: planned.id,
              label: freshPlanned.label,
              outcome: "rejected" as const,
              reason: applied.reason as BulkRowResult["reason"],
            },
          };
        }
        return {
          outcome: "ok" as const,
          result: toRowResult(freshPlanned),
        };
      });

      if (outcome.outcome === "rejected" && outcome.result?.outcome === "rejected") {
        await auditRejectedRow(
          actor,
          request,
          {
            id: planned.id,
            label: outcome.result.label,
            departmentId:
              planned.snapshot?.kind === "workOrder"
                ? planned.snapshot.departmentId
                : null,
          },
          outcome.result.reason ?? "conflict",
          "DENIED",
          auditContext,
        );
      }

      if (
        outcome.outcome === "ok" &&
        request.entity === "workOrder" &&
        request.action === "assign" &&
        technician
      ) {
        const label = outcome.result?.label ?? planned.label;
        try {
          await notifyUser({
            userId: technician.id,
            type: "ASSIGNMENT",
            title: "Du er tildelt et oppdrag",
            body: `«${label}» er tildelt deg.`,
            href: `/mine-oppdrag/${planned.id}`,
            dedupeKey: `assignment:${planned.id}:${technician.id}`,
          });
        } catch {
          // Varsling er best effort.
        }
        try {
          await enqueueWorkOrderAssignedEmail({
            workOrderId: planned.id,
            userId: technician.id,
            title: label,
            email: technician.email,
            locale: technician.locale,
          });
        } catch {
          // E-postkoen er best effort.
        }
      }

      results.push(outcome.result);
    } catch (error) {
      await logServerError(
        "Masseoperasjon feilet for rad",
        error,
        { entity: request.entity, action: request.action, id: planned.id },
      );
      await auditRejectedRow(
        actor,
        request,
        {
          id: planned.id,
          label: planned.label,
          departmentId:
            planned.snapshot?.kind === "workOrder"
              ? planned.snapshot.departmentId
              : null,
        },
        "error",
        "ERROR",
        auditContext,
      );
      results.push({
        id: planned.id,
        label: planned.label,
        outcome: "rejected",
        reason: "error",
      });
    }
  }

  const counts = countOutcomes(results);
  return ok({
    entity: request.entity,
    action: request.action,
    value: request.value,
    tags: request.tags,
    total: results.length,
    succeeded: counts.ok,
    unchanged: counts.unchanged,
    rejected: counts.rejected,
    rows: results,
  });
}
