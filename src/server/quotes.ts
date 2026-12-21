// i18n-ignore-file: revisjonshandlinger er lagrede driftsdata, ikke UI-tekst.
import { createHash, randomBytes } from "node:crypto";
import { Prisma, type QuoteStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { getDefaultDepartmentId } from "@/lib/departments";
import {
  addDaysUtc,
  parseDateOnly,
  todayUtc,
  toDateOnly,
} from "@/lib/dates";
import { LIMITS, cleanMarkdown, cleanText } from "@/lib/sanitize";
import { generateWorkOrderReference } from "@/lib/work-order-reference";
import {
  MAX_LINES,
  MAX_QUANTITY,
  MAX_UNIT_PRICE,
  calculateDocument,
  normalizeDiscountAmount,
  normalizeDiscountPercent,
  normalizeExchangeRate,
  normalizeVatRate,
  parseMoney,
  roundMoney,
  type RawLine,
  type VatBreakdownEntry,
} from "@/lib/billing";
import { assertModule } from "./modules";
import { enqueueQuoteSentEmail } from "./email-outbox";
import { ensureBillingDefaults } from "./billing-config";
import { vatBreakdownFromLines } from "@/lib/quote-utils";
import { loadPriceBookForQuote } from "./price-books";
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
import type { ErrorCode } from "@/lib/error-codes";

/**
 * Tilbudstjenesten.
 *
 * Et tilbud kan bare endres mens det er kladd. Når det sendes, fryses linjene i
 * en `QuoteVersion`, og kunden godkjenner via et kortlivet engangstoken. Alle
 * beløp regnes på nytt på serveren – klientens totaler brukes aldri.
 */

export const QUOTE_STATUSES = [
  "DRAFT",
  "SENT",
  "ACCEPTED",
  "REJECTED",
  "EXPIRED",
] as const;

export type QuoteStatusValue = (typeof QUOTE_STATUSES)[number];

export function isQuoteStatus(value: string): value is QuoteStatusValue {
  return (QUOTE_STATUSES as readonly string[]).includes(value);
}

export type QuoteLineInput = {
  description: unknown;
  quantity?: unknown;
  unit?: unknown;
  unitPrice?: unknown;
  vatRate?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  taxRateId?: unknown;
  priceBookItemId?: unknown;
};

export type QuoteInput = {
  title: unknown;
  customerId?: unknown;
  customerName?: unknown;
  contactId?: unknown;
  workOrderId?: unknown;
  contractId?: unknown;
  productId?: unknown;
  departmentId?: unknown;
  validUntil?: unknown;
  notes?: unknown;
  vatRate?: unknown;
  taxRateId?: unknown;
  currency?: unknown;
  exchangeRate?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  lines?: unknown;
};

export type QuoteSnapshotLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  vatRate: string;
  discountPercent: string;
  discountAmount: string;
  taxRateId: string | null;
  taxRateCode: string | null;
  taxRateName: string | null;
  vatCode: string | null;
  lineTotal: string;
  lineVat: string;
  priceBookItemId?: string | null;
};

export type QuoteSnapshot = {
  quoteId?: string;
  quoteNumber: string | null;
  title: string;
  status: QuoteStatus;
  version: number;
  seller: Record<string, unknown> | null;
  customer: Record<string, unknown> | null;
  customerName: string | null;
  contact: Record<string, unknown> | null;
  workOrder?: Record<string, unknown> | null;
  contract?: Record<string, unknown> | null;
  product?: Record<string, unknown> | null;
  department?: { id: string; name: string } | null;
  currency: string;
  exchangeRate: string;
  discountPercent: string;
  discountAmount: string;
  discountTotal: string;
  vatRate: string;
  subtotal: string;
  vatTotal: string;
  total: string;
  totalNok: string;
  vatBreakdown: VatBreakdownEntry[];
  validUntil: string | null;
  notes: string | null;
  terms: { validUntil: string | null; notes: string | null; invoiceFooter?: string | null };
  lines: QuoteSnapshotLine[];
  acceptedBy?: string | null;
  acceptedComment?: string | null;
  acceptedAt?: string | null;
  rejectedBy?: string | null;
  rejectedReason?: string | null;
  rejectedAt?: string | null;
};

export type QuoteVersionSummary = {
  id: string;
  version: number;
  status: QuoteStatus;
  title: string;
  subtotal: Prisma.Decimal;
  vatTotal: Prisma.Decimal;
  total: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  validUntil: Date | null;
  notes: string | null;
  createdById: string | null;
  createdByName: string | null;
  createdAt: Date;
  snapshotJson: string | null;
  snapshot: QuoteSnapshot | null;
};

export type QuoteListItem = {
  id: string;
  quoteNumber: string | null;
  title: string;
  status: QuoteStatus;
  version: number;
  currency: string;
  exchangeRate: Prisma.Decimal;
  subtotal: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  vatTotal: Prisma.Decimal;
  total: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  totalNok: string;
  validUntil: Date | null;
  updatedAt: Date;
  customer: { id: string; name: string } | null;
  versions: QuoteVersionSummary[];
};

export type QuoteDetail = NonNullable<Awaited<ReturnType<typeof getQuote>> extends ServiceResult<infer T> ? T : never>;

/**
 * Utløp er en avledet tilstand for sendte tilbud. Beregningen brukes både ved
 * lesing og før godkjenning/avvisning, slik at UI, API og portalen alltid er
 * enige om at et tilbud med passert gyldighet er `EXPIRED`.
 */
export function effectiveQuoteStatus(
  status: QuoteStatus,
  validUntil: Date | null,
  now = todayUtc(),
): QuoteStatus {
  if (status === "SENT" && validUntil && validUntil.getTime() < now.getTime()) {
    return "EXPIRED";
  }
  return status;
}

export { vatBreakdownFromLines } from "@/lib/quote-utils";

export function parseQuoteSnapshot(value: unknown): QuoteSnapshot | null {
  if (typeof value !== "string" || !value.trim()) {
    return typeof value === "object" && value !== null
      ? (value as QuoteSnapshot)
      : null;
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object"
      ? (parsed as QuoteSnapshot)
      : null;
  } catch {
    return null;
  }
}

function id(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

function optionalId(value: unknown): string | null {
  return id(value) || null;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function quoteScopeFor(actor: ServiceActor): Prisma.QuoteWhereInput {
  if (!actor.isActive) return { id: { in: [] } };
  if (actor.role === "ADMIN") return {};
  if (actor.role === "CUSTOMER") {
    return actor.customerId ? { customerId: actor.customerId } : { id: { in: [] } };
  }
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

function canManageQuotes(actor: ServiceActor): boolean {
  return actor.isActive && (isAdminActor(actor) || can(actor, "customers.manage"));
}

/** Alle endringer krever en aktiv konto med kundeadministrasjon. */
function requireManage(actor: ServiceActor): ServiceFailure | null {
  if (!canManageQuotes(actor)) return fail("forbidden");
  return null;
}

/**
 * Re-autentiserer aktøren mot databasen før konvertering. En gammel økt med
 * rettigheter som er endret siden innlogging skal ikke kunne lage oppdrag.
 */
async function freshActor(actor: ServiceActor): Promise<ServiceActor | null> {
  if (!actor.isActive) return null;
  const row = await prisma.user.findUnique({
    where: { id: actor.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      departmentId: true,
      customerId: true,
      contactId: true,
      permissions: true,
      permissionsCustomized: true,
      roleDefinition: { select: { permissions: true } },
    },
  });
  if (!row?.isActive) return null;
  return {
    ...actor,
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    isActive: row.isActive,
    departmentId: row.departmentId,
    customerId: row.customerId,
    contactId: row.contactId,
    permissions: row.permissions,
    permissionsCustomized: row.permissionsCustomized,
    roleDefinition: row.roleDefinition,
  };
}

async function getSettings() {
  const existing = await prisma.billingSettings.findUnique({
    where: { id: "default" },
  });
  if (existing) return existing;
  return prisma.billingSettings.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default" },
  });
}

type LoadedTaxRate = {
  id: string;
  code: string;
  name: string;
  rate: Prisma.Decimal;
  vatCode: string;
};

type LoadedCurrency = {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  exchangeRateToNok: Prisma.Decimal;
};

/**
 * Henter aktive MVA-satser fra `TaxRate`. Standardradene opprettes idempotent
 * dersom tabellen er tom, slik at nye installasjoner får de norske satsene.
 * Feiler oppslaget (f.eks. i enhetstester uten full Prisma-mock) faller vi
 * tilbake til tom liste og lar dokumentets `vatRate` gjelde.
 */
async function loadActiveTaxRates(): Promise<LoadedTaxRate[]> {
  try {
    if (!prisma.taxRate || typeof prisma.taxRate.findMany !== "function") {
      return [];
    }
    let rows = await prisma.taxRate.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    if (rows.length === 0) {
      try {
        await ensureBillingDefaults();
        rows = await prisma.taxRate.findMany({
          where: { active: true },
          orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
        });
      } catch {
        return [];
      }
    }
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      rate: new Prisma.Decimal(row.rate),
      vatCode: row.vatCode,
    }));
  } catch {
    return [];
  }
}

