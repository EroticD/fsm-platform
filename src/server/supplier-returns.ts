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
  canTakeFromStock,
  decimalToNumber,
  nextStockQuantity,
  roundQuantity,
} from "@/lib/inventory";
import {
  parseQuantity,
  parseUnitCost,
  roundLineMoney,
} from "@/lib/purchasing";
import { lockStockLevel } from "@/server/inventory";
import {
  markSerialsOutbound,
  pickLotsForReturn,
  pickSerialsForReturn,
  restoreSerials,
} from "@/server/inventory-tracking";
import {
  canTransitionSupplierInvoice,
  isSupplierInvoiceStatus,
  supplierInvoiceScope,
} from "@/server/supplier-invoices";
import { purchaseOrderScope, supplierScope } from "@/server/purchasing";

/**
 * INV-01: Retur og kredit mot leverandør.
 *
 * En retur er et utkast til den sendes. Når status går fra DRAFT til SENT,
 * trekkes beholdningen på lokasjonen med en negativ `StockMovement` (type
 * OUT) etter at tilgjengelig mengde er kontrollert. Kansellering av en sendt
 * retur reverserer bevegelsen med en IN-bevegelse. Nummeret tildeles fra en
 * teller beskyttet av en transaksjonslås, slik at samtidige opprettelser ikke
 * kolliderer.
 */

export const SUPPLIER_RETURN_STATUSES = [
  "DRAFT",
  "SENT",
  "CREDITED",
  "CANCELLED",
] as const;

export type SupplierReturnStatus = (typeof SUPPLIER_RETURN_STATUSES)[number];

export const SUPPLIER_RETURN_TRANSITIONS: Record<
  SupplierReturnStatus,
  readonly SupplierReturnStatus[]
> = {
  DRAFT: ["SENT", "CANCELLED"],
  SENT: ["CREDITED", "CANCELLED"],
  CREDITED: [],
  CANCELLED: [],
};

export const RETURN_ERROR_CODES = {
  invalidReturn: "purchasing.invalidReturn",
  invalidLine: "purchasing.invalidReturnLine",
  invalidTransition: "purchasing.invalidReturnTransition",
  insufficientStock: "purchasing.insufficientReturnStock",
  duplicateNumber: "purchasing.duplicateReturnNumber",
} as const;

export function isSupplierReturnStatus(
  value: unknown,
): value is SupplierReturnStatus {
  return (SUPPLIER_RETURN_STATUSES as readonly string[]).includes(String(value));
}

export function canTransitionSupplierReturn(
  from: SupplierReturnStatus,
  to: SupplierReturnStatus,
): boolean {
  return SUPPLIER_RETURN_TRANSITIONS[from].includes(to);
}

function hasValue(value: unknown): boolean {
  return String(value ?? "").trim().length > 0;
}

function cleanId(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/** Avdelingssperre for returer: følger ordren eller leverandøren. */
export function supplierReturnScope(
  actor: ServiceActor,
): Prisma.SupplierReturnWhereInput {
  if (!actor?.isActive) return { id: { in: [] } };
  if (isAdminActor(actor)) return {};
  if (!actor.departmentId) return { id: { in: [] } };
  return {
    supplier: {
      OR: [{ departmentId: actor.departmentId }, { departmentId: null }],
    },
    OR: [
      { purchaseOrderId: null },
      { purchaseOrder: { departmentId: actor.departmentId } },
    ],
  };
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

async function lockSupplierReturn(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  if (typeof tx.$queryRaw !== "function") return true;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "SupplierReturn" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows.length > 0;
}

async function nextReturnNumber(tx: Prisma.TransactionClient): Promise<string> {
  if (typeof tx.$queryRaw === "function") {
    await tx.$queryRaw`
      SELECT pg_advisory_xact_lock(hashtext('supplier_return_number'))::text AS lock
    `;
  }
  const count = await tx.supplierReturn.count();
  const year = new Date().getUTCFullYear();
  return `RET-${year}-${String(count + 1).padStart(5, "0")}`;
}

const returnInclude = {
  supplier: { select: { id: true, name: true, departmentId: true } },
  purchaseOrder: { select: { id: true, number: true, departmentId: true } },
  supplierInvoice: { select: { id: true, invoiceNumber: true, status: true } },
  lines: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      quantity: true,
      unitCost: true,
      sortOrder: true,
      inventoryItemId: true,
      locationId: true,
      inventoryItem: {
        select: { sku: true, name: true, unit: true, serialTracking: true, lotTracking: true },
      },
      location: { select: { name: true, departmentId: true } },
    },
  },
} satisfies Prisma.SupplierReturnInclude;

