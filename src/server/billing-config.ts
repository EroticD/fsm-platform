// i18n-ignore-file: revisjonshandlinger lagres som driftsdata, ikke UI-tekst.
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { LIMITS, cleanText } from "@/lib/sanitize";
import { parseMoney } from "@/lib/billing";
import {
  can,
  fail,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

/**
 * Konfigurasjon for MVA-satser og valutaer.
 *
 * Standardverdiene (norske MVA-satser og NOK/EUR/USD/GBP/SEK/DKK) opprettes
 * idempotent ved oppstart eller første bruk. Satsene og kursene kan deretter
 * redigeres av administrator med `settings.manage`. Alle endringer revisjons-
 * logges i samme transaksjon som mutasjonen.
 */

export const DEFAULT_TAX_RATES = [
  {
    code: `NO25`,
    name: "MVA 25 %",
    rate: "25",
    countryCode: "NO",
    vatCode: "S",
    isDefault: true,
    sortOrder: 0,
  },
  {
    code: `NO15`,
    name: "MVA 15 %",
    rate: "15",
    countryCode: "NO",
    vatCode: "S",
    isDefault: false,
    sortOrder: 1,
  },
  {
    code: `NO12`,
    name: "MVA 12 %",
    rate: "12",
    countryCode: "NO",
    vatCode: "S",
    isDefault: false,
    sortOrder: 2,
  },
  {
    code: `NO0`,
    name: "MVA 0 %",
    rate: "0",
    countryCode: "NO",
    vatCode: "Z",
    isDefault: false,
    sortOrder: 3,
  },
] as const;

export const DEFAULT_CURRENCIES = [
  {
    code: `NOK`,
    name: "Norske kroner",
    symbol: "kr",
    decimals: 2,
    exchangeRateToNok: "1",
    sortOrder: 0,
  },
  {
    code: `EUR`,
    name: "Euro",
    symbol: "€",
    decimals: 2,
    exchangeRateToNok: "11.5",
    sortOrder: 1,
  },
  {
    code: `USD`,
    name: "US dollar",
    symbol: "$",
    decimals: 2,
    exchangeRateToNok: "10.5",
    sortOrder: 2,
  },
  {
    code: `GBP`,
    name: "Britiske pund",
    symbol: "£",
    decimals: 2,
    exchangeRateToNok: "13.5",
    sortOrder: 3,
  },
  {
    code: `SEK`,
    name: "Svenske kroner",
    symbol: "kr",
    decimals: 2,
    exchangeRateToNok: "1",
    sortOrder: 4,
  },
  {
    code: `DKK`,
    name: "Danske kroner",
    symbol: "kr",
    decimals: 2,
    exchangeRateToNok: "1.5",
    sortOrder: 5,
  },
] as const;

/** EHF/VAT-kategorier (S/E/Z/AE/G/K) som er gyldige på en MVA-sats. */
export const VAT_CODES = ["S", "E", "Z", "AE", "G", "K"] as const;

/**
 * Sikrer standard MVA-satser og valutaer. Idempotent: eksisterende rader
 * beholdes (bortsett fra at NOK alltid har kurs 1), og nye opprettes.
 */
export async function ensureBillingDefaults(): Promise<{
  taxRates: number;
  currencies: number;
}> {
  await prisma.$transaction(async (tx) => {
    for (const rate of DEFAULT_TAX_RATES) {
      await tx.taxRate.upsert({
        where: { code: rate.code },
        create: {
          code: rate.code,
          name: rate.name,
          rate: new Prisma.Decimal(rate.rate),
          countryCode: rate.countryCode,
          vatCode: rate.vatCode,
          isDefault: rate.isDefault,
          active: true,
          sortOrder: rate.sortOrder,
        },
        update: {},
      });
    }

    for (const currency of DEFAULT_CURRENCIES) {
      await tx.currency.upsert({
        where: { code: currency.code },
        create: {
          code: currency.code,
          name: currency.name,
          symbol: currency.symbol,
          decimals: currency.decimals,
          active: true,
          sortOrder: currency.sortOrder,
          exchangeRateToNok: new Prisma.Decimal(currency.exchangeRateToNok),
        },
        update:
          currency.code === "NOK"
            ? { exchangeRateToNok: new Prisma.Decimal(1) }
            : {},
      });
    }
  });

  return {
    taxRates: DEFAULT_TAX_RATES.length,
    currencies: DEFAULT_CURRENCIES.length,
  };
}

export async function listTaxRates(options: { activeOnly?: boolean } = {}) {
  return prisma.taxRate.findMany({
    where: options.activeOnly ? { active: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
}

export async function listCurrencies(options: { activeOnly?: boolean } = {}) {
  return prisma.currency.findMany({
    where: options.activeOnly ? { active: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
}

/** Standard MVA-sats for nye dokumenter: `isDefault` først, ellers laveste sortOrder. */
export async function getDefaultTaxRate() {
  const preferred = await prisma.taxRate.findFirst({
    where: { isDefault: true, active: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
  if (preferred) return preferred;
  return prisma.taxRate.findFirst({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });
}

export type TaxRateInput = {
  id?: unknown;
  code?: unknown;
  name?: unknown;
  rate?: unknown;
  countryCode?: unknown;
  vatCode?: unknown;
  vatReturnCode?: unknown;
  externalCode?: unknown;
  isDefault?: unknown;
  active?: unknown;
  sortOrder?: unknown;
};

export type CurrencyInput = {
  code?: unknown;
  name?: unknown;
  symbol?: unknown;
  decimals?: unknown;
  active?: unknown;
  sortOrder?: unknown;
  exchangeRateToNok?: unknown;
};

function parseBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "on" || value === "1" || value === 1) return true;
  if (value === "false" || value === "0" || value === 0) return false;
  return fallback;
}

function parseSortOrder(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(9999, Math.trunc(parsed)));
}

function optionalCode(value: unknown, maxLength: number = LIMITS.short): string | null {
  const text = cleanText(value, { maxLength });
  return text ? text : null;
}

/**
 * Oppretter eller oppdaterer en MVA-sats. Krever `settings.manage`.
 * Når `isDefault` settes, fjernes flagget fra andre satser i samme transaksjon.
 */
export async function saveTaxRate(
  actor: ServiceActor,
  input: TaxRateInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "settings.manage")) return fail("forbidden");

  const id = optionalCode(input.id, LIMITS.line);
  const code = cleanText(input.code, { maxLength: 20 }).toUpperCase();
  if (!/^[A-Z0-9_]{2,20}$/.test(code)) return fail("invalid");

  const name = cleanText(input.name, { maxLength: LIMITS.title });
  if (!name) return fail("invalid");

  const rate = parseMoney(input.rate);
  if (!rate || rate.isNegative() || rate.gt(100)) return fail("invalid");

  const countryCode =
    cleanText(input.countryCode, { maxLength: 2 }).toUpperCase() || "NO";
  if (!/^[A-Z]{2}$/.test(countryCode)) return fail("invalid");

  const vatCode = cleanText(input.vatCode, { maxLength: 4 }).toUpperCase() || "S";
  if (!(VAT_CODES as readonly string[]).includes(vatCode)) return fail("invalid");

  const vatReturnCode = optionalCode(input.vatReturnCode, LIMITS.short);
  const externalCode = optionalCode(input.externalCode, LIMITS.short);
  const isDefault = parseBoolean(input.isDefault, false);
  const active = parseBoolean(input.active, true);
  const sortOrder = parseSortOrder(input.sortOrder);

  let existingId: string | null = null;
  if (id) {
    const existing = await prisma.taxRate.findUnique({ where: { id } });
    if (!existing) return fail("not_found");
    const duplicate = await prisma.taxRate.findUnique({ where: { code } });
    if (duplicate && duplicate.id !== id) return fail("conflict");
    existingId = existing.id;
  } else {
    const duplicate = await prisma.taxRate.findUnique({ where: { code } });
    if (duplicate) return fail("conflict");
  }

  const saved = await prisma.$transaction(async (tx) => {
    const data = {
      code,
      name,
      rate: new Prisma.Decimal(rate.toFixed(2)),
      countryCode,
      vatCode,
      vatReturnCode,
      externalCode,
      isDefault,
      active,
      sortOrder,
    };

    const row = existingId
      ? await tx.taxRate.update({ where: { id: existingId }, data })
      : await tx.taxRate.create({ data });

    if (isDefault) {
      await tx.taxRate.updateMany({
        where: { isDefault: true, id: { not: row.id } },
        data: { isDefault: false },
      });
    }

    await audit(tx, {
      entityType: "TaxRate",
      entityId: row.id,
      action: `${existingId ? "Oppdaterte" : "Opprettet"} MVA-sats: ${code} (${rate.toFixed(2)} %)`,
      actor: toAuditActor(actor),
      metadata: { code, rate: rate.toFixed(2), countryCode, vatCode, isDefault, active },
    });
    return row;
  });

  return ok({ id: saved.id });
}

/**
 * Oppretter eller oppdaterer en valuta (nøkkel er valutakoden). Krever
 * `settings.manage`. NOK har alltid kurs 1 til NOK.
 */
export async function saveCurrency(
  actor: ServiceActor,
  input: CurrencyInput,
): Promise<ServiceResult<{ code: string }>> {
  if (!can(actor, "settings.manage")) return fail("forbidden");

  const code = cleanText(input.code, { maxLength: 3 }).toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return fail("invalid");

  const name = cleanText(input.name, { maxLength: LIMITS.title });
  if (!name) return fail("invalid");

  const symbol = cleanText(input.symbol, { maxLength: 10 });
  if (!symbol) return fail("invalid");

  const decimalsRaw = Number(input.decimals);
  const decimals = Number.isFinite(decimalsRaw)
    ? Math.max(0, Math.min(4, Math.trunc(decimalsRaw)))
    : 2;

  const active = parseBoolean(input.active, true);
  const sortOrder = parseSortOrder(input.sortOrder);

  let exchangeRateToNok = new Prisma.Decimal(1);
  if (code !== "NOK") {
    const rate = parseMoney(input.exchangeRateToNok);
    if (!rate || rate.lte(0)) return fail("invalid");
    exchangeRateToNok = rate;
  }

  const existing = await prisma.currency.findUnique({ where: { code } });

  const saved = await prisma.$transaction(async (tx) => {
    const data = {
      code,
      name,
      symbol,
      decimals,
      active,
      sortOrder,
      exchangeRateToNok,
    };
    const row = existing
      ? await tx.currency.update({ where: { code }, data })
      : await tx.currency.create({ data });

    await audit(tx, {
      entityType: "Currency",
      entityId: row.code,
      action: `${existing ? "Oppdaterte" : "Opprettet"} valuta: ${code}`,
      actor: toAuditActor(actor),
      metadata: {
        code,
        decimals,
        active,
        exchangeRateToNok: exchangeRateToNok.toFixed(8),
      },
    });
    return row;
  });

  return ok({ code: saved.code });
}