async function loadActiveCurrencies(): Promise<LoadedCurrency[]> {
  try {
    if (!prisma.currency || typeof prisma.currency.findMany !== "function") {
      return [];
    }
    let rows = await prisma.currency.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    if (rows.length === 0) {
      try {
        await ensureBillingDefaults();
        rows = await prisma.currency.findMany({
          where: { active: true },
          orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
        });
      } catch {
        return [];
      }
    }
    return rows.map((row) => ({
      code: row.code,
      name: row.name,
      symbol: row.symbol,
      decimals: row.decimals,
      exchangeRateToNok: new Prisma.Decimal(row.exchangeRateToNok),
    }));
  } catch {
    return [];
  }
}

/** Valg til skjemaene for nytt/rediger-tilbud. */
export async function getQuoteBillingOptions(): Promise<{
  taxRates: Array<{ id: string; code: string; name: string; rate: string; vatCode: string }>;
  currencies: Array<{
    code: string;
    name: string;
    symbol: string;
    decimals: number;
    exchangeRateToNok: string;
  }>;
}> {
  const [taxRates, currencies] = await Promise.all([
    loadActiveTaxRates(),
    loadActiveCurrencies(),
  ]);
  return {
    taxRates: taxRates.map((rate) => ({
      id: rate.id,
      code: rate.code,
      name: rate.name,
      rate: rate.rate.toFixed(2),
      vatCode: rate.vatCode,
    })),
    currencies: currencies.map((currency) => ({
      code: currency.code,
      name: currency.name,
      symbol: currency.symbol,
      decimals: currency.decimals,
      exchangeRateToNok: currency.exchangeRateToNok.toFixed(8),
    })),
  };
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
  vatCode: string | null;
};

function resolveFallbackVatRate(
  input: QuoteInput,
  settingsVatRate: unknown,
  taxRates: LoadedTaxRate[],
): Prisma.Decimal | null {
  const requestedTaxRateId = optionalId(input.taxRateId);
  if (requestedTaxRateId) {
    const match = taxRates.find((rate) => rate.id === requestedTaxRateId);
    if (!match && taxRates.length > 0) return null;
    if (match) return new Prisma.Decimal(normalizeVatRate(match.rate, Number(normalizeVatRate(settingsVatRate))));
  }
  return new Prisma.Decimal(
    normalizeVatRate(input.vatRate, Number(normalizeVatRate(settingsVatRate))),
  );
}

async function resolveDocumentCurrency(
  input: QuoteInput,
  fallback?: { currency: string; exchangeRate: Prisma.Decimal },
): Promise<{ currency: string; exchangeRate: Prisma.Decimal } | { error: "invalid" }> {
  const currencies = await loadActiveCurrencies();
  const raw =
    input.currency === undefined || input.currency === null || String(input.currency).trim() === ""
      ? (fallback?.currency ?? "NOK")
      : String(input.currency).trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(raw)) return { error: "invalid" };
  const config = currencies.find((currency) => currency.code === raw);
  if (raw !== "NOK" && currencies.length > 0 && !config) {
    return { error: "invalid" };
  }

  if (raw === "NOK") {
    return { currency: raw, exchangeRate: new Prisma.Decimal(1) };
  }

  const hasExplicitRate =
    input.exchangeRate !== undefined &&
    input.exchangeRate !== null &&
    String(input.exchangeRate).trim() !== "";
  if (hasExplicitRate) {
    return {
      currency: raw,
      exchangeRate: normalizeExchangeRate(input.exchangeRate),
    };
  }
  if (fallback && fallback.currency === raw) {
    return { currency: raw, exchangeRate: normalizeExchangeRate(fallback.exchangeRate) };
  }
  if (config) {
    return { currency: raw, exchangeRate: normalizeExchangeRate(config.exchangeRateToNok) };
  }
  return { currency: raw, exchangeRate: new Prisma.Decimal(1) };
}

function normalizeLines(
  raw: unknown,
  fallbackVatRate: unknown,
  taxRates: LoadedTaxRate[],
): NormalizedLine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_LINES) return null;
  const result: NormalizedLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") return null;
    const line = entry as Record<string, unknown>;
    const description = cleanText(line.description, { maxLength: LIMITS.title });
    const quantity = parseMoney(line.quantity);
    const unitPrice = parseMoney(line.unitPrice);
    if (!description || !quantity || !unitPrice) return null;
    if (quantity.lte(0) || quantity.gt(MAX_QUANTITY)) return null;
    if (unitPrice.lt(0) || unitPrice.gt(MAX_UNIT_PRICE)) return null;

    const requestedTaxRateId = optionalId(line.taxRateId);
    const matchedTaxRate = requestedTaxRateId
      ? taxRates.find((rate) => rate.id === requestedTaxRateId) ?? null
      : null;
    if (requestedTaxRateId && !matchedTaxRate && taxRates.length > 0) return null;

    const fallback = new Prisma.Decimal(
      normalizeVatRate(fallbackVatRate, Number(normalizeVatRate(fallbackVatRate))),
    );
    let vatRate: Prisma.Decimal;
    let taxRateId: string | null = matchedTaxRate?.id ?? null;
    let vatCode: string | null = matchedTaxRate?.vatCode ?? null;
    if (matchedTaxRate) {
      vatRate = new Prisma.Decimal(
        normalizeVatRate(matchedTaxRate.rate, Number(fallback)),
      );
    } else if (requestedTaxRateId) {
      vatRate = new Prisma.Decimal(normalizeVatRate(line.vatRate, Number(fallback)));
      taxRateId = requestedTaxRateId;
    } else {
      vatRate = new Prisma.Decimal(normalizeVatRate(line.vatRate, Number(fallback)));
      // Knytt linjen til en aktiv sats med samme prosent når den finnes.
      const byRate = taxRates.find((rate) => rate.rate.eq(vatRate));
      if (byRate) {
        taxRateId = byRate.id;
        vatCode = byRate.vatCode;
      }
    }

    result.push({
      description,
      quantity,
      unit: cleanText(line.unit, { maxLength: LIMITS.short }) || "stk",
      unitPrice,
      vatRate,
      discountPercent: normalizeDiscountPercent(line.discountPercent),
      discountAmount: normalizeDiscountAmount(line.discountAmount),
      taxRateId,
      priceBookItemId: optionalId(line.priceBookItemId),
      vatCode,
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
    taxRateId: line.taxRateId,
    vatCode: line.vatCode,
  }));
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
  const requestedId = optionalId(requested);
  if (requestedId) {
    const department = await prisma.department.findFirst({
      where: { id: requestedId, isActive: true },
      select: { id: true },
    });
    if (department) return department.id;
  }
  if (customerDepartmentId) {
    const department = await prisma.department.findFirst({
      where: { id: customerDepartmentId, isActive: true },
      select: { id: true },
    });
    if (department) return department.id;
  }
  return getDefaultDepartmentId();
}

async function resolveLinks(
  actor: ServiceActor,
  input: QuoteInput,
): Promise<
  | {
      departmentId: string;
      customerId: string | null;
      customerName: string | null;
      contactId: string | null;
      workOrderId: string | null;
      contractId: string | null;
      productId: string | null;
    }
  | { error: "invalid" | "not_found" }
