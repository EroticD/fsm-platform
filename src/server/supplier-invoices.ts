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
import { decimalToNumber } from "@/lib/inventory";
import {
  parseQuantity,
  parseUnitCost,
  roundLineMoney,
} from "@/lib/purchasing";
import { purchaseOrderScope, supplierScope } from "@/server/purchasing";

/**
 * INV-01: Leverandørfakturaer og treveismatching.
 *
 * Alle summer regnes ut på serveren fra linjene (mengde, enhetspris og MVA).
 * Klienten kan aldri sende inn totaler. Fakturaen matches mot mottatt mengde
 * og ordrenes enhetspris med toleranse; avvik gir status DISPUTED.
 */

export const SUPPLIER_INVOICE_STATUSES = [
  "OPEN",
  "MATCHED",
  "APPROVED",
  "PAID",
  "DISPUTED",
  "CREDITED",
] as const;

export type SupplierInvoiceStatus = (typeof SUPPLIER_INVOICE_STATUSES)[number];

export const SUPPLIER_INVOICE_TRANSITIONS: Record<
  SupplierInvoiceStatus,
  readonly SupplierInvoiceStatus[]
> = {
  OPEN: ["MATCHED", "DISPUTED", "APPROVED", "CREDITED"],
  MATCHED: ["APPROVED", "DISPUTED", "CREDITED"],
  DISPUTED: ["MATCHED", "CREDITED"],
  APPROVED: ["PAID", "DISPUTED", "CREDITED"],
  PAID: ["CREDITED"],
  CREDITED: [],
};

export const PRICE_TOLERANCE_RATIO = 0.02;
export const PRICE_TOLERANCE_ABSOLUTE = 0.01;
const QUANTITY_EPSILON = 0.0005;

export const INVOICE_ERROR_CODES = {
  invalidInvoice: "purchasing.invalidInvoice",
  invalidLine: "purchasing.invalidInvoiceLine",
  duplicateInvoice: "purchasing.duplicateInvoice",
  invalidTransition: "purchasing.invalidInvoiceTransition",
  invalidOrder: "purchasing.invoiceOrderMismatch",
  invoiceLocked: "purchasing.invoiceLocked",
} as const;

export function isSupplierInvoiceStatus(
  value: unknown,
): value is SupplierInvoiceStatus {
  return (SUPPLIER_INVOICE_STATUSES as readonly string[]).includes(String(value));
}

export function canTransitionSupplierInvoice(
  from: SupplierInvoiceStatus,
  to: SupplierInvoiceStatus,
): boolean {
  return SUPPLIER_INVOICE_TRANSITIONS[from].includes(to);
}

function hasValue(value: unknown): boolean {
  return String(value ?? "").trim().length > 0;
}

function cleanId(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function parseRequiredDate(value: unknown): Date | null {
  const text = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === undefined) return null;
  const text = String(value ?? "").trim();
  if (!text) return null;
  return parseRequiredDate(text) ?? undefined;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}

/** Kommaseparert tall med punktum eller komma. */
function parseRate(value: unknown, fallback: number): Prisma.Decimal | null {
  if (value === undefined || value === null || value === "") {
    return new Prisma.Decimal(fallback);
  }
  const text = String(value).trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const rate = new Prisma.Decimal(text);
  if (rate.isNegative() || rate.greaterThan(100)) return null;
  return rate;
}

export type InvoiceLineDraft = {
  description: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  purchaseOrderLineId: string | null;
  lineTotal: Prisma.Decimal;
  vatAmount: Prisma.Decimal;
};

export type InvoiceTotals = {
  lines: InvoiceLineDraft[];
  subtotal: Prisma.Decimal;
  vatAmount: Prisma.Decimal;
  total: Prisma.Decimal;
};

export type RawInvoiceLineInput = {
  description: unknown;
  quantity: unknown;
  unitPrice: unknown;
  vatRate?: unknown;
  purchaseOrderLineId?: unknown;
};

