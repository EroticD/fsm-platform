// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger
// som historiske driftsdata, ikke UI-tekst.
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { cleanText, LIMITS } from "@/lib/sanitize";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceFailure,
  type ServiceResult,
} from "@/server/actor";
import { requireModule } from "@/server/modules";
import { lockStockLevel } from "@/server/inventory";
import { decimalToNumber, roundQuantity } from "@/lib/inventory";
import {
  canEditStockCountLines,
  canRunStockCountAction,
  canTransitionStockCount,
  computeStockCountDifference,
  formatStockCountNumber,
  isStockCountStatus,
  parseCountedQuantity,
  parseStockCountSequence,
  summarizeStockCountLines,
  type StockCountStatusValue,
  type StockCountSummary,
} from "@/lib/stock-count";
import type { ErrorCode } from "@/lib/error-codes";

/**
 * Varetelling (12A).
 *
 * En telling opprettes som utkast med en telleliste generert fra `StockLevel`
 * for valgt lokasjon. Tellingen startes (DRAFT -> COUNTING), linjer telles, og
 * fullføring låser listen og justerer beholdningen med en `StockMovement` av
 * typen `ADJUST` per avvik. Etter COMPLETED/LOCKED kan ingen linjer endres.
 * Fullføring er idempotent: et nytt kall på en allerede fullført telling
 * returnerer samme resultat uten å lage nye bevegelser.
 *
 * Avdelingssperren følger lokasjonen, som i `src/server/inventory.ts`.
 */

export const STOCK_COUNT_ERROR_CODES = {
  invalidInput: "stockCount.invalidInput",
  invalidTransition: "stockCount.invalidTransition",
  locked: "stockCount.locked",
  noLines: "stockCount.noLines",
} as const satisfies Record<string, ErrorCode>;

function hasValue(value: unknown): boolean {
  return String(value ?? "").trim().length > 0;
}

