"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";

type Row = {
  key: number;
  description: string;
  quantity: string;
  unitPrice: string;
  vatRate: string;
  purchaseOrderLineId: string;
};

export default function InvoiceLinesEditor({
  labels,
  poLineOptions,
  initialRows,
}: {
  labels: {
    description: string;
    quantity: string;
    unitPrice: string;
    vatRate: string;
    poLine: string;
    choosePoLine: string;
    addLine: string;
    removeLine: string;
  };
  poLineOptions: Array<{ id: string; label: string }>;
  initialRows?: Array<{
    description: string;
    quantity: string;
    unitPrice: string;
    vatRate: string;
    purchaseOrderLineId: string;
  }>;
}) {
  const startRows =
    initialRows && initialRows.length > 0
      ? initialRows
      : [
          {
            description: "",
            quantity: "1",
            unitPrice: "",
            vatRate: "25",
            purchaseOrderLineId: "",
          },
        ];
  const [rows, setRows] = useState<Row[]>(
    startRows.map((row, index) => ({ key: index + 1, ...row })),
  );
  const [nextKey, setNextKey] = useState(startRows.length + 1);

  function updateRow(key: number, field: keyof Row, value: string) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, [field]: value } : row)),
    );
  }

  return (
    <div className="grid gap-2">
      {rows.map((row) => (
        <div
          key={row.key}
          className="grid gap-2 sm:grid-cols-[2fr_5rem_7rem_5rem_10rem_auto]"
        >
          <Input
            name="lineDescription"
            value={row.description}
            onChange={(event) => updateRow(row.key, "description", event.target.value)}
            placeholder={labels.description}
            aria-label={labels.description}
            required
          />
          <Input
            name="lineQuantity"
            type="number"
            step="0.001"
            min="0.001"
            value={row.quantity}
            onChange={(event) => updateRow(row.key, "quantity", event.target.value)}
            placeholder={labels.quantity}
            aria-label={labels.quantity}
            required
          />
          <Input
            name="lineUnitPrice"
            type="number"
            step="0.01"
            min="0"
            value={row.unitPrice}
            onChange={(event) => updateRow(row.key, "unitPrice", event.target.value)}
            placeholder={labels.unitPrice}
            aria-label={labels.unitPrice}
            required
          />
          <Input
            name="lineVatRate"
            type="number"
            step="0.01"
            min="0"
            max="100"
            value={row.vatRate}
            onChange={(event) => updateRow(row.key, "vatRate", event.target.value)}
            placeholder={labels.vatRate}
            aria-label={labels.vatRate}
          />
          <Select
            name="linePurchaseOrderLineId"
            value={row.purchaseOrderLineId}
            onChange={(event) =>
              updateRow(row.key, "purchaseOrderLineId", event.target.value)
            }
            aria-label={labels.poLine}
          >
            <option value="">{labels.choosePoLine}</option>
            {poLineOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
          <button
            type="button"
            className={buttonClassName({ variant: "ghost", size: "sm" })}
            onClick={() =>
              setRows((current) =>
                current.length > 1
                  ? current.filter((item) => item.key !== row.key)
                  : current,
              )
            }
            disabled={rows.length === 1}
          >
            {labels.removeLine}
          </button>
        </div>
      ))}
      <button
        type="button"
        className={`${buttonClassName({ variant: "secondary", size: "sm" })} justify-self-start`}
        onClick={() => {
          setRows((current) => [
            ...current,
            {
              key: nextKey,
              description: "",
              quantity: "1",
              unitPrice: "",
              vatRate: "25",
              purchaseOrderLineId: "",
            },
          ]);
          setNextKey((key) => key + 1);
        }}
      >
        {labels.addLine}
      </button>
    </div>
  );
}
