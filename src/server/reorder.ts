// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger
// som historiske driftsdata, ikke UI-tekst.
import { Prisma } from "@prisma/client";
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
import {
  decimalToNumber,
  roundQuantity,
} from "@/lib/inventory";
import { parseQuantity } from "@/lib/purchasing";
import {
  nextOrderNumber,
  purchaseOrderScope,
  supplierScope,
} from "@/server/purchasing";

/**
 * INV-01: Automatisk etterfylling.
 *
 * Regler sier hvor lavt en vare kan bli på en lokasjon før den skal fylles
 * opp, hvor mye som skal bestilles og hvilken leverandør som foretrekkes.
 * Jobben låser hver regelrad, sjekker `lastTriggeredAt` (idempotens) og om
 * det allerede finnes en åpen innkjøpsordre med varen på lokasjonen, og
 * oppretter deretter et utkast – eller en bestilt ordre når `autoApprove` er
 * satt. Alle endringer skjer i én transaksjon med revisjonslogg.
 */

export const REORDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export const REORDER_ERROR_CODES = {
  invalidRule: "purchasing.invalidReorderRule",
  duplicateRule: "purchasing.duplicateReorderRule",
  invalidQuantity: "purchasing.invalidReorderQuantity",
} as const;

function hasValue(value: unknown): boolean {
  return String(value ?? "").trim().length > 0;
}

function cleanId(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function parseBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const text = String(value).trim().toLowerCase();
  if (["true", "1", "on", "yes"].includes(text)) return true;
  if (["false", "0", "off", "no"].includes(text)) return false;
  return fallback;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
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

/**
 * En regel med lokasjon er låst til lokasjonens avdeling. En regel uten
 * lokasjon gjelder alle lokasjoner og er bare synlig for administratorer og
 * egne avdelinger (den evalueres kun mot lokasjoner aktøren ser).
 */
export function reorderRuleScope(
  actor: ServiceActor,
): Prisma.ReorderRuleWhereInput {
  if (!actor?.isActive) return { id: { in: [] } };
  if (isAdminActor(actor)) return {};
  if (!actor.departmentId) return { id: { in: [] } };
  return {
    OR: [
      { locationId: null },
      { location: { departmentId: actor.departmentId } },
    ],
  };
}

function locationScope(actor: ServiceActor): Prisma.InventoryLocationWhereInput {
  if (!actor?.isActive) return { id: { in: [] } };
  if (isAdminActor(actor)) return {};
  if (!actor.departmentId) return { id: { in: [] } };
  return { departmentId: actor.departmentId };
}

export type ReorderEvaluation = {
  eligible: boolean;
  reason: "ok" | "aboveMin" | "cooldown" | "invalid";
};

/** Ren vurdering av om en regel skal utløses nå. */
export function evaluateReorderTrigger(input: {
  available: number;
  minQuantity: number;
  lastTriggeredAt: Date | null | undefined;
  now: Date;
  cooldownMs?: number;
}): ReorderEvaluation {
  if (
    !Number.isFinite(input.available) ||
    !Number.isFinite(input.minQuantity) ||
    input.minQuantity < 0
  ) {
    return { eligible: false, reason: "invalid" };
  }
  if (input.available >= input.minQuantity) {
    return { eligible: false, reason: "aboveMin" };
  }
  const cooldown = input.cooldownMs ?? REORDER_COOLDOWN_MS;
  if (input.lastTriggeredAt) {
    const elapsed = input.now.getTime() - input.lastTriggeredAt.getTime();
    if (elapsed >= 0 && elapsed < cooldown) {
      return { eligible: false, reason: "cooldown" };
    }
    if (elapsed < 0) return { eligible: false, reason: "cooldown" };
  }
  return { eligible: true, reason: "ok" };
}

export type ReorderRuleRow = {
  id: string;
  itemId: string;
  sku: string;
  itemName: string;
  unit: string;
  locationId: string | null;
  locationName: string | null;
  minQuantity: number;
  reorderQuantity: number;
  preferredSupplierId: string | null;
  preferredSupplierName: string | null;
  isActive: boolean;
  autoApprove: boolean;
  lastTriggeredAt: Date | null;
};

export async function listReorderRules(
  actor: ServiceActor,
): Promise<ServiceResult<{ rules: ReorderRuleRow[] }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const rows = await prisma.reorderRule.findMany({
    where: reorderRuleScope(actor),
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    take: 500,
    include: {
      inventoryItem: { select: { sku: true, name: true, unit: true } },
      location: { select: { name: true } },
      preferredSupplier: { select: { name: true } },
    },
  });
  return ok({
    rules: rows.map((row) => ({
      id: row.id,
      itemId: row.inventoryItemId,
      sku: row.inventoryItem.sku,
      itemName: row.inventoryItem.name,
      unit: row.inventoryItem.unit,
      locationId: row.locationId,
      locationName: row.location?.name ?? null,
      minQuantity: decimalToNumber(row.minQuantity),
      reorderQuantity: decimalToNumber(row.reorderQuantity),
      preferredSupplierId: row.preferredSupplierId,
      preferredSupplierName: row.preferredSupplier?.name ?? null,
      isActive: row.isActive,
      autoApprove: row.autoApprove,
      lastTriggeredAt: row.lastTriggeredAt,
    })),
  });
}

