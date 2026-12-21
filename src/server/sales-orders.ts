// i18n-ignore-file: revisjonshandlinger er lagrede driftsdata, ikke UI-tekst.
import { Prisma, type SalesOrderStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { getDefaultDepartmentId } from "@/lib/departments";
import { parseDateOnly, todayUtc, toDateOnly } from "@/lib/dates";
import {
  MAX_LINES,
  MAX_QUANTITY,
  MAX_UNIT_PRICE,
  calculateDocument,
  normalizeCurrency,
  normalizeDiscountAmount,
  normalizeDiscountPercent,
  normalizeExchangeRate,
  normalizeVatRate,
  parseMoney,
  type RawLine,
} from "@/lib/billing";
import { LIMITS, cleanMarkdown, cleanText } from "@/lib/sanitize";
import type { AccessUser } from "@/lib/access";
import { assertModule } from "./modules";
import { quoteScopeFor } from "./quotes";
import { createWorkOrder } from "./work-orders";
import { generateWorkOrderReference } from "@/lib/work-order-reference";
import type { ErrorCode } from "@/lib/error-codes";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  workOrderScopeFor,
  type ServiceActor,
  type ServiceFailure,
  type ServiceResult,
} from "./actor";
import {
  ORDERS_MODULE,
  canTransitionSalesOrder,
  formatSalesOrderNumber,
  isSalesOrderEditable,
  isSalesOrderStatus,
  type SalesOrderStatusValue,
} from "@/lib/sales-order";

/**
 * Salgsordretjenesten.
 *
 * En salgsordre samler linjer, ett eller flere arbeidsoppdrag og fakturering.
 * Ordrenummeret er SO-ÅÅÅÅ-NNNNN og tildeles atomisk fra BillingSettings ved
 * opprettelse. Alle beløp regnes på serveren med `calculateDocument`, slik at
 * rabatt, MVA og valuta følger samme regler som tilbud og fakturaer.
 *
 * Avdelingssperren speiler tilbud/faktura: administrator ser alle avdelinger,
 * andre ser bare sin egen aktive avdeling. Alle mutasjoner revisjonslogges i
 * samme transaksjon som endringen.
 */

export type SalesOrderLineInput = {
  description?: unknown;
  quantity?: unknown;
  unit?: unknown;
  unitPrice?: unknown;
  vatRate?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  taxRateId?: unknown;
  priceBookItemId?: unknown;
};

export type SalesOrderInput = {
  title?: unknown;
  customerId?: unknown;
  contactId?: unknown;
  departmentId?: unknown;
  currency?: unknown;
  exchangeRate?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  vatRate?: unknown;
  notes?: unknown;
  orderDate?: unknown;
  deliveryDate?: unknown;
  lines?: unknown;
};

export type SalesOrderListItem = {
  id: string;
  orderNumber: string;
  title: string;
  status: SalesOrderStatus;
  total: Prisma.Decimal;
  currency: string;
  orderDate: Date;
  deliveryDate: Date | null;
  customer: { id: string; name: string };
  department: { id: string; name: string };
  _count: { workOrders: number; invoices: number };
};

export type CreateSalesOrderResult = {
  id: string;
  orderNumber: string;
};

export type CreateSalesOrderFromQuoteResult = {
  id: string;
  orderNumber: string;
  replay: boolean;
};

export type CreateOrderAndWorkOrderFromQuoteResult = {
  salesOrderId: string;
  orderNumber: string;
  workOrderId: string;
  reference: string;
  replay: boolean;
};

export type LinkWorkOrderResult = {
  workOrderId: string;
  reference: string;
  alreadyLinked: boolean;
};

function id(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function optionalId(value: unknown): string | null {
  return id(value) || null;
}

export function salesOrderScopeFor(actor: ServiceActor): Prisma.SalesOrderWhereInput {
  if (!actor.isActive) return { id: { in: [] } };
  if (actor.role === "ADMIN") return {};
  if (actor.role === "CUSTOMER") return { id: { in: [] } };
  if (
    !can(actor, "customers.view") &&
    !can(actor, "customers.manage") &&
    !can(actor, "workorders.view")
  ) {
    return { id: { in: [] } };
  }
  if (!actor.departmentId) return { id: { in: [] } };
  return {
    departmentId: actor.departmentId,
    department: { isActive: true },
  };
}

function canManageSalesOrders(actor: ServiceActor): boolean {
  return actor.isActive && (isAdminActor(actor) || can(actor, "customers.manage"));
}

function requireManage(actor: ServiceActor): ServiceFailure | null {
  if (!canManageSalesOrders(actor)) return fail("forbidden");
  return null;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

type NormalizedLine = {
  description: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitPrice: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxRateId: string | null;
  priceBookItemId: string | null;
};

function normalizeLines(
  raw: unknown,
  fallbackVatRate: unknown,
  options: { allowEmpty?: boolean } = {},
): NormalizedLine[] | null {
  if (!Array.isArray(raw)) return null;
  if (!options.allowEmpty && raw.length === 0) return null;
  if (raw.length > MAX_LINES) return null;
  const fallback = normalizeVatRate(fallbackVatRate);
  const result: NormalizedLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const line = entry as Record<string, unknown>;
    const description = cleanText(line.description, { maxLength: LIMITS.title });
    const quantity = parseMoney(line.quantity);
    const unitPrice = parseMoney(line.unitPrice);
    if (!description || !quantity || !unitPrice) return null;
    if (quantity.lte(0) || quantity.gt(MAX_QUANTITY)) return null;
    if (unitPrice.lt(0) || unitPrice.gt(MAX_UNIT_PRICE)) return null;
    const vatRate = new Prisma.Decimal(
      normalizeVatRate(line.vatRate, Number(fallback)),
    );
    result.push({
      description,
      quantity,
      unit: cleanText(line.unit, { maxLength: LIMITS.short }) || "stk",
      unitPrice,
      vatRate,
      discountPercent: normalizeDiscountPercent(line.discountPercent),
      discountAmount: normalizeDiscountAmount(line.discountAmount),
      taxRateId: optionalId(line.taxRateId),
      priceBookItemId: optionalId(line.priceBookItemId),
    });
  }
  return result;
}

function toRawLines(lines: NormalizedLine[]): RawLine[] {
  return lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    vatRate: line.vatRate,
    discountPercent: line.discountPercent,
    discountAmount: line.discountAmount,
    taxRateId: line.taxRateId ?? undefined,
  }));
}

