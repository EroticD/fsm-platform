import { Prisma } from "@prisma/client";

/**
 * Pengeberegning for tilbud og fakturaer.
 *
 * All beregning skjer på serveren. Klienten kan vise et foreløpig beløp, men
 * tjenestelaget regner alltid om linjene på nytt før det lagrer. Beløpene
 * rundes til øre med halv opp, og MVA beregnes per linje. Da blir summen av
 * linjene alltid lik dokumentets totale MVA – også når satsen varierer.
 */

export const DEFAULT_VAT_RATE = 25;
export const MAX_LINES = 100;
export const MAX_QUANTITY = 1_000_000;
export const MAX_UNIT_PRICE = 99_999_999;
export const MAX_VAT_RATE = 100;

export type CalculatedLine = {
  sortOrder: number;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  vatRate: string;
  /** Linjerabatt i prosent (0–100) slik den ble tolket. */
  discountPercent: string;
  /** Eksplisitt linjerabatt i beløp slik den ble tolket. */
  discountAmount: string;
  /** Samlet rabatt på linjen før MVA, inkludert andel av dokumentrabatt. */
  lineDiscount: string;
  taxRateId: string | null;
  vatCode: string | null;
  lineTotal: string;
  lineVat: string;
};

export type VatBreakdownEntry = {
  vatRate: string;
  taxableAmount: string;
  vatAmount: string;
};

export type CalculatedDocument = {
  lines: CalculatedLine[];
  /** Netto etter linje- og dokumentrabatt, før MVA. */
  subtotal: string;
  /** Samlet rabatt før MVA (linjerabatt + dokumentrabatt). */
  discountTotal: string;
  vatTotal: string;
  total: string;
  /** MVA oppsummert per sats. */
  vatBreakdown: VatBreakdownEntry[];
  currency: string;
  exchangeRate: string;
  /** Totalbeløp omregnet til NOK med dokumentets kurs. */
  totalNok: string;
};

export type RawLine = {
  description: string;
  quantity: unknown;
  unit?: unknown;
  unitPrice: unknown;
  vatRate?: unknown;
  discountPercent?: unknown;
  discountAmount?: unknown;
  taxRateId?: unknown;
  vatCode?: unknown;
};

export type DocumentOptions = {
  /** Dokumentrabatt i prosent, fordeles forholdsmessig på linjene før MVA. */
  discountPercent?: unknown;
  /** Dokumentrabatt i beløp, fordeles forholdsmessig på linjene før MVA. */
  discountAmount?: unknown;
  exchangeRate?: unknown;
  currency?: unknown;
};

/** Tolker et tall fra skjema, med komma som desimaltegn. */
export function parseMoney(value: unknown): Prisma.Decimal | null {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return null;
  try {
    const decimal = new Prisma.Decimal(text);
    return decimal.isFinite() ? decimal : null;
  } catch {
    return null;
  }
}

function decimalOrNull(value: unknown): Prisma.Decimal | null {
  return parseMoney(value);
}

/** Avrunder til to desimaler (øre) med halv opp. */
export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Gyldig MVA-sats: 0–100 %. Ugyldig verdi faller tilbake til standarden. */
export function normalizeVatRate(value: unknown, fallback = DEFAULT_VAT_RATE): string {
  const parsed = decimalOrNull(value);
  if (!parsed || parsed.isNegative() || parsed.greaterThan(MAX_VAT_RATE)) {
    return new Prisma.Decimal(fallback).toFixed(2);
  }
  return parsed.toFixed(2);
}

/** Gyldig rabattprosent: 0–100 %. Ugyldig eller negativ verdi blir 0. */
export function normalizeDiscountPercent(value: unknown): Prisma.Decimal {
  const parsed = decimalOrNull(value);
  if (!parsed || parsed.isNegative()) return new Prisma.Decimal(0);
  if (parsed.greaterThan(100)) return new Prisma.Decimal(100);
  return parsed;
}

/** Rabattbeløp: aldri negativt. Ugyldig verdi blir 0. */
export function normalizeDiscountAmount(value: unknown): Prisma.Decimal {
  const parsed = decimalOrNull(value);
  if (!parsed || parsed.isNegative()) return new Prisma.Decimal(0);
  return parsed;
}

/** Valutakurs til NOK. Ugyldig eller ikke-positiv kurs faller tilbake til 1. */
export function normalizeExchangeRate(value: unknown): Prisma.Decimal {
  const parsed = decimalOrNull(value);
  if (!parsed || parsed.lte(0)) return new Prisma.Decimal(1);
  return parsed;
}

