// i18n-ignore-file: revisjonshandlinger er lagrede driftsdata, ikke UI-tekst.
import type { Prisma } from "@prisma/client";
import { Prisma as PrismaNamespace } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { parseDateOnly, toDateOnly, todayUtc } from "@/lib/dates";
import { LIMITS, cleanText } from "@/lib/sanitize";
import { canSeeField, redactRecord, redactRecords } from "@/lib/field-rbac";
import {
  PRICE_BOOK_TIERS,
  isPriceBookTier,
  priceBookApplySchema,
  priceBookCreateSchema,
  priceBookItemCreateSchema,
  priceBookItemDeleteSchema,
  type PriceBookTier,
} from "@/lib/schemas/price-book";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";
import { loadFieldPolicyMatrix } from "./field-policy";

/**
 * Prisbok (REV-03).
 *
 * En prisbok er en salgskatalog med tre nivåer: GOOD, BETTER og BEST. Hver
 * linje har kostpris og salgspris; marginen regnes alltid med `Prisma.Decimal`
 * og aldri med binære flyttall. Kostpris, margin og tier-totaler er
 * fakturabeløp og følger feltnivå-RBAC (`billingAmounts`) på samme måte som
 * prislister og tilbudsbeløp.
 *
 * Tilgang følger `PriceList`-mønsteret: lesing krever `contracts.view` eller
 * `contracts.manage`, skriving krever `contracts.manage`. Sletting av hele
 * prisboken er forbeholdt administrator, slik som andre slettinger i
 * plattformen. Modellen har ingen avdeling; den er delt referansedata på
 * samme måte som prislister. Tilbudskoblingen arver avdelingssperren til
 * tilbudet den skrives inn i.
 */

export function canReadPriceBooks(actor: ServiceActor): boolean {
  return (
    actor.isActive &&
    (can(actor, "contracts.view") || can(actor, "contracts.manage"))
  );
}

export function canManagePriceBooks(actor: ServiceActor): boolean {
  return actor.isActive && can(actor, "contracts.manage");
}

/** Prisbøker er delte referansedata, men inaktive kontoer og roller uten
 * leserettighet får ingen rader. */
export function priceBookScopeFor(
  actor: ServiceActor,
): Prisma.PriceBookWhereInput {
  if (!canReadPriceBooks(actor)) return { id: { in: [] } };
  return {};
}

/** Kan aktøren bruke prisbøker når den redigerer et tilbud? */
export function canUsePriceBooksInQuotes(actor: ServiceActor): boolean {
  return Boolean(
    actor.isActive &&
      (canReadPriceBooks(actor) || can(actor, "customers.manage")),
  );
}

function dec(value: unknown): PrismaNamespace.Decimal {
  return new PrismaNamespace.Decimal(
    typeof value === "string" || typeof value === "number"
      ? value
      : String(value),
  );
}

function money(value: PrismaNamespace.Decimal): string {
  return value
    .toDecimalPlaces(2, PrismaNamespace.Decimal.ROUND_HALF_UP)
    .toFixed(2);
}

function quantityString(value: PrismaNamespace.Decimal): string {
  const fixed = value.toDecimalPlaces(3, PrismaNamespace.Decimal.ROUND_HALF_UP).toFixed(3);
  return fixed.replace(/\.?0+$/, "") || "0";
}

export function itemMargin(item: {
  salesPrice: unknown;
  costPrice: unknown;
}): string {
  return money(dec(item.salesPrice).minus(dec(item.costPrice)));
}

// ---------------------------------------------------------------------------
// Oppsummering per tier
// ---------------------------------------------------------------------------

export type PriceBookTierSummary = {
  tier: PriceBookTier;
  itemCount: number;
  includedCount: number;
  totalQuantity: string;
  totalSales: string;
  totalCost: string;
  totalMargin: string;
  marginPercent: string | null;
};

type SummaryItem = {
  tier: string;
  salesPrice: unknown;
  costPrice: unknown;
  quantity: unknown;
  included?: boolean | null;
};