async function allocateSalesOrderNumber(
  tx: Prisma.TransactionClient,
  orderDate: Date,
): Promise<string> {
  const settings = await tx.billingSettings.upsert({
    where: { id: "default" },
    create: { id: "default", nextSalesOrderNumber: 2 },
    update: { nextSalesOrderNumber: { increment: 1 } },
    select: { salesOrderPrefix: true, nextSalesOrderNumber: true },
  });
  return formatSalesOrderNumber(
    cleanText(settings.salesOrderPrefix, { maxLength: 20 }) || "SO",
    settings.nextSalesOrderNumber - 1,
    orderDate,
  );
}

async function resolveDepartment(
  actor: ServiceActor,
  requested: unknown,
  customerDepartmentId: string | null,
): Promise<string | null> {
  if (!isAdminActor(actor)) {
    if (!actor.departmentId) return null;
    const department = await prisma.department.findFirst({
      where: { id: actor.departmentId, isActive: true },
      select: { id: true },
    });
    return department?.id ?? null;
  }
  for (const candidate of [optionalId(requested), customerDepartmentId]) {
    if (!candidate) continue;
    const department = await prisma.department.findFirst({
      where: { id: candidate, isActive: true },
      select: { id: true },
    });
    if (department) return department.id;
  }
  return getDefaultDepartmentId();
}

async function resolveExchangeRate(
  currency: string,
  provided: unknown,
): Promise<Prisma.Decimal> {
  if (provided !== undefined && provided !== null && provided !== "") {
    return normalizeExchangeRate(provided);
  }
  if (currency === "NOK") return new Prisma.Decimal(1);
  const row = await prisma.currency.findUnique({
    where: { code: currency },
    select: { exchangeRateToNok: true, active: true },
  });
  if (row?.active) return normalizeExchangeRate(row.exchangeRateToNok);
  return new Prisma.Decimal(1);
}

async function validatePriceBookItems(lines: NormalizedLine[]): Promise<boolean> {
  const ids = [
    ...new Set(
      lines
        .map((line) => line.priceBookItemId)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  if (ids.length === 0) return true;
  const rows = await prisma.priceBookItem.findMany({
    where: { id: { in: ids } },
    select: { id: true },
  });
  return rows.length === ids.length;
}

async function writeLines(
  tx: Prisma.TransactionClient,
  salesOrderId: string,
  calculated: ReturnType<typeof calculateDocument>,
  sourceLines: NormalizedLine[],
): Promise<void> {
  await tx.salesOrderLine.deleteMany({ where: { salesOrderId } });
  if (calculated.lines.length === 0) return;
  await tx.salesOrderLine.createMany({
    data: calculated.lines.map((line, index) => ({
      salesOrderId,
      sortOrder: line.sortOrder,
      description: line.description,
      quantity: new Prisma.Decimal(line.quantity),
      unit: line.unit,
      unitPrice: new Prisma.Decimal(line.unitPrice),
      discountPercent: new Prisma.Decimal(line.discountPercent),
      discountAmount: new Prisma.Decimal(line.discountAmount),
      vatRate: new Prisma.Decimal(line.vatRate),
      taxRateId: line.taxRateId,
      priceBookItemId: sourceLines[index]?.priceBookItemId ?? null,
      lineTotal: new Prisma.Decimal(line.lineTotal),
      lineVat: new Prisma.Decimal(line.lineVat),
    })),
  });
}

async function resolveCustomerAndContact(
  actor: ServiceActor,
  input: {
    customerId?: unknown;
    contactId?: unknown;
    departmentId?: unknown;
  },
  existing?: { customerId?: string; contactId?: string | null; departmentId?: string },
): Promise<
  | {
      customerId: string;
      contactId: string | null;
      departmentId: string;
    }
  | { error: "invalid" | "not_found" }
> {
  const customerId = optionalId(input.customerId) ?? existing?.customerId ?? null;
  if (!customerId) return { error: "invalid" };
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true, departmentId: true },
  });
  if (!customer) return { error: "not_found" };

  const rawContactId =
    input.contactId !== undefined
      ? optionalId(input.contactId)
      : (existing?.contactId ?? null);
  if (rawContactId) {
    const contact = await prisma.contact.findFirst({
      where: { id: rawContactId, customerId: customer.id },
      select: { id: true },
    });
    if (!contact) return { error: "invalid" };
  }

  const departmentId = await resolveDepartment(
    actor,
    input.departmentId !== undefined
      ? input.departmentId
      : existing?.departmentId,
    customer.departmentId,
  );
  if (!departmentId) return { error: "invalid" };

  return {
    customerId: customer.id,
    contactId: rawContactId,
    departmentId,
  };
}

function documentDiscountFields(
  calculated: ReturnType<typeof calculateDocument>,
  discountPercent: unknown,
  discountAmount: unknown,
) {
  return {
    subtotal: new Prisma.Decimal(calculated.subtotal),
    discountPercent: normalizeDiscountPercent(discountPercent),
    discountAmount: normalizeDiscountAmount(discountAmount),
    discountTotal: new Prisma.Decimal(calculated.discountTotal),
    vatTotal: new Prisma.Decimal(calculated.vatTotal),
    total: new Prisma.Decimal(calculated.total),
  };
}