function parseInvoiceLine(
  raw: RawInvoiceLineInput,
): ServiceResult<InvoiceLineDraft> {
  const description = cleanText(raw.description, { maxLength: LIMITS.title });
  const quantity = parseQuantity(raw.quantity);
  const unitPrice = parseUnitCost(raw.unitPrice);
  const vatRate = parseRate(raw.vatRate, 25);
  if (
    !description ||
    !quantity ||
    quantity.lessThanOrEqualTo(0) ||
    quantity.greaterThan(1_000_000) ||
    !unitPrice ||
    unitPrice.greaterThan(1_000_000_000) ||
    !vatRate
  ) {
    return fail("invalid", { code: INVOICE_ERROR_CODES.invalidLine });
  }
  const lineTotal = roundLineMoney(quantity.mul(unitPrice));
  const vatAmount = roundLineMoney(lineTotal.mul(vatRate).div(100));
  const poLineId = hasValue(raw.purchaseOrderLineId)
    ? cleanId(raw.purchaseOrderLineId)
    : null;
  return ok({
    description,
    quantity,
    unitPrice,
    vatRate,
    purchaseOrderLineId: poLineId,
    lineTotal,
    vatAmount,
  });
}

/** Regner ut linjesummer, grunnlag, MVA og total på serveren. */
export function computeInvoiceTotals(
  rawLines: readonly RawInvoiceLineInput[],
): ServiceResult<InvoiceTotals> {
  if (!Array.isArray(rawLines) || rawLines.length === 0 || rawLines.length > 200) {
    return fail("invalid", { code: INVOICE_ERROR_CODES.invalidLine });
  }
  const lines: InvoiceLineDraft[] = [];
  let subtotal = new Prisma.Decimal(0);
  let vatAmount = new Prisma.Decimal(0);
  for (const raw of rawLines) {
    const parsed = parseInvoiceLine(raw);
    if (!parsed.ok) return parsed;
    lines.push(parsed.data);
    subtotal = subtotal.add(parsed.data.lineTotal);
    vatAmount = vatAmount.add(parsed.data.vatAmount);
  }
  const roundedSubtotal = roundLineMoney(subtotal);
  const roundedVat = roundLineMoney(vatAmount);
  return ok({
    lines,
    subtotal: roundedSubtotal,
    vatAmount: roundedVat,
    total: roundLineMoney(roundedSubtotal.add(roundedVat)),
  });
}

export type InvoiceMatchLine = {
  status: "MATCHED" | "DISPUTED" | "UNMATCHED";
  issues: string[];
};

export type InvoiceMatchResult = {
  status: "OPEN" | "MATCHED" | "DISPUTED";
  allMatched: boolean;
  lines: InvoiceMatchLine[];
  issues: string[];
};

export type InvoiceMatchLineInput = {
  purchaseOrderLineId: string | null;
  quantity: number;
  unitPrice: number;
  purchaseOrderLine: {
    orderedQuantity?: number | string | { toString(): string } | null;
    receivedQuantity?: number | string | { toString(): string } | null;
    unitCost?: number | string | { toString(): string } | null;
  } | null;
};

/** Er avviket i enhetspris innenfor toleransen (absolutt eller prosent)? */
export function priceWithinTolerance(
  invoicedPrice: number,
  orderedCost: number,
  toleranceRatio: number = PRICE_TOLERANCE_RATIO,
): boolean {
  const diff = Math.abs(invoicedPrice - orderedCost);
  const allowed = Math.max(
    PRICE_TOLERANCE_ABSOLUTE,
    Math.abs(orderedCost) * toleranceRatio,
  );
  return diff <= allowed + 1e-9;
}

/**
 * Matcher fakturalinjer mot mottatt mengde og avtalt enhetspris. Ren funksjon
 * slik at toleranser og avviksstatus kan testes isolert.
 */
export function evaluateInvoiceMatch(input: {
  linkedToOrder: boolean;
  lines: readonly InvoiceMatchLineInput[];
  priceToleranceRatio?: number;
}): InvoiceMatchResult {
  if (!input.linkedToOrder) {
    return {
      status: "OPEN",
      allMatched: false,
      lines: input.lines.map(() => ({ status: "UNMATCHED", issues: [] })),
      issues: [],
    };
  }
  const lineResults: InvoiceMatchLine[] = [];
  const allIssues = new Set<string>();
  for (const line of input.lines) {
    if (!line.purchaseOrderLineId || !line.purchaseOrderLine) {
      lineResults.push({ status: "UNMATCHED", issues: ["unmatchedLine"] });
      allIssues.add("unmatchedLine");
      continue;
    }
    const issues: string[] = [];
    const received = decimalToNumber(line.purchaseOrderLine.receivedQuantity);
    if (received <= 0) {
      issues.push("notReceived");
    } else if (line.quantity > received + QUANTITY_EPSILON) {
      issues.push("quantityExceeded");
    }
    const orderedCost = decimalToNumber(line.purchaseOrderLine.unitCost);
    if (
      !priceWithinTolerance(
        line.unitPrice,
        orderedCost,
        input.priceToleranceRatio ?? PRICE_TOLERANCE_RATIO,
      )
    ) {
      issues.push("priceVariance");
    }
    for (const issue of issues) allIssues.add(issue);
    lineResults.push({
      status: issues.length === 0 ? "MATCHED" : "DISPUTED",
      issues,
    });
  }
  const allMatched =
    input.lines.length > 0 &&
    lineResults.every((line) => line.status === "MATCHED");
  return {
    status: allMatched ? "MATCHED" : "DISPUTED",
    allMatched,
    lines: lineResults,
    issues: Array.from(allIssues),
  };
}