type RuleInput = {
  itemId?: unknown;
  locationId?: unknown;
  minQuantity?: unknown;
  reorderQuantity?: unknown;
  preferredSupplierId?: unknown;
  isActive?: unknown;
  autoApprove?: unknown;
};

type ParsedRule = {
  itemId: string;
  locationId: string | null;
  minQuantity: Prisma.Decimal;
  reorderQuantity: Prisma.Decimal;
  preferredSupplierId: string | null;
  isActive: boolean;
  autoApprove: boolean;
};

async function validateRuleInput(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  input: RuleInput,
  existing?: {
    inventoryItemId: string;
    locationId: string | null;
    minQuantity: Prisma.Decimal;
    reorderQuantity: Prisma.Decimal;
    preferredSupplierId: string | null;
    isActive: boolean;
    autoApprove: boolean;
  },
): Promise<ServiceResult<ParsedRule & { itemSku: string; itemName: string }>> {
  const itemId = hasValue(input.itemId)
    ? cleanId(input.itemId)
    : existing?.inventoryItemId ?? "";
  if (!itemId) {
    return fail("invalid", { code: REORDER_ERROR_CODES.invalidRule });
  }
  const minRaw =
    input.minQuantity === undefined || input.minQuantity === ""
      ? existing
        ? new Prisma.Decimal(existing.minQuantity)
        : null
      : parseQuantity(input.minQuantity);
  const reorderRaw =
    input.reorderQuantity === undefined || input.reorderQuantity === ""
      ? existing
        ? new Prisma.Decimal(existing.reorderQuantity)
        : null
      : parseQuantity(input.reorderQuantity);
  if (
    !minRaw ||
    !reorderRaw ||
    minRaw.lessThan(0) ||
    minRaw.greaterThan(1_000_000) ||
    reorderRaw.lessThanOrEqualTo(0) ||
    reorderRaw.greaterThan(1_000_000)
  ) {
    return fail("invalid", {
      code: REORDER_ERROR_CODES.invalidQuantity,
    });
  }
  const item = await tx.inventoryItem.findUnique({
    where: { id: itemId },
    select: { id: true, sku: true, name: true, active: true },
  });
  if (!item || !item.active) return fail("not_found");

  const locationId =
    input.locationId === undefined
      ? existing?.locationId ?? null
      : hasValue(input.locationId)
        ? cleanId(input.locationId)
        : null;
  if (locationId) {
    const location = await tx.inventoryLocation.findFirst({
      where: { id: locationId, ...locationScope(actor) },
      select: { id: true, isActive: true },
    });
    if (!location || !location.isActive) return fail("not_found");
  } else if (!isAdminActor(actor)) {
    return fail("invalid", { code: REORDER_ERROR_CODES.invalidRule });
  }

  const preferredSupplierId =
    input.preferredSupplierId === undefined
      ? existing?.preferredSupplierId ?? null
      : hasValue(input.preferredSupplierId)
        ? cleanId(input.preferredSupplierId)
        : null;
  if (preferredSupplierId) {
    const supplier = await tx.supplier.findFirst({
      where: {
        id: preferredSupplierId,
        ...supplierScope(actor),
      },
      select: { id: true, active: true },
    });
    if (!supplier || !supplier.active) return fail("not_found");
  }

  return ok({
    itemId,
    itemSku: item.sku,
    itemName: item.name,
    locationId,
    minQuantity: minRaw,
    reorderQuantity: reorderRaw,
    preferredSupplierId,
    isActive: parseBool(input.isActive, existing?.isActive ?? true),
    autoApprove: parseBool(input.autoApprove, existing?.autoApprove ?? false),
  });
}