export async function createSalesOrder(
  actor: ServiceActor,
  input: SalesOrderInput,
): Promise<ServiceResult<CreateSalesOrderResult>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;

  const title = cleanText(input.title, { maxLength: LIMITS.title });
  if (!title) return fail("invalid");

  const links = await resolveCustomerAndContact(actor, input);
  if ("error" in links) return fail(links.error);

  const settings = await prisma.billingSettings.findUnique({
    where: { id: "default" },
    select: { vatRate: true },
  });
  const vatRate = normalizeVatRate(input.vatRate, Number(settings?.vatRate ?? 25));
  const lines = normalizeLines(input.lines, vatRate);
  if (!lines) return fail("invalid");
  if (!(await validatePriceBookItems(lines))) return fail("invalid");

  const currency = normalizeCurrency(input.currency);
  const exchangeRate = await resolveExchangeRate(currency, input.exchangeRate);

  const orderDateInput = id(input.orderDate);
  const orderDate = orderDateInput ? parseDateOnly(orderDateInput) : todayUtc();
  if (!orderDate) return fail("invalid");
  const deliveryDateInput = id(input.deliveryDate);
  const deliveryDate = deliveryDateInput ? parseDateOnly(deliveryDateInput) : null;
  if (deliveryDateInput && !deliveryDate) return fail("invalid");
  if (deliveryDate && deliveryDate < orderDate) return fail("invalid");

  const calculated = calculateDocument(toRawLines(lines), vatRate, {
    discountPercent: input.discountPercent,
    discountAmount: input.discountAmount,
    currency,
    exchangeRate,
  });

  const created = await prisma.$transaction(async (tx) => {
    const orderNumber = await allocateSalesOrderNumber(tx, orderDate);
    const order = await tx.salesOrder.create({
      data: {
        orderNumber,
        title,
        status: "DRAFT",
        customerId: links.customerId,
        contactId: links.contactId,
        departmentId: links.departmentId,
        currency,
        exchangeRate,
        ...documentDiscountFields(calculated, input.discountPercent, input.discountAmount),
        vatRate: new Prisma.Decimal(vatRate),
        notes: cleanMarkdown(input.notes) || null,
        orderDate,
        deliveryDate,
        createdById: actor.id,
        createdByName: actor.name || actor.email || null,
      },
      select: { id: true, orderNumber: true },
    });
    await writeLines(tx, order.id, calculated, lines);
    await audit(tx, {
      entityType: "SalesOrder",
      entityId: order.id,
      action: `Opprettet salgsordre ${order.orderNumber}: ${title}`.slice(0, 200),
      actor: toAuditActor(actor),
      metadata: {
        customerId: links.customerId,
        departmentId: links.departmentId,
        total: calculated.total,
        lineCount: calculated.lines.length,
      },
    });
    return order;
  });

  return ok({ id: created.id, orderNumber: created.orderNumber });
}

export async function updateSalesOrder(
  actor: ServiceActor,
  salesOrderId: string,
  input: SalesOrderInput,
): Promise<ServiceResult<{ id: string }>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(salesOrderId);
  if (!cleanId) return fail("not_found");

  const existing = await prisma.salesOrder.findFirst({
    where: { id: cleanId, AND: [salesOrderScopeFor(actor)] },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (!existing) return fail("not_found");
  if (!isSalesOrderEditable(existing.status)) return fail("conflict");

  const title =
    input.title !== undefined
      ? cleanText(input.title, { maxLength: LIMITS.title })
      : existing.title;
  if (!title) return fail("invalid");

  const links = await resolveCustomerAndContact(actor, input, {
    customerId: existing.customerId,
    contactId: existing.contactId,
    departmentId: existing.departmentId,
  });
  if ("error" in links) return fail(links.error);

  const settings = await prisma.billingSettings.findUnique({
    where: { id: "default" },
    select: { vatRate: true },
  });
  const vatRate = normalizeVatRate(
    input.vatRate !== undefined ? input.vatRate : existing.vatRate,
    Number(settings?.vatRate ?? 25),
  );

  const rawLines =
    input.lines !== undefined
      ? input.lines
      : existing.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.unitPrice,
          vatRate: line.vatRate,
          discountPercent: line.discountPercent,
          discountAmount: line.discountAmount,
          taxRateId: line.taxRateId,
          priceBookItemId: line.priceBookItemId,
        }));
  const lines = normalizeLines(rawLines, vatRate);
  if (!lines) return fail("invalid");
  if (!(await validatePriceBookItems(lines))) return fail("invalid");

  const currency = normalizeCurrency(
    input.currency !== undefined ? input.currency : existing.currency,
  );
  const exchangeRate =
    input.exchangeRate !== undefined
      ? normalizeExchangeRate(input.exchangeRate)
      : currency === normalizeCurrency(existing.currency)
        ? new Prisma.Decimal(existing.exchangeRate)
        : await resolveExchangeRate(currency, undefined);

  const orderDateInput = id(input.orderDate);
  const orderDate = orderDateInput
    ? parseDateOnly(orderDateInput)
    : existing.orderDate;
  if (!orderDate) return fail("invalid");
  const deliveryDateInput =
    input.deliveryDate !== undefined ? id(input.deliveryDate) : null;
  let deliveryDate: Date | null = existing.deliveryDate;
  if (input.deliveryDate !== undefined) {
    if (!deliveryDateInput) deliveryDate = null;
    else {
      deliveryDate = parseDateOnly(deliveryDateInput);
      if (!deliveryDate) return fail("invalid");
    }
  }
  if (deliveryDate && deliveryDate < orderDate) return fail("invalid");

  const discountPercent =
    input.discountPercent !== undefined
      ? input.discountPercent
      : existing.discountPercent;
  const discountAmount =
    input.discountAmount !== undefined
      ? input.discountAmount
      : existing.discountAmount;
  const notes =
    input.notes !== undefined
      ? cleanMarkdown(input.notes) || null
      : existing.notes;

  const calculated = calculateDocument(toRawLines(lines), vatRate, {
    discountPercent,
    discountAmount,
    currency,
    exchangeRate,
  });

  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.salesOrder.updateMany({
      where: { id: cleanId, status: "DRAFT" },
      data: {
        title,
        customerId: links.customerId,
        contactId: links.contactId,
        departmentId: links.departmentId,
        currency,
        exchangeRate,
        ...documentDiscountFields(calculated, discountPercent, discountAmount),
        vatRate: new Prisma.Decimal(vatRate),
        notes,
        orderDate,
        deliveryDate,
      },
    });
    if (updated.count === 0) return false;
    await writeLines(tx, cleanId, calculated, lines);
    await audit(tx, {
      entityType: "SalesOrder",
      entityId: cleanId,
      action: `Oppdaterte salgsordren ${existing.orderNumber}: ${title}`.slice(0, 200),
      actor: toAuditActor(actor),
      metadata: {
        total: calculated.total,
        lineCount: calculated.lines.length,
        status: existing.status,
      },
    });
    return true;
  });
  if (!changed) return fail("conflict");
  return ok({ id: cleanId });
}

