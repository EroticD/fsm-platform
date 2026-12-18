"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";

type Row = {
  key: number;
  itemId: string;
  locationId: string;
  quantity: string;
  unitCost: string;
};

export default function ReturnLinesEditor({
  labels,
  items,
  locations,
}: {
  labels: {
    item: string;
    chooseItem: string;
    location: string;
    chooseLocation: string;
    quantity: string;
    unitCost: string;
    addLine: string;
    removeLine: string;
  };
  items: Array<{ id: string; sku: string; name: string }>;
  locations: Array<{ id: string; name: string }>;
}) {
  const defaultLocation = locations[0]?.id ?? "";
  const [rows, setRows] = useState<Row[]>([
    {
      key: 1,
      itemId: items[0]?.id ?? "",
      locationId: defaultLocation,
      quantity: "1",
      unitCost: "0",
    },
  ]);
  const [nextKey, setNextKey] = useState(2);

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
          className="grid gap-2 sm:grid-cols-[2fr_2fr_6rem_7rem_auto]"
        >
          <Select
            name="lineItemId"
            value={row.itemId}
            onChange={(event) => updateRow(row.key, "itemId", event.target.value)}
            aria-label={labels.item}
            required
          >
            <option value="">{labels.chooseItem}</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} · {item.name}
              </option>
            ))}
          </Select>
          <Select
            name="lineLocationId"
            value={row.locationId}
            onChange={(event) =>
              updateRow(row.key, "locationId", event.target.value)
            }
            aria-label={labels.location}
            required
          >
            <option value="">{labels.chooseLocation}</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </Select>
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
            name="lineUnitCost"
            type="number"
            step="0.01"
            min="0"
            value={row.unitCost}
            onChange={(event) => updateRow(row.key, "unitCost", event.target.value)}
            placeholder={labels.unitCost}
            aria-label={labels.unitCost}
          />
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
              itemId: items[0]?.id ?? "",
              locationId: defaultLocation,
              quantity: "1",
              unitCost: "0",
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
