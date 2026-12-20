// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger
// som historiske driftsdata, ikke UI-tekst.
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { cleanText, LIMITS } from "@/lib/sanitize";
import { toCsv } from "@/lib/csv";
import { decimalToNumber } from "@/lib/inventory";
import {
  calculateLineTotal,
  calculatePurchaseOrderTotals,
} from "@/lib/purchasing";
import {
  can,
  fail,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceFailure,
  type ServiceResult,
} from "@/server/actor";
import { requireModule } from "@/server/modules";
import { purchaseOrderScope } from "@/server/purchasing";

/**
 * INV-01: Ordreutsending og EDI.
 *
 * Hver utsendelse lagres som en `PurchaseOrderDispatch` med metoden,
 * referansen og den eksakte payloaden som ble generert. Ordren får
 * `dispatchedAt`, `dispatchMethod` og `dispatchReference` satt i samme
 * transaksjon. Payloaden kan hentes som JSON, CSV eller EDIFACT.
 */

export const DISPATCH_METHODS = ["EMAIL", "EDI", "CSV", "MANUAL"] as const;
export type DispatchMethod = (typeof DISPATCH_METHODS)[number];

export const PAYLOAD_FORMATS = ["json", "csv", "edi"] as const;
export type PayloadFormat = (typeof PAYLOAD_FORMATS)[number];

export const DISPATCH_ERROR_CODES = {
  invalidMethod: "purchasing.invalidDispatchMethod",
  invalidOrder: "purchasing.invalidOrder",
  invalidTransition: "purchasing.invalidDispatchTransition",
  nothingToDispatch: "purchasing.nothingToDispatch",
  invalidFormat: "purchasing.invalidDispatchFormat",
} as const;

export function isDispatchMethod(value: unknown): value is DispatchMethod {
  return (DISPATCH_METHODS as readonly string[]).includes(String(value));
}

export function isPayloadFormat(value: unknown): value is PayloadFormat {
  return (PAYLOAD_FORMATS as readonly string[]).includes(String(value));
}

export function formatForMethod(method: DispatchMethod): PayloadFormat {
  if (method === "EDI") return "edi";
  if (method === "CSV") return "csv";
  return "json";
}

/** Ordre kan sendes når den er bestilt og ikke fullt mottatt/avbestilt. */
export function canDispatchPurchaseOrder(
  status: string,
  lineCount: number,
): boolean {
  return (
    lineCount > 0 &&
    (status === "ORDERED" || status === "PARTIALLY_RECEIVED")
  );
}

export type DispatchOrderLine = {
  sku: string;
  name: string;
  unit: string;
  orderedQuantity: number;
  unitCost: number;
};

export type DispatchOrder = {
  number: string;
  status: string;
  supplierName: string;
  supplierOrgNumber: string | null;
  supplierEmail: string | null;
  locationName: string;
  expectedAt: Date | null;
  notes: string | null;
  orderedAt: Date | null;
  lines: DispatchOrderLine[];
};

function isoDate(value: Date | null): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

function ediText(value: string): string {
  return value.replace(/['+:\r\n]/g, " ").trim();
}

function ediDate(value: Date | null): string {
  if (!value) return "00000000";
  return value.toISOString().slice(0, 10).replace(/-/g, "");
}

/** Bygger JSON-payloaden (objektet som også lagres i `payloadJson`). */
export function buildJsonPayload(order: DispatchOrder): Record<string, unknown> {
  const totals = calculatePurchaseOrderTotals(
    order.lines.map((line) => ({
      orderedQuantity: line.orderedQuantity,
      receivedQuantity: 0,
      unitCost: line.unitCost,
    })),
  );
  return {
    documentType: "PURCHASE_ORDER",
    version: 1,
    number: order.number,
    status: order.status,
    supplier: {
      name: order.supplierName,
      orgNumber: order.supplierOrgNumber,
      email: order.supplierEmail,
    },
    shipTo: { location: order.locationName },
    expectedAt: isoDate(order.expectedAt),
    orderedAt: order.orderedAt ? order.orderedAt.toISOString() : null,
    notes: order.notes,
    lines: order.lines.map((line, index) => ({
      lineNumber: index + 1,
      sku: line.sku,
      name: line.name,
      unit: line.unit,
      quantity: line.orderedQuantity,
      unitCost: line.unitCost,
      lineTotal: calculateLineTotal(
        line.orderedQuantity,
        line.unitCost,
      ).toFixed(2),
    })),
    total: totals.orderedTotal,
  };
}

export function buildCsvPayload(order: DispatchOrder): string {
  const header = [
    "orderNumber",
    "supplier",
    "shipTo",
    "expectedDate",
    "lineNumber",
    "sku",
    "item",
    "unit",
    "quantity",
    "unitCost",
    "lineTotal",
  ];
  const rows = order.lines.map((line, index) => [
    order.number,
    order.supplierName,
    order.locationName,
    isoDate(order.expectedAt),
    String(index + 1),
    line.sku,
    line.name,
    line.unit,
    String(line.orderedQuantity),
    line.unitCost.toFixed(2),
    calculateLineTotal(line.orderedQuantity, line.unitCost).toFixed(2),
  ]);
  return toCsv(header, rows);
}

/** Enkel, deterministisk EDIFACT ORDERS D96A-melding. */
export function buildEdiPadyload(order: DispatchOrder): string {
  const supplier = ediText(order.supplierOrgNumber || order.supplierName);
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, "0")}${String(now.getUTCDate()).padStart(2, "0")}:${String(now.getUTCHours()).padStart(2, "0")}${String(now.getUTCMinutes()).padStart(2, "0")}`;
  const segments: string[] = [];
  segments.push(`UNB+UNOC:3+FSM+SENDER+${stamp}+${ediText(order.number)}`);
  segments.push("UNH+1+ORDERS:D96A:UN");
  segments.push(`BGM+220+${ediText(order.number)}+9`);
  segments.push(`DTM+137:${ediDate(order.orderedAt) || ediDate(now)}:102`);
  if (order.expectedAt) {
    segments.push(`DTM+63:${ediDate(order.expectedAt)}:102`);
  }
  segments.push(`NAD+BY+FSM+++FSM`);
  segments.push(`NAD+SU+${supplier}`);
  order.lines.forEach((line, index) => {
    segments.push(`LIN+${index + 1}++${ediText(line.sku)}:SA`);
    segments.push(`IMD+F++:::${ediText(line.name)}`);
    segments.push(`QTY+21:${line.orderedQuantity}`);
    segments.push(`PRI+AAA:${line.unitCost.toFixed(2)}`);
  });
  segments.push("UNS+S");
  segments.push(`CNT+2:${order.lines.length}`);
  const bodyCount = segments.length - 1;
  segments.push(`UNT+${bodyCount + 1}+1`);
  segments.push(`UNZ+1+${ediText(order.number)}`);
  return `${segments.join("'")}'`;
}