/**
 * Konverterer et tilbud til en salgsordre. Idempotent: `SalesOrder.quoteId` er
 * unik, og en ny konvertering returnerer den eksisterende ordren med
 * `replay: true`. Kunde, linjer, rabatt, MVA og valuta kopieres fra tilbudet;
 * mangler kunden på tilbudet, opprettes den fra kundenavnet/tittelen.
 */
export async function createSalesOrderFromQuote(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<CreateSalesOrderFromQuoteResult>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");

  const existingOrder = await prisma.salesOrder.findUnique({
    where: { quoteId: cleanId },
    select: { id: true, orderNumber: true },
  });
  if (existingOrder) {
    return ok({ ...existingOrder, replay: true });
  }

  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (!quote) return fail("not_found");

  const settings = await prisma.billingSettings.findUnique({
    where: { id: "default" },
    select: { vatRate: true },
  });
  const vatRate = normalizeVatRate(quote.vatRate, Number(settings?.vatRate ?? 25));
  const rawLines: RawLine[] = quote.lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    vatRate: line.vatRate,
    discountPercent: line.discountPercent,
    discountAmount: line.discountAmount,
    taxRateId: line.taxRateId ?? undefined,
  }));
  const lines = normalizeLines(rawLines, vatRate, { allowEmpty: true });
  if (!lines) return fail("invalid");

  const currency = normalizeCurrency(quote.currency);
  const exchangeRate = normalizeExchangeRate(quote.exchangeRate);
  const calculated = calculateDocument(rawLines, vatRate, {
    discountPercent: quote.discountPercent,
    discountAmount: quote.discountAmount,
    currency,
    exchangeRate,
  });

  try {
    const created = await prisma.$transaction(async (tx) => {
      const race = await tx.salesOrder.findUnique({
        where: { quoteId: cleanId },
        select: { id: true, orderNumber: true },
      });
      if (race) return { ...race, replay: true };

      let customerId = quote.customerId;
      if (customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: customerId, deletedAt: null },
          select: { id: true },
        });
        if (!customer) customerId = null;
      }
      if (!customerId) {
        const customer = await tx.customer.create({
          data: {
            name: quote.customerName || quote.title,
            departmentId: quote.departmentId,
          },
          select: { id: true },
        });
        customerId = customer.id;
      }

      let contactId = quote.contactId;
      if (contactId) {
        const contact = await tx.contact.findFirst({
          where: { id: contactId, customerId },
          select: { id: true },
        });
        if (!contact) contactId = null;
      }

      const orderDate = todayUtc();
      const orderNumber = await allocateSalesOrderNumber(tx, orderDate);
      const order = await tx.salesOrder.create({
        data: {
          orderNumber,
          title: quote.title,
          status: "DRAFT",
          customerId,
          contactId,
          departmentId: quote.departmentId,
          quoteId: quote.id,
          currency,
          exchangeRate,
          ...documentDiscountFields(
            calculated,
            quote.discountPercent,
            quote.discountAmount,
          ),
          vatRate: new Prisma.Decimal(vatRate),
          notes: quote.notes,
          orderDate,
          deliveryDate: null,
          createdById: actor.id,
          createdByName: actor.name || actor.email || null,
        },
        select: { id: true, orderNumber: true },
      });
      await writeLines(tx, order.id, calculated, lines);
      await tx.quote.update({
        where: { id: quote.id },
        data: { convertedSalesOrderAt: new Date() },
      });
      await audit(tx, {
        entityType: "SalesOrder",
        entityId: order.id,
        action: `Opprettet salgsordre ${order.orderNumber} fra tilbud ${quote.quoteNumber ?? quote.title}`.slice(
          0,
          200,
        ),
        actor: toAuditActor(actor),
        metadata: {
          quoteId: quote.id,
          customerId,
          departmentId: quote.departmentId,
          total: calculated.total,
        },
      });
      await audit(tx, {
        entityType: "Quote",
        entityId: quote.id,
        action: `Konverterte tilbudet til salgsordre ${order.orderNumber}`.slice(
          0,
          200,
        ),
        actor: toAuditActor(actor),
        metadata: { salesOrderId: order.id },
      });
      return { ...order, replay: false };
    });
    return ok(created);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const race = await prisma.salesOrder.findUnique({
        where: { quoteId: cleanId },
        select: { id: true, orderNumber: true },
      });
      if (race) return ok({ ...race, replay: true });
      return fail("conflict");
    }
    throw error;
  }
}