type ReturnWithLines = Prisma.SupplierReturnGetPayload<{
  include: typeof returnInclude;
}>;

async function findAccessibleReturn(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  id: string,
): Promise<ReturnWithLines | null> {
  return tx.supplierReturn.findFirst({
    where: { id, ...supplierReturnScope(actor) },
    include: returnInclude,
  });
}

export type RawReturnLineInput = {
  itemId: unknown;
  locationId: unknown;
  quantity: unknown;
  unitCost?: unknown;
};

export type ParsedReturnLine = {
  itemId: string;
  locationId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
};

export function parseSupplierReturnLines(
  rawLines: readonly RawReturnLineInput[],
): ServiceResult<ParsedReturnLine[]> {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 200) {
    return fail("invalid", { code: RETURN_ERROR_CODES.invalidLine });
  }
  const lines: ParsedReturnLine[] = [];
  for (const raw of rawLines) {
    const itemId = cleanId(raw.itemId);
    const locationId = cleanId(raw.locationId);
    const quantity = parseQuantity(raw.quantity);
    const unitCost =
      raw.unitCost === undefined || raw.unitCost === ""
        ? new Prisma.Decimal(0)
        : parseUnitCost(raw.unitCost);
    if (
      !itemId ||
      !locationId ||
      !quantity ||
      quantity.lessThanOrEqualTo(0) ||
      quantity.greaterThan(1_000_000) ||
      !unitCost
    ) {
      return fail("invalid", { code: RETURN_ERROR_CODES.invalidLine });
    }
    lines.push({ itemId, locationId, quantity, unitCost });
  }
  return ok(lines);
}

export type SupplierReturnListRow = {
  id: string;
  number: string;
  status: string;
  supplierId: string;
  supplierName: string;
  purchaseOrderNumber: string | null;
  supplierInvoiceNumber: string | null;
  reason: string | null;
  createdAt: Date;
  lineCount: number;
  total: string;
};