/**
 * Summerer én tier. Bare linjer som er «included» inngår i summen; linjer som
 * er markert som ikke inkludert telles fortsatt i `itemCount`, slik at
 * redaktøren ser dem, men de påvirker ikke pakkeprisen.
 */
export function calculatePriceBookTierSummary(
  items: readonly SummaryItem[],
  tier: PriceBookTier,
): PriceBookTierSummary {
  let quantity = dec(0);
  let sales = dec(0);
  let cost = dec(0);
  let itemCount = 0;
  let includedCount = 0;

  for (const item of items) {
    if (item.tier !== tier) continue;
    itemCount += 1;
    if (item.included === false) continue;
    includedCount += 1;
    const itemQuantity = dec(item.quantity);
    quantity = quantity.add(itemQuantity);
    sales = sales.add(itemQuantity.mul(dec(item.salesPrice)));
    cost = cost.add(itemQuantity.mul(dec(item.costPrice)));
  }

  const margin = sales.minus(cost);
  return {
    tier,
    itemCount,
    includedCount,
    totalQuantity: quantityString(quantity),
    totalSales: money(sales),
    totalCost: money(cost),
    totalMargin: money(margin),
    marginPercent: sales.gt(0)
      ? margin
          .div(sales)
          .mul(100)
          .toDecimalPlaces(1, PrismaNamespace.Decimal.ROUND_HALF_UP)
          .toFixed(1)
      : null,
  };
}

export function summarizePriceBook(
  items: readonly SummaryItem[],
): PriceBookTierSummary[] {
  return PRICE_BOOK_TIERS.map((tier) =>
    calculatePriceBookTierSummary(items, tier),
  );
}