/**
 * Akseptert tilbud → salgsordre + arbeidsoppdrag i én transaksjon.
 *
 * Dette er primærhandlingen i tilbuds-UI-et: brukeren skal ikke måtte velge
 * mellom «lag ordre» og «konverter til oppdrag». Begge dokumentene lages med
 * samme kunde, avdeling og kobling, og operasjonen er idempotent dersom ett av
 * leddene allerede finnes fra tidligere flyt eller et dobbeltklikk.
 */
export async function createSalesOrderAndWorkOrderFromQuote(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<CreateOrderAndWorkOrderFromQuoteResult>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  if (!isAdminActor(actor) && !can(actor, "workorders.create")) {
    return fail("forbidden");
  }
  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");

  const settings = await prisma.billingSettings.findUnique({
    where: { id: "default" },
    select: { vatRate: true },
  });

  try {
    const result = await prisma.$transaction(async (tx) => {
      const quote = await tx.quote.findFirst({
        where: { id: cleanId, AND: [quoteScopeFor(actor)] },
        include: { lines: { orderBy: { sortOrder: "asc" } } },
      });
      if (!quote) return { error: "not_found" as const };
      if (quote.status !== "ACCEPTED") {
        return { error: "not_accepted" as const };
      }

      const vatRate = normalizeVatRate(quote.vatRate, Number(settings?.vatRate ?? 25));
      const rawLines: RawLine[] = quote.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unitPrice,
        vatRate: line.vatRate,
        discountPercent: line.discountPercent,
        discountAmount: line.discountAmount,
        taxRateId: line.taxRateId ?? undefined,
      }));
      const lines = normalizeLines(rawLines, vatRate, { allowEmpty: true });
      if (!lines) return { error: "invalid" as const };
      const currency = normalizeCurrency(quote.currency);
      const exchangeRate = normalizeExchangeRate(quote.exchangeRate);
      const calculated = calculateDocument(rawLines, vatRate, {
        discountPercent: quote.discountPercent,
        discountAmount: quote.discountAmount,
        currency,
        exchangeRate,
      });

      let customerId = quote.customerId;
      if (customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: customerId, deletedAt: null },
          select: { id: true },
        });
        if (!customer) customerId = null;
      }

      let order = await tx.salesOrder.findUnique({
        where: { quoteId: quote.id },
        select: {
          id: true,
          orderNumber: true,
          customerId: true,
          departmentId: true,
        },
      });
      let orderCreated = false;

      if (!order) {
        if (!customerId) {
          const customer = await tx.customer.create({
            data: {
              name: quote.customerName || quote.title,
              departmentId: quote.departmentId,
            },
            select: { id: true },
          });
          customerId = customer.id;
        }
        let contactId = quote.contactId;
        if (contactId) {
          const contact = await tx.contact.findFirst({
            where: { id: contactId, customerId },
            select: { id: true },
          });
          if (!contact) contactId = null;
        }
        const orderDate = todayUtc();
        const orderNumber = await allocateSalesOrderNumber(tx, orderDate);
        const created = await tx.salesOrder.create({
          data: {
            orderNumber,
            title: quote.title,
            status: "DRAFT",
            customerId,
            contactId,
            departmentId: quote.departmentId,
            quoteId: quote.id,
            currency,
            exchangeRate,
            ...documentDiscountFields(calculated, quote.discountPercent, quote.discountAmount),
            vatRate: new Prisma.Decimal(vatRate),
            notes: quote.notes,
            orderDate,
            deliveryDate: null,
            createdById: actor.id,
            createdByName: actor.name || actor.email || null,
          },
          select: { id: true, orderNumber: true, customerId: true, departmentId: true },
        });
        await writeLines(tx, created.id, calculated, lines);
        await audit(tx, {
          entityType: "SalesOrder",
          entityId: created.id,
          action: `Opprettet salgsordre ${created.orderNumber} fra tilbud ${quote.quoteNumber ?? quote.title}`.slice(
            0,
            200,
          ),
          actor: toAuditActor(actor),
          metadata: {
            quoteId: quote.id,
            customerId,
            departmentId: quote.departmentId,
            total: calculated.total,
          },
        });
        order = created;
        orderCreated = true;
      }

      const existingWorkOrderId = quote.convertedWorkOrderId;
      let workOrder = existingWorkOrderId
        ? await tx.workOrder.findUnique({
            where: { id: existingWorkOrderId },
            select: { id: true, reference: true, salesOrderId: true },
          })
        : null;
      let workOrderCreated = false;

      if (!workOrder) {
        const description = [
          quote.notes,
          quote.lines.length > 0
            ? quote.lines
                .map(
                  (line) =>
                    `• ${line.description}: ${line.quantity.toString()} ${line.unit} × ${line.unitPrice.toString()}`,
                )
                .join("\n")
            : null,
        ]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, LIMITS.markdown);
        const createdWorkOrder = await tx.workOrder.create({
          data: {
            title: quote.title,
            reference: generateWorkOrderReference(),
            description,
            departmentId: quote.departmentId,
            customerId: order.customerId,
            contactId: quote.contactId ?? undefined,
            productId: quote.productId ?? undefined,
            creatorName: actor.name || actor.email || "Kontor",
            status: "PENDING",
            salesOrderId: order.id,
          },
          select: { id: true, reference: true, salesOrderId: true },
        });
        workOrder = createdWorkOrder;
        workOrderCreated = true;
        await audit(tx, {
          entityType: "WorkOrder",
          entityId: createdWorkOrder.id,
          action: `Opprettet oppdrag ${createdWorkOrder.reference} fra tilbudet ${quote.quoteNumber ?? quote.title}`.slice(
            0,
            200,
          ),
          actor: toAuditActor(actor),
          metadata: {
            quoteId: quote.id,
            salesOrderId: order.id,
            customerId: order.customerId,
            reference: createdWorkOrder.reference,
          },
        });
      } else if (workOrder.salesOrderId !== order.id) {
        await tx.workOrder.update({
          where: { id: workOrder.id },
          data: { salesOrderId: order.id },
        });
      }

      await tx.quote.update({
        where: { id: quote.id },
        data: {
          convertedWorkOrderId: workOrder.id,
          convertedAt: quote.convertedAt ?? new Date(),
          convertedSalesOrderAt: quote.convertedSalesOrderAt ?? new Date(),
        },
      });

      if (orderCreated || workOrderCreated) {
        await audit(tx, {
          entityType: "Quote",
          entityId: quote.id,
          action: `Konverterte tilbudet til salgsordre ${order.orderNumber} og oppdrag ${workOrder.reference}`.slice(
            0,
            200,
          ),
          actor: toAuditActor(actor),
          metadata: {
            salesOrderId: order.id,
            workOrderId: workOrder.id,
            reference: workOrder.reference,
          },
        });
      }

      return {
        ok: true as const,
        salesOrderId: order.id,
        orderNumber: order.orderNumber,
        workOrderId: workOrder.id,
        reference: workOrder.reference,
        replay: !orderCreated && !workOrderCreated,
      };
    });

    if ("error" in result && result.error) {
      if (result.error === "not_accepted") {
        return fail("conflict", { code: "quote.notAccepted" satisfies ErrorCode });
      }
      return fail(result.error);
    }
    return ok(result);
  } catch (error) {
    if (isUniqueViolation(error)) {
      const existing = await prisma.salesOrder.findUnique({
        where: { quoteId: cleanId },
        select: { id: true, orderNumber: true },
      });
      if (existing) {
        const quote = await prisma.quote.findUnique({
          where: { id: cleanId },
          select: { convertedWorkOrderId: true },
        });
        const workOrder = quote?.convertedWorkOrderId
          ? await prisma.workOrder.findUnique({
              where: { id: quote.convertedWorkOrderId },
              select: { id: true, reference: true },
            })
          : null;
        if (workOrder) {
          return ok({
            salesOrderId: existing.id,
            orderNumber: existing.orderNumber,
            workOrderId: workOrder.id,
            reference: workOrder.reference,
            replay: true,
          });
        }
      }
      return fail("conflict");
    }
    throw error;
  }
}