export async function createReorderRule(
  actor: ServiceActor,
  input: RuleInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  try {
    return await prisma.$transaction(async (tx) => {
      const parsed = await validateRuleInput(tx, actor, input);
      if (!parsed.ok) return parsed;
      const rule = await tx.reorderRule.create({
        data: {
          inventoryItemId: parsed.data.itemId,
          locationId: parsed.data.locationId,
          minQuantity: parsed.data.minQuantity.toFixed(3),
          reorderQuantity: parsed.data.reorderQuantity.toFixed(3),
          preferredSupplierId: parsed.data.preferredSupplierId,
          isActive: parsed.data.isActive,
          autoApprove: parsed.data.autoApprove,
        },
        select: { id: true },
      });
      await audit(tx, {
        entityType: "ReorderRule",
        entityId: rule.id,
        action: `Opprettet etterfyllingsregel for ${parsed.data.itemSku} ${parsed.data.itemName}`,
        actionCode: "purchasing.reorder.rule_created",
        actor: toAuditActor(actor),
        departmentId: actor.departmentId,
        metadata: {
          itemId: parsed.data.itemId,
          locationId: parsed.data.locationId,
          minQuantity: parsed.data.minQuantity.toFixed(3),
          reorderQuantity: parsed.data.reorderQuantity.toFixed(3),
          autoApprove: parsed.data.autoApprove,
        },
      });
      return ok({ id: rule.id });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail("conflict", { code: REORDER_ERROR_CODES.duplicateRule });
    }
    throw error;
  }
}

export async function updateReorderRule(
  actor: ServiceActor,
  input: RuleInput & { id: unknown },
): Promise<ServiceResult<{ id: string }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(input.id);
  if (!id) return fail("not_found");
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.reorderRule.findFirst({
        where: { id, ...reorderRuleScope(actor) },
        select: {
          id: true,
          inventoryItemId: true,
          locationId: true,
          minQuantity: true,
          reorderQuantity: true,
          preferredSupplierId: true,
          isActive: true,
          autoApprove: true,
        },
      });
      if (!existing) return fail("not_found");
      const parsed = await validateRuleInput(tx, actor, input, existing);
      if (!parsed.ok) return parsed;
      await tx.reorderRule.update({
        where: { id },
        data: {
          inventoryItemId: parsed.data.itemId,
          locationId: parsed.data.locationId,
          minQuantity: parsed.data.minQuantity.toFixed(3),
          reorderQuantity: parsed.data.reorderQuantity.toFixed(3),
          preferredSupplierId: parsed.data.preferredSupplierId,
          isActive: parsed.data.isActive,
          autoApprove: parsed.data.autoApprove,
        },
        select: { id: true },
      });
      await audit(tx, {
        entityType: "ReorderRule",
        entityId: id,
        action: `Endret etterfyllingsregel for ${parsed.data.itemSku} ${parsed.data.itemName}`,
        actionCode: "purchasing.reorder.rule_updated",
        actor: toAuditActor(actor),
        departmentId: actor.departmentId,
        metadata: {
          itemId: parsed.data.itemId,
          minQuantity: parsed.data.minQuantity.toFixed(3),
          reorderQuantity: parsed.data.reorderQuantity.toFixed(3),
          isActive: parsed.data.isActive,
          autoApprove: parsed.data.autoApprove,
        },
      });
      return ok({ id });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail("conflict", { code: REORDER_ERROR_CODES.duplicateRule });
    }
    throw error;
  }
}

export async function deleteReorderRule(
  actor: ServiceActor,
  ruleId: string,
): Promise<ServiceResult<{ id: string }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(ruleId);
  if (!id) return fail("not_found");
  return prisma.$transaction(async (tx) => {
    const existing = await tx.reorderRule.findFirst({
      where: { id, ...reorderRuleScope(actor) },
      include: { inventoryItem: { select: { sku: true, name: true } } },
    });
    if (!existing) return fail("not_found");
    await tx.reorderRule.delete({ where: { id } });
    await audit(tx, {
      entityType: "ReorderRule",
      entityId: id,
      action: `Slettet etterfyllingsregel for ${existing.inventoryItem.sku} ${existing.inventoryItem.name}`,
      actionCode: "purchasing.reorder.rule_deleted",
      actor: toAuditActor(actor),
      departmentId: actor.departmentId,
      metadata: { itemId: existing.inventoryItemId },
    });
    return ok({ id });
  });
}

export type ReorderJobOrder = {
  ruleId: string;
  orderId: string;
  orderNumber: string;
  status: "DRAFT" | "ORDERED";
  itemId: string;
  locationId: string;
  quantity: string;
};

export type ReorderJobSkip = {
  ruleId: string;
  itemId: string;
  locationId: string | null;
  reason:
    | "cooldown"
    | "aboveMin"
    | "openOrder"
    | "noSupplier"
    | "noLocation";
};