/** Er prisboken aktiv og innenfor gyldighetsperioden akkurat nå? */
export function isPriceBookCurrent(
  book: {
    isActive: boolean;
    validFrom?: Date | string | null;
    validTo?: Date | string | null;
  },
  now: Date = new Date(),
): boolean {
  if (!book.isActive) return false;
  const today = toDateOnly(now);
  if (book.validFrom) {
    const from = book.validFrom instanceof Date ? toDateOnly(book.validFrom) : String(book.validFrom).slice(0, 10);
    if (from > today) return false;
  }
  if (book.validTo) {
    const to = book.validTo instanceof Date ? toDateOnly(book.validTo) : String(book.validTo).slice(0, 10);
    if (to < today) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Visning med felt-RBAC
// ---------------------------------------------------------------------------

type RawInventoryItem = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  active: boolean;
};

type RawPriceBookItem = {
  id: string;
  priceBookId: string;
  tier: string;
  label: string;
  description: string | null;
  inventoryItemId: string | null;
  unit: string;
  costPrice: unknown;
  salesPrice: unknown;
  quantity: unknown;
  included: boolean;
  sortOrder: number;
  inventoryItem?: RawInventoryItem | null;
};

export type PriceBookItemView = {
  id: string;
  priceBookId: string;
  tier: string;
  label: string;
  description: string | null;
  inventoryItemId: string | null;
  inventoryItem: RawInventoryItem | null;
  unit: string;
  salesPrice: string;
  costPrice: string | null;
  quantity: string;
  margin: string | null;
  totalSales: string;
  totalCost: string | null;
  totalMargin: string | null;
  included: boolean;
  sortOrder: number;
  redactedFields?: string[];
};

export type PriceBookTierSummaryView = Omit<
  PriceBookTierSummary,
  "totalCost" | "totalMargin" | "marginPercent"
> & {
  totalCost: string | null;
  totalMargin: string | null;
  marginPercent: string | null;
  redactedFields?: string[];
};

const ITEM_SENSITIVE_FIELDS = {
  costPrice: "amount",
  margin: "amount",
  totalCost: "amount",
  totalMargin: "amount",
} as const;

const SUMMARY_SENSITIVE_FIELDS = {
  totalCost: "amount",
  totalMargin: "amount",
  marginPercent: "amount",
} as const;

function tierRank(tier: string): number {
  if (tier === "GOOD") return 0;
  if (tier === "BETTER") return 1;
  if (tier === "BEST") return 2;
  return 3;
}

function compareItems(a: RawPriceBookItem, b: RawPriceBookItem): number {
  const tierDiff = tierRank(a.tier) - tierRank(b.tier);
  if (tierDiff !== 0) return tierDiff;
  const orderDiff = a.sortOrder - b.sortOrder;
  if (orderDiff !== 0) return orderDiff;
  return a.label.localeCompare(b.label, "nb");
}

function itemView(
  actor: ServiceActor,
  item: RawPriceBookItem,
  matrix: Awaited<ReturnType<typeof loadFieldPolicyMatrix>>,
): PriceBookItemView {
  const quantity = dec(item.quantity);
  const salesPrice = dec(item.salesPrice);
  const costPrice = dec(item.costPrice);
  const base = {
    id: item.id,
    priceBookId: item.priceBookId,
    tier: item.tier,
    label: item.label,
    description: item.description,
    inventoryItemId: item.inventoryItemId,
    inventoryItem: item.inventoryItem ?? null,
    unit: item.unit,
    salesPrice: money(salesPrice),
    costPrice: money(costPrice),
    quantity: quantityString(quantity),
    margin: money(salesPrice.minus(costPrice)),
    totalSales: money(salesPrice.mul(quantity)),
    totalCost: money(costPrice.mul(quantity)),
    totalMargin: money(salesPrice.minus(costPrice).mul(quantity)),
    included: item.included,
    sortOrder: item.sortOrder,
  };
  return redactRecords(actor, [base], {
    group: "billingAmounts",
    fields: ITEM_SENSITIVE_FIELDS,
    matrix,
  })[0] as unknown as PriceBookItemView;
}

function summaryView(
  actor: ServiceActor,
  summary: PriceBookTierSummary,
  matrix: Awaited<ReturnType<typeof loadFieldPolicyMatrix>>,
): PriceBookTierSummaryView {
  return redactRecord(actor, summary, {
    group: "billingAmounts",
    fields: SUMMARY_SENSITIVE_FIELDS,
    matrix,
  }) as unknown as PriceBookTierSummaryView;
}

// ---------------------------------------------------------------------------
// Lister og detaljer
// ---------------------------------------------------------------------------

export type PriceBookListFilters = {
  query?: string | null;
  activeOnly?: boolean;
};

export async function listPriceBooks(
  actor: ServiceActor,
  filters: PriceBookListFilters = {},
) {
  if (!canReadPriceBooks(actor)) return fail("forbidden");

  const query = cleanText(filters.query, { maxLength: LIMITS.title });
  const where: Prisma.PriceBookWhereInput = {
    AND: [
      priceBookScopeFor(actor),
      query
        ? {
            OR: [
              { name: { contains: query, mode: "insensitive" } },
              { description: { contains: query, mode: "insensitive" } },
            ],
          }
        : {},
      filters.activeOnly ? { isActive: true } : {},
    ],
  };

  const books = await prisma.priceBook.findMany({
    where,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    take: 100,
    include: { _count: { select: { items: true } } },
  });

  return ok({
    priceBooks: books.map((book) => ({
      id: book.id,
      name: book.name,
      description: book.description,
      currency: book.currency,
      isActive: book.isActive,
      validFrom: book.validFrom,
      validTo: book.validTo,
      createdById: book.createdById,
      createdAt: book.createdAt,
      updatedAt: book.updatedAt,
      itemCount: book._count?.items ?? 0,
      isCurrent: isPriceBookCurrent(book),
    })),
  });
}

export async function getPriceBook(actor: ServiceActor, priceBookId: string) {
  if (!canReadPriceBooks(actor)) return fail("forbidden");
  const id = cleanText(priceBookId, { maxLength: LIMITS.line });
  if (!id) return fail("not_found");

  const book = await prisma.priceBook.findFirst({
    where: { id, AND: [priceBookScopeFor(actor)] },
    include: {
      items: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        include: {
          inventoryItem: {
            select: { id: true, sku: true, name: true, unit: true, active: true },
          },
        },
      },
    },
  });
  if (!book) return fail("not_found");

  const matrix = await loadFieldPolicyMatrix();
  const rawItems = [...book.items].sort(compareItems) as RawPriceBookItem[];
  const items = rawItems.map((item) => itemView(actor, item, matrix));
  const summaries = summarizePriceBook(rawItems).map((summary) =>
    summaryView(actor, summary, matrix),
  );
  const masked = !canSeeField(actor, "billingAmounts", {}, matrix);

  return ok({
    priceBook: {
      id: book.id,
      name: book.name,
      description: book.description,
      currency: book.currency,
      isActive: book.isActive,
      validFrom: book.validFrom,
      validTo: book.validTo,
      createdById: book.createdById,
      createdAt: book.createdAt,
      updatedAt: book.updatedAt,
      isCurrent: isPriceBookCurrent(book),
    },
    items,
    summaries,
    redactedFields: masked
      ? ["costPrice", "margin", "totalCost", "totalMargin", "marginPercent"]
      : [],
  });
}