export async function listSupplierReturns(
  actor: ServiceActor,
  params: { q?: unknown } = {},
): Promise<ServiceResult<{ returns: SupplierReturnListRow[] }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const q = cleanText(params.q, { maxLength: LIMITS.short });
  const rows = await prisma.supplierReturn.findMany({
    where: {
      ...supplierReturnScope(actor),
      ...(q
        ? {
            OR: [
              { number: { contains: q, mode: "insensitive" } },
              { supplier: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
    include: {
      supplier: { select: { name: true } },
      purchaseOrder: { select: { number: true } },
      supplierInvoice: { select: { invoiceNumber: true } },
      lines: { select: { quantity: true, unitCost: true } },
    },
  });
  return ok({
    returns: rows.map((row) => {
      const total = row.lines.reduce(
        (sum, line) =>
          sum.add(
            roundLineMoney(
              new Prisma.Decimal(line.quantity).mul(line.unitCost),
            ),
          ),
        new Prisma.Decimal(0),
      );
      return {
        id: row.id,
        number: row.number,
        status: row.status,
        supplierId: row.supplierId,
        supplierName: row.supplier.name,
        purchaseOrderNumber: row.purchaseOrder?.number ?? null,
        supplierInvoiceNumber: row.supplierInvoice?.invoiceNumber ?? null,
        reason: row.reason,
        createdAt: row.createdAt,
        lineCount: row.lines.length,
        total: roundLineMoney(total).toFixed(2),
      };
    }),
  });
}

export type SupplierReturnDetail = {
  header: SupplierReturnListRow & { departmentId: string | null };
  lines: Array<{
    id: string;
    itemId: string;
    sku: string;
    name: string;
    unit: string;
    locationId: string;
    locationName: string;
    quantity: number;
    unitCost: number;
    lineTotal: string;
    serialTracking: boolean;
    lotTracking: boolean;
  }>;
  availableTransitions: readonly SupplierReturnStatus[];
  suppliers: Array<{ id: string; name: string }>;
  items: Array<{ id: string; sku: string; name: string; unit: string }>;
  locations: Array<{ id: string; name: string }>;
};

export async function getSupplierReturn(
  actor: ServiceActor,
  returnId: string,
): Promise<ServiceResult<SupplierReturnDetail>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const id = cleanId(returnId);
  if (!id) return fail("not_found");
  const row = await prisma.supplierReturn.findFirst({
    where: { id, ...supplierReturnScope(actor) },
    include: returnInclude,
  });
  if (!row) return fail("not_found");
  const [suppliers, items, locations] = await Promise.all([
    prisma.supplier.findMany({
      where: { ...supplierScope(actor), active: true },
      orderBy: { name: "asc" },
      take: 300,
      select: { id: true, name: true },
    }),
    prisma.inventoryItem.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, sku: true, name: true, unit: true },
    }),
    prisma.inventoryLocation.findMany({
      where: {
        isActive: true,
        ...(isAdminActor(actor)
          ? {}
          : { departmentId: actor.departmentId ?? "__none__" }),
      },
      orderBy: { name: "asc" },
      take: 300,
      select: { id: true, name: true },
    }),
  ]);
  const currentStatus = isSupplierReturnStatus(row.status) ? row.status : "DRAFT";
  const lines = row.lines.map((line) => ({
    id: line.id,
    itemId: line.inventoryItemId,
    sku: line.inventoryItem.sku,
    name: line.inventoryItem.name,
    unit: line.inventoryItem.unit,
    locationId: line.locationId,
    locationName: line.location.name,
    quantity: decimalToNumber(line.quantity),
    unitCost: decimalToNumber(line.unitCost),
    lineTotal: roundLineMoney(
      new Prisma.Decimal(line.quantity).mul(line.unitCost),
    ).toFixed(2),
    serialTracking: line.inventoryItem.serialTracking,
    lotTracking: line.inventoryItem.lotTracking,
  }));
  const total = lines.reduce(
    (sum, line) => sum + Number(line.lineTotal),
    0,
  );
  return ok({
    header: {
      id: row.id,
      number: row.number,
      status: row.status,
      supplierId: row.supplierId,
      supplierName: row.supplier.name,
      purchaseOrderNumber: row.purchaseOrder?.number ?? null,
      supplierInvoiceNumber: row.supplierInvoice?.invoiceNumber ?? null,
      reason: row.reason,
      createdAt: row.createdAt,
      lineCount: lines.length,
      total: total.toFixed(2),
      departmentId: row.purchaseOrder?.departmentId ?? row.supplier.departmentId ?? null,
    },
    lines,
    availableTransitions: SUPPLIER_RETURN_TRANSITIONS[currentStatus],
    suppliers,
    items,
    locations,
  });
}

export type CreateSupplierReturnInput = {
  supplierId: unknown;
  purchaseOrderId?: unknown;
  supplierInvoiceId?: unknown;
  reason?: unknown;
  lines: readonly RawReturnLineInput[];
};