export type ReorderJobResult = {
  evaluated: number;
  triggered: number;
  orders: ReorderJobOrder[];
  skipped: ReorderJobSkip[];
};

async function lockRule(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  if (typeof tx.$queryRaw !== "function") return true;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "ReorderRule" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows.length > 0;
}

type RuleWithRelations = Prisma.ReorderRuleGetPayload<{
  include: {
    inventoryItem: { select: { sku: true; name: true; active: true } };
    location: { select: { id: true; departmentId: true; isActive: true; name: true } };
    preferredSupplier: {
      select: { id: true; active: true; departmentId: true; name: true };
    };
  };
}>;

const ruleInclude = {
  inventoryItem: { select: { sku: true, name: true, active: true } },
  location: { select: { id: true, departmentId: true, isActive: true, name: true } },
  preferredSupplier: {
    select: { id: true, active: true, departmentId: true, name: true },
  },
} satisfies Prisma.ReorderRuleInclude;

async function activeReservedQuantity(
  tx: Prisma.TransactionClient,
  itemId: string,
  locationId: string,
): Promise<number> {
  const result = await tx.inventoryReservation.aggregate({
    where: { itemId, locationId, status: "ACTIVE" },
    _sum: { quantity: true },
  });
  return decimalToNumber(result._sum.quantity);
}

async function availableAt(
  tx: Prisma.TransactionClient,
  itemId: string,
  locationId: string,
): Promise<number> {
  const level = await tx.stockLevel.findUnique({
    where: { itemId_locationId: { itemId, locationId } },
    select: { quantity: true },
  });
  const reserved = await activeReservedQuantity(tx, itemId, locationId);
  return roundQuantity(decimalToNumber(level?.quantity) - reserved);
}

async function processRule(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  ruleId: string,
  now: Date,
  cooldownMs: number,
): Promise<
  ServiceResult<{ orders: ReorderJobOrder[]; skipped: ReorderJobSkip[] }>