function cleanId(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function requireView(actor: ServiceActor): ServiceFailure | null {
  if (!actor?.isActive || !can(actor, "equipment.view")) return fail("forbidden");
  return null;
}

function requireManage(actor: ServiceActor): ServiceFailure | null {
  if (!actor?.isActive || !can(actor, "equipment.manage")) {
    return fail("forbidden");
  }
  return null;
}

function locationScope(actor: ServiceActor): Prisma.InventoryLocationWhereInput {
  if (!actor?.isActive) return { id: { in: [] } };
  if (isAdminActor(actor)) return {};
  if (!actor.departmentId) return { id: { in: [] } };
  return { departmentId: actor.departmentId };
}

function countScope(actor: ServiceActor): Prisma.StockCountWhereInput {
  if (!actor?.isActive) return { id: { in: [] } };
  if (isAdminActor(actor)) return {};
  if (!actor.departmentId) return { id: { in: [] } };
  return { location: { departmentId: actor.departmentId } };
}

function invalidTransition(status: StockCountStatusValue): ServiceFailure {
  if (status === "COMPLETED" || status === "LOCKED") {
    return fail("conflict", { code: STOCK_COUNT_ERROR_CODES.locked, status });
  }
  return fail("conflict", {
    code: STOCK_COUNT_ERROR_CODES.invalidTransition,
    status,
  });
}

/**
 * Tildeler neste tellenummer for året. Radlåsen (advisory lock) serialiserer
 * nummereringen innenfor transaksjonen, slik at to samtidige tellinger ikke
 * får samme nummer. Testmocker uten `$queryRaw` hopper over låsen.
 */
export async function allocateStockCountNumber(
  tx: Prisma.TransactionClient,
  now: Date = new Date(),
): Promise<string> {
  const client = tx as Prisma.TransactionClient & {
    $queryRaw?: (
      strings: TemplateStringsArray,
      ...values: unknown[]
    ) => Promise<unknown>;
  };
  if (typeof client.$queryRaw === "function") {
    await client.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('fsm.stockcount.number'))::text AS lock`;
  }
  const year = now.getUTCFullYear();
  const prefix = `TL-${year}-`;
  const latest = await tx.stockCount.findFirst({
    where: { countNumber: { startsWith: prefix } },
    orderBy: { countNumber: "desc" },
    select: { countNumber: true },
  });
  const sequence = latest
    ? (parseStockCountSequence(latest.countNumber, year) ?? 0) + 1
    : 1;
  return formatStockCountNumber(year, sequence);
}

export type CreateStockCountInput = {
  locationId: unknown;
  notes?: unknown;
  /** Valgfri avgrensning til et utvalg varer (f.eks. en kategori). */
  itemIds?: unknown;
};

export async function createStockCount(
  actor: ServiceActor,
  input: CreateStockCountInput,
): Promise<ServiceResult<{ id: string; countNumber: string }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;

  const locationId = cleanId(input.locationId);
  if (!locationId) {
    return fail("invalid", { code: STOCK_COUNT_ERROR_CODES.invalidInput });
  }
  const notes = cleanText(input.notes, { maxLength: LIMITS.text }) || null;
  const rawItemIds = Array.isArray(input.itemIds)
    ? input.itemIds
    : input.itemIds === undefined || input.itemIds === null
      ? []
      : [input.itemIds];
  const itemIds = [
    ...new Set(rawItemIds.map((value) => cleanId(value)).filter(Boolean)),
  ];

  return prisma.$transaction(async (tx) => {
    const location = await tx.inventoryLocation.findFirst({
      where: { id: locationId, ...locationScope(actor) },
      select: { id: true, name: true, departmentId: true, isActive: true },
    });
    if (!location) return fail("not_found");
    if (!location.isActive) {
      return fail("invalid", { code: STOCK_COUNT_ERROR_CODES.invalidInput });
    }

    const levels = await tx.stockLevel.findMany({
      where: {
        locationId: location.id,
        ...(itemIds.length > 0 ? { itemId: { in: itemIds } } : {}),
      },
      orderBy: { item: { name: "asc" } },
      select: { itemId: true, quantity: true },
    });
    if (levels.length === 0) {
      return fail("invalid", { code: STOCK_COUNT_ERROR_CODES.noLines });
    }

    const countNumber = await allocateStockCountNumber(tx);
    const count = await tx.stockCount.create({
      data: {
        countNumber,
        locationId: location.id,
        notes,
        createdById: actor.id,
        createdByName: actor.name ?? actor.email ?? null,
        lines: {
          create: levels.map((level) => ({
            itemId: level.itemId,
            expectedQty: roundQuantity(decimalToNumber(level.quantity)),
          })),
        },
      },
      select: { id: true, countNumber: true },
    });

    await audit(tx, {
      entityType: "StockCount",
      entityId: count.id,
      action: `Opprettet varetelling ${count.countNumber} for ${location.name}`,
      actionCode: "stockCount.created",
      actor: toAuditActor(actor),
      departmentId: location.departmentId,
      metadata: {
        countNumber: count.countNumber,
        locationId: location.id,
        lineCount: levels.length,
        notes,
      },
    });
    return ok({ id: count.id, countNumber: count.countNumber });
  });
}

export type StockCountListRow = {
  id: string;
  countNumber: string;
  status: StockCountStatusValue;
  locationId: string | null;
  locationName: string | null;
  notes: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  lockedAt: Date | null;
  createdByName: string | null;
  createdAt: Date;
  summary: StockCountSummary;
};

export async function listStockCounts(
  actor: ServiceActor,
  params: { q?: string; status?: string } = {},
): Promise<ServiceResult<StockCountListRow[]>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;

  const q = cleanText(params.q, { maxLength: LIMITS.short });
  const status = isStockCountStatus(params.status) ? params.status : undefined;
  const counts = await prisma.stockCount.findMany({
    where: {
      ...countScope(actor),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { countNumber: { contains: q, mode: "insensitive" } },
              {
                location: {
                  name: { contains: q, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      countNumber: true,
      status: true,
      locationId: true,
      notes: true,
      startedAt: true,
      completedAt: true,
      lockedAt: true,
      createdByName: true,
      createdAt: true,
      location: { select: { name: true } },
      lines: {
        select: { expectedQty: true, countedQty: true, differenceQty: true },
      },
    },
  });

  return ok(
    counts.map((count) => {
      const summary = summarizeStockCountLines(
        count.lines.map((line) => ({
          expectedQty: decimalToNumber(line.expectedQty),
          countedQty:
            line.countedQty === null ? null : decimalToNumber(line.countedQty),
          differenceQty:
            line.differenceQty === null
              ? null
              : decimalToNumber(line.differenceQty),
        })),
      );
      return {
        id: count.id,
        countNumber: count.countNumber,
        status: count.status,
        locationId: count.locationId,
        locationName: count.location?.name ?? null,
        notes: count.notes,
        startedAt: count.startedAt,
        completedAt: count.completedAt,
        lockedAt: count.lockedAt,
        createdByName: count.createdByName,
        createdAt: count.createdAt,
        summary,
      };
    }),
  );
}

export type StockCountLineView = {
  id: string;
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  expectedQty: number;
  countedQty: number | null;
  differenceQty: number | null;
  comment: string | null;
  countedAt: Date | null;
};

export type StockCountDetail = {
  count: {
    id: string;
    countNumber: string;
    status: StockCountStatusValue;
    locationId: string | null;
    locationName: string | null;
    notes: string | null;
    startedAt: Date | null;
    completedAt: Date | null;
    lockedAt: Date | null;
    createdByName: string | null;
    createdAt: Date;
    updatedAt: Date;
  };
  lines: StockCountLineView[];
  summary: StockCountSummary;
};

export async function getStockCount(
  actor: ServiceActor,
  countId: string,
): Promise<ServiceResult<StockCountDetail>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const id = cleanId(countId);
  if (!id) return fail("not_found");

  const count = await prisma.stockCount.findFirst({
    where: { id, ...countScope(actor) },
    select: {
      id: true,
      countNumber: true,
      status: true,
      locationId: true,
      notes: true,
      startedAt: true,
      completedAt: true,
      lockedAt: true,
      createdByName: true,
      createdAt: true,
      updatedAt: true,
      location: { select: { name: true } },
      lines: {
        orderBy: { item: { name: "asc" } },
        select: {
          id: true,
          itemId: true,
          expectedQty: true,
          countedQty: true,
          differenceQty: true,
          comment: true,
          countedAt: true,
          item: { select: { sku: true, name: true, unit: true } },
        },
      },
    },
  });
  if (!count) return fail("not_found");

  const lines: StockCountLineView[] = count.lines.map((line) => ({
    id: line.id,
    itemId: line.itemId,
    sku: line.item.sku,
    name: line.item.name,
    unit: line.item.unit,
    expectedQty: decimalToNumber(line.expectedQty),
    countedQty:
      line.countedQty === null ? null : decimalToNumber(line.countedQty),
    differenceQty:
      line.differenceQty === null ? null : decimalToNumber(line.differenceQty),
    comment: line.comment,
    countedAt: line.countedAt,
  }));

  return ok({
    count: {
      id: count.id,
      countNumber: count.countNumber,
      status: count.status,
      locationId: count.locationId,
      locationName: count.location?.name ?? null,
      notes: count.notes,
      startedAt: count.startedAt,
      completedAt: count.completedAt,
      lockedAt: count.lockedAt,
      createdByName: count.createdByName,
      createdAt: count.createdAt,
      updatedAt: count.updatedAt,
    },
    lines,
    summary: summarizeStockCountLines(lines),
  });
}

async function findAccessibleCount(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  countId: string,
) {
  return tx.stockCount.findFirst({
    where: { id: countId, ...countScope(actor) },
    select: {
      id: true,
      countNumber: true,
      status: true,
      locationId: true,
      location: { select: { name: true, departmentId: true } },
    },
  });
}

export async function startStockCount(
  actor: ServiceActor,
  countId: string,
): Promise<
  ServiceResult<{ id: string; status: StockCountStatusValue; alreadyStarted: boolean }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(countId);
  if (!id) return fail("not_found");

  return prisma.$transaction(async (tx) => {
    const count = await findAccessibleCount(tx, actor, id);
    if (!count) return fail("not_found");
    if (count.status === "COUNTING") {
      return ok({ id: count.id, status: "COUNTING" as const, alreadyStarted: true });
    }
    if (!canTransitionStockCount(count.status, "COUNTING")) {
      return invalidTransition(count.status);
    }
    await tx.stockCount.update({
      where: { id: count.id },
      data: { status: "COUNTING", startedAt: new Date() },
    });
    await audit(tx, {
      entityType: "StockCount",
      entityId: count.id,
      action: `Startet varetelling ${count.countNumber}`,
      actionCode: "stockCount.started",
      actor: toAuditActor(actor),
      departmentId: count.location?.departmentId ?? null,
      metadata: {
        countNumber: count.countNumber,
        locationId: count.locationId,
      },
    });
    return ok({ id: count.id, status: "COUNTING" as const, alreadyStarted: false });
  });
}

export type RecordStockCountLineInput = {
  countId: unknown;
  lineId: unknown;
  countedQty: unknown;
  comment?: unknown;
};

export async function recordStockCountLine(
  actor: ServiceActor,
  input: RecordStockCountLineInput,
): Promise<
  ServiceResult<{
    lineId: string;
    countedQty: number | null;
    differenceQty: number | null;
  }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;

  const countId = cleanId(input.countId);
  const lineId = cleanId(input.lineId);
  const parsed = parseCountedQuantity(input.countedQty);
  if (!countId || !lineId || !parsed.ok) {
    return fail("invalid", { code: STOCK_COUNT_ERROR_CODES.invalidInput });
  }
  const comment = cleanText(input.comment, { maxLength: LIMITS.text }) || null;

  return prisma.$transaction(async (tx) => {
    const count = await findAccessibleCount(tx, actor, countId);
    if (!count) return fail("not_found");
    if (!canEditStockCountLines(count.status)) {
      return invalidTransition(count.status);
    }
    const line = await tx.stockCountLine.findFirst({
      where: { id: lineId, countId: count.id },
      select: {
        id: true,
        itemId: true,
        expectedQty: true,
        item: { select: { sku: true, name: true, unit: true } },
      },
    });
    if (!line) return fail("not_found");

    const expectedQty = decimalToNumber(line.expectedQty);
    const countedQty = parsed.value;
    const differenceQty = computeStockCountDifference(expectedQty, countedQty);
    const countedAt = countedQty === null ? null : new Date();

    await tx.stockCountLine.update({
      where: { id: line.id },
      data: {
        countedQty,
        differenceQty,
        comment,
        countedById: countedQty === null ? null : actor.id,
        countedAt,
      },
    });

    await audit(tx, {
      entityType: "StockCount",
      entityId: count.id,
      action:
        countedQty === null
          ? `Nullstilte telling for ${line.item.sku} i varetelling ${count.countNumber}`
          : `Registrerte ${countedQty} ${line.item.unit} av ${line.item.sku} i varetelling ${count.countNumber}`,
      actionCode: "stockCount.line.recorded",
      actor: toAuditActor(actor),
      departmentId: count.location?.departmentId ?? null,
      metadata: {
        countNumber: count.countNumber,
        lineId: line.id,
        itemId: line.itemId,
        sku: line.item.sku,
        expectedQty,
        countedQty,
        differenceQty,
        comment,
      },
    });

    return ok({ lineId: line.id, countedQty, differenceQty });
  });
}

export async function completeStockCount(
  actor: ServiceActor,
  countId: string,
  input: { reason?: unknown } = {},
): Promise<
  ServiceResult<{
    id: string;
    status: "COMPLETED" | "LOCKED";
    alreadyCompleted: boolean;
    adjustedLines: number;
    adjustedQuantity: number;
    uncountedLines: number;
  }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(countId);
  if (!id) return fail("not_found");
  const requestedReason =
    cleanText(input.reason, { maxLength: LIMITS.text }) || null;

  return prisma.$transaction(async (tx) => {
    const count = await tx.stockCount.findFirst({
      where: { id, ...countScope(actor) },
      select: {
        id: true,
        countNumber: true,
        status: true,
        locationId: true,
        location: { select: { name: true, departmentId: true } },
        lines: {
          orderBy: { item: { name: "asc" } },
          select: {
            id: true,
            itemId: true,
            expectedQty: true,
            countedQty: true,
            differenceQty: true,
            comment: true,
            item: { select: { sku: true, name: true, unit: true } },
          },
        },
      },
    });
    if (!count) return fail("not_found");

    // Idempotent: en allerede fullført/låst telling returnerer samme svar uten
    // å opprette nye bevegelser eller justere beholdningen på nytt.
    if (count.status === "COMPLETED" || count.status === "LOCKED") {
      return ok({
        id: count.id,
        status: count.status,
        alreadyCompleted: true,
        adjustedLines: 0,
        adjustedQuantity: 0,
        uncountedLines: 0,
      });
    }
    if (!canTransitionStockCount(count.status, "COMPLETED")) {
      return invalidTransition(count.status);
    }
    if (!count.locationId) {
      return fail("invalid", { code: STOCK_COUNT_ERROR_CODES.invalidInput });
    }

    const now = new Date();
    // Betinget overgang serialiserer samtidige fullføringer: bare én vinner.
    const claimed = await tx.stockCount.updateMany({
      where: { id: count.id, status: "COUNTING" },
      data: { status: "COMPLETED", completedAt: now },
    });
    if (claimed.count === 0) {
      const current = await tx.stockCount.findUnique({
        where: { id: count.id },
        select: { status: true },
      });
      if (current?.status === "COMPLETED" || current?.status === "LOCKED") {
        return ok({
          id: count.id,
          status: current.status,
          alreadyCompleted: true,
          adjustedLines: 0,
          adjustedQuantity: 0,
          uncountedLines: 0,
        });
      }
      return fail("conflict", {
        code: STOCK_COUNT_ERROR_CODES.invalidTransition,
        status: current?.status ?? count.status,
      });
    }

    const baseReason = requestedReason || `Varetelling ${count.countNumber}`;
    let adjustedLines = 0;
    let adjustedQuantity = 0;
    let uncountedLines = 0;

    for (const line of count.lines) {
      const expectedQty = decimalToNumber(line.expectedQty);
      const countedQty =
        line.countedQty === null ? null : decimalToNumber(line.countedQty);
      if (countedQty === null) {
        uncountedLines += 1;
        continue;
      }
      const differenceQty =
        computeStockCountDifference(expectedQty, countedQty) ?? 0;
      if (differenceQty === 0) continue;

      // Lås beholdningsraden før den oppdateres, som for andre justeringer.
      await lockStockLevel(tx, line.itemId, count.locationId);
      await tx.stockLevel.update({
        where: {
          itemId_locationId: {
            itemId: line.itemId,
            locationId: count.locationId,
          },
        },
        data: { quantity: countedQty },
      });
      const reason = line.comment
        ? `${baseReason} – ${line.comment}`
        : baseReason;
      await tx.stockMovement.create({
        data: {
          itemId: line.itemId,
          locationId: count.locationId,
          type: "ADJUST",
          quantity: differenceQty,
          reason,
          userId: actor.id,
        },
      });
      adjustedLines += 1;
      adjustedQuantity = roundQuantity(adjustedQuantity + differenceQty);

      await audit(tx, {
        entityType: "StockCount",
        entityId: count.id,
        action: `Justerte ${line.item.sku} ${line.item.name} med ${differenceQty} etter varetelling ${count.countNumber}`,
        actionCode: "stockCount.adjusted",
        actor: toAuditActor(actor),
        departmentId: count.location?.departmentId ?? null,
        metadata: {
          countNumber: count.countNumber,
          lineId: line.id,
          itemId: line.itemId,
          sku: line.item.sku,
          locationId: count.locationId,
          expectedQty,
          countedQty,
          differenceQty,
          reason,
        },
      });
    }

    await audit(tx, {
      entityType: "StockCount",
      entityId: count.id,
      action: `Fullførte varetelling ${count.countNumber}`,
      actionCode: "stockCount.completed",
      actor: toAuditActor(actor),
      departmentId: count.location?.departmentId ?? null,
      metadata: {
        countNumber: count.countNumber,
        locationId: count.locationId,
        adjustedLines,
        adjustedQuantity,
        uncountedLines,
        reason: baseReason,
      },
    });

    return ok({
      id: count.id,
      status: "COMPLETED" as const,
      alreadyCompleted: false,
      adjustedLines,
      adjustedQuantity,
      uncountedLines,
    });
  });
}

export async function lockStockCount(
  actor: ServiceActor,
  countId: string,
): Promise<
  ServiceResult<{ id: string; status: "LOCKED"; alreadyLocked: boolean }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(countId);
  if (!id) return fail("not_found");

  return prisma.$transaction(async (tx) => {
    const count = await findAccessibleCount(tx, actor, id);
    if (!count) return fail("not_found");
    if (count.status === "LOCKED") {
      return ok({ id: count.id, status: "LOCKED" as const, alreadyLocked: true });
    }
    if (!canRunStockCountAction(count.status, "lock")) {
      return invalidTransition(count.status);
    }
    const claimed = await tx.stockCount.updateMany({
      where: { id: count.id, status: "COMPLETED" },
      data: { status: "LOCKED", lockedAt: new Date() },
    });
    if (claimed.count === 0) {
      const current = await tx.stockCount.findUnique({
        where: { id: count.id },
        select: { status: true },
      });
      if (current?.status === "LOCKED") {
        return ok({ id: count.id, status: "LOCKED" as const, alreadyLocked: true });
      }
      return invalidTransition(current?.status ?? count.status);
    }
    await audit(tx, {
      entityType: "StockCount",
      entityId: count.id,
      action: `Låste varetelling ${count.countNumber}`,
      actionCode: "stockCount.locked",
      actor: toAuditActor(actor),
      departmentId: count.location?.departmentId ?? null,
      metadata: {
        countNumber: count.countNumber,
        locationId: count.locationId,
      },
    });
    return ok({ id: count.id, status: "LOCKED" as const, alreadyLocked: false });
  });
}

export async function cancelStockCount(
  actor: ServiceActor,
  countId: string,
): Promise<
  ServiceResult<{ id: string; status: "CANCELLED"; alreadyCancelled: boolean }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(countId);
  if (!id) return fail("not_found");

  return prisma.$transaction(async (tx) => {
    const count = await findAccessibleCount(tx, actor, id);
    if (!count) return fail("not_found");
    if (count.status === "CANCELLED") {
      return ok({
        id: count.id,
        status: "CANCELLED" as const,
        alreadyCancelled: true,
      });
    }
    if (!canTransitionStockCount(count.status, "CANCELLED")) {
      return invalidTransition(count.status);
    }
    const claimed = await tx.stockCount.updateMany({
      where: { id: count.id, status: { in: ["DRAFT", "COUNTING"] } },
      data: { status: "CANCELLED" },
    });
    if (claimed.count === 0) {
      const current = await tx.stockCount.findUnique({
        where: { id: count.id },
        select: { status: true },
      });
      if (current?.status === "CANCELLED") {
        return ok({
          id: count.id,
          status: "CANCELLED" as const,
          alreadyCancelled: true,
        });
      }
      return invalidTransition(current?.status ?? count.status);
    }
    await audit(tx, {
      entityType: "StockCount",
      entityId: count.id,
      action: `Kansellerte varetelling ${count.countNumber}`,
      actionCode: "stockCount.cancelled",
      actor: toAuditActor(actor),
      departmentId: count.location?.departmentId ?? null,
      metadata: {
        countNumber: count.countNumber,
        locationId: count.locationId,
      },
    });
    return ok({
      id: count.id,
      status: "CANCELLED" as const,
      alreadyCancelled: false,
    });
  });
}