> {
  const admin = isAdminActor(actor);
  const actorDepartmentId = actor.departmentId;
  if (!admin && !actorDepartmentId) return { error: "invalid" };
  const customerId = optionalId(input.customerId);
  let customerName = cleanText(input.customerName, { maxLength: LIMITS.title }) || null;
  let customerDepartmentId: string | null = null;

  if (customerId) {
    const customer = await prisma.customer.findFirst({
      where: {
        id: customerId,
        deletedAt: null,
        ...(admin ? {} : { departmentId: actorDepartmentId }),
      },
      select: { id: true, name: true, departmentId: true },
    });
    if (!customer) return { error: "not_found" };
    customerName = customer.name;
    customerDepartmentId = customer.departmentId;
  }

  const workOrderId = optionalId(input.workOrderId);
  let workOrderCustomerId: string | null = null;
  let workOrderContactId: string | null = null;
  if (workOrderId) {
    const workOrder = await prisma.workOrder.findFirst({
      where: {
        id: workOrderId,
        deletedAt: null,
        ...(admin ? {} : { departmentId: actorDepartmentId ?? "__none__" }),
      },
      select: { id: true, customerId: true, contactId: true },
    });
    if (!workOrder) return { error: "not_found" };
    workOrderCustomerId = workOrder.customerId;
    workOrderContactId = workOrder.contactId;
  }

  // Oppdraget er en kilde til kunde/kontakt når tilbudet ikke oppgir det selv.
  const resolvedCustomerId = customerId ?? workOrderCustomerId;
  if (resolvedCustomerId && customerId && workOrderCustomerId && resolvedCustomerId !== workOrderCustomerId) {
    return { error: "invalid" };
  }
  if (!customerName && resolvedCustomerId) {
    const customer = await prisma.customer.findFirst({
      where: {
        id: resolvedCustomerId,
        deletedAt: null,
        ...(admin ? {} : { departmentId: actorDepartmentId }),
      },
      select: { name: true, departmentId: true },
    });
    if (!customer) return { error: "not_found" };
    customerName = customer.name;
    customerDepartmentId = customer.departmentId;
  }
  if (!resolvedCustomerId && !customerName) return { error: "invalid" };

  const contactId = optionalId(input.contactId) ?? workOrderContactId;
  if (contactId) {
    if (!resolvedCustomerId) return { error: "invalid" };
    const contact = await prisma.contact.findFirst({
      where: {
        id: contactId,
        customerId: resolvedCustomerId,
        ...(admin ? {} : { customer: { departmentId: actorDepartmentId, deletedAt: null } }),
      },
      select: { id: true },
    });
    if (!contact) return { error: "invalid" };
  }

  const contractId = optionalId(input.contractId);
  if (contractId) {
    if (!resolvedCustomerId) return { error: "invalid" };
    const contract = await prisma.contract.findFirst({
      where: {
        id: contractId,
        customerId: resolvedCustomerId,
        ...(admin ? {} : { departmentId: actorDepartmentId ?? "__none__" }),
      },
      select: { id: true },
    });
    if (!contract) return { error: "invalid" };
  }

  const productId = optionalId(input.productId);
  if (productId) {
    if (!resolvedCustomerId) return { error: "invalid" };
    const product = await prisma.product.findFirst({
      where: {
        id: productId,
        customerId: resolvedCustomerId,
        ...(admin
          ? {}
          : { customer: { departmentId: actorDepartmentId, deletedAt: null } }),
      },
      select: { id: true },
    });
    if (!product) return { error: "invalid" };
  }

  const departmentId = await resolveDepartment(actor, input.departmentId, customerDepartmentId);
  if (!departmentId) return { error: "invalid" };

  return {
    departmentId,
    customerId: resolvedCustomerId,
    customerName,
    contactId: contactId ?? null,
    workOrderId,
    contractId,
    productId,
  };
}