export async function createSupplierReturn(
  actor: ServiceActor,
  input: CreateSupplierReturnInput,
): Promise<ServiceResult<{ id: string; number: string }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;

  const supplierId = cleanId(input.supplierId);
  if (!supplierId) {
    return fail("invalid", { code: RETURN_ERROR_CODES.invalidReturn });
  }
  const purchaseOrderId = hasValue(input.purchaseOrderId)
    ? cleanId(input.purchaseOrderId)
    : null;
  const supplierInvoiceId = hasValue(input.supplierInvoiceId)
    ? cleanId(input.supplierInvoiceId)
    : null;
  const reason = cleanText(input.reason, { maxLength: LIMITS.text }) || null;
  const parsedLines = parseSupplierReturnLines(input.lines);
  if (!parsedLines.ok) return parsedLines;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.findFirst({
          where: { id: supplierId, ...supplierScope(actor) },
          select: { id: true, departmentId: true },
        });
        if (!supplier) return fail("not_found");
        if (purchaseOrderId) {
          const order = await tx.purchaseOrder.findFirst({
            where: { id: purchaseOrderId, ...purchaseOrderScope(actor) },
            select: { id: true, supplierId: true },
          });
          if (!order) return fail("not_found");
          if (order.supplierId !== supplierId) {
            return fail("invalid", { code: RETURN_ERROR_CODES.invalidReturn });
          }
        }
        if (supplierInvoiceId) {
          const invoice = await tx.supplierInvoice.findFirst({
            where: { id: supplierInvoiceId, ...supplierInvoiceScope(actor) },
            select: { id: true, supplierId: true },
          });
          if (!invoice) return fail("not_found");
          if (invoice.supplierId !== supplierId) {
            return fail("invalid", { code: RETURN_ERROR_CODES.invalidReturn });
          }
        }
        for (const line of parsedLines.data) {
          const item = await tx.inventoryItem.findUnique({
            where: { id: line.itemId },
            select: { id: true, active: true },
          });
          if (!item || !item.active) return fail("not_found");
          const location = await tx.inventoryLocation.findFirst({
            where: {
              id: line.locationId,
              ...(isAdminActor(actor)
                ? {}
                : { departmentId: actor.departmentId ?? "__none__" }),
            },
            select: { id: true, isActive: true },
          });
          if (!location || !location.isActive) return fail("not_found");
        }

        const number = await nextReturnNumber(tx);
        const created = await tx.supplierReturn.create({
          data: {
            supplierId,
            purchaseOrderId,
            supplierInvoiceId,
            number,
            reason,
            createdById: actor.id,
            lines: {
              create: parsedLines.data.map((line, index) => ({
                inventoryItemId: line.itemId,
                locationId: line.locationId,
                quantity: line.quantity.toFixed(3),
                unitCost: line.unitCost.toFixed(2),
                sortOrder: index,
              })),
            },
          },
          select: { id: true, number: true },
        });
        await audit(tx, {
          entityType: "SupplierReturn",
          entityId: created.id,
          action: `Opprettet retur ${created.number}`,
          actionCode: "purchasing.return.created",
          actor: toAuditActor(actor),
          departmentId: supplier.departmentId ?? actor.departmentId ?? null,
          metadata: {
            supplierId,
            purchaseOrderId,
            supplierInvoiceId,
            lineCount: parsedLines.data.length,
          },
        });
        return ok({ id: created.id, number: created.number });
      });
    } catch (error) {
      if (isUniqueViolation(error) && attempt < 2) continue;
      if (isUniqueViolation(error)) {
        return fail("conflict", { code: RETURN_ERROR_CODES.duplicateNumber });
      }
      throw error;
    }
  }
  return fail("conflict", { code: RETURN_ERROR_CODES.duplicateNumber });
}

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