/** Valutakode: tre store bokstaver, ellers NOK. */
export function normalizeCurrency(value: unknown): string {
  const code = String(value ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : "NOK";
}

/**
 * Regner ut linjebeløp og dokumenttotaler.
 *
 * Rabattrekkefølge: linjerabatt (prosent + eksplisitt beløp, avgrenset til
 * bruttolinjesummen) trekkes fra først. Dokumentrabatt (prosent + beløp)
 * beregnes på netto etter linjerabatt og fordeles forholdsmessig på linjene
 * etter deres netto, med øreavrunding og rest til siste linje. MVA beregnes
 * alltid av netto etter begge rabatter. Ugyldige linjer avvises av
 * tjenestelaget før denne kalles; her konsentrerer vi oss om aritmetikken.
 */
export function calculateDocument(
  lines: RawLine[],
  fallbackVatRate: unknown = DEFAULT_VAT_RATE,
  options: DocumentOptions = {},
): CalculatedDocument {
  const fallbackRate = normalizeVatRate(fallbackVatRate);

  const staged = lines.map((line, index) => {
    const quantity = decimalOrNull(line.quantity) ?? new Prisma.Decimal(1);
    const unitPrice = decimalOrNull(line.unitPrice) ?? new Prisma.Decimal(0);
    const vatRate = new Prisma.Decimal(
      normalizeVatRate(line.vatRate, Number(fallbackRate)),
    );
    const discountPercent = normalizeDiscountPercent(line.discountPercent);
    const explicitDiscount = normalizeDiscountAmount(line.discountAmount);

    const gross = roundMoney(quantity.mul(unitPrice));
    const percentDiscount = roundMoney(gross.mul(discountPercent).div(100));
    let lineDiscount = roundMoney(percentDiscount.add(explicitDiscount));
    if (lineDiscount.isNegative()) lineDiscount = new Prisma.Decimal(0);
    if (gross.gt(0) && lineDiscount.gt(gross)) lineDiscount = gross;
    if (gross.lte(0)) lineDiscount = new Prisma.Decimal(0);
    const netBeforeDoc = gross.sub(lineDiscount);

    const taxRateId =
      typeof line.taxRateId === "string" && line.taxRateId.trim()
        ? line.taxRateId.trim()
        : null;
    const vatCode =
      typeof line.vatCode === "string" && line.vatCode.trim()
        ? line.vatCode.trim().toUpperCase()
        : null;

    return {
      index,
      description: line.description,
      quantity,
      unit: String(line.unit ?? "stk"),
      unitPrice,
      vatRate,
      discountPercent,
      discountAmount: explicitDiscount,
      lineDiscount,
      netBeforeDoc,
      taxRateId,
      vatCode,
    };
  });

  const netSubtotal = staged.reduce(
    (sum, line) => sum.add(line.netBeforeDoc),
    new Prisma.Decimal(0),
  );

  const docPercent = normalizeDiscountPercent(options.discountPercent);
  const docAmount = normalizeDiscountAmount(options.discountAmount);
  let documentDiscount = roundMoney(netSubtotal.mul(docPercent).div(100).add(docAmount));
  if (documentDiscount.isNegative()) documentDiscount = new Prisma.Decimal(0);
  if (documentDiscount.gt(netSubtotal)) documentDiscount = netSubtotal;

  const allocations = staged.map(() => new Prisma.Decimal(0));
  if (documentDiscount.gt(0) && netSubtotal.gt(0)) {
    let allocated = new Prisma.Decimal(0);
    let lastEligible = -1;
    staged.forEach((line, index) => {
      if (line.netBeforeDoc.lte(0)) return;
      let share = roundMoney(documentDiscount.mul(line.netBeforeDoc).div(netSubtotal));
      if (share.gt(line.netBeforeDoc)) share = line.netBeforeDoc;
      if (share.isNegative()) share = new Prisma.Decimal(0);
      allocations[index] = share;
      allocated = allocated.add(share);
      lastEligible = index;
    });
    const remainder = documentDiscount.sub(allocated);
    if (lastEligible >= 0 && !remainder.isZero()) {
      const current = allocations[lastEligible];
      const max = staged[lastEligible].netBeforeDoc;
      const next = current.add(remainder);
      if (next.lt(0)) allocations[lastEligible] = new Prisma.Decimal(0);
      else if (next.gt(max)) allocations[lastEligible] = max;
      else allocations[lastEligible] = next;
    }
  }

  const calculated: CalculatedLine[] = [];
  const breakdown = new Map<
    string,
    { rate: Prisma.Decimal; taxable: Prisma.Decimal; vat: Prisma.Decimal }
  >();
  let subtotal = new Prisma.Decimal(0);
  let discountTotal = new Prisma.Decimal(0);
  let vatTotal = new Prisma.Decimal(0);

  staged.forEach((line, index) => {
    const docShare = allocations[index];
    const lineTotal = roundMoney(line.netBeforeDoc.sub(docShare));
    const lineVat = roundMoney(lineTotal.mul(line.vatRate).div(100));
    const effectiveDiscount = roundMoney(line.lineDiscount.add(docShare));

    subtotal = subtotal.add(lineTotal);
    discountTotal = discountTotal.add(effectiveDiscount);
    vatTotal = vatTotal.add(lineVat);

    const rateKey = line.vatRate.toFixed(2);
    const bucket = breakdown.get(rateKey) ?? {
      rate: line.vatRate,
      taxable: new Prisma.Decimal(0),
      vat: new Prisma.Decimal(0),
    };
    bucket.taxable = bucket.taxable.add(lineTotal);
    bucket.vat = bucket.vat.add(lineVat);
    breakdown.set(rateKey, bucket);

    calculated.push({
      sortOrder: line.index,
      description: line.description,
      quantity: line.quantity.toFixed(2),
      unit: line.unit,
      unitPrice: line.unitPrice.toFixed(2),
      vatRate: line.vatRate.toFixed(2),
      discountPercent: line.discountPercent.toFixed(2),
      discountAmount: line.discountAmount.toFixed(2),
      lineDiscount: effectiveDiscount.toFixed(2),
      taxRateId: line.taxRateId,
      vatCode: line.vatCode,
      lineTotal: lineTotal.toFixed(2),
      lineVat: lineVat.toFixed(2),
    });
  });

  const roundedSubtotal = roundMoney(subtotal);
  const roundedDiscount = roundMoney(discountTotal);
  const roundedVat = roundMoney(vatTotal);
  const total = roundedSubtotal.add(roundedVat);
  const currency = normalizeCurrency(options.currency);
  const exchangeRate = normalizeExchangeRate(options.exchangeRate);
  const totalNok = roundMoney(total.mul(exchangeRate));

  const vatBreakdown: VatBreakdownEntry[] = [...breakdown.values()]
    .sort((a, b) => b.rate.comparedTo(a.rate))
    .map((entry) => ({
      vatRate: entry.rate.toFixed(2),
      taxableAmount: roundMoney(entry.taxable).toFixed(2),
      vatAmount: roundMoney(entry.vat).toFixed(2),
    }));

  return {
    lines: calculated,
    subtotal: roundedSubtotal.toFixed(2),
    discountTotal: roundedDiscount.toFixed(2),
    vatTotal: roundedVat.toFixed(2),
    total: total.toFixed(2),
    vatBreakdown,
    currency,
    exchangeRate: exchangeRate.toFixed(8),
    totalNok: totalNok.toFixed(2),
  };
}

export type InvoiceMoneyState = {
  total: Prisma.Decimal | string | number;
  paidTotal: Prisma.Decimal | string | number;
  creditedTotal: Prisma.Decimal | string | number;
  dueDate: Date | null;
  issueDate: Date | null;
};

export function invoiceOutstanding(invoice: InvoiceMoneyState): string {
  const total = new Prisma.Decimal(invoice.total);
  const paid = new Prisma.Decimal(invoice.paidTotal);
  const credited = new Prisma.Decimal(invoice.creditedTotal);
  const outstanding = total.sub(paid).sub(credited);
  return (outstanding.isNegative() ? new Prisma.Decimal(0) : outstanding).toFixed(2);
}

/**
 * Avleder fakturaens status fra beløp og forfall. `DRAFT` og `CREDITED` er
 * eksplisitte tilstander som ikke skal overskrives av en automatisk sweep.
 */
export function deriveInvoiceStatus(
  invoice: InvoiceMoneyState,
  current: string,
  today: Date,
): "SENT" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CREDITED" {
  if (current === "DRAFT") return "SENT";
  const total = new Prisma.Decimal(invoice.total);
  const credited = new Prisma.Decimal(invoice.creditedTotal);
  if (credited.greaterThanOrEqualTo(total)) return "CREDITED";

  const outstanding = new Prisma.Decimal(invoiceOutstanding(invoice));
  if (outstanding.lte(0)) return "PAID";
  if (invoice.dueDate && invoice.dueDate.getTime() < today.getTime()) {
    return "OVERDUE";
  }
  const paid = new Prisma.Decimal(invoice.paidTotal);
  return paid.gt(0) ? "PARTIALLY_PAID" : "SENT";
}

/** Beløp som fortsatt kan betales eller krediteres. */
export function payableAmount(invoice: InvoiceMoneyState): Prisma.Decimal {
  return new Prisma.Decimal(invoiceOutstanding(invoice));
}

/** Formaterer et beløp med to desimaler og norsk gruppering for visning. */
export function formatAmount(
  value: { toString(): string } | number | string | null | undefined,
  currency = "NOK",
): string {
  // Feltnivå-RBAC kan fjerne beløpet for en rolle uten tilgang. Da viser vi en
  // maske i stedet for å krasje på `null.toString()`.
  if (value === null || value === undefined) return "••••";
  const number = Number(value.toString());
  if (!Number.isFinite(number)) return "";
  return new Intl.NumberFormat("nb-NO", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(number);
}
