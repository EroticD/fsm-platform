import { describe, expect, it } from "vitest";
import inventoryNb from "../../../../messages/fragments/inventory.nb.json";
import inventoryEn from "../../../../messages/fragments/inventory.en.json";
import inventoryPl from "../../../../messages/fragments/inventory.pl.json";
import inventoryDe from "../../../../messages/fragments/inventory.de.json";
import stockCountNb from "../../../../messages/fragments/stock-count-ui.nb.json";
import stockCountEn from "../../../../messages/fragments/stock-count-ui.en.json";
import stockCountPl from "../../../../messages/fragments/stock-count-ui.pl.json";
import stockCountDe from "../../../../messages/fragments/stock-count-ui.de.json";

const inventory = {
  nb: inventoryNb,
  en: inventoryEn,
  pl: inventoryPl,
  de: inventoryDe,
};
const stockCountUi = {
  nb: stockCountNb,
  en: stockCountEn,
  pl: stockCountPl,
  de: stockCountDe,
};

function flatten(value: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object") return out;
  for (const [key, child] of Object.entries(value)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (child && typeof child === "object" && !Array.isArray(child)) {
      Object.assign(out, flatten(child, full));
    } else if (typeof child === "string") {
      out[full] = child;
    }
  }
  return out;
}

describe("stock-count-ui fragment", () => {
  it("har samme nøkler og verdier som de eldre inventory.stockCount-nøklene", () => {
    for (const locale of ["nb", "en", "pl", "de"] as const) {
      const next = flatten(stockCountUi[locale].stockCountUi);
      expect(Object.keys(next).length).toBeGreaterThan(0);
      for (const [path, value] of Object.entries(next)) {
        const legacyKey = `inventory.stockCount.${path}`;
        const legacy = flatten(inventory[locale]);
        expect(legacy[legacyKey], legacyKey).toBe(value);
      }
    }
  });
});