async function sendReturnTx(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  ret: ReturnWithLines,
): Promise<ServiceResult<{ id: string; status: SupplierReturnStatus }>> {
  const lines = [...ret.lines].sort((a, b) => {
    const keyA = `${a.inventoryItemId}:${a.locationId}`;
    const keyB = `${b.inventoryItemId}:${b.locationId}`;
    return keyA.localeCompare(keyB);
  });
  const trackingByLine = new Map<
    string,
    { serialNumbers: string[]; lotNumbers: string[] }
  >();
  for (const line of lines) {
    const quantity = decimalToNumber(line.quantity);
    const serials = line.inventoryItem.serialTracking
      ? await pickSerialsForReturn(tx, {
          itemId: line.inventoryItemId,
          locationId: line.locationId,
          quantity,
        })
      : ok({ serialNumbers: [] as string[] });
    if (!serials.ok) return serials;
    const lots = line.inventoryItem.lotTracking
      ? await pickLotsForReturn(tx, {
          itemId: line.inventoryItemId,
          locationId: line.locationId,
        })
      : ok({ lotNumbers: [] as string[] });
    if (!lots.ok) return lots;
    trackingByLine.set(line.id, {
      serialNumbers: serials.data.serialNumbers,
      lotNumbers: lots.data.lotNumbers,
    });
  }

  for (const line of lines) {
    const quantity = decimalToNumber(line.quantity);
    const current = await lockStockLevel(tx, line.inventoryItemId, line.locationId);
    const reserved = await activeReservedQuantity(
      tx,
      line.inventoryItemId,
      line.locationId,
    );
    const available = roundQuantity(current - reserved);
    if (!canTakeFromStock(available, quantity)) {
      return fail("conflict", {
        code: RETURN_ERROR_CODES.insufficientStock,
        itemId: line.inventoryItemId,
        locationId: line.locationId,
        available,
        requested: quantity,
      });
    }
    const next = nextStockQuantity(current, "OUT", quantity);
    await tx.stockLevel.update({
      where: {
        itemId_locationId: {
          itemId: line.inventoryItemId,
          locationId: line.locationId,
        },
      },
      data: { quantity: next },
    });
    const tracking = trackingByLine.get(line.id) ?? {
      serialNumbers: [],
      lotNumbers: [],
    };
    await tx.stockMovement.create({
      data: {
        itemId: line.inventoryItemId,
        locationId: line.locationId,
        type: "OUT",
        quantity,
        reason: `Retur ${ret.number}`,
        serialNumbers: tracking.serialNumbers,
        lotNumbers: tracking.lotNumbers,
        userId: actor.id,
      },
      select: { id: true },
    });
    if (line.inventoryItem.serialTracking) {
      const marked = await markSerialsOutbound(tx, {
        itemId: line.inventoryItemId,
        locationId: line.locationId,
        item: line.inventoryItem,
        serialNumbers: tracking.serialNumbers,
        status: "RETURNED",
      });
      if (!marked.ok) return marked;
    }
  }
  const now = new Date();
  await tx.supplierReturn.update({
    where: { id: ret.id },
    data: { status: "SENT" },
    select: { id: true },
  });
  await audit(tx, {
    entityType: "SupplierReturn",
    entityId: ret.id,
    action: `Sendte retur ${ret.number}`,
    actionCode: "purchasing.return.sent",
    actor: toAuditActor(actor),
    departmentId: ret.purchaseOrder?.departmentId ?? ret.supplier.departmentId ?? null,
    metadata: {
      status: "SENT",
      sentAt: now.toISOString(),
      lines: lines.map((line) => ({
        itemId: line.inventoryItemId,
        locationId: line.locationId,
        quantity: decimalToNumber(line.quantity),
        serialNumbers: trackingByLine.get(line.id)?.serialNumbers ?? [],
        lotNumbers: trackingByLine.get(line.id)?.lotNumbers ?? [],
      })),
    },
  });
  return ok({ id: ret.id, status: "SENT" as const });
}

async function cancelReturnTx(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  ret: ReturnWithLines,
): Promise<ServiceResult<{ id: string; status: SupplierReturnStatus }>> {
  if (ret.status === "SENT") {
    const lines = [...ret.lines].sort((a, b) => {
      const keyA = `${a.inventoryItemId}:${a.locationId}`;
      const keyB = `${b.inventoryItemId}:${b.locationId}`;
      return keyA.localeCompare(keyB);
    });
    for (const line of lines) {
      const quantity = decimalToNumber(line.quantity);
      const original = await tx.stockMovement.findFirst({
        where: {
          itemId: line.inventoryItemId,
          locationId: line.locationId,
          type: "OUT",
          reason: `Retur ${ret.number}`,
        },
        orderBy: { createdAt: "asc" },
        select: { serialNumbers: true, lotNumbers: true, expiryDate: true },
      });
      const current = await lockStockLevel(tx, line.inventoryItemId, line.locationId);
      const next = nextStockQuantity(current, "IN", quantity);
      await tx.stockLevel.update({
        where: {
          itemId_locationId: {
            itemId: line.inventoryItemId,
            locationId: line.locationId,
          },
        },
        data: { quantity: next },
      });
      const serialNumbers = original?.serialNumbers ?? [];
      await tx.stockMovement.create({
        data: {
          itemId: line.inventoryItemId,
          locationId: line.locationId,
          type: "IN",
          quantity,
          reason: `Kansellert retur ${ret.number}`,
          serialNumbers,
          lotNumbers: original?.lotNumbers ?? [],
          expiryDate: original?.expiryDate ?? null,
          userId: actor.id,
        },
        select: { id: true },
      });
      if (line.inventoryItem.serialTracking) {
        await restoreSerials(tx, {
          itemId: line.inventoryItemId,
          locationId: line.locationId,
          serialNumbers,
        });
      }
    }
  }
  await tx.supplierReturn.update({
    where: { id: ret.id },
    data: { status: "CANCELLED" },
    select: { id: true },
  });
  await audit(tx, {
    entityType: "SupplierReturn",
    entityId: ret.id,
    action: `Kansellerte retur ${ret.number}`,
    actionCode: "purchasing.return.cancelled",
    actor: toAuditActor(actor),
    departmentId: ret.purchaseOrder?.departmentId ?? ret.supplier.departmentId ?? null,
    metadata: { previousStatus: ret.status, reversedStock: ret.status === "SENT" },
  });
  return ok({ id: ret.id, status: "CANCELLED" as const });
}