export function generatePurchaseOrderPayload(
  order: DispatchOrder,
  format: PayloadFormat,
): string {
  if (format === "csv") return buildCsvPayload(order);
  if (format === "edi") return buildEdiPadyload(order);
  return JSON.stringify(buildJsonPayload(order), null, 2);
}

export function payloadContentType(format: PayloadFormat): string {
  if (format === "csv") return "text/csv; charset=utf-8";
  if (format === "edi") return "application/edifact; charset=utf-8";
  return "application/json; charset=utf-8";
}

export function payloadExtension(format: PayloadFormat): string {
  if (format === "csv") return "csv";
  if (format === "edi") return "edi";
  return "json";
}

const dispatchOrderInclude = {
  supplier: {
    select: { id: true, name: true, orgNumber: true, email: true },
  },
  location: { select: { id: true, name: true } },
  lines: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      inventoryItemId: true,
      orderedQuantity: true,
      receivedQuantity: true,
      unitCost: true,
      inventoryItem: { select: { sku: true, name: true, unit: true } },
    },
  },
} satisfies Prisma.PurchaseOrderInclude;

type DispatchOrderRow = Prisma.PurchaseOrderGetPayload<{
  include: typeof dispatchOrderInclude;
}>;

function toDispatchOrder(order: DispatchOrderRow): DispatchOrder {
  return {
    number: order.number,
    status: order.status,
    supplierName: order.supplier.name,
    supplierOrgNumber: order.supplier.orgNumber,
    supplierEmail: order.supplier.email,
    locationName: order.location.name,
    expectedAt: order.expectedAt,
    notes: order.notes,
    orderedAt: order.orderedAt,
    lines: order.lines.map((line) => ({
      sku: line.inventoryItem.sku,
      name: line.inventoryItem.name,
      unit: line.inventoryItem.unit,
      orderedQuantity: decimalToNumber(line.orderedQuantity),
      unitCost: decimalToNumber(line.unitCost),
    })),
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

function cleanId(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

async function lockOrder(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  if (typeof tx.$queryRaw !== "function") return true;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows.length > 0;
}

export type DispatchResult = {
  id: string;
  orderId: string;
  orderNumber: string;
  method: DispatchMethod;
  reference: string;
  dispatchedAt: Date;
  payloadFormat: PayloadFormat;
  payload: string;
};

/** Lagrer en utsendelse og oppdaterer ordrens utsendingsfelter. */
export async function dispatchPurchaseOrder(
  actor: ServiceActor,
  orderId: string,
  input: { method: unknown; reference?: unknown },
): Promise<ServiceResult<DispatchResult>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(orderId);
  const method = String(input.method ?? "").trim().toUpperCase();
  if (!id || !isDispatchMethod(method)) {
    return fail("invalid", { code: DISPATCH_ERROR_CODES.invalidMethod });
  }
  const referenceInput = cleanText(input.reference, { maxLength: LIMITS.short });
  if (referenceInput.length > 200) {
    return fail("invalid", { code: DISPATCH_ERROR_CODES.invalidMethod });
  }

  return prisma.$transaction(async (tx) => {
    if (!(await lockOrder(tx, id))) return fail("not_found");
    const order = await tx.purchaseOrder.findFirst({
      where: { id, ...purchaseOrderScope(actor) },
      include: dispatchOrderInclude,
    });
    if (!order) return fail("not_found");
    if (!canDispatchPurchaseOrder(order.status, order.lines.length)) {
      return fail("conflict", {
        code:
          order.lines.length === 0
            ? DISPATCH_ERROR_CODES.nothingToDispatch
            : DISPATCH_ERROR_CODES.invalidTransition,
        status: order.status,
      });
    }
    const format = formatForMethod(method);
    const payload = generatePurchaseOrderPayload(toDispatchOrder(order), format);
    const reference =
      referenceInput || order.dispatchReference || `${order.number}-${method}`;
    const dispatchedAt = new Date();
    const dispatch = await tx.purchaseOrderDispatch.create({
      data: {
        purchaseOrderId: id,
        method,
        reference,
        payloadJson: { format, content: payload },
        sentById: actor.id,
        sentAt: dispatchedAt,
      },
      select: { id: true },
    });
    await tx.purchaseOrder.update({
      where: { id },
      data: {
        dispatchedAt,
        dispatchMethod: method,
        dispatchReference: reference,
      },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "PurchaseOrder",
      entityId: id,
      action: `Sendte innkjøpsordre ${order.number} via ${method}`,
      actionCode: "purchasing.order.dispatched",
      actor: toAuditActor(actor),
      departmentId: order.departmentId,
      metadata: {
        dispatchId: dispatch.id,
        method,
        reference,
        format,
        lineCount: order.lines.length,
      },
    });
    return ok({
      id: dispatch.id,
      orderId: id,
      orderNumber: order.number,
      method,
      reference,
      dispatchedAt,
      payloadFormat: format,
      payload,
    });
  });
}

export type DispatchPayloadResult = {
  orderId: string;
  orderNumber: string;
  format: PayloadFormat;
  method: DispatchMethod;
  content: string;
  contentType: string;
  filename: string;
};

/** Henter (eller genererer på nytt) payload for nedlasting/API. */
export async function getPurchaseOrderDispatchPayload(
  actor: ServiceActor,
  orderId: string,
  options: { format?: unknown; method?: unknown } = {},
): Promise<ServiceResult<DispatchPayloadResult>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const id = cleanId(orderId);
  if (!id) return fail("not_found");

  const methodInput =
    options.method === undefined || options.method === ""
      ? null
      : String(options.method).trim().toUpperCase();
  if (methodInput !== null && !isDispatchMethod(methodInput)) {
    return fail("invalid", { code: DISPATCH_ERROR_CODES.invalidMethod });
  }
  const formatInput =
    options.format === undefined || options.format === ""
      ? null
      : String(options.format).trim().toLowerCase();
  if (formatInput !== null && !isPayloadFormat(formatInput)) {
    return fail("invalid", { code: DISPATCH_ERROR_CODES.invalidFormat });
  }

  const order = await prisma.purchaseOrder.findFirst({
    where: { id, ...purchaseOrderScope(actor) },
    include: dispatchOrderInclude,
  });
  if (!order) return fail("not_found");
  if (order.lines.length === 0) {
    return fail("conflict", { code: DISPATCH_ERROR_CODES.nothingToDispatch });
  }
  const storedMethod = isDispatchMethod(order.dispatchMethod)
    ? order.dispatchMethod
    : null;
  const method: DispatchMethod =
    (methodInput as DispatchMethod | null) ?? storedMethod ?? "MANUAL";
  const format: PayloadFormat =
    (formatInput as PayloadFormat | null) ?? formatForMethod(method);
  const content = generatePurchaseOrderPayload(toDispatchOrder(order), format);
  return ok({
    orderId: order.id,
    orderNumber: order.number,
    format,
    method,
    content,
    contentType: payloadContentType(format),
    filename: `${order.number}.${payloadExtension(format)}`,
  });
}

export type DispatchRow = {
  id: string;
  method: string;
  reference: string | null;
  sentAt: Date;
  sentById: string | null;
  format: string | null;
};

export async function listPurchaseOrderDispatches(
  actor: ServiceActor,
  orderId: string,
): Promise<ServiceResult<{ dispatches: DispatchRow[] }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const id = cleanId(orderId);
  if (!id) return fail("not_found");
  const order = await prisma.purchaseOrder.findFirst({
    where: { id, ...purchaseOrderScope(actor) },
    select: { id: true },
  });
  if (!order) return fail("not_found");
  const rows = await prisma.purchaseOrderDispatch.findMany({
    where: { purchaseOrderId: id },
    orderBy: { sentAt: "desc" },
    take: 100,
    select: {
      id: true,
      method: true,
      reference: true,
      sentAt: true,
      sentById: true,
      payloadJson: true,
    },
  });
  return ok({
    dispatches: rows.map((row) => {
      const payload = row.payloadJson as { format?: unknown } | null;
      return {
        id: row.id,
        method: row.method,
        reference: row.reference,
        sentAt: row.sentAt,
        sentById: row.sentById,
        format: typeof payload?.format === "string" ? payload.format : null,
      };
    }),
  });
}
