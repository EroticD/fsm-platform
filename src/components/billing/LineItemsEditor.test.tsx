import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import LineItemsEditor from "./LineItemsEditor";

const labels = {
  lineFormat: "Linje §",
  description: "Beskrivelse",
  quantity: "Antall",
  unit: "Enhet",
  unitPrice: "Pris",
  vatRate: "MVA %",
  add: "Legg til linje",
  remove: "Fjern",
  discountPercent: "Rabatt %",
  discountAmount: "Rabatt",
};

describe("LineItemsEditor", () => {
  it("virker uten taxRates og sender rabattfelter i skjult JSON", () => {
    const html = renderToStaticMarkup(
      createElement(LineItemsEditor, {
        labels,
        initialLines: [
          {
            description: "Arbeid",
            quantity: "2",
            unit: "stk",
            unitPrice: "100",
            vatRate: "25",
          },
        ],
      }),
    );

    expect(html).toContain('name="lines"');
    expect(html).toContain("discountPercent");
    expect(html).toContain("discountAmount");
    expect(html).toContain("Rabatt %");
    expect(html).toContain("Rabatt");
    // Uten taxRates vises tallfeltet for MVA-sats, ikke en select.
    expect(html).not.toContain("<select");
  });

  it("bruker eksisterende rabatt- og MVA-verdier når de finnes", () => {
    const html = renderToStaticMarkup(
      createElement(LineItemsEditor, {
        labels,
        initialLines: [
          {
            description: "Arbeid",
            quantity: "1",
            unit: "stk",
            unitPrice: "100",
            vatRate: "15",
            discountPercent: "10",
            discountAmount: "5",
            taxRateId: "tax-15",
          },
        ],
      }),
    );

    expect(html).toContain("10");
    expect(html).toContain("5");
    expect(html).toContain("tax-15");
  });

  it("viser MVA-satsvalg fra taxRates når prop finnes", () => {
    const html = renderToStaticMarkup(
      createElement(LineItemsEditor, {
        labels,
        initialLines: [
          {
            description: "Arbeid",
            quantity: "1",
            unit: "stk",
            unitPrice: "100",
            vatRate: "25",
          },
        ],
        taxRates: [
          { id: "tax-25", code: "NO25", name: "MVA 25 %", rate: "25" },
          { id: "tax-15", code: "NO15", name: "MVA 15 %", rate: 15 },
        ],
      }),
    );

    expect(html).toContain("<select");
    expect(html).toContain('data-line-tax-rate="0"');
    expect(html).toContain('value="tax-25"');
    expect(html).toContain("NO25 – MVA 25 % (25 %)");
    expect(html).toContain("NO15 – MVA 15 % (15 %)");
  });
});
