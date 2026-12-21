"use client";

import { useState } from "react";
import Icon from "@/components/icons";
import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";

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
          <legend className="type-eyebrow px-1 text-[var(--muted,#62685f)]">
            {labels.lineFormat.replace("§", String(index + 1))}
          </legend>
          <div className="grid gap-2 sm:grid-cols-12">
            <Field label={labels.description} className="sm:col-span-5" required>
              <Input
                value={line.description}
                onChange={(event) => update(index, "description", event.target.value)}
                maxLength={200}
                required
              />
            </Field>
            <Field label={labels.quantity} className="sm:col-span-2" required>
              <Input
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                value={line.quantity}
                onChange={(event) => update(index, "quantity", event.target.value)}
                required
              />
            </Field>
            <Field label={labels.unit} className="sm:col-span-2">
              <Input
                value={line.unit}
                onChange={(event) => update(index, "unit", event.target.value)}
                maxLength={120}
              />
            </Field>
            <Field label={labels.unitPrice} className="sm:col-span-2" required>
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={line.unitPrice}
                onChange={(event) => update(index, "unitPrice", event.target.value)}
                required
              />
            </Field>
            <Field
              label={labels.vatRate}
              className="sm:col-span-1"
              required={!hasTaxRates}
            >
              {hasTaxRates ? (
                <Select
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
                >
                  <option value="">—</option>
                  {taxRates!.map((rate) => (
                    <option key={rate.id} value={rate.id}>
                      {rate.code ? `${rate.code} – ` : ""}
                      {rate.name} ({rate.rate} %)
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="0.01"
                  value={line.vatRate}
                  onChange={(event) => update(index, "vatRate", event.target.value)}
                  required
                />
              )}
            </Field>
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-12">
            <Field
              label={labels.discountPercent ?? "Rabatt %"}
              className="sm:col-span-3"
            >
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                max="100"
                step="0.01"
                value={line.discountPercent ?? "0"}
                onChange={(event) =>
                  update(index, "discountPercent", event.target.value)
                }
              />
            </Field>
            <Field
              label={labels.discountAmount ?? "Rabatt"}
              className="sm:col-span-3"
            >
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={line.discountAmount ?? ""}
                onChange={(event) =>
                  update(index, "discountAmount", event.target.value)
                }
              />
            </Field>
            <div className="flex items-end justify-end sm:col-span-6">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => remove(index)}
                disabled={lines.length === 1}
              >
                <Icon name="trash" className="h-4 w-4" />
                {labels.remove}
              </Button>
            </div>
          </div>
        </fieldset>
      ))}
      <Button type="button" variant="secondary" onClick={add}>
        <Icon name="plus" className="h-4 w-4" />
        {labels.add}
      </Button>
    </div>
  );
}