// ---------------------------------------------------------------------------
// CRUD: prisbok
// ---------------------------------------------------------------------------

export type PriceBookInput = {
  name?: unknown;
  description?: unknown;
  currency?: unknown;
  isActive?: unknown;
  validFrom?: unknown;
  validTo?: unknown;
};

function parsePriceBookInput(input: PriceBookInput) {
  return priceBookCreateSchema.safeParse({
    name: cleanText(input.name, { maxLength: LIMITS.title }),
    description: cleanText(input.description, { maxLength: LIMITS.text }),
    currency: cleanText(input.currency, { maxLength: 3 }).toUpperCase(),
    isActive: input.isActive,
    validFrom: cleanText(input.validFrom, { maxLength: LIMITS.line }),
    validTo: cleanText(input.validTo, { maxLength: LIMITS.line }),
  });
}

function parseValidity(parsed: { validFrom?: string; validTo?: string }) {
  const validFrom = parsed.validFrom ? parseDateOnly(parsed.validFrom) : null;
  const validTo = parsed.validTo ? parseDateOnly(parsed.validTo) : null;
  if (parsed.validFrom && !validFrom) return null;
  if (parsed.validTo && !validTo) return null;
  if (validFrom && validTo && validTo < validFrom) return null;
  return { validFrom, validTo };
}

async function priceBookAccess(
  actor: ServiceActor,
  priceBookId: unknown,
): Promise<{
  id: string;
  name: string;
  isActive: boolean;
  currency: string;
} | null> {
  const id = cleanText(priceBookId, { maxLength: LIMITS.line });
  if (!id) return null;
  return prisma.priceBook.findFirst({
    where: { id, AND: [priceBookScopeFor(actor)] },
    select: { id: true, name: true, isActive: true, currency: true },
  });
}

export async function createPriceBook(
  actor: ServiceActor,
  input: PriceBookInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!canManagePriceBooks(actor)) return fail("forbidden");

  const parsed = parsePriceBookInput(input);
  if (!parsed.success) return fail("invalid");
  const validity = parseValidity(parsed.data);
  if (!validity) return fail("invalid");

  const name = parsed.data.name;
  const description = parsed.data.description || null;
  const currency = parsed.data.currency ?? "NOK";
  const isActive = parsed.data.isActive ?? true;

  const id = await prisma.$transaction(async (tx) => {
    const created = await tx.priceBook.create({
      data: {
        name,
        description,
        currency,
        isActive,
        validFrom: validity.validFrom,
        validTo: validity.validTo,
        createdById: actor.id,
      },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: created.id,
      action: `Opprettet prisbok: ${name}`,
      actor: toAuditActor(actor),
      actionCode: "pricebook.created",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        name,
        currency,
        isActive,
        validFrom: validity.validFrom ? toDateOnly(validity.validFrom) : null,
        validTo: validity.validTo ? toDateOnly(validity.validTo) : null,
      },
    });
    return created.id;
  });

  return ok({ id });
}

