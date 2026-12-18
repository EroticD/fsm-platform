import { PDFParse } from "pdf-parse";
import { describe, expect, it } from "vitest";
import { renderReportBuilderPdf } from "./report-builder-pdf";
import type { ReportData } from "./report-builder";

function sampleReport(): ReportData {
  return {
    name: "Månedsrapport",
    description: "Omsetning og oppdrag",
    sections: ["revenue", "orders"],
    filters: {
      from: "2026-11-01",
      to: "2026-11-30",
      departmentId: null,
      customerId: null,
      technicianId: null,
      departmentName: "Hovedavdeling",
    },
    options: { departments: [], customers: [], technicians: [] },
    metrics: [
      { id: "revenue.estimated", section: "revenue", value: null, unit: "money", masked: true },
      { id: "revenue.actual", section: "revenue", value: 150_000, unit: "money", masked: false },
      { id: "orders.total", section: "orders", value: 12, unit: "count", masked: false },
    ],
    redactedFields: ["revenue.estimatedRevenueOre"],
  };
}

async function textOf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

describe("renderReportBuilderPdf", () => {
  it("rendrer norske etiketter, maskerte felt og unngår rå tall", async () => {
    const buffer = await renderReportBuilderPdf(sampleReport(), { locale: "nb" });
    expect(buffer.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = await textOf(buffer);
    expect(text).toContain("Månedsrapport");
    expect(text).toContain("Omsetning");
    expect(text).toContain("Estimert omsetning");
    expect(text).toContain("••••");
    expect(text).toContain("1 500,00");
    expect(text).toContain("12");
    expect(text).not.toContain("1000.00");
  });

  it("bytter til engelske etiketter for en", async () => {
    const buffer = await renderReportBuilderPdf(sampleReport(), { locale: "en" });
    const text = await textOf(buffer);
    expect(text).toContain("Revenue");
    expect(text).toContain("Estimated revenue");
    expect(text).toContain("Work orders");
    expect(text).toContain("••••");
  });
});