> {
  if (!(await lockRule(tx, ruleId))) {
    return ok({ orders: [], skipped: [] });
  }
  const rule: RuleWithRelations | null = await tx.reorderRule.findFirst({
    where: { id: ruleId, ...reorderRuleScope(actor) },
    include: ruleInclude,
  });
  if (!rule || !rule.isActive || !rule.inventoryItem.active) {
    return ok({ orders: [], skipped: [] });
  }
  const minQuantity = decimalToNumber(rule.minQuantity);
  if (
    rule.lastTriggeredAt &&
    evaluateReorderTrigger({
      available: 0,
      minQuantity: 1,
      lastTriggeredAt: rule.lastTriggeredAt,
      now,
      cooldownMs,
    }).reason === "cooldown"
  ) {
    return ok({
      orders: [],
      skipped: [
        {
          ruleId,
          itemId: rule.inventoryItemId,
          locationId: rule.locationId,
          reason: "cooldown",
        },
      ],
    });
  }

  const locations = rule.locationId
    ? rule.location
      ? [
          {
            id: rule.location.id,
            departmentId: rule.location.departmentId,
            isActive: rule.location.isActive,
          },
        ]
      : []
    : await tx.inventoryLocation.findMany({
        where: { ...locationScope(actor), isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, departmentId: true, isActive: true },
      });
  if (locations.length === 0) {
    return ok({
      orders: [],
      skipped: [
        {
          ruleId,
          itemId: rule.inventoryItemId,
          locationId: rule.locationId,
          reason: "noLocation",
        },
      ],
    });
  }

  const orders: ReorderJobOrder[] = [];
  const skipped: ReorderJobSkip[] = [];
  let hadBelowMin = false;

  for (const location of locations) {
    if (!location.isActive) continue;
    if (!isAdminActor(actor) && location.departmentId !== actor.departmentId) {
      continue;
    }
    const available = await availableAt(tx, rule.inventoryItemId, location.id);
    const evaluation = evaluateReorderTrigger({
      available,
      minQuantity,
      lastTriggeredAt: rule.lastTriggeredAt,
      now,
      cooldownMs,
    });
    if (!evaluation.eligible) {
      if (evaluation.reason === "aboveMin") {
        skipped.push({
          ruleId,
          itemId: rule.inventoryItemId,
          locationId: location.id,
          reason: "aboveMin",
        });
      }
      continue;
    }
    hadBelowMin = true;

    const supplier = rule.preferredSupplier;
    if (
      !supplier ||
      !supplier.active ||
      (!isAdminActor(actor) &&
        supplier.departmentId !== null &&
        supplier.departmentId !== actor.departmentId)
    ) {
      skipped.push({
        ruleId,
        itemId: rule.inventoryItemId,
        locationId: location.id,
        reason: "noSupplier",
      });
      continue;
    }

    const openLine = await tx.purchaseOrderLine.findFirst({
      where: {
        inventoryItemId: rule.inventoryItemId,
        purchaseOrder: {
          locationId: location.id,
          status: { in: ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"] },
          ...purchaseOrderScope(actor),
        },
      },
      select: { id: true },
    });
    if (openLine) {
      skipped.push({
        ruleId,
        itemId: rule.inventoryItemId,
        locationId: location.id,
        reason: "openOrder",
      });
      continue;
    }

    const departmentId =
      location.departmentId ?? supplier.departmentId ?? actor.departmentId ?? null;
    if (
      !isAdminActor(actor) &&
      departmentId &&
      departmentId !== actor.departmentId
    ) {
      continue;
    }
    const number = await nextOrderNumber(tx);
    const autoApprove = rule.autoApprove;
    const status = autoApprove ? "ORDERED" : "DRAFT";
    const order = await tx.purchaseOrder.create({
      data: {
        number,
        status,
        supplierId: supplier.id,
        locationId: location.id,
        departmentId,
        notes: `Automatisk etterfylling (${rule.inventoryItem.sku})`,
        createdById: actor.id,
        orderedAt: autoApprove ? now : null,
        lines: {
          create: [
            {
              inventoryItemId: rule.inventoryItemId,
              orderedQuantity: rule.reorderQuantity,
              sortOrder: 0,
            },
          ],
        },
      },
      select: { id: true, number: true },
    });
    const quantity = new Prisma.Decimal(rule.reorderQuantity).toFixed(3);
    orders.push({
      ruleId,
      orderId: order.id,
      orderNumber: order.number,
      status,
      itemId: rule.inventoryItemId,
      locationId: location.id,
      quantity,
    });
    await audit(tx, {
      entityType: "PurchaseOrder",
      entityId: order.id,
      action: `Etterfylling opprettet innkjøpsordre ${order.number}`,
      actionCode: "purchasing.reorder.order_created",
      actor: toAuditActor(actor),
      departmentId,
      metadata: {
        ruleId,
        itemId: rule.inventoryItemId,
        locationId: location.id,
        available,
        minQuantity: rule.minQuantity.toString(),
        reorderQuantity: quantity,
        autoApprove,
        status,
      },
    });
  }

  if (orders.length > 0) {
    await tx.reorderRule.update({
      where: { id: ruleId },
      data: { lastTriggeredAt: now },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "ReorderRule",
      entityId: ruleId,
      action: `Utløste etterfylling for ${rule.inventoryItem.sku} ${rule.inventoryItem.name}`,
      actionCode: "purchasing.reorder.triggered",
      actor: toAuditActor(actor),
      departmentId: actor.departmentId,
      metadata: {
        orderCount: orders.length,
        orders: orders.map((order) => order.orderNumber),
      },
    });
  } else if (!hadBelowMin && skipped.length === 0) {
    skipped.push({
      ruleId,
      itemId: rule.inventoryItemId,
      locationId: rule.locationId,
      reason: "aboveMin",
    });
  }
  return ok({ orders, skipped });
}

/**
 * Kjører etterfyllingsjobben for alle aktive regler aktøren ser. Returnerer
 * en oppsummering per regel og idempotens-grunner for hoppede kandidater.
 */
export async function runReorderJob(
  actor: ServiceActor,
  options: { now?: Date; cooldownMs?: number } = {},
): Promise<ServiceResult<ReorderJobResult>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const now = options.now instanceof Date ? options.now : new Date();
  const cooldownMs = options.cooldownMs ?? REORDER_COOLDOWN_MS;

  const rules = await prisma.reorderRule.findMany({
    where: { ...reorderRuleScope(actor), isActive: true },
    orderBy: { inventoryItemId: "asc" },
    select: { id: true },
  });

  const orders: ReorderJobOrder[] = [];
  const skipped: ReorderJobSkip[] = [];
  for (const rule of rules) {
    const result = await prisma.$transaction((tx) =>
      processRule(tx, actor, rule.id, now, cooldownMs),
    );
    if (!result.ok) return result;
    orders.push(...result.data.orders);
    skipped.push(...result.data.skipped);
  }

  return ok({
    evaluated: rules.length,
    triggered: orders.length,
    orders,
    skipped,
  });
}