function generateQuoteNumber(): string {
  const date = toDateOnly(todayUtc()).slice(2).replace(/-/g, "");
  return `T-${date}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

async function writeLines(
  tx: Prisma.TransactionClient,
  quoteId: string,
  calculated: ReturnType<typeof calculateDocument>,
  sources: NormalizedLine[] = [],
): Promise<void> {
  await tx.quoteLine.deleteMany({ where: { quoteId } });
  if (calculated.lines.length === 0) return;
  const supportsPriceBookItem =
    "priceBookItemId" in (Prisma.QuoteLineScalarFieldEnum as Record<string, string>);
  const data = calculated.lines.map((line, index) => {
    const source = sources[index];
    const row: Record<string, unknown> = {
      quoteId,
      sortOrder: line.sortOrder,
      description: line.description,
      quantity: new Prisma.Decimal(line.quantity),
      unit: line.unit,
      unitPrice: new Prisma.Decimal(line.unitPrice),
      discountPercent: new Prisma.Decimal(line.discountPercent),
      discountAmount: new Prisma.Decimal(line.discountAmount),
      vatRate: new Prisma.Decimal(line.vatRate),
      taxRateId: line.taxRateId,
      lineTotal: new Prisma.Decimal(line.lineTotal),
      lineVat: new Prisma.Decimal(line.lineVat),
    };
    if (supportsPriceBookItem && source?.priceBookItemId) {
      row.priceBookItemId = source.priceBookItemId;
    }
    return row;
  });
  await tx.quoteLine.createMany({
    data: data as Prisma.QuoteLineCreateManyInput[],
  });
}

export async function createQuote(
  actor: ServiceActor,
  input: QuoteInput,
): Promise<ServiceResult<{ id: string }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;

  const title = cleanText(input.title, { maxLength: LIMITS.title });
  if (!title) return fail("invalid");
  const settings = await getSettings();
  const taxRates = await loadActiveTaxRates();
  const vatRate = resolveFallbackVatRate(input, settings.vatRate, taxRates);
  if (!vatRate) return fail("invalid");
  const lines = normalizeLines(input.lines, vatRate, taxRates);
  if (!lines) return fail("invalid");
  const currencyResult = await resolveDocumentCurrency(input);
  if ("error" in currencyResult) return fail("invalid");
  const links = await resolveLinks(actor, input);
  if ("error" in links) return fail(links.error);

  const validityDays = Math.max(1, Math.min(3650, settings.quoteValidityDays));
  const requestedValidUntil = id(input.validUntil);
  const validUntil = requestedValidUntil
    ? parseDateOnly(requestedValidUntil)
    : addDaysUtc(todayUtc(), validityDays);
  if (!validUntil) return fail("invalid");

  const discountPercent = normalizeDiscountPercent(input.discountPercent);
  const discountAmount = normalizeDiscountAmount(input.discountAmount);
  const calculated = calculateDocument(toRawLines(lines), vatRate, {
    discountPercent,
    discountAmount,
    currency: currencyResult.currency,
    exchangeRate: currencyResult.exchangeRate,
  });
  try {
    const created = await prisma.$transaction(async (tx) => {
      const quote = await tx.quote.create({
        data: {
          quoteNumber: generateQuoteNumber(),
          title,
          ...links,
          currency: currencyResult.currency,
          exchangeRate: currencyResult.exchangeRate,
          subtotal: new Prisma.Decimal(calculated.subtotal),
          discountPercent,
          discountAmount: discountAmount,
          discountTotal: new Prisma.Decimal(calculated.discountTotal),
          vatTotal: new Prisma.Decimal(calculated.vatTotal),
          total: new Prisma.Decimal(calculated.total),
          vatRate: new Prisma.Decimal(vatRate),
          validUntil,
          notes: cleanMarkdown(input.notes) || null,
          createdById: actor.id,
          createdByName: actor.name || actor.email || null,
        },
        select: { id: true, quoteNumber: true },
      });
      await writeLines(tx, quote.id, calculated, lines);
      await audit(tx, {
        entityType: "Quote",
        entityId: quote.id,
        action: `Opprettet tilbud ${quote.quoteNumber ?? title}`,
        actor: toAuditActor(actor),
        metadata: {
          customerId: links.customerId,
          departmentId: links.departmentId,
          total: calculated.total,
          currency: calculated.currency,
          exchangeRate: calculated.exchangeRate,
          discountTotal: calculated.discountTotal,
        },
      });
      return quote;
    });
    return ok({ id: created.id });
  } catch (error) {
    if (isUniqueViolation(error)) return fail("conflict", { code: "quote.duplicate" satisfies ErrorCode });
    throw error;
  }
}

export async function updateQuote(
  actor: ServiceActor,
  quoteId: string,
  input: QuoteInput,
): Promise<ServiceResult<{ id: string }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");

  const existing = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    select: {
      id: true,
      status: true,
      customerId: true,
      currency: true,
      exchangeRate: true,
      discountPercent: true,
      discountAmount: true,
    },
  });
  if (!existing) return fail("not_found");
  if (existing.status !== "DRAFT") return fail("conflict", { code: "quote.locked" satisfies ErrorCode });

  const title = cleanText(input.title, { maxLength: LIMITS.title });
  if (!title) return fail("invalid");
  const settings = await getSettings();
  const taxRates = await loadActiveTaxRates();
  const vatRate = resolveFallbackVatRate(input, settings.vatRate, taxRates);
  if (!vatRate) return fail("invalid");
  const lines = normalizeLines(input.lines, vatRate, taxRates);
  if (!lines) return fail("invalid");
  const currencyResult = await resolveDocumentCurrency(
    {
      ...input,
      currency: input.currency ?? existing.currency,
    },
    {
      currency: existing.currency,
      exchangeRate: new Prisma.Decimal(existing.exchangeRate),
    },
  );
  if ("error" in currencyResult) return fail("invalid");
  const links = await resolveLinks(actor, {
    ...input,
    // Bevar kunden dersom skjemaet ikke sender den med.
    customerId: input.customerId ?? existing.customerId,
  });
  if ("error" in links) return fail(links.error);

  const validityDays = Math.max(1, Math.min(3650, settings.quoteValidityDays));
  const requestedValidUntil = id(input.validUntil);
  const validUntil = requestedValidUntil
    ? parseDateOnly(requestedValidUntil)
    : addDaysUtc(todayUtc(), validityDays);
  if (!validUntil) return fail("invalid");

  const discountPercentInput =
    input.discountPercent === undefined
      ? existing.discountPercent
      : input.discountPercent;
  const discountAmountInput =
    input.discountAmount === undefined
      ? existing.discountAmount
      : input.discountAmount;
  const discountPercent = normalizeDiscountPercent(discountPercentInput);
  const discountAmount = normalizeDiscountAmount(discountAmountInput);
  const calculated = calculateDocument(toRawLines(lines), vatRate, {
    discountPercent,
    discountAmount,
    currency: currencyResult.currency,
    exchangeRate: currencyResult.exchangeRate,
  });
  await prisma.$transaction(async (tx) => {
    const updated = await tx.quote.updateMany({
      where: { id: cleanId, status: "DRAFT" },
      data: {
        title,
        ...links,
        currency: currencyResult.currency,
        exchangeRate: currencyResult.exchangeRate,
        subtotal: new Prisma.Decimal(calculated.subtotal),
        discountPercent,
        discountAmount,
        discountTotal: new Prisma.Decimal(calculated.discountTotal),
        vatTotal: new Prisma.Decimal(calculated.vatTotal),
        total: new Prisma.Decimal(calculated.total),
        vatRate: new Prisma.Decimal(vatRate),
        validUntil,
        notes: cleanMarkdown(input.notes) || null,
      },
    });
    if (updated.count === 0) return;
    await writeLines(tx, cleanId, calculated, lines);
    await audit(tx, {
      entityType: "Quote",
      entityId: cleanId,
      action: `Oppdaterte tilbudet ${title}`,
      actor: toAuditActor(actor),
      metadata: {
        total: calculated.total,
        vatRate,
        currency: calculated.currency,
        exchangeRate: calculated.exchangeRate,
        discountTotal: calculated.discountTotal,
      },
    });
  });
  return ok({ id: cleanId });
}

export type ApplyPriceBookInput = {
  priceBookId?: unknown;
  tier?: unknown;
  /**
   * Hva som skjer når en prisboklinje har samme beskrivelse som en eksisterende
   * linje. `skip` (standard) bevarer manuelle linjer, `overwrite` oppdaterer
   * dem eksplisitt, og `append` legger inn en ny linje ved siden av.
   */
  mode?: unknown;
};

/**
 * Legger inn én tier (GOOD/BETTER/BEST) eller hele prisboken i en tilbudskladd.
 *
 * Eksisterende linjer beholdes og regnes om med samme MVA-logikk som
 * `updateQuote`/`createQuote` via `calculateDocument` og `writeLines`. En linje
 * med samme beskrivelse overskrives ikke stille: standard er å hoppe over den
 * og rapportere `skippedLines`, mens `mode: "overwrite"` må velges eksplisitt.
 * Valget dokumenteres i revisjonsloggen. Tilbudets avdelingssperre og lås
 * (bare DRAFT) gjelder som for andre tilbudsendringer.
 */
export async function applyPriceBookToQuote(
  actor: ServiceActor,
  quoteId: string,
  input: ApplyPriceBookInput,
): Promise<
  ServiceResult<{
    quoteId: string;
    addedLines: number;
    updatedLines: number;
    skippedLines: number;
    totalLines: number;
    total: string;
  }>
> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;

  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");

  const modeRaw = cleanText(input.mode, { maxLength: LIMITS.short }).toLowerCase() || "skip";
  if (!["skip", "overwrite", "append"].includes(modeRaw)) {
    return fail("invalid");
  }
  const mode = modeRaw as "skip" | "overwrite" | "append";

  const existing = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    select: {
      id: true,
      status: true,
      title: true,
      currency: true,
      exchangeRate: true,
      vatRate: true,
      discountPercent: true,
      discountAmount: true,
      lines: { orderBy: { sortOrder: "asc" } },
    },
  });
  if (!existing) return fail("not_found");
  if (existing.status !== "DRAFT") {
    return fail("conflict", { code: "quote.locked" satisfies ErrorCode });
  }

  const bookResult = await loadPriceBookForQuote(
    actor,
    input.priceBookId,
    input.tier,
  );
  if (!bookResult.ok) return bookResult;
  const { book, items } = bookResult.data;

  if (book.currency !== existing.currency) {
    return fail("conflict", { code: "pricebook.currency" satisfies ErrorCode });
  }

  const taxRates = await loadActiveTaxRates();
  const fallbackVatRate = new Prisma.Decimal(
    normalizeVatRate(existing.vatRate),
  );
  const fallbackTaxRate =
    taxRates.find((rate) => rate.rate.eq(fallbackVatRate)) ?? null;
  const lines: NormalizedLine[] = existing.lines.map((line) => ({
    description: line.description,
    quantity: new Prisma.Decimal(line.quantity),
    unit: line.unit,
    unitPrice: new Prisma.Decimal(line.unitPrice),
    vatRate: new Prisma.Decimal(line.vatRate),
    discountPercent: normalizeDiscountPercent(
      (line as { discountPercent?: unknown }).discountPercent,
    ),
    discountAmount: normalizeDiscountAmount(
      (line as { discountAmount?: unknown }).discountAmount,
    ),
    taxRateId: (line as { taxRateId?: string | null }).taxRateId ?? null,
    priceBookItemId:
      (line as { priceBookItemId?: string | null }).priceBookItemId ?? null,
    vatCode: null,
  }));

  let addedLines = 0;
  let updatedLines = 0;
  let skippedLines = 0;
  const skippedDescriptions: string[] = [];
  for (const item of items) {
    const label = cleanText(item.label, { maxLength: LIMITS.title });
    if (!label) continue;
    const itemDescription = cleanText(item.description, {
      maxLength: LIMITS.text,
    });
    // QuoteLine har bare ett beskrivelsesfelt. Etiketten og beskrivelsen fra
    // prisboken flettes derfor sammen her, og samme streng brukes som nøkkel
    // når linjen sammenlignes med eksisterende linjer.
    const description = (itemDescription
      ? `${label} – ${itemDescription}`
      : label
    ).slice(0, LIMITS.title);
    const quantity = parseMoney(item.quantity);
    const unitPrice = parseMoney(item.salesPrice);
    if (!quantity || quantity.lte(0) || quantity.gt(MAX_QUANTITY)) {
      return fail("invalid");
    }
    if (!unitPrice || unitPrice.lt(0) || unitPrice.gt(MAX_UNIT_PRICE)) {
      return fail("invalid");
    }
    const unit = cleanText(item.unit, { maxLength: LIMITS.short }) || "stk";
    const existingIndex = lines.findIndex(
      (line) => line.description === description,
    );
    if (existingIndex >= 0) {
      if (mode === "overwrite") {
        lines[existingIndex] = {
          ...lines[existingIndex],
          unit,
          quantity,
          unitPrice,
          priceBookItemId: item.id,
        };
        updatedLines += 1;
      } else if (mode === "append") {
        lines.push({
          description,
          quantity,
          unit,
          unitPrice,
          vatRate: fallbackVatRate,
          discountPercent: new Prisma.Decimal(0),
          discountAmount: new Prisma.Decimal(0),
          taxRateId: fallbackTaxRate?.id ?? null,
          priceBookItemId: item.id,
          vatCode: fallbackTaxRate?.vatCode ?? null,
        });
        addedLines += 1;
      } else {
        skippedLines += 1;
        skippedDescriptions.push(description);
      }
    } else {
      lines.push({
        description,
        quantity,
        unit,
        unitPrice,
        vatRate: fallbackVatRate,
        discountPercent: new Prisma.Decimal(0),
        discountAmount: new Prisma.Decimal(0),
        taxRateId: fallbackTaxRate?.id ?? null,
        priceBookItemId: item.id,
        vatCode: fallbackTaxRate?.vatCode ?? null,
      });
      addedLines += 1;
    }
  }

  if (lines.length === 0 || lines.length > MAX_LINES) return fail("invalid");
  const calculated = calculateDocument(toRawLines(lines), existing.vatRate, {
    discountPercent: existing.discountPercent,
    discountAmount: existing.discountAmount,
    currency: existing.currency,
    exchangeRate: existing.exchangeRate,
  });

  const committed = await prisma.$transaction(async (tx) => {
    const updated = await tx.quote.updateMany({
      where: { id: cleanId, status: "DRAFT" },
      data: {
        subtotal: new Prisma.Decimal(calculated.subtotal),
        discountTotal: new Prisma.Decimal(calculated.discountTotal),
        vatTotal: new Prisma.Decimal(calculated.vatTotal),
        total: new Prisma.Decimal(calculated.total),
      },
    });
    if (updated.count === 0) return false;
    await writeLines(tx, cleanId, calculated, lines);
    await audit(tx, {
      entityType: "Quote",
      entityId: cleanId,
      action: `La til prisbok ${book.name}${book.tier ? ` (${book.tier})` : ""} i tilbudet ${existing.title}`.slice(
        0,
        200,
      ),
      actor: toAuditActor(actor),
      actionCode: "quote.pricebook.applied",
      metadata: {
        priceBookId: book.id,
        tier: book.tier ?? "ALL",
        mode,
        addedLines,
        updatedLines,
        skippedLines,
        skippedDescriptions,
        priceBookItemIds: items.map((item) => item.id),
        total: calculated.total,
      },
    });
    return true;
  });
  if (!committed) {
    return fail("conflict", { code: "quote.locked" satisfies ErrorCode });
  }

  return ok({
    quoteId: cleanId,
    addedLines,
    updatedLines,
    skippedLines,
    totalLines: calculated.lines.length,
    total: calculated.total,
  });
}

async function snapshotQuote(
  tx: Prisma.TransactionClient,
  quoteId: string,
  actor: ServiceActor,
  options: { status?: QuoteStatus; updateExisting?: boolean } = {},
): Promise<void> {
  const quote = await tx.quote.findUnique({
    where: { id: quoteId },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: {
          taxRate: { select: { code: true, name: true, vatCode: true } },
        },
      },
      customer: {
        select: {
          id: true,
          name: true,
          customerNumber: true,
          orgNumber: true,
          address: true,
          postalCode: true,
          city: true,
          email: true,
          phone: true,
        },
      },
      contact: { select: { id: true, name: true, email: true, phone: true } },
      workOrder: { select: { id: true, title: true, reference: true } },
      contract: { select: { id: true, title: true } },
      product: { select: { id: true, model: true, serialNumber: true } },
      department: { select: { id: true, name: true } },
    },
  });
  if (!quote) return;

  let seller: Record<string, unknown> | null = null;
  try {
    const brandingClient = tx.branding as
      | { findFirst?: (args: unknown) => Promise<Record<string, unknown> | null> }
      | undefined;
    if (brandingClient && typeof brandingClient.findFirst === "function") {
      seller = await brandingClient.findFirst({
        select: {
          companyName: true,
          logoUrl: true,
          orgNumber: true,
          address: true,
          postalCode: true,
          city: true,
          country: true,
          email: true,
          phone: true,
          website: true,
          bankAccount: true,
          iban: true,
          bic: true,
          invoiceFooter: true,
          vatRegistered: true,
        },
      });
    }
  } catch {
    seller = null;
  }

  const status = options.status ?? quote.status;
  const decimalOf = (value: unknown): Prisma.Decimal => {
    if (value === null || value === undefined) return new Prisma.Decimal(0);
    return new Prisma.Decimal((value as { toString(): string }).toString());
  };
  const validUntil = quote.validUntil ? toDateOnly(quote.validUntil) : null;
  const exchangeRate = decimalOf(quote.exchangeRate ?? 1);
  const totalNok = roundMoney(decimalOf(quote.total).mul(exchangeRate)).toFixed(2);
  const vatBreakdown = vatBreakdownFromLines(quote.lines ?? []);
  const invoiceFooter =
    typeof seller?.invoiceFooter === "string" ? seller.invoiceFooter : null;

  const snapshot: QuoteSnapshot = {
    quoteId: quote.id,
    quoteNumber: quote.quoteNumber,
    title: quote.title,
    status,
    version: quote.version,
    seller,
    customer: quote.customer,
    customerName: quote.customerName ?? quote.customer?.name ?? null,
    contact: quote.contact,
    workOrder: quote.workOrder,
    contract: quote.contract,
    product: quote.product,
    department: quote.department,
    currency: quote.currency ?? "NOK",
    exchangeRate: exchangeRate.toFixed(8),
    discountPercent: decimalOf(quote.discountPercent).toFixed(2),
    discountAmount: decimalOf(quote.discountAmount).toFixed(2),
    discountTotal: decimalOf(quote.discountTotal).toFixed(2),
    vatRate: decimalOf(quote.vatRate).toFixed(2),
    subtotal: decimalOf(quote.subtotal).toFixed(2),
    vatTotal: decimalOf(quote.vatTotal).toFixed(2),
    total: decimalOf(quote.total).toFixed(2),
    totalNok,
    vatBreakdown,
    validUntil,
    notes: quote.notes,
    terms: { validUntil, notes: quote.notes, invoiceFooter },
    lines: (quote.lines ?? []).map((line) => ({
      description: line.description,
      quantity: decimalOf(line.quantity).toFixed(2),
      unit: line.unit,
      unitPrice: decimalOf(line.unitPrice).toFixed(2),
      vatRate: decimalOf(line.vatRate).toFixed(2),
      discountPercent: decimalOf(line.discountPercent).toFixed(2),
      discountAmount: decimalOf(line.discountAmount).toFixed(2),
      taxRateId: line.taxRateId ?? null,
      taxRateCode: line.taxRate?.code ?? null,
      taxRateName: line.taxRate?.name ?? null,
      vatCode: line.taxRate?.vatCode ?? null,
      lineTotal: decimalOf(line.lineTotal).toFixed(2),
      lineVat: decimalOf(line.lineVat).toFixed(2),
      priceBookItemId:
        (line as { priceBookItemId?: string | null }).priceBookItemId ?? null,
    })),
    acceptedBy: quote.acceptedBy,
    acceptedComment: quote.acceptedComment,
    acceptedAt: quote.acceptedAt ? quote.acceptedAt.toISOString() : null,
    rejectedBy: quote.rejectedBy,
    rejectedReason: quote.rejectedReason,
    rejectedAt: quote.rejectedAt ? quote.rejectedAt.toISOString() : null,
  };

  const snapshotJson = JSON.stringify(snapshot);
  const exists = await tx.quoteVersion.findUnique({
    where: { quoteId_version: { quoteId, version: quote.version } },
    select: { id: true },
  });
  const versionData = {
    status,
    title: quote.title,
    snapshotJson,
    subtotal: decimalOf(quote.subtotal),
    vatTotal: decimalOf(quote.vatTotal),
    total: decimalOf(quote.total),
    vatRate: decimalOf(quote.vatRate),
    validUntil: quote.validUntil,
    notes: quote.notes,
  };
  if (exists) {
    if (!options.updateExisting) return;
    await tx.quoteVersion.update({
      where: { id: exists.id },
      data: versionData,
    });
    return;
  }
  await tx.quoteVersion.create({
    data: {
      quoteId,
      version: quote.version,
      ...versionData,
      createdById: actor.id,
      createdByName: actor.name || actor.email || null,
    },
  });
}

async function issueToken(
  tx: Prisma.TransactionClient,
  quoteId: string,
  ttlHours: number,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx.quote.update({
    where: { id: quoteId },
    data: {
      tokenHash: sha256(token),
      tokenExpiresAt: new Date(Date.now() + Math.max(1, Math.min(720, ttlHours)) * 3_600_000),
      tokenUsedAt: null,
    },
  });
  return token;
}

/** Sender kladden. Returnerer engangslenken som kan deles med kunden. */
export async function sendQuote(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<{ token: string; version: number }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    select: {
      id: true,
      status: true,
      version: true,
      validUntil: true,
      title: true,
      quoteNumber: true,
      total: true,
      currency: true,
      customerId: true,
      contactId: true,
      customerName: true,
      customer: { select: { name: true } },
    },
  });
  if (!quote) return fail("not_found");
  if (quote.status !== "DRAFT") return fail("conflict", { code: "quote.notDraft" satisfies ErrorCode });
  if (quote.validUntil && quote.validUntil.getTime() < todayUtc().getTime()) {
    return fail("conflict", { code: "quote.expired" satisfies ErrorCode });
  }
  const settings = await getSettings();

  try {
    const nextVersion = quote.version + 1;
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.quote.updateMany({
        where: { id: cleanId, status: "DRAFT" },
        data: { status: "SENT", sentAt: new Date(), version: { increment: 1 } },
      });
      if (updated.count === 0) return null;
      await snapshotQuote(tx, cleanId, actor, { status: "SENT", updateExisting: true });
      const token = await issueToken(tx, cleanId, settings.approvalTokenTtlHours);
      await audit(tx, {
        entityType: "Quote",
        entityId: cleanId,
        action: `Sendte tilbudet ${quote.title}`,
        actor: toAuditActor(actor),
        metadata: { version: nextVersion, previousVersion: quote.version },
      });
      return { token, version: nextVersion };
    });
    if (!result) return fail("conflict", { code: "quote.notDraft" satisfies ErrorCode });

    // E-posten legges i den vedvarende utboksen etter at statusen er committet.
    // En SMTP-feil kan derfor aldri rulle tilbake «sendt»-statusen.
    await enqueueQuoteSentEmail({
      quoteId: cleanId,
      token: result.token,
      version: result.version,
      title: quote.title,
      customerName: quote.customer?.name ?? quote.customerName,
      reference: quote.quoteNumber,
      total: quote.total,
      currency: quote.currency,
      validUntil: quote.validUntil,
      customerId: quote.customerId,
      contactId: quote.contactId,
    });

    return ok(result);
  } catch (error) {
    if (isUniqueViolation(error)) return fail("conflict", { code: "quote.duplicate" satisfies ErrorCode });
    throw error;
  }
}

/** Fornyer godkjenningslenken uten å endre tilbudet. */
export async function reissueQuoteToken(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<{ token: string }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    select: { id: true, status: true, validUntil: true },
  });
  if (!quote) return fail("not_found");
  const effective = effectiveQuoteStatus(quote.status, quote.validUntil);
  if (effective === "EXPIRED") {
    return fail("conflict", { code: "quote.expired" satisfies ErrorCode });
  }
  if (effective !== "SENT") {
    return fail("conflict", { code: "quote.notSent" satisfies ErrorCode });
  }
  const settings = await getSettings();
  const token = await prisma.$transaction(async (tx) => {
    const value = await issueToken(tx, cleanId, settings.approvalTokenTtlHours);
    await audit(tx, {
      entityType: "Quote",
      entityId: cleanId,
      action: "Fornyet godkjenningslenken for tilbudet",
      actor: toAuditActor(actor),
    });
    return value;
  });
  return ok({ token });
}

/** Lagrer en navngitt revisjon av en kladd og øker versjonsnummeret. */
export async function createQuoteVersion(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<{ version: number }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    select: { id: true, status: true, version: true, title: true },
  });
  if (!quote) return fail("not_found");
  if (quote.status !== "DRAFT") return fail("conflict", { code: "quote.locked" satisfies ErrorCode });

  const next = await prisma.$transaction(async (tx) => {
    await snapshotQuote(tx, cleanId, actor, { updateExisting: true });
    const updated = await tx.quote.update({
      where: { id: cleanId },
      data: { version: { increment: 1 } },
      select: { version: true },
    });
    await audit(tx, {
      entityType: "Quote",
      entityId: cleanId,
      action: `Lagret versjon ${quote.version} av tilbudet ${quote.title}`,
      actor: toAuditActor(actor),
      actionCode: "quote.version.created",
      metadata: { version: quote.version, nextVersion: updated.version },
    });
    return updated.version;
  });
  return ok({ version: next });
}

/**
 * Oppretter en ny kladd fra et sendt, utløpt eller avslått tilbud (8A).
 *
 * Forrige versjon sikres som snapshot før versjonsnummeret økes, gammel
 * godkjenningslenke ugyldiggjøres og aksept-/avvisningsdata nullstilles.
 * Funksjonen sender ikke tilbudet; brukeren må sende den nye kladden selv.
 */
export async function reviseQuote(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<{ id: string; version: number }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");

  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    select: {
      id: true,
      status: true,
      version: true,
      title: true,
      validUntil: true,
    },
  });
  if (!quote) return fail("not_found");
  const effective = effectiveQuoteStatus(quote.status, quote.validUntil);
  if (effective !== "SENT" && effective !== "EXPIRED" && effective !== "REJECTED") {
    return fail("conflict", { code: "quote.notSent" satisfies ErrorCode });
  }

  const version = await prisma.$transaction(async (tx) => {
    await snapshotQuote(tx, cleanId, actor, {
      status: effective,
      updateExisting: true,
    });
    const updated = await tx.quote.update({
      where: { id: cleanId },
      data: {
        status: "DRAFT",
        version: { increment: 1 },
        sentAt: null,
        acceptedAt: null,
        acceptedBy: null,
        acceptedComment: null,
        rejectedAt: null,
        rejectedBy: null,
        rejectedReason: null,
        tokenHash: null,
        tokenExpiresAt: null,
        tokenUsedAt: null,
        pdfHash: null,
      },
      select: { version: true },
    });
    await audit(tx, {
      entityType: "Quote",
      entityId: cleanId,
      action: `Opprettet ny versjon ${updated.version} av tilbudet ${quote.title}`.slice(
        0,
        200,
      ),
      actor: toAuditActor(actor),
      actionCode: "quote.revised",
      metadata: {
        previousVersion: quote.version,
        previousStatus: effective,
        version: updated.version,
      },
    });
    return updated.version;
  });
  return ok({ id: cleanId, version });
}

export async function cloneQuote(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<{ id: string }>> {
  await assertModule("quotes");
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = id(quoteId);
  const source = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (!source) return fail("not_found");

  const created = await prisma.$transaction(async (tx) => {
    const quote = await tx.quote.create({
      data: {
        quoteNumber: generateQuoteNumber(),
        title: `${source.title} (kopi)`.slice(0, LIMITS.title),
        status: "DRAFT",
        version: 1,
        customerId: source.customerId,
        customerName: source.customerName,
        contactId: source.contactId,
        workOrderId: source.workOrderId,
        contractId: source.contractId,
        productId: source.productId,
        departmentId: source.departmentId,
        currency: source.currency,
        exchangeRate: source.exchangeRate,
        subtotal: source.subtotal,
        discountPercent: source.discountPercent,
        discountAmount: source.discountAmount,
        discountTotal: source.discountTotal,
        vatTotal: source.vatTotal,
        total: source.total,
        vatRate: source.vatRate,
        validUntil: source.validUntil,
        notes: source.notes,
        createdById: actor.id,
        createdByName: actor.name || actor.email || null,
        lines: {
          create: source.lines.map((line) => ({
            sortOrder: line.sortOrder,
            description: line.description,
            quantity: line.quantity,
            unit: line.unit,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            discountAmount: line.discountAmount,
            vatRate: line.vatRate,
            taxRateId: line.taxRateId,
            lineTotal: line.lineTotal,
            lineVat: line.lineVat,
          })),
        },
      },
      select: { id: true, quoteNumber: true },
    });
    await audit(tx, {
      entityType: "Quote",
      entityId: quote.id,
      action: `Klona tilbudet ${source.quoteNumber ?? source.title}`,
      actor: toAuditActor(actor),
      metadata: { sourceQuoteId: source.id },
    });
    return quote;
  });
  return ok({ id: created.id });
}

const GENERIC_PORTAL_ACTOR = {
  id: "quote-portal",
  name: "Kunde (portal)",
  email: null,
  departmentId: null,
};

/**
 * Godkjenner et tilbud via token. Uten innlogging, men tokenet må være
 * uutløpt, ubrukt og tilhøre et tilbud som fortsatt er sendt.
 */
export async function acceptQuoteByToken(
  token: string,
  options: { name?: unknown; comment?: unknown } = {},
): Promise<ServiceResult<{ quoteId: string; status: "ACCEPTED"; alreadyAccepted: boolean }>> {
  await assertModule("quotes");
  const cleanToken = cleanText(token, { maxLength: 200 });
  if (!cleanToken) return fail("not_found");
  const name = cleanText(options.name, { maxLength: LIMITS.title });
  if (!name) return fail("invalid");

  return prisma.$transaction(async (tx) => {
    const quote = await tx.quote.findUnique({
      where: { tokenHash: sha256(cleanToken) },
      select: {
        id: true,
        title: true,
        status: true,
        validUntil: true,
        tokenExpiresAt: true,
        tokenUsedAt: true,
      },
    });
    if (!quote) return fail("not_found");
    if (quote.status === "ACCEPTED") {
      return ok({ quoteId: quote.id, status: "ACCEPTED" as const, alreadyAccepted: true });
    }
    if (quote.tokenUsedAt || quote.status !== "SENT") {
      return fail("conflict", { code: "token.used" satisfies ErrorCode });
    }
    if (!quote.tokenExpiresAt || quote.tokenExpiresAt.getTime() <= Date.now()) {
      return fail("conflict", { code: "token.expired" satisfies ErrorCode });
    }
    if (quote.validUntil && quote.validUntil.getTime() < todayUtc().getTime()) {
      await tx.quote.update({
        where: { id: quote.id },
        data: { status: "EXPIRED" },
      });
      return fail("conflict", { code: "quote.expired" satisfies ErrorCode });
    }

    const comment = cleanText(options.comment, { maxLength: LIMITS.text }) || null;
    await tx.quote.update({
      where: { id: quote.id },
      data: {
        status: "ACCEPTED",
        acceptedAt: new Date(),
        acceptedBy: name,
        acceptedComment: comment,
        tokenUsedAt: new Date(),
      },
    });
    await audit(tx, {
      entityType: "Quote",
      entityId: quote.id,
      action: `Kunden godkjente tilbudet ${quote.title}`.slice(0, 200),
      actor: { ...GENERIC_PORTAL_ACTOR, name },
      metadata: {
        acceptedBy: name,
        comment,
      },
    });
    return ok({ quoteId: quote.id, status: "ACCEPTED" as const, alreadyAccepted: false });
  });
}

export async function rejectQuoteByToken(
  token: string,
  options: { name?: unknown; reason?: unknown } = {},
): Promise<ServiceResult<{ quoteId: string; status: "REJECTED" }>> {
  await assertModule("quotes");
  const cleanToken = cleanText(token, { maxLength: 200 });
  if (!cleanToken) return fail("not_found");
  const name = cleanText(options.name, { maxLength: LIMITS.title });
  const reason = cleanText(options.reason, { maxLength: LIMITS.text });
  if (!name || !reason) return fail("invalid");

  return prisma.$transaction(async (tx) => {
    const quote = await tx.quote.findUnique({
      where: { tokenHash: sha256(cleanToken) },
      select: {
        id: true,
        title: true,
        status: true,
        validUntil: true,
        tokenExpiresAt: true,
        tokenUsedAt: true,
      },
    });
    if (!quote) return fail("not_found");
    if (quote.status === "REJECTED") {
      return ok({ quoteId: quote.id, status: "REJECTED" as const });
    }
    if (quote.tokenUsedAt || quote.status !== "SENT") {
      return fail("conflict", { code: "token.used" satisfies ErrorCode });
    }
    if (!quote.tokenExpiresAt || quote.tokenExpiresAt.getTime() <= Date.now()) {
      return fail("conflict", { code: "token.expired" satisfies ErrorCode });
    }
    if (quote.validUntil && quote.validUntil.getTime() < todayUtc().getTime()) {
      await tx.quote.update({
        where: { id: quote.id },
        data: { status: "EXPIRED" },
      });
      return fail("conflict", { code: "quote.expired" satisfies ErrorCode });
    }

    await tx.quote.update({
      where: { id: quote.id },
      data: {
        status: "REJECTED",
        rejectedAt: new Date(),
        rejectedBy: name,
        rejectedReason: reason,
        tokenUsedAt: new Date(),
      },
    });
    await audit(tx, {
      entityType: "Quote",
      entityId: quote.id,
      action: `Kunden avslo tilbudet ${quote.title}`.slice(0, 200),
      actor: { ...GENERIC_PORTAL_ACTOR, name },
      metadata: { rejectedBy: name, reason },
    });
    return ok({ quoteId: quote.id, status: "REJECTED" as const });
  });
}

/** Offentlig, lesbar visning av et token. Skjuler interne id-er. */
export async function getQuoteByToken(token: string): Promise<ServiceResult<{
  quoteId: string;
  status: QuoteStatusValue;
  title: string;
  quoteNumber: string | null;
  customerName: string | null;
  contactName: string | null;
  validUntil: Date | null;
  expiresAt: Date | null;
  used: boolean;
  tokenExpired: boolean;
  canDecide: boolean;
  currency: string;
  exchangeRate: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  subtotal: Prisma.Decimal;
  vatTotal: Prisma.Decimal;
  total: Prisma.Decimal;
  vatBreakdown: VatBreakdownEntry[];
  notes: string | null;
  acceptedBy: string | null;
  acceptedComment: string | null;
  rejectedBy: string | null;
  rejectedReason: string | null;
  lines: Array<{
    id: string;
    description: string;
    quantity: Prisma.Decimal;
    unit: string;
    unitPrice: Prisma.Decimal;
    vatRate: Prisma.Decimal;
    discountPercent: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
    lineVat: Prisma.Decimal;
  }>;
}>> {
  await assertModule("quotes");
  const cleanToken = cleanText(token, { maxLength: 200 });
  if (!cleanToken) return fail("not_found");
  const quote = await prisma.quote.findUnique({
    where: { tokenHash: sha256(cleanToken) },
    include: {
      lines: { orderBy: { sortOrder: "asc" } },
      customer: { select: { name: true } },
      contact: { select: { name: true } },
    },
  });
  if (!quote) return fail("not_found");
  const status: QuoteStatusValue = effectiveQuoteStatus(
    quote.status,
    quote.validUntil,
  ) as QuoteStatusValue;
  const tokenExpired =
    !quote.tokenExpiresAt || quote.tokenExpiresAt.getTime() <= Date.now();
  return ok({
    quoteId: quote.id,
    status,
    title: quote.title,
    quoteNumber: quote.quoteNumber,
    customerName: quote.customer?.name ?? quote.customerName,
    contactName: quote.contact?.name ?? null,
    validUntil: quote.validUntil,
    expiresAt: quote.tokenExpiresAt,
    used: Boolean(quote.tokenUsedAt),
    tokenExpired,
    canDecide: status === "SENT" && !quote.tokenUsedAt && !tokenExpired,
    currency: quote.currency,
    exchangeRate: quote.exchangeRate,
    discountPercent: quote.discountPercent,
    discountAmount: quote.discountAmount,
    discountTotal: quote.discountTotal,
    subtotal: quote.subtotal,
    vatTotal: quote.vatTotal,
    total: quote.total,
    vatBreakdown: vatBreakdownFromLines(quote.lines),
    notes: quote.notes,
    acceptedBy: quote.acceptedBy,
    acceptedComment: quote.acceptedComment,
    rejectedBy: quote.rejectedBy,
    rejectedReason: quote.rejectedReason,
    lines: quote.lines.map((line) => ({
      id: line.id,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPrice: line.unitPrice,
      vatRate: line.vatRate,
      discountPercent: line.discountPercent,
      discountAmount: line.discountAmount,
      lineTotal: line.lineTotal,
      lineVat: line.lineVat,
    })),
  });
}

export async function listQuotes(
  actor: ServiceActor,
  options: { status?: QuoteStatusValue | null; query?: string; customerId?: string; page?: number; pageSize?: number } = {},
): Promise<ServiceResult<{ quotes: QuoteListItem[]; total: number }>> {
  if (!(await moduleIsAvailable("quotes"))) return fail("not_found");
  const scope = quoteScopeFor(actor);
  if (!actor.isActive) return fail("forbidden");
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.max(1, Math.min(100, options.pageSize ?? 25));
  const query = cleanText(options.query, { maxLength: 100 });
  const customerId = optionalId(options.customerId);
  const where: Prisma.QuoteWhereInput = {
    AND: [
      scope,
      options.status === "EXPIRED"
        ? {
            OR: [
              { status: "EXPIRED" },
              { status: "SENT", validUntil: { lt: todayUtc() } },
            ],
          }
        : options.status === "SENT"
          ? {
              status: "SENT",
              OR: [{ validUntil: null }, { validUntil: { gte: todayUtc() } }],
            }
          : options.status
            ? { status: options.status }
            : {},
      customerId ? { customerId } : {},
      query
        ? {
            OR: [
              { title: { contains: query, mode: "insensitive" } },
              { quoteNumber: { contains: query, mode: "insensitive" } },
              { customer: { name: { contains: query, mode: "insensitive" } } },
              { customerName: { contains: query, mode: "insensitive" } },
            ],
          }
        : {},
    ],
  };
  const [quotes, total] = await Promise.all([
    prisma.quote.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        quoteNumber: true,
        title: true,
        status: true,
        version: true,
        currency: true,
        exchangeRate: true,
        subtotal: true,
        discountPercent: true,
        discountAmount: true,
        discountTotal: true,
        vatTotal: true,
        total: true,
        vatRate: true,
        validUntil: true,
        updatedAt: true,
        customer: { select: { id: true, name: true } },
        versions: {
          orderBy: { version: "desc" },
          select: {
            id: true,
            version: true,
            status: true,
            title: true,
            snapshotJson: true,
            subtotal: true,
            vatTotal: true,
            total: true,
            vatRate: true,
            validUntil: true,
            notes: true,
            createdById: true,
            createdByName: true,
            createdAt: true,
          },
        },
      },
    }),
    prisma.quote.count({ where }),
  ]);
  const items: QuoteListItem[] = quotes.map((quote) => {
    const exchangeRate = new Prisma.Decimal(quote.exchangeRate);
    return {
      id: quote.id,
      quoteNumber: quote.quoteNumber,
      title: quote.title,
      status: effectiveQuoteStatus(quote.status, quote.validUntil),
      version: quote.version,
      currency: quote.currency,
      exchangeRate,
      subtotal: quote.subtotal,
      discountPercent: quote.discountPercent,
      discountAmount: quote.discountAmount,
      discountTotal: quote.discountTotal,
      vatTotal: quote.vatTotal,
      total: quote.total,
      vatRate: quote.vatRate,
      totalNok: roundMoney(new Prisma.Decimal(quote.total).mul(exchangeRate)).toFixed(2),
      validUntil: quote.validUntil,
      updatedAt: quote.updatedAt,
      customer: quote.customer,
      versions: quote.versions.map((version) => ({
        ...version,
        snapshot: parseQuoteSnapshot(version.snapshotJson),
      })),
    };
  });
  return ok({ quotes: items, total });
}

export async function getQuote(actor: ServiceActor, quoteId: string) {
  if (!(await moduleIsAvailable("quotes"))) return fail("not_found");
  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");
  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(actor)] },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: {
          taxRate: { select: { id: true, code: true, name: true, rate: true, vatCode: true } },
        },
      },
      customer: {
        select: {
          id: true,
          name: true,
          customerNumber: true,
          orgNumber: true,
          email: true,
          phone: true,
          address: true,
          postalCode: true,
          city: true,
        },
      },
      contact: { select: { id: true, name: true, email: true, phone: true } },
      workOrder: { select: { id: true, title: true, reference: true, status: true } },
      convertedSalesOrder: {
        select: { id: true, orderNumber: true, title: true, status: true },
      },
      contract: { select: { id: true, title: true } },
      product: { select: { id: true, model: true, serialNumber: true } },
      department: { select: { id: true, name: true } },
      versions: {
        orderBy: { version: "desc" },
        select: {
          id: true,
          version: true,
          status: true,
          title: true,
          snapshotJson: true,
          subtotal: true,
          vatTotal: true,
          total: true,
          vatRate: true,
          validUntil: true,
          notes: true,
          createdById: true,
          createdByName: true,
          createdAt: true,
        },
      },
      invoices: { select: { id: true, invoiceNumber: true, status: true, total: true } },
    },
  });
  if (!quote) return fail("not_found");
  const exchangeRate = new Prisma.Decimal(quote.exchangeRate);
  const versions: QuoteVersionSummary[] = quote.versions.map((version) => ({
    ...version,
    snapshot: parseQuoteSnapshot(version.snapshotJson),
  }));
  return ok({
    ...quote,
    status: effectiveQuoteStatus(quote.status, quote.validUntil),
    totalNok: roundMoney(new Prisma.Decimal(quote.total).mul(exchangeRate)).toFixed(2),
    vatBreakdown: vatBreakdownFromLines(quote.lines),
    versions,
  });
}

/**
 * Marker sendte tilbud som er utløpt. Kalles av en jobb/cron; hver endring får
 * en revisjonsrad. Returnerer antall oppdaterte tilbud.
 */
export async function expireQuotes(now = new Date(), limit = 500): Promise<number> {
  if (!(await moduleIsAvailable("quotes"))) return 0;
  const candidates = await prisma.quote.findMany({
    where: { status: "SENT", validUntil: { lt: todayUtc() } },
    orderBy: { validUntil: "asc" },
    take: Math.max(1, Math.min(2000, limit)),
    select: { id: true, title: true, quoteNumber: true },
  });
  let expired = 0;
  for (const quote of candidates) {
    const changed = await prisma.$transaction(async (tx) => {
      const updated = await tx.quote.updateMany({
        where: { id: quote.id, status: "SENT" },
        data: { status: "EXPIRED" },
      });
      if (updated.count === 0) return false;
      await audit(tx, {
        entityType: "Quote",
        entityId: quote.id,
        action: `Tilbudet ${quote.quoteNumber ?? quote.title} utløp`,
        actor: { id: "system", name: "System", email: null, departmentId: null },
        metadata: { expiredAt: now.toISOString() },
      });
      return true;
    });
    if (changed) expired += 1;
  }
  return expired;
}

async function moduleIsAvailable(key: "quotes" | "invoicing"): Promise<boolean> {
  const { moduleEnabled } = await import("./modules");
  return moduleEnabled(key);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Konverterer et akseptert tilbud til oppdrag. Kunden gjenbrukes når den
 * finnes; ellers opprettes den fra tilbudets kundenavn. Utstyret på tilbudet
 * kobles til oppdraget. Hele operasjonen er én transaksjon og idempotent.
 */
export async function convertQuoteToWorkOrder(
  actor: ServiceActor,
  quoteId: string,
): Promise<ServiceResult<{ workOrderId: string }>> {
  await assertModule("quotes");
  const fresh = await freshActor(actor);
  if (!fresh) return fail("forbidden");
  if (!isAdminActor(fresh) && !can(fresh, "customers.manage")) return fail("forbidden");
  if (!can(fresh, "workorders.create")) return fail("forbidden");

  const cleanId = id(quoteId);
  if (!cleanId) return fail("not_found");
  const quote = await prisma.quote.findFirst({
    where: { id: cleanId, AND: [quoteScopeFor(fresh)] },
    include: { lines: { orderBy: { sortOrder: "asc" } } },
  });
  if (!quote) return fail("not_found");
  if (quote.convertedWorkOrderId) {
    return ok({ workOrderId: quote.convertedWorkOrderId });
  }
  if (quote.status !== "ACCEPTED") return fail("conflict", { code: "quote.notAccepted" satisfies ErrorCode });

  try {
    const workOrderId = await prisma.$transaction(async (tx) => {
      const current = await tx.quote.findFirst({
        where: { id: cleanId, status: "ACCEPTED", convertedWorkOrderId: null },
        select: { id: true, customerId: true, customerName: true, title: true },
      });
      if (!current) {
        const converted = await tx.quote.findUnique({
          where: { id: cleanId },
          select: { convertedWorkOrderId: true },
        });
        return converted?.convertedWorkOrderId ?? null;
      }

      let customerId = current.customerId;
      if (customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: customerId, deletedAt: null },
          select: { id: true },
        });
        if (!customer) customerId = null;
      }
      if (!customerId) {
        const name = current.customerName || current.title;
        const customer = await tx.customer.create({
          data: { name, departmentId: quote.departmentId },
          select: { id: true },
        });
        customerId = customer.id;
      }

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

      const workOrder = await tx.workOrder.create({
        data: {
          title: quote.title,
          reference: generateWorkOrderReference(),
          description,
          departmentId: quote.departmentId,
          customerId,
          contactId: quote.contactId ?? undefined,
          productId: quote.productId ?? undefined,
          creatorName: fresh.name || fresh.email || "Kontor",
          status: "PENDING",
        },
        select: { id: true, reference: true },
      });

      await tx.quote.update({
        where: { id: cleanId },
        data: { convertedWorkOrderId: workOrder.id, convertedAt: new Date() },
      });

      await audit(tx, {
        entityType: "WorkOrder",
        entityId: workOrder.id,
        action: `Opprettet oppdrag fra tilbudet ${quote.quoteNumber ?? quote.title}`.slice(0, 200),
        actor: toAuditActor(fresh),
        metadata: { quoteId: quote.id, customerId, reference: workOrder.reference },
      });
      await audit(tx, {
        entityType: "Quote",
        entityId: quote.id,
        action: `Konverterte tilbudet til oppdrag ${workOrder.reference}`.slice(0, 200),
        actor: toAuditActor(fresh),
        metadata: { workOrderId: workOrder.id },
      });
      return workOrder.id;
    });
    if (!workOrderId) return fail("conflict", { code: "quote.conversionRace" satisfies ErrorCode });
    return ok({ workOrderId });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const converted = await prisma.quote.findUnique({
        where: { id: cleanId },
        select: { convertedWorkOrderId: true },
      });
      if (converted?.convertedWorkOrderId) return ok({ workOrderId: converted.convertedWorkOrderId });
      return fail("conflict", { code: "quote.conversionRace" satisfies ErrorCode });
    }
    throw error;
  }
}