export async function transitionSupplierReturn(
  actor: ServiceActor,
  returnId: string,
  input: { status: unknown },
): Promise<ServiceResult<{ id: string; status: SupplierReturnStatus }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(returnId);
  const target = String(input.status ?? "").trim();
  if (!id || !isSupplierReturnStatus(target)) {
    return fail("invalid", { code: RETURN_ERROR_CODES.invalidReturn });
  }

  return prisma.$transaction(async (tx) => {
    if (!(await lockSupplierReturn(tx, id))) return fail("not_found");
    const ret = await findAccessibleReturn(tx, actor, id);
    if (!ret) return fail("not_found");
    const current = isSupplierReturnStatus(ret.status) ? ret.status : "DRAFT";
    if (current === target || !canTransitionSupplierReturn(current, target)) {
      return fail("conflict", {
        code: RETURN_ERROR_CODES.invalidTransition,
        from: current,
        to: target,
      });
    }
    if (target === "SENT") {
      return sendReturnTx(tx, actor, ret);
    }
    if (target === "CANCELLED") {
      return cancelReturnTx(tx, actor, ret);
    }
    // target === "CREDITED": stock ble trukket ved SENT. Krediter fakturaen
    // dersom returen er knyttet til en åpen/avtalt leverandørfaktura.
    if (ret.supplierInvoiceId) {
      const invoice = await tx.supplierInvoice.findFirst({
        where: { id: ret.supplierInvoiceId, ...supplierInvoiceScope(actor) },
        select: { id: true, invoiceNumber: true, status: true, supplierId: true },
      });
      if (!invoice) return fail("not_found");
      if (invoice.supplierId !== ret.supplierId) {
        return fail("invalid", { code: RETURN_ERROR_CODES.invalidReturn });
      }
      const invoiceStatus = isSupplierInvoiceStatus(invoice.status)
        ? invoice.status
        : "OPEN";
      if (invoiceStatus !== "CREDITED") {
        if (!canTransitionSupplierInvoice(invoiceStatus, "CREDITED")) {
          return fail("conflict", {
            code: RETURN_ERROR_CODES.invalidTransition,
            invoiceStatus,
          });
        }
        await tx.supplierInvoice.update({
          where: { id: invoice.id },
          data: { status: "CREDITED" },
          select: { id: true },
        });
        await audit(tx, {
          entityType: "SupplierInvoice",
          entityId: invoice.id,
          action: `Krediterte leverandørfaktura ${invoice.invoiceNumber} via retur ${ret.number}`,
          actionCode: "purchasing.invoice.credited",
          actor: toAuditActor(actor),
          departmentId:
            ret.purchaseOrder?.departmentId ?? ret.supplier.departmentId ?? null,
          metadata: { returnId: ret.id, returnNumber: ret.number },
        });
      }
    }
    await tx.supplierReturn.update({
      where: { id },
      data: { status: "CREDITED" },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "SupplierReturn",
      entityId: id,
      action: `Krediterte retur ${ret.number}`,
      actionCode: "purchasing.return.credited",
      actor: toAuditActor(actor),
      departmentId: ret.purchaseOrder?.departmentId ?? ret.supplier.departmentId ?? null,
      metadata: {
        previousStatus: current,
        supplierInvoiceId: ret.supplierInvoiceId,
      },
    });
    return ok({ id, status: "CREDITED" as const });
  });
}