export async function updateSalesOrderStatus(
  actor: ServiceActor,
  salesOrderId: string,
  status: unknown,
): Promise<ServiceResult<{ status: SalesOrderStatusValue }>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(salesOrderId);
  if (!cleanId) return fail("not_found");
  const next =
    typeof status === "string" ? status.trim().toUpperCase() : "";
  if (!isSalesOrderStatus(next)) return fail("invalid");

  const existing = await prisma.salesOrder.findFirst({
    where: { id: cleanId, AND: [salesOrderScopeFor(actor)] },
    select: { id: true, status: true, orderNumber: true },
  });
  if (!existing) return fail("not_found");
  if (existing.status === next) return ok({ status: next });
  if (!canTransitionSalesOrder(existing.status, next)) {
    return fail("conflict");
  }

  const changed = await prisma.$transaction(async (tx) => {
    const updated = await tx.salesOrder.updateMany({
      where: { id: cleanId, status: existing.status },
      data: { status: next },
    });
    if (updated.count === 0) return false;
    await audit(tx, {
      entityType: "SalesOrder",
      entityId: cleanId,
      action: `Endret status på salgsordre ${existing.orderNumber} til ${next}`.slice(
        0,
        200,
      ),
      actor: toAuditActor(actor),
      metadata: { from: existing.status, to: next },
    });
    return true;
  });
  if (!changed) return fail("conflict");
  return ok({ status: next });
}

export async function linkWorkOrderToSalesOrder(
  actor: ServiceActor,
  salesOrderId: string,
  workOrderId: string,
): Promise<ServiceResult<LinkWorkOrderResult>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  if (!isAdminActor(actor) && !can(actor, "workorders.update")) {
    return fail("forbidden");
  }
  const cleanOrderId = id(salesOrderId);
  const cleanWorkOrderId = id(workOrderId);
  if (!cleanOrderId || !cleanWorkOrderId) return fail("not_found");

  const order = await prisma.salesOrder.findFirst({
    where: { id: cleanOrderId, AND: [salesOrderScopeFor(actor)] },
    select: { id: true, orderNumber: true, departmentId: true, status: true },
  });
  if (!order) return fail("not_found");
  if (order.status === "CANCELLED") return fail("conflict");

  const workOrder = await prisma.workOrder.findFirst({
    where: {
      id: cleanWorkOrderId,
      deletedAt: null,
      departmentId: order.departmentId,
      AND: [workOrderScopeFor(actor)],
    },
    select: { id: true, reference: true, salesOrderId: true },
  });
  if (!workOrder) return fail("not_found");
  if (workOrder.salesOrderId === order.id) {
    return ok({
      workOrderId: workOrder.id,
      reference: workOrder.reference,
      alreadyLinked: true,
    });
  }
  if (workOrder.salesOrderId) return fail("conflict");

  await prisma.$transaction(async (tx) => {
    await tx.workOrder.update({
      where: { id: workOrder.id },
      data: { salesOrderId: order.id },
    });
    await audit(tx, {
      entityType: "SalesOrder",
      entityId: order.id,
      action: `Koblet oppdrag ${workOrder.reference} til salgsordre ${order.orderNumber}`.slice(
        0,
        200,
      ),
      actor: toAuditActor(actor),
      metadata: { workOrderId: workOrder.id, reference: workOrder.reference },
    });
  });
  return ok({
    workOrderId: workOrder.id,
    reference: workOrder.reference,
    alreadyLinked: false,
  });
}