export async function updatePriceBook(
  actor: ServiceActor,
  priceBookId: string,
  input: PriceBookInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!canManagePriceBooks(actor)) return fail("forbidden");
  const current = await priceBookAccess(actor, priceBookId);
  if (!current) return fail("not_found");

  const full = await prisma.priceBook.findFirst({
    where: { id: current.id, AND: [priceBookScopeFor(actor)] },
    select: {
      id: true,
      name: true,
      description: true,
      currency: true,
      isActive: true,
      validFrom: true,
      validTo: true,
    },
  });
  if (!full) return fail("not_found");

  const pick = <T,>(value: T | undefined, fallback: T): T =>
    value === undefined ? fallback : value;

  const parsed = priceBookCreateSchema.safeParse({
    name: cleanText(pick(input.name, full.name), { maxLength: LIMITS.title }),
    description: cleanText(
      pick(input.description, full.description ?? ""),
      { maxLength: LIMITS.text },
    ),
    currency: cleanText(pick(input.currency, full.currency), {
      maxLength: 3,
    }).toUpperCase(),
    isActive: pick(input.isActive, full.isActive),
    validFrom: cleanText(
      pick(input.validFrom, full.validFrom ? toDateOnly(full.validFrom) : ""),
      { maxLength: LIMITS.line },
    ),
    validTo: cleanText(
      pick(input.validTo, full.validTo ? toDateOnly(full.validTo) : ""),
      { maxLength: LIMITS.line },
    ),
  });
  if (!parsed.success) return fail("invalid");
  const validity = parseValidity(parsed.data);
  if (!validity) return fail("invalid");

  const name = parsed.data.name;
  const description = parsed.data.description || null;
  const currency = parsed.data.currency ?? "NOK";
  const isActive = parsed.data.isActive ?? full.isActive;

  await prisma.$transaction(async (tx) => {
    await tx.priceBook.update({
      where: { id: full.id },
      data: {
        name,
        description,
        currency,
        isActive,
        validFrom: validity.validFrom,
        validTo: validity.validTo,
      },
    });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: full.id,
      action: `Oppdaterte prisbok: ${name}`,
      actor: toAuditActor(actor),
      actionCode: "pricebook.updated",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        name,
        currency,
        isActive,
        validFrom: validity.validFrom ? toDateOnly(validity.validFrom) : null,
        validTo: validity.validTo ? toDateOnly(validity.validTo) : null,
      },
    });
  });

  return ok({ id: full.id });
}

export async function setPriceBookActive(
  actor: ServiceActor,
  priceBookId: string,
  isActiveInput: unknown,
): Promise<ServiceResult<{ id: string; isActive: boolean }>> {
  if (!canManagePriceBooks(actor)) return fail("forbidden");

  const active =
    isActiveInput === true ||
    isActiveInput === "true" ||
    isActiveInput === "on" ||
    isActiveInput === "1"
      ? true
      : isActiveInput === false ||
          isActiveInput === "false" ||
          isActiveInput === "off" ||
          isActiveInput === "0"
        ? false
        : null;
  if (active === null) return fail("invalid");

  const book = await priceBookAccess(actor, priceBookId);
  if (!book) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.priceBook.update({
      where: { id: book.id },
      data: { isActive: active },
    });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: book.id,
      action: active
        ? `Publiserte prisbok: ${book.name}`
        : `Avpubliserte prisbok: ${book.name}`,
      actor: toAuditActor(actor),
      actionCode: active ? "pricebook.published" : "pricebook.unpublished",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { changes: { isActive: { from: book.isActive, to: active } } },
    });
  });

  return ok({ id: book.id, isActive: active });
}

