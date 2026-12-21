"use client";

import { useState } from "react";
import Icon from "@/components/icons";

export type EditableLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  vatRate: string;
  discountPercent?: string;
  discountAmount?: string;
  taxRateId?: string;
};

export type TaxRateOption = {
  id: string;
  code?: string | null;
  name: string;
  rate: string | number;
};

const EMPTY_LINE: EditableLine = {
  description: "",
  quantity: "1",
  unit: "stk",
  unitPrice: "",
  vatRate: "25",
  discountPercent: "0",
  discountAmount: "",
  taxRateId: "",
};

const INPUT =
  "min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm";

/**
 * Redigerbare linjer for tilbud og fakturaer. Komponenten sender én skjult
 * JSON-verdi til server-handlingen; tjenestelaget regner alltid beløpene på
 * nytt og stoler ikke på det klienten viser.
 *
 * `taxRates` er valgfri: når den mangler vises det vanlige tallfeltet for
 * MVA-sats, slik at eldre skjemaer virker uendret. Rabattfeltene er også
 * valgfrie (standard 0 / tomt).
 */
export type LineEditorLabels = {
  /** Mal med «§» der linjenummeret skal inn, f.eks. «Linje §». */
  lineFormat: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  vatRate: string;
  add: string;
  remove: string;
  discountPercent?: string;
  discountAmount?: string;
};

function withDefaults(line: EditableLine): EditableLine {
  return {
    ...line,
    discountPercent: line.discountPercent ?? "0",
    discountAmount: line.discountAmount ?? "",
    taxRateId: line.taxRateId ?? "",
  };
}

export default function LineItemsEditor({
  labels,
  initialLines,
  vatRate = "25",
  taxRates,
}: {
  labels: LineEditorLabels;
  initialLines: EditableLine[];
  vatRate?: string;
  taxRates?: TaxRateOption[];
}) {
  const [lines, setLines] = useState<EditableLine[]>(
    initialLines.length > 0
      ? initialLines.map(withDefaults)
      : [{ ...EMPTY_LINE, vatRate }],
  );

  const update = (index: number, key: keyof EditableLine, value: string) => {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, [key]: value } : line)),
    );
  };

  const patch = (index: number, values: Partial<EditableLine>) => {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...values } : line)),
    );
  };

  const add = () => {
    setLines((current) => [...current, { ...EMPTY_LINE, vatRate }]);
  };

  const remove = (index: number) => {
    setLines((current) =>
      current.length === 1 ? current : current.filter((_, i) => i !== index),
    );
  };

  const hasTaxRates = Array.isArray(taxRates) && taxRates.length > 0;

  const selectedTaxRateId = (line: EditableLine): string => {
    if (line.taxRateId) return line.taxRateId;
    if (!hasTaxRates) return "";
    const lineRate = Number(String(line.vatRate).replace(",", "."));
    const match = taxRates!.find((rate) => Number(rate.rate) === lineRate);
    return match?.id ?? "";
  };

  return (
    <div className="space-y-3">
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {lines.map((line, index) => (
        <fieldset
          key={index}
          className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3"
        >
          <legend className="px-1 text-xs font-black uppercase tracking-wide text-[var(--muted,#62685f)]">
            {labels.lineFormat.replace("§", String(index + 1))}
          </legend>
          <div className="grid gap-2 sm:grid-cols-12">
            <label className="sm:col-span-5">
              <span className="mb-1 block text-xs font-bold">
                {labels.description}
              </span>
              <input
                value={line.description}
                onChange={(event) => update(index, "description", event.target.value)}
                className={INPUT}
                maxLength={200}
                required
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-bold">
                {labels.quantity}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={line.quantity}
                onChange={(event) => update(index, "quantity", event.target.value)}
                className={INPUT}
                required
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-bold">{labels.unit}</span>
              <input
                value={line.unit}
                onChange={(event) => update(index, "unit", event.target.value)}
                className={INPUT}
                maxLength={120}
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-bold">
                {labels.unitPrice}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={line.unitPrice}
                onChange={(event) => update(index, "unitPrice", event.target.value)}
                className={INPUT}
                required
              />
            </label>
            <label className="sm:col-span-1">
              <span className="mb-1 block text-xs font-bold">{labels.vatRate}</span>
              {hasTaxRates ? (
                <select
                  aria-label={labels.vatRate}
                  data-line-tax-rate={index}
                  value={selectedTaxRateId(line)}
                  onChange={(event) => {
                    const selected = taxRates!.find(
                      (rate) => rate.id === event.target.value,
                    );
                    patch(index, {
                      taxRateId: event.target.value,
                      vatRate: selected ? String(selected.rate) : line.vatRate,
                    });
                  }}
                  className={INPUT}
                >
                  <option value="">—</option>
                  {taxRates!.map((rate) => (
                    <option key={rate.id} value={rate.id}>
                      {rate.code ? `${rate.code} – ` : ""}
                      {rate.name} ({rate.rate} %)
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.01"
                  value={line.vatRate}
                  onChange={(event) => update(index, "vatRate", event.target.value)}
                  className={INPUT}
                  required
                />
              )}
            </label>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-12">
            <label className="sm:col-span-3">
              <span className="mb-1 block text-xs font-bold">
                {labels.discountPercent ?? "Rabatt %"}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.01"
                value={line.discountPercent ?? "0"}
                onChange={(event) =>
                  update(index, "discountPercent", event.target.value)
                }
                className={INPUT}
              />
            </label>
            <label className="sm:col-span-3">
              <span className="mb-1 block text-xs font-bold">
                {labels.discountAmount ?? "Rabatt"}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={line.discountAmount ?? ""}
                onChange={(event) =>
                  update(index, "discountAmount", event.target.value)
                }
                className={INPUT}
              />
            </label>
            <div className="flex items-end justify-end sm:col-span-6">
              <button
                type="button"
                onClick={() => remove(index)}
                disabled={lines.length === 1}
                className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[var(--line,#dedcd1)] px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Icon name="trash" className="h-4 w-4" />
                {labels.remove}
              </button>
            </div>
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        onClick={add}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold"
      >
        <Icon name="plus" className="h-4 w-4" />
        {labels.add}
      </button>
    </div>
  );
}