/** Fakturaer følger leverandøren og eventuell ordres avdeling. */
export function supplierInvoiceScope(
  actor: ServiceActor,
): Prisma.SupplierInvoiceWhereInput {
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

async function lockInvoice(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<boolean> {
  if (typeof tx.$queryRaw !== "function") return true;
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "SupplierInvoice" WHERE "id" = ${id} FOR UPDATE
  `;
  return rows.length > 0;
}

const invoiceInclude = {
  supplier: { select: { id: true, name: true, departmentId: true } },
  purchaseOrder: { select: { id: true, number: true, supplierId: true, departmentId: true } },
  lines: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      description: true,
      quantity: true,
      unitPrice: true,
      vatRate: true,
      lineTotal: true,
      sortOrder: true,
      purchaseOrderLineId: true,
      purchaseOrderLine: {
        select: {
          id: true,
          orderedQuantity: true,
          receivedQuantity: true,
          unitCost: true,
          inventoryItem: { select: { sku: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.SupplierInvoiceInclude;

type InvoiceWithLines = Prisma.SupplierInvoiceGetPayload<{
  include: typeof invoiceInclude;
}>;

function matchForInvoice(invoice: InvoiceWithLines): InvoiceMatchResult {
  return evaluateInvoiceMatch({
    linkedToOrder: Boolean(invoice.purchaseOrderId),
    lines: invoice.lines.map((line) => ({
      purchaseOrderLineId: line.purchaseOrderLineId,
      quantity: decimalToNumber(line.quantity),
      unitPrice: decimalToNumber(line.unitPrice),
      purchaseOrderLine: line.purchaseOrderLine
        ? {
            orderedQuantity: line.purchaseOrderLine.orderedQuantity,
            receivedQuantity: line.purchaseOrderLine.receivedQuantity,
            unitCost: line.purchaseOrderLine.unitCost,
          }
        : null,
    })),
  });
}

async function findAccessibleInvoice(
  tx: Prisma.TransactionClient,
  actor: ServiceActor,
  id: string,
): Promise<InvoiceWithLines | null> {
  return tx.supplierInvoice.findFirst({
    where: { id, ...supplierInvoiceScope(actor) },
    include: invoiceInclude,
  });
}

export type SupplierInvoiceListRow = {
  id: string;
  invoiceNumber: string;
  supplierId: string;
  supplierName: string;
  status: string;
  invoiceDate: Date;
  dueDate: Date | null;
  currency: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
};

export async function listSupplierInvoices(
  actor: ServiceActor,
  params: { status?: unknown; q?: unknown } = {},
): Promise<ServiceResult<{ invoices: SupplierInvoiceListRow[] }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const status = hasValue(params.status) ? String(params.status) : "";
  if (status && !isSupplierInvoiceStatus(status)) {
    return fail("invalid", { code: INVOICE_ERROR_CODES.invalidInvoice });
  }
  const q = cleanText(params.q, { maxLength: LIMITS.short });
  const rows = await prisma.supplierInvoice.findMany({
    where: {
      ...supplierInvoiceScope(actor),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q, mode: "insensitive" } },
              { supplier: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    take: 300,
    select: {
      id: true,
      invoiceNumber: true,
      supplierId: true,
      status: true,
      invoiceDate: true,
      dueDate: true,
      currency: true,
      subtotal: true,
      vatAmount: true,
      total: true,
      purchaseOrderId: true,
      supplier: { select: { name: true } },
      purchaseOrder: { select: { number: true } },
    },
  });
  return ok({
    invoices: rows.map((row) => ({
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      supplierId: row.supplierId,
      supplierName: row.supplier.name,
      status: row.status,
      invoiceDate: row.invoiceDate,
      dueDate: row.dueDate,
      currency: row.currency,
      subtotal: new Prisma.Decimal(row.subtotal).toFixed(2),
      vatAmount: new Prisma.Decimal(row.vatAmount).toFixed(2),
      total: new Prisma.Decimal(row.total).toFixed(2),
      purchaseOrderId: row.purchaseOrderId,
      purchaseOrderNumber: row.purchaseOrder?.number ?? null,
    })),
  });
}

export type InvoiceFormOptions = {
  suppliers: Array<{ id: string; name: string }>;
  orders: Array<{
    id: string;
    number: string;
    supplierId: string;
    lines: Array<{
      id: string;
      sku: string;
      name: string;
      receivedQuantity: number;
      orderedQuantity: number;
      unitCost: number;
    }>;
  }>;
};

/** Valglister for fakturakjemaet (leverandører og ordrelinjer). */
export async function listInvoiceFormOptions(
  actor: ServiceActor,
): Promise<ServiceResult<InvoiceFormOptions>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const [suppliers, orders] = await Promise.all([
    prisma.supplier.findMany({
      where: { ...supplierScope(actor), active: true },
      orderBy: { name: "asc" },
      take: 300,
      select: { id: true, name: true },
    }),
    prisma.purchaseOrder.findMany({
      where: purchaseOrderScope(actor),
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        number: true,
        supplierId: true,
        lines: {
          select: {
            id: true,
            inventoryItem: { select: { sku: true, name: true } },
            orderedQuantity: true,
            receivedQuantity: true,
            unitCost: true,
          },
        },
      },
    }),
  ]);
  return ok({
    suppliers,
    orders: orders.map((order) => ({
      id: order.id,
      number: order.number,
      supplierId: order.supplierId,
      lines: order.lines.map((line) => ({
        id: line.id,
        sku: line.inventoryItem.sku,
        name: line.inventoryItem.name,
        receivedQuantity: decimalToNumber(line.receivedQuantity),
        orderedQuantity: decimalToNumber(line.orderedQuantity),
        unitCost: decimalToNumber(line.unitCost),
      })),
    })),
  });
}

export type SupplierInvoiceDetail = {
  invoice: SupplierInvoiceListRow & {
    notes: string | null;
    createdAt: Date;
    updatedAt: Date;
    ediitable: boolean;
  };
  lines: Array<{
    id: string;
    description: string;
    quantity: number;
    unitPrice: number;
    vatRate: number;
    lineTotal: string;
    purchaseOrderLineId: string | null;
    purchaseOrderItemSku: string | null;
    purchaseOrderItemName: string | null;
    matchStatus: "MATCHED" | "DISPUTED" | "UNMATCHED";
    matchIssues: string[];
  }>;
  match: InvoiceMatchResult;
  availableTransitions: readonly SupplierInvoiceStatus[];
  suppliers: Array<{ id: string; name: string }>;
  orders: Array<{
    id: string;
    number: string;
    supplierId: string;
    lines: Array<{
      id: string;
      sku: string;
      name: string;
      receivedQuantity: number;
      orderedQuantity: number;
      unitCost: number;
    }>;
  }>;
};

export async function getSupplierInvoice(
  actor: ServiceActor,
  invoiceId: string,
): Promise<ServiceResult<SupplierInvoiceDetail>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireView(actor);
  if (denied) return denied;
  const id = cleanId(invoiceId);
  if (!id) return fail("not_found");
  const invoice = await prisma.supplierInvoice.findFirst({
    where: { id, ...supplierInvoiceScope(actor) },
    include: invoiceInclude,
  });
  if (!invoice) return fail("not_found");
  const match = matchForInvoice(invoice);
  const [suppliers, orders] = await Promise.all([
    prisma.supplier.findMany({
      where: { ...supplierScope(actor), active: true },
      orderBy: { name: "asc" },
      take: 300,
      select: { id: true, name: true },
    }),
    prisma.purchaseOrder.findMany({
      where: purchaseOrderScope(actor),
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        number: true,
        supplierId: true,
        lines: {
          select: {
            id: true,
            inventoryItem: { select: { sku: true, name: true } },
            orderedQuantity: true,
            receivedQuantity: true,
            unitCost: true,
          },
        },
      },
    }),
  ]);
  const currentStatus = isSupplierInvoiceStatus(invoice.status)
    ? invoice.status
    : "OPEN";
  return ok({
    invoice: {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      supplierId: invoice.supplierId,
      supplierName: invoice.supplier.name,
      status: invoice.status,
      invoiceDate: invoice.invoiceDate,
      dueDate: invoice.dueDate,
      currency: invoice.currency,
      subtotal: new Prisma.Decimal(invoice.subtotal).toFixed(2),
      vatAmount: new Prisma.Decimal(invoice.vatAmount).toFixed(2),
      total: new Prisma.Decimal(invoice.total).toFixed(2),
      purchaseOrderId: invoice.purchaseOrderId,
      purchaseOrderNumber: invoice.purchaseOrder?.number ?? null,
      notes: invoice.notes,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
      ediitable: ["OPEN", "MATCHED", "DISPUTED"].includes(invoice.status),
    },
    lines: invoice.lines.map((line, index) => ({
      id: line.id,
      description: line.description,
      quantity: decimalToNumber(line.quantity),
      unitPrice: decimalToNumber(line.unitPrice),
      vatRate: decimalToNumber(line.vatRate),
      lineTotal: new Prisma.Decimal(line.lineTotal).toFixed(2),
      purchaseOrderLineId: line.purchaseOrderLineId,
      purchaseOrderItemSku: line.purchaseOrderLine?.inventoryItem.sku ?? null,
      purchaseOrderItemName: line.purchaseOrderLine?.inventoryItem.name ?? null,
      matchStatus: match.lines[index]?.status ?? "UNMATCHED",
      matchIssues: match.lines[index]?.issues ?? [],
    })),
    match,
    availableTransitions: SUPPLIER_INVOICE_TRANSITIONS[currentStatus],
    suppliers,
    orders: orders.map((order) => ({
      id: order.id,
      number: order.number,
      supplierId: order.supplierId,
      lines: order.lines.map((line) => ({
        id: line.id,
        sku: line.inventoryItem.sku,
        name: line.inventoryItem.name,
        receivedQuantity: decimalToNumber(line.receivedQuantity),
        orderedQuantity: decimalToNumber(line.orderedQuantity),
        unitCost: decimalToNumber(line.unitCost),
      })),
    })),
  });
}

export type CreateSupplierInvoiceInput = {
  supplierId: unknown;
  purchaseOrderId?: unknown;
  invoiceNumber: unknown;
  invoiceDate: unknown;
  dueDate?: unknown;
  notes?: unknown;
  currency?: unknown;
  lines: readonly RawInvoiceLineInput[];
};

export async function createSupplierInvoice(
  actor: ServiceActor,
  input: CreateSupplierInvoiceInput,
): Promise<
  ServiceResult<{
    id: string;
    status: SupplierInvoiceStatus;
    subtotal: string;
    vatAmount: string;
    total: string;
  }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;

  const supplierId = cleanId(input.supplierId);
  const invoiceNumber = cleanText(input.invoiceNumber, { maxLength: 80 });
  const invoiceDate = parseRequiredDate(input.invoiceDate);
  const dueDate = parseOptionalDate(input.dueDate);
  const purchaseOrderId = hasValue(input.purchaseOrderId)
    ? cleanId(input.purchaseOrderId)
    : null;
  if (
    !supplierId ||
    !invoiceNumber ||
    !invoiceDate ||
    dueDate === undefined
  ) {
    return fail("invalid", { code: INVOICE_ERROR_CODES.invalidInvoice });
  }
  const notes = cleanText(input.notes, { maxLength: LIMITS.text }) || null;
  const currency =
    cleanText(input.currency, { maxLength: 3 }).toUpperCase() || "NOK";
  const totals = computeInvoiceTotals(input.lines);
  if (!totals.ok) return totals;

  try {
    return await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, ...supplierScope(actor) },
        select: { id: true, name: true, active: true, departmentId: true },
      });
      if (!supplier) return fail("not_found");
      let orderLines: Array<{
        id: string;
        orderedQuantity: Prisma.Decimal;
        receivedQuantity: Prisma.Decimal;
        unitCost: Prisma.Decimal;
      }> = [];
      if (purchaseOrderId) {
        const order = await tx.purchaseOrder.findFirst({
          where: { id: purchaseOrderId, ...purchaseOrderScope(actor) },
          select: {
            id: true,
            number: true,
            supplierId: true,
            lines: {
              select: {
                id: true,
                orderedQuantity: true,
                receivedQuantity: true,
                unitCost: true,
              },
            },
          },
        });
        if (!order) return fail("not_found");
        if (order.supplierId !== supplierId) {
          return fail("invalid", { code: INVOICE_ERROR_CODES.invalidOrder });
        }
        orderLines = order.lines;
      }
      const orderLineMap = new Map(orderLines.map((line) => [line.id, line]));
      for (const line of totals.data.lines) {
        if (line.purchaseOrderLineId && !orderLineMap.has(line.purchaseOrderLineId)) {
          return fail("invalid", { code: INVOICE_ERROR_CODES.invalidLine });
        }
      }
      const match = evaluateInvoiceMatch({
        linkedToOrder: Boolean(purchaseOrderId),
        lines: totals.data.lines.map((line) => ({
          purchaseOrderLineId: line.purchaseOrderLineId,
          quantity: decimalToNumber(line.quantity),
          unitPrice: decimalToNumber(line.unitPrice),
          purchaseOrderLine: line.purchaseOrderLineId
            ? (orderLineMap.get(line.purchaseOrderLineId) ?? null)
            : null,
        })),
      });
      const status: SupplierInvoiceStatus = match.status;

      const invoice = await tx.supplierInvoice.create({
        data: {
          supplierId,
          purchaseOrderId,
          invoiceNumber,
          invoiceDate,
          dueDate: dueDate ?? null,
          status,
          currency,
          subtotal: totals.data.subtotal.toFixed(2),
          vatAmount: totals.data.vatAmount.toFixed(2),
          total: totals.data.total.toFixed(2),
          notes,
          createdById: actor.id,
          lines: {
            create: totals.data.lines.map((line, index) => ({
              description: line.description,
              quantity: line.quantity.toFixed(3),
              unitPrice: line.unitPrice.toFixed(2),
              vatRate: line.vatRate.toFixed(2),
              lineTotal: line.lineTotal.toFixed(2),
              sortOrder: index,
              purchaseOrderLineId: line.purchaseOrderLineId,
            })),
          },
        },
        select: { id: true, status: true },
      });
      const departmentId = supplier.departmentId ?? actor.departmentId ?? null;
      await audit(tx, {
        entityType: "SupplierInvoice",
        entityId: invoice.id,
        action: `Opprettet leverandørfaktura ${invoiceNumber}`,
        actionCode: "purchasing.invoice.created",
        actor: toAuditActor(actor),
        departmentId,
        metadata: {
          supplierId,
          purchaseOrderId,
          invoiceNumber,
          status: invoice.status,
          total: totals.data.total.toFixed(2),
          issues: match.issues,
        },
      });
      return ok({
        id: invoice.id,
        status: isSupplierInvoiceStatus(invoice.status)
          ? invoice.status
          : status,
        subtotal: totals.data.subtotal.toFixed(2),
        vatAmount: totals.data.vatAmount.toFixed(2),
        total: totals.data.total.toFixed(2),
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return fail("conflict", { code: INVOICE_ERROR_CODES.duplicateInvoice });
    }
    throw error;
  }
}

export type UpdateSupplierInvoiceInput = {
  id: unknown;
  supplierId?: unknown;
  purchaseOrderId?: unknown;
  invoiceNumber?: unknown;
  invoiceDate?: unknown;
  dueDate?: unknown;
  notes?: unknown;
  currency?: unknown;
  lines?: readonly RawInvoiceLineInput[];
};

export async function updateSupplierInvoice(
  actor: ServiceActor,
  input: UpdateSupplierInvoiceInput,
): Promise<ServiceResult<{ id: string; status: SupplierInvoiceStatus }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(input.id);
  if (!id) return fail("not_found");

  const dueDate =
    input.dueDate === undefined ? undefined : parseOptionalDate(input.dueDate);
  if (dueDate === undefined && input.dueDate !== undefined) {
    return fail("invalid", { code: INVOICE_ERROR_CODES.invalidInvoice });
  }
  let totals: ServiceResult<InvoiceTotals> | null = null;
  if (input.lines !== undefined) {
    totals = computeInvoiceTotals(input.lines);
    if (!totals.ok) return totals;
  }

  return prisma.$transaction(async (tx) => {
    if (!(await lockInvoice(tx, id))) return fail("not_found");
    const invoice = await findAccessibleInvoice(tx, actor, id);
    if (!invoice) return fail("not_found");
    if (!["OPEN", "MATCHED", "DISPUTED"].includes(invoice.status)) {
      return fail("conflict", { code: INVOICE_ERROR_CODES.invoiceLocked });
    }

    const supplierId = hasValue(input.supplierId)
      ? cleanId(input.supplierId)
      : invoice.supplierId;
    const supplier = await tx.supplier.findFirst({
      where: { id: supplierId, ...supplierScope(actor) },
      select: { id: true, departmentId: true },
    });
    if (!supplier) return fail("not_found");

    const purchaseOrderId =
      input.purchaseOrderId === undefined
        ? invoice.purchaseOrderId
        : hasValue(input.purchaseOrderId)
          ? cleanId(input.purchaseOrderId)
          : null;
    let orderLines: Array<{
      id: string;
      orderedQuantity: Prisma.Decimal;
      receivedQuantity: Prisma.Decimal;
      unitCost: Prisma.Decimal;
    }> = [];
    if (purchaseOrderId) {
      const order = await tx.purchaseOrder.findFirst({
        where: { id: purchaseOrderId, ...purchaseOrderScope(actor) },
        select: {
          id: true,
          supplierId: true,
          lines: {
            select: {
              id: true,
              orderedQuantity: true,
              receivedQuantity: true,
              unitCost: true,
            },
          },
        },
      });
      if (!order) return fail("not_found");
      if (order.supplierId !== supplierId) {
        return fail("invalid", { code: INVOICE_ERROR_CODES.invalidOrder });
      }
      orderLines = order.lines;
    }
    const orderLineMap = new Map(orderLines.map((line) => [line.id, line]));

    const invoiceNumber = hasValue(input.invoiceNumber)
      ? cleanText(input.invoiceNumber, { maxLength: 80 })
      : invoice.invoiceNumber;
    const invoiceDate = hasValue(input.invoiceDate)
      ? parseRequiredDate(input.invoiceDate)
      : invoice.invoiceDate;
    if (!invoiceNumber || !invoiceDate) {
      return fail("invalid", { code: INVOICE_ERROR_CODES.invalidInvoice });
    }

    let linesData: InvoiceLineDraft[];
    if (totals && totals.ok) {
      linesData = totals.data.lines;
    } else {
      linesData = invoice.lines.map((line) => ({
        description: line.description,
        quantity: new Prisma.Decimal(line.quantity),
        unitPrice: new Prisma.Decimal(line.unitPrice),
        vatRate: new Prisma.Decimal(line.vatRate),
        purchaseOrderLineId: line.purchaseOrderLineId,
        lineTotal: new Prisma.Decimal(line.lineTotal),
        vatAmount: roundLineMoney(
          new Prisma.Decimal(line.lineTotal)
            .mul(new Prisma.Decimal(line.vatRate))
            .div(100),
        ),
      }));
    }
    for (const line of linesData) {
      if (line.purchaseOrderLineId && !orderLineMap.has(line.purchaseOrderLineId)) {
        return fail("invalid", { code: INVOICE_ERROR_CODES.invalidLine });
      }
    }
    const subtotal = roundLineMoney(
      linesData.reduce(
        (sum, line) => sum.add(line.lineTotal),
        new Prisma.Decimal(0),
      ),
    );
    const vatAmount = roundLineMoney(
      linesData.reduce(
        (sum, line) => sum.add(line.vatAmount),
        new Prisma.Decimal(0),
      ),
    );
    const match = evaluateInvoiceMatch({
      linkedToOrder: Boolean(purchaseOrderId),
      lines: linesData.map((line) => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: decimalToNumber(line.quantity),
        unitPrice: decimalToNumber(line.unitPrice),
        purchaseOrderLine: line.purchaseOrderLineId
          ? (orderLineMap.get(line.purchaseOrderLineId) ?? null)
          : null,
      })),
    });

    const data: Prisma.SupplierInvoiceUpdateInput = {
      supplier: { connect: { id: supplierId } },
      purchaseOrder: purchaseOrderId
        ? { connect: { id: purchaseOrderId } }
        : { disconnect: true },
      invoiceNumber,
      invoiceDate,
      status: match.status,
      subtotal: subtotal.toFixed(2),
      vatAmount: vatAmount.toFixed(2),
      total: roundLineMoney(subtotal.add(vatAmount)).toFixed(2),
    };
    if (dueDate !== undefined) data.dueDate = dueDate;
    if (input.notes !== undefined) {
      data.notes = cleanText(input.notes, { maxLength: LIMITS.text }) || null;
    }
    if (input.currency !== undefined) {
      data.currency = cleanText(input.currency, { maxLength: 3 }).toUpperCase() || "NOK";
    }
    await tx.supplierInvoice.update({ where: { id }, data });
    if (totals && totals.ok) {
      await tx.supplierInvoiceLine.deleteMany({
        where: { supplierInvoiceId: id },
      });
      for (let index = 0; index < linesData.length; index += 1) {
        const line = linesData[index];
        await tx.supplierInvoiceLine.create({
          data: {
            supplierInvoiceId: id,
            description: line.description,
            quantity: line.quantity.toFixed(3),
            unitPrice: line.unitPrice.toFixed(2),
            vatRate: line.vatRate.toFixed(2),
            lineTotal: line.lineTotal.toFixed(2),
            sortOrder: index,
            purchaseOrderLineId: line.purchaseOrderLineId,
          },
          select: { id: true },
        });
      }
    }
    await audit(tx, {
      entityType: "SupplierInvoice",
      entityId: id,
      action: `Endret leverandørfaktura ${invoiceNumber}`,
      actionCode: "purchasing.invoice.updated",
      actor: toAuditActor(actor),
      departmentId: invoice.purchaseOrder?.departmentId ?? supplier.departmentId ?? null,
      metadata: {
        status: match.status,
        total: roundLineMoney(subtotal.add(vatAmount)).toFixed(2),
        issues: match.issues,
      },
    });
    return ok({
      id,
      status: match.status,
    });
  });
}

/** Rekjører matchingen for en åpen eller omstridt faktura. */
export async function matchSupplierInvoice(
  actor: ServiceActor,
  invoiceId: string,
  options: { priceToleranceRatio?: number } = {},
): Promise<
  ServiceResult<{
    id: string;
    status: SupplierInvoiceStatus;
    allMatched: boolean;
    issues: string[];
  }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(invoiceId);
  if (!id) return fail("not_found");

  return prisma.$transaction(async (tx) => {
    if (!(await lockInvoice(tx, id))) return fail("not_found");
    const invoice = await findAccessibleInvoice(tx, actor, id);
    if (!invoice) return fail("not_found");
    if (!["OPEN", "MATCHED", "DISPUTED"].includes(invoice.status)) {
      return fail("conflict", { code: INVOICE_ERROR_CODES.invoiceLocked });
    }
    if (!invoice.purchaseOrderId) {
      return ok({
        id,
        status: "OPEN" as const,
        allMatched: false,
        issues: [],
      });
    }
    const match = evaluateInvoiceMatch({
      linkedToOrder: true,
      priceToleranceRatio: options.priceToleranceRatio,
      lines: invoice.lines.map((line) => ({
        purchaseOrderLineId: line.purchaseOrderLineId,
        quantity: decimalToNumber(line.quantity),
        unitPrice: decimalToNumber(line.unitPrice),
        purchaseOrderLine: line.purchaseOrderLine
          ? {
              orderedQuantity: line.purchaseOrderLine.orderedQuantity,
              receivedQuantity: line.purchaseOrderLine.receivedQuantity,
              unitCost: line.purchaseOrderLine.unitCost,
            }
          : null,
      })),
    });
    await tx.supplierInvoice.update({
      where: { id },
      data: { status: match.status },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "SupplierInvoice",
      entityId: id,
      action: `Matchet leverandørfaktura ${invoice.invoiceNumber}: ${match.status}`,
      actionCode: "purchasing.invoice.matched",
      actor: toAuditActor(actor),
      departmentId:
        invoice.purchaseOrder?.departmentId ??
        invoice.supplier.departmentId ??
        null,
      metadata: { status: match.status, issues: match.issues },
    });
    return ok({
      id,
      status: match.status,
      allMatched: match.allMatched,
      issues: match.issues,
    });
  });
}

export async function transitionSupplierInvoice(
  actor: ServiceActor,
  invoiceId: string,
  input: { status: unknown },
): Promise<ServiceResult<{ id: string; status: SupplierInvoiceStatus }>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = cleanId(invoiceId);
  const target = String(input.status ?? "").trim();
  if (!id || !isSupplierInvoiceStatus(target)) {
    return fail("invalid", { code: INVOICE_ERROR_CODES.invalidInvoice });
  }

  return prisma.$transaction(async (tx) => {
    if (!(await lockInvoice(tx, id))) return fail("not_found");
    const invoice = await findAccessibleInvoice(tx, actor, id);
    if (!invoice) return fail("not_found");
    const current = isSupplierInvoiceStatus(invoice.status)
      ? invoice.status
      : "OPEN";
    if (
      current === target ||
      !canTransitionSupplierInvoice(current, target)
    ) {
      return fail("conflict", {
        code: INVOICE_ERROR_CODES.invalidTransition,
        from: current,
        to: target,
      });
    }
    await tx.supplierInvoice.update({
      where: { id },
      data: { status: target },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "SupplierInvoice",
      entityId: id,
      action: `Endret status på leverandørfaktura ${invoice.invoiceNumber} til ${target}`,
      actionCode: "purchasing.invoice.status_changed",
      actor: toAuditActor(actor),
      departmentId:
        invoice.purchaseOrder?.departmentId ??
        invoice.supplier.departmentId ??
        null,
      metadata: { from: current, to: target },
    });
    return ok({ id, status: target });
  });
}