export async function deletePriceBook(
  actor: ServiceActor,
  priceBookId: string,
): Promise<ServiceResult<{ id: string }>> {
  if (!actor.isActive || !isAdminActor(actor)) return fail("forbidden");
  const id = cleanText(priceBookId, { maxLength: LIMITS.line });
  if (!id) return fail("not_found");

  const book = await prisma.priceBook.findFirst({
    where: { id, AND: [priceBookScopeFor(actor)] },
    select: { id: true, name: true, isActive: true },
  });
  if (!book) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.priceBook.delete({ where: { id: book.id } });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: book.id,
      action: `Slettet prisbok: ${book.name}`,
      actor: toAuditActor(actor),
      actionCode: "pricebook.deleted",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { removed: { name: book.name, isActive: book.isActive } },
    });
  });

  return ok({ id: book.id });
}

// ---------------------------------------------------------------------------
// CRUD: prisboklinjer
// ---------------------------------------------------------------------------

export type PriceBookItemInput = {
  priceBookId?: unknown;
  tier?: unknown;
  label?: unknown;
  description?: unknown;
  inventoryItemId?: unknown;
  unit?: unknown;
  costPrice?: unknown;
  salesPrice?: unknown;
  quantity?: unknown;
  included?: unknown;
  sortOrder?: unknown;
};

async function resolveInventoryItemId(
  value: string | undefined,
): Promise<{ ok: true; id: string | null } | { ok: false }> {
  if (!value) return { ok: true, id: null };
  const item = await prisma.inventoryItem.findFirst({
    where: { id: value },
    select: { id: true },
  });
  return item ? { ok: true, id: item.id } : { ok: false };
}

export async function addPriceBookItem(
  actor: ServiceActor,
  input: PriceBookItemInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!canManagePriceBooks(actor)) return fail("forbidden");
  const book = await priceBookAccess(actor, input.priceBookId);
  if (!book) return fail("not_found");

  const tier =
    input.tier === undefined || input.tier === null || input.tier === ""
      ? "GOOD"
      : input.tier;
  const parsed = priceBookItemCreateSchema.safeParse({
    priceBookId: book.id,
    tier,
    label: cleanText(input.label, { maxLength: LIMITS.title }),
    description: cleanText(input.description, { maxLength: LIMITS.text }),
    inventoryItemId: cleanText(input.inventoryItemId, {
      maxLength: LIMITS.line,
    }),
    unit: cleanText(input.unit, { maxLength: LIMITS.short }) || "stk",
    costPrice:
      input.costPrice === undefined ||
      input.costPrice === null ||
      input.costPrice === ""
        ? "0"
        : input.costPrice,
    salesPrice: input.salesPrice,
    quantity:
      input.quantity === undefined ||
      input.quantity === null ||
      input.quantity === ""
        ? "1"
        : input.quantity,
    included:
      input.included === undefined ||
      input.included === null ||
      input.included === ""
        ? true
        : input.included,
    sortOrder: input.sortOrder,
  });
  if (!parsed.success) return fail("invalid");

  const inventory = await resolveInventoryItemId(parsed.data.inventoryItemId);
  if (!inventory.ok) return fail("invalid");

  const costPrice = dec(parsed.data.costPrice);
  const salesPrice = dec(parsed.data.salesPrice);
  const quantity = dec(parsed.data.quantity);
  const description = parsed.data.description || null;
  const label = parsed.data.label;

  const id = await prisma.$transaction(async (tx) => {
    const created = await tx.priceBookItem.create({
      data: {
        priceBookId: book.id,
        tier: parsed.data.tier,
        label,
        description,
        inventoryItemId: inventory.id,
        unit: parsed.data.unit,
        costPrice,
        salesPrice,
        quantity,
        included: parsed.data.included,
        sortOrder: parsed.data.sortOrder ?? 0,
      },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: book.id,
      action: `La til prisboklinje ${label} (${parsed.data.tier}) i ${book.name}`,
      actor: toAuditActor(actor),
      actionCode: "pricebook.item.added",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        itemId: created.id,
        tier: parsed.data.tier,
        label,
        unit: parsed.data.unit,
        costPrice: money(costPrice),
        salesPrice: money(salesPrice),
        quantity: quantity.toString(),
      },
    });
    return created.id;
  });

  return ok({ id });
}