export async function unlinkWorkOrderFromSalesOrder(
  actor: ServiceActor,
  salesOrderId: string,
  workOrderId: string,
): Promise<ServiceResult<{ workOrderId: string; reference: string }>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  if (!isAdminActor(actor) && !can(actor, "workorders.update")) {
    return fail("forbidden");
  }
  const cleanOrderId = id(salesOrderId);
  const cleanWorkOrderId = id(workOrderId);
  if (!cleanOrderId || !cleanWorkOrderId) return fail("not_found");

  const order = await prisma.salesOrder.findFirst({
    where: { id: cleanOrderId, AND: [salesOrderScopeFor(actor)] },
    select: { id: true, orderNumber: true, departmentId: true },
  });
  if (!order) return fail("not_found");

  const workOrder = await prisma.workOrder.findFirst({
    where: {
      id: cleanWorkOrderId,
      salesOrderId: order.id,
      deletedAt: null,
      departmentId: order.departmentId,
    },
    select: { id: true, reference: true },
  });
  if (!workOrder) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.workOrder.update({
      where: { id: workOrder.id },
      data: { salesOrderId: null },
    });
    await audit(tx, {
      entityType: "SalesOrder",
      entityId: order.id,
      action: `Fjernet oppdrag ${workOrder.reference} fra salgsordre ${order.orderNumber}`.slice(
        0,
        200,
      ),
      actor: toAuditActor(actor),
      metadata: { workOrderId: workOrder.id, reference: workOrder.reference },
    });
  });
  return ok({ workOrderId: workOrder.id, reference: workOrder.reference });
}

export type CreateWorkOrderFromSalesOrderInput = {
  title?: unknown;
  description?: unknown;
  scheduledFor?: unknown;
  scheduledTo?: unknown;
  siteId?: unknown;
};

function mapWorkOrderError(error: string): ServiceFailure {
  if (error === "ikke-tilgang") return fail("forbidden");
  if (error === "ikke-funnet") return fail("not_found");
  if (error === "duplikat-ordrenummer" || error === "workorder-locked" || error === "legal-hold") {
    return fail("conflict");
  }
  return fail("invalid");
}

