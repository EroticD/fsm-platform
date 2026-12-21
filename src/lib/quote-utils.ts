import { Prisma } from "@prisma/client";
import { roundMoney, type VatBreakdownEntry } from "@/lib/billing";

/**
 * Oppsummerer MVA per sats fra lagrede linjer. Brukes av tjenestelaget, UI,
 * API og PDF slik at alle viser samme satsvise spesifikasjon.
 */
export function vatBreakdownFromLines(
  lines: Array<{
    vatRate: { toString(): string } | number | string;
    lineTotal?: { toString(): string } | number | string | null;
    lineVat?: { toString(): string } | number | string | null;
  }>,
): VatBreakdownEntry[] {
  const buckets = new Map<
    string,
    { rate: Prisma.Decimal; taxable: Prisma.Decimal; vat: Prisma.Decimal }
  >();
  for (const line of lines) {
    const rate = new Prisma.Decimal(line.vatRate?.toString() ?? 0);
    const key = rate.toFixed(2);
    const bucket = buckets.get(key) ?? {
      rate,
      taxable: new Prisma.Decimal(0),
      vat: new Prisma.Decimal(0),
    };
    bucket.taxable = bucket.taxable.add(
      new Prisma.Decimal(line.lineTotal?.toString() ?? 0),
    );
    bucket.vat = bucket.vat.add(new Prisma.Decimal(line.lineVat?.toString() ?? 0));
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .sort((a, b) => b.rate.comparedTo(a.rate))
    .map((entry) => ({
      vatRate: entry.rate.toFixed(2),
      taxableAmount: roundMoney(entry.taxable).toFixed(2),
      vatAmount: roundMoney(entry.vat).toFixed(2),
    }));
}