export async function updatePriceBookItem(
  actor: ServiceActor,
  input: PriceBookItemInput & { id?: unknown },
): Promise<ServiceResult<{ id: string }>> {
  if (!canManagePriceBooks(actor)) return fail("forbidden");
  const book = await priceBookAccess(actor, input.priceBookId);
  if (!book) return fail("not_found");

  const itemId = cleanText(input.id, { maxLength: LIMITS.line });
  if (!itemId) return fail("not_found");
  const current = await prisma.priceBookItem.findFirst({
    where: { id: itemId, priceBookId: book.id },
    select: {
      id: true,
      tier: true,
      label: true,
      description: true,
      inventoryItemId: true,
      unit: true,
      costPrice: true,
      salesPrice: true,
      quantity: true,
      included: true,
      sortOrder: true,
    },
  });
  if (!current) return fail("not_found");

  const pick = <T,>(value: T | undefined, fallback: T): T =>
    value === undefined ? fallback : value;

  const parsed = priceBookItemCreateSchema.safeParse({
    priceBookId: book.id,
    tier: pick(input.tier, current.tier),
    label: cleanText(pick(input.label, current.label), {
      maxLength: LIMITS.title,
    }),
    description: cleanText(pick(input.description, current.description ?? ""), {
      maxLength: LIMITS.text,
    }),
    inventoryItemId: cleanText(
      pick(input.inventoryItemId, current.inventoryItemId ?? ""),
      { maxLength: LIMITS.line },
    ),
    unit: cleanText(pick(input.unit, current.unit), {
      maxLength: LIMITS.short,
    }) || "stk",
    costPrice: pick(input.costPrice, current.costPrice.toString()),
    salesPrice: pick(input.salesPrice, current.salesPrice.toString()),
    quantity: pick(input.quantity, current.quantity.toString()),
    included: pick(input.included, current.included),
    sortOrder: pick(input.sortOrder, current.sortOrder),
  });
  if (!parsed.success) return fail("invalid");

  const inventory = await resolveInventoryItemId(parsed.data.inventoryItemId);
  if (!inventory.ok) return fail("invalid");

  const costPrice = dec(parsed.data.costPrice);
  const salesPrice = dec(parsed.data.salesPrice);
  const quantity = dec(parsed.data.quantity);
  const description = parsed.data.description || null;
  const label = parsed.data.label;

  await prisma.$transaction(async (tx) => {
    await tx.priceBookItem.update({
      where: { id: current.id },
      data: {
        tier: parsed.data.tier,
        label,
        description,
        inventoryItemId: inventory.id,
        unit: parsed.data.unit,
        costPrice,
        salesPrice,
        quantity,
        included: parsed.data.included,
        sortOrder: parsed.data.sortOrder ?? current.sortOrder,
      },
    });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: book.id,
      action: `Oppdaterte prisboklinje ${label} (${parsed.data.tier}) i ${book.name}`,
      actor: toAuditActor(actor),
      actionCode: "pricebook.item.updated",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        itemId: current.id,
        tier: parsed.data.tier,
        label,
        unit: parsed.data.unit,
        costPrice: money(costPrice),
        salesPrice: money(salesPrice),
        quantity: quantity.toString(),
      },
    });
  });

  return ok({ id: current.id });
}