export async function createWorkOrderForSalesOrder(
  actor: ServiceActor,
  salesOrderId: string,
  input: CreateWorkOrderFromSalesOrderInput = {},
): Promise<ServiceResult<{ workOrderId: string; reference: string }>> {
  await assertModule(ORDERS_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  if (!isAdminActor(actor) && !can(actor, "workorders.create")) {
    return fail("forbidden");
  }
  const cleanId = id(salesOrderId);
  if (!cleanId) return fail("not_found");

  const order = await prisma.salesOrder.findFirst({
    where: { id: cleanId, AND: [salesOrderScopeFor(actor)] },
    select: {
      id: true,
      orderNumber: true,
      title: true,
      notes: true,
      customerId: true,
      contactId: true,
      departmentId: true,
      status: true,
      orderDate: true,
      deliveryDate: true,
    },
  });
  if (!order) return fail("not_found");
  if (order.status === "CANCELLED" || order.status === "COMPLETED") {
    return fail("conflict");
  }

  const title = cleanText(input.title, { maxLength: LIMITS.title }) || order.title;
  const description = cleanMarkdown(input.description) || order.notes || "";
  const scheduledFor =
    id(input.scheduledFor) || toDateOnly(order.deliveryDate ?? order.orderDate);
  const scheduledTo = id(input.scheduledTo);
  const siteId = id(input.siteId);

  const created = await prisma.$transaction(async (tx) => {
    const result = await createWorkOrder(
      actor as unknown as AccessUser,
      {
        title,
        description,
        departmentId: order.departmentId,
        customerId: order.customerId,
        contactId: order.contactId ?? "",
        siteId,
        scheduledFor,
        scheduledTo,
        technicianIds: [],
        templateIds: [],
        tagNames: [],
      },
      { tx },
    );
    if (!result.ok) return { ok: false as const, error: result.error };
    const updated = await tx.workOrder.update({
      where: { id: result.id },
      data: { salesOrderId: order.id },
      select: { id: true, reference: true },
    });
    await audit(tx, {
      entityType: "SalesOrder",
      entityId: order.id,
      action: `Opprettet oppdrag ${updated.reference} fra salgsordre ${order.orderNumber}`.slice(
        0,
        200,
      ),
      actor: toAuditActor(actor),
      metadata: {
        workOrderId: updated.id,
        reference: updated.reference,
      },
    });
    return { ok: true as const, id: updated.id, reference: updated.reference };
  });

  if (!created.ok) return mapWorkOrderError(created.error);
  return ok({ workOrderId: created.id, reference: created.reference });
}

export type ExternalSalesOrderInput = {
  actor: ServiceActor;
  title: string;
  customerId: string;
  contactId?: string | null;
  departmentId: string;
  orderDate: Date;
  notes?: string | null;
  currency?: string;
  source?: string;
  externalId?: string;
  lines: Array<{
    description: string;
    quantity: Prisma.Decimal;
    unit: string;
    unitPrice: Prisma.Decimal;
    vatRate: Prisma.Decimal;
  }>;
};

/**
 * Intern bro fra `createExternalOrder`. Oppretter salgsordren i samme
 * transaksjon som det innmeldte oppdraget, uten egen modulvakt: en ekstern
 * ordre skal alltid ha en salgsordre å samle oppdraget og fakturaen på, også
 * før `orders`-modulen er slått på i en installasjon.
 */
export async function createSalesOrderForExternalOrder(
  tx: Prisma.TransactionClient,
  input: ExternalSalesOrderInput,
): Promise<{ id: string; orderNumber: string }> {
  const currency = normalizeCurrency(input.currency);
  const exchangeRate = new Prisma.Decimal(1);
  const rawLines: RawLine[] = input.lines.map((line) => ({
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unitPrice: line.unitPrice,
    vatRate: line.vatRate,
  }));
  const calculated = calculateDocument(rawLines, "25", {
    currency,
    exchangeRate,
  });
  const orderNumber = await allocateSalesOrderNumber(tx, input.orderDate);
  const order = await tx.salesOrder.create({
    data: {
      orderNumber,
      title: input.title,
      status: "CONFIRMED",
      customerId: input.customerId,
      contactId: input.contactId ?? null,
      departmentId: input.departmentId,
      currency,
      exchangeRate,
      ...documentDiscountFields(calculated, 0, 0),
      vatRate: new Prisma.Decimal(25),
      notes: input.notes || null,
      orderDate: input.orderDate,
      deliveryDate: null,
      createdById: input.actor.id,
      createdByName: input.actor.name || input.actor.email || null,
    },
    select: { id: true, orderNumber: true },
  });

  if (calculated.lines.length > 0) {
    await tx.salesOrderLine.createMany({
      data: calculated.lines.map((line) => ({
        salesOrderId: order.id,
        sortOrder: line.sortOrder,
        description: line.description,
        quantity: new Prisma.Decimal(line.quantity),
        unit: line.unit,
        unitPrice: new Prisma.Decimal(line.unitPrice),
        discountPercent: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(0),
        vatRate: new Prisma.Decimal(line.vatRate),
        lineTotal: new Prisma.Decimal(line.lineTotal),
        lineVat: new Prisma.Decimal(line.lineVat),
      })),
    });
  }

  await audit(tx, {
    entityType: "SalesOrder",
    entityId: order.id,
    action: input.source && input.externalId
      ? `Opprettet salgsordre ${order.orderNumber} fra ekstern ordre ${input.source}/${input.externalId}`.slice(
          0,
          200,
        )
      : `Opprettet salgsordre ${order.orderNumber}: ${input.title}`.slice(0, 200),
    actor: toAuditActor(input.actor),
    metadata: {
      customerId: input.customerId,
      departmentId: input.departmentId,
      total: calculated.total,
      source: input.source ?? null,
      externalId: input.externalId ?? null,
    },
  });

  return order;
}

export async function listSalesOrders(
  actor: ServiceActor,
  options: {
    status?: string | null;
    query?: string;
    customerId?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<ServiceResult<{ orders: SalesOrderListItem[]; total: number }>> {
  if (!actor.isActive) return fail("forbidden");
  if (!(await moduleIsAvailable())) return fail("not_found");
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, options.pageSize ?? 25));
  const query = cleanText(options.query, { maxLength: 100 });
  const customerId = optionalId(options.customerId);
  const status =
    options.status && isSalesOrderStatus(options.status)
      ? options.status
      : null;
  const where: Prisma.SalesOrderWhereInput = {
    AND: [
      salesOrderScopeFor(actor),
      status ? { status } : {},
      customerId ? { customerId } : {},
      query
        ? {
            OR: [
              { orderNumber: { contains: query, mode: "insensitive" } },
              { title: { contains: query, mode: "insensitive" } },
              { customer: { name: { contains: query, mode: "insensitive" } } },
            ],
          }
        : {},
    ],
  };
  const [orders, total] = await Promise.all([
    prisma.salesOrder.findMany({
      where,
      orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        orderNumber: true,
        title: true,
        status: true,
        total: true,
        currency: true,
        orderDate: true,
        deliveryDate: true,
        customer: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        _count: { select: { workOrders: true, invoices: true } },
      },
    }),
    prisma.salesOrder.count({ where }),
  ]);
  return ok({ orders, total });
}

export async function getSalesOrder(actor: ServiceActor, salesOrderId: string) {
  if (!(await moduleIsAvailable())) return fail("not_found");
  const cleanId = id(salesOrderId);
  if (!cleanId) return fail("not_found");
  const order = await prisma.salesOrder.findFirst({
    where: { id: cleanId, AND: [salesOrderScopeFor(actor)] },
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      customer: {
        select: {
          id: true,
          name: true,
          customerNumber: true,
          orgNumber: true,
          email: true,
          phone: true,
        },
      },
      contact: { select: { id: true, name: true, email: true, phone: true } },
      department: { select: { id: true, name: true } },
      quote: { select: { id: true, quoteNumber: true, title: true, status: true } },
      workOrders: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          reference: true,
          title: true,
          status: true,
          scheduledFor: true,
          scheduledTo: true,
        },
      },
      invoices: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          total: true,
          currency: true,
          issueDate: true,
          dueDate: true,
        },
      },
      externalOrder: {
        select: {
          id: true,
          source: true,
          externalId: true,
          priority: true,
          receivedAt: true,
        },
      },
    },
  });
  if (!order) return fail("not_found");
  return ok(order);
}

export type SalesOrderDetail = NonNullable<
  Awaited<ReturnType<typeof getSalesOrder>> extends ServiceResult<infer T>
    ? T
    : never
>;

async function moduleIsAvailable(): Promise<boolean> {
  const { moduleEnabled } = await import("./modules");
  return moduleEnabled(ORDERS_MODULE);
}