export async function deletePriceBookItem(
  actor: ServiceActor,
  input: { id?: unknown; priceBookId?: unknown },
): Promise<ServiceResult<{ id: string }>> {
  if (!canManagePriceBooks(actor)) return fail("forbidden");
  const parsed = priceBookItemDeleteSchema.safeParse({
    id: cleanText(input.id, { maxLength: LIMITS.line }),
    priceBookId: cleanText(input.priceBookId, { maxLength: LIMITS.line }),
  });
  if (!parsed.success) return fail("invalid");

  const book = await priceBookAccess(actor, parsed.data.priceBookId);
  if (!book) return fail("not_found");
  const item = await prisma.priceBookItem.findFirst({
    where: { id: parsed.data.id, priceBookId: book.id },
    select: { id: true, label: true, tier: true },
  });
  if (!item) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.priceBookItem.delete({ where: { id: item.id } });
    await audit(tx, {
      entityType: "PriceBook",
      entityId: book.id,
      action: `Fjernet prisboklinje ${item.label} (${item.tier}) fra ${book.name}`,
      actor: toAuditActor(actor),
      actionCode: "pricebook.item.removed",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        itemId: item.id,
        removed: { label: item.label, tier: item.tier },
      },
    });
  });

  return ok({ id: item.id });
}

// ---------------------------------------------------------------------------
// Gjenbruk i tilbud
// ---------------------------------------------------------------------------

export type PriceBookQuoteItem = {
  id: string;
  tier: string;
  label: string;
  description: string | null;
  unit: string;
  salesPrice: string;
  quantity: string;
};

/**
 * Henter en publisert og gyldig prisbok for innsetting i et tilbud. Kostpris
 * tas aldri med videre til tilbudet; tilbudet bruker salgspris, mengde og
 * etikett/beskrivelse. Tjenesten tar bare med linjer som er markert inkludert
 * og har positiv mengde.
 */
export async function loadPriceBookForQuote(
  actor: ServiceActor,
  priceBookIdInput: unknown,
  tierInput?: unknown,
): Promise<
  ServiceResult<{
    book: { id: string; name: string; currency: string; tier: PriceBookTier | null };
    items: PriceBookQuoteItem[];
  }>
> {
  if (!canUsePriceBooksInQuotes(actor)) return fail("forbidden");

  const parsed = priceBookApplySchema.safeParse({
    priceBookId: cleanText(priceBookIdInput, { maxLength: LIMITS.line }),
    tier: tierInput,
  });
  if (!parsed.success) return fail("invalid");
  const tier = parsed.data.tier ?? null;

  const book = await prisma.priceBook.findFirst({
    where: { id: parsed.data.priceBookId },
    include: {
      items: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
    },
  });
  if (!book) return fail("not_found");

  if (!book.isActive) {
    return fail("conflict", { code: "pricebook.inactive" });
  }
  const today = toDateOnly(todayUtc());
  if (
    (book.validFrom && toDateOnly(book.validFrom) > today) ||
    (book.validTo && toDateOnly(book.validTo) < today)
  ) {
    return fail("conflict", { code: "pricebook.expired" });
  }

  const items = book.items
    .filter((item) => {
      if (tier && item.tier !== tier) return false;
      if (item.included === false) return false;
      if (!isPriceBookTier(item.tier)) return false;
      return dec(item.quantity).gt(0);
    })
    .sort((a, b) => {
      const rank = tierRank(a.tier) - tierRank(b.tier);
      if (rank !== 0) return rank;
      const order = a.sortOrder - b.sortOrder;
      if (order !== 0) return order;
      return a.label.localeCompare(b.label, "nb");
    });

  if (items.length === 0) {
    return fail("conflict", { code: "pricebook.empty" });
  }

  return ok({
    book: { id: book.id, name: book.name, currency: book.currency, tier },
    items: items.map((item) => ({
      id: item.id,
      tier: item.tier,
      label: item.label,
      description: item.description,
      unit: item.unit,
      salesPrice: money(dec(item.salesPrice)),
      quantity: dec(item.quantity).toString(),
    })),
  });
}
