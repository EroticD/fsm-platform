import { describe, expect, it } from "vitest";
import {
  buildReportCsv,
  buildReportData,
  canRunReportRole,
  formatReportMetricCsv,
  normalizeReportDefinitionInput,
  normalizeReportFilters,
  normalizeReportSections,
  reportBuilderFileName,
  type ReportData,
  type ReportMetric,
} from "./report-builder";
import {
  redactProfitability,
  summarizeProfitability,
  type BiOrder,
  type BiSummary,
} from "./bi";
import { FIELD_POLICY_MATRIX } from "./field-rbac";

const BASE_FILTERS = {
  from: "2026-11-01",
  to: "2026-11-30",
  departmentId: null,
  customerId: null,
  technicianId: null,
};

function sampleOrder(): BiOrder {
  return {
    id: "wo-1",
    reference: "O-1",
    title: "Service",
    status: "COMPLETED",
    scheduledFor: new Date("2026-11-02T00:00:00.000Z"),
    departmentId: "dep-a",
    departmentName: "Hovedavdeling",
    customerId: "cust-1",
    customerName: "Kunde AS",
    technicians: [{ id: "tech-1", name: "Ola Montør" }],
    visits: [
      {
        startsAt: new Date("2026-11-02T08:00:00.000Z"),
        status: "DONE",
        enRouteAt: new Date("2026-11-02T08:00:00.000Z"),
        onSiteAt: new Date("2026-11-02T08:10:00.000Z"),
        doneAt: new Date("2026-11-02T09:10:00.000Z"),
        travelFromEndedAt: new Date("2026-11-02T09:25:00.000Z"),
        technicianIds: ["tech-1"],
      },
    ],
    reportStatuses: ["GODKJENT"],
    deviationRemediation: false,
    priceItems: [{ code: "TIME", unit: "time", amount: "1000.00" }],
  };
}

function sampleSummary(): BiSummary {
  return summarizeProfitability({
    orders: [sampleOrder()],
    staff: [
      { id: "tech-1", name: "Ola Montør", departmentId: "dep-a", availability: [] },
    ],
    capacityPlans: [],
    businessHours: [],
    filters: BASE_FILTERS,
    options: {
      departments: [{ id: "dep-a", name: "Hovedavdeling" }],
      customers: [{ id: "cust-1", name: "Kunde AS" }],
      technicians: [{ id: "tech-1", name: "Ola Montør" }],
    },
    costRateOrePerHour: 50_000,
    invoicingEnabled: true,
    invoices: [
      {
        id: "inv-1",
        workOrderId: "wo-1",
        issueDate: new Date("2026-11-05T00:00:00.000Z"),
        subtotalOre: 150_000,
        creditedNetOre: 0,
        status: "SENT",
      },
    ],
  });
}

function metric(report: ReportData, id: string): ReportMetric {
  const found = report.metrics.find((entry) => entry.id === id);
  if (!found) throw new Error(`missing metric ${id}`);
  return found;
}

describe("normalizeReportDefinitionInput", () => {
  it("normaliserer navn, seksjoner, filtere og roller", () => {
    const result = normalizeReportDefinitionInput({
      name: "  Månedsrapport  ",
      description: "  Omsetning og timer  ",
      sections: ["orders", "revenue", "orders"],
      filters: { fra: "2026-10-01", til: "2026-10-31", avdeling: "dep-a" },
      allowedRoles: ["office", "ADMIN", "admin"],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.name).toBe("Månedsrapport");
    expect(result.data.description).toBe("Omsetning og timer");
    // Kanonisk rekkefølge, duplikater fjernet.
    expect(result.data.sections).toEqual(["revenue", "orders"]);
    expect(result.data.filters).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
      departmentId: "dep-a",
      customerId: null,
      technicianId: null,
    });
    expect(result.data.allowedRoles).toEqual(["ADMIN", "OFFICE"]);
  });

  it("avviser ugyldig navn, seksjoner, periode og roller", () => {
    const valid = {
      name: "Rapport",
      sections: ["revenue"],
    };
    expect(normalizeReportDefinitionInput({ ...valid, name: "" }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, name: "x".repeat(81) }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, name: "a\nb" }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, sections: [] }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, sections: ["ukjent"] }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, sections: "revenue" }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, sections: ["revenue", 3] }).ok).toBe(false);
    expect(
      normalizeReportDefinitionInput({ ...valid, description: "x".repeat(301) }).ok,
    ).toBe(false);
    expect(
      normalizeReportDefinitionInput({
        ...valid,
        filters: { from: "2026-01-01", to: "2027-12-31" },
      }).ok,
    ).toBe(false);
    expect(
      normalizeReportDefinitionInput({
        ...valid,
        filters: { from: "2026-11-30", to: "2026-11-01" },
      }).ok,
    ).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, allowedRoles: "ADMIN" }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, allowedRoles: ["drop table"] }).ok).toBe(false);
    expect(normalizeReportDefinitionInput({ ...valid, allowedRoles: [123] }).ok).toBe(false);
    expect(
      normalizeReportDefinitionInput({
        ...valid,
        allowedRoles: Array.from({ length: 11 }, (_, i) => `ROLE${i}`),
      }).ok,
    ).toBe(false);
    expect(normalizeReportDefinitionInput(null).ok).toBe(false);
  });

  it("normaliserer seksjonsliste til kanonisk rekkefølge", () => {
    expect(normalizeReportSections(["expenses", "revenue"])).toEqual([
      "revenue",
      "expenses",
    ]);
    expect(normalizeReportSections([])).toBeNull();
    expect(normalizeReportSections(["nope"])).toBeNull();
  });
});

describe("normalizeReportFilters", () => {
  it("godtar både kanoniske og norske nøkler", () => {
    const result = normalizeReportFilters({
      fra: "2026-11-01",
      til: "2026-11-15",
      kunde: "cust-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toMatchObject({
      from: "2026-11-01",
      to: "2026-11-15",
      departmentId: null,
      customerId: "cust-1",
      technicianId: null,
    });
  });

  it("avviser array og ugyldige datoer", () => {
    expect(normalizeReportFilters([]).ok).toBe(false);
    expect(normalizeReportFilters({ from: "2026-13-01" }).ok).toBe(false);
  });
});

describe("canRunReportRole", () => {
  it("tom liste slipper alle autoriserte roller gjennom", () => {
    expect(canRunReportRole("OFFICE", [])).toBe(true);
    expect(canRunReportRole("ADMIN", [])).toBe(true);
  });

  it("begrenser til rollene som står i listen", () => {
    expect(canRunReportRole("OFFICE", ["ADMIN", "OFFICE"])).toBe(true);
    expect(canRunReportRole("ADMIN", ["OFFICE"])).toBe(false);
    expect(canRunReportRole("TECHNICIAN", ["OFFICE"])).toBe(false);
  });
});

describe("buildReportData", () => {
  it("bygger bare valgte seksjoner med eksisterende BI-tall", () => {
    const summary = sampleSummary();
    const report = buildReportData({
      summary,
      sections: ["revenue", "costs", "margin", "hours", "orders", "invoices"],
      name: "Månedsrapport",
    });

    expect(report.sections).toEqual([
      "revenue",
      "costs",
      "margin",
      "hours",
      "orders",
      "invoices",
    ]);
    expect(report.metrics.every((entry) => entry.section !== "expenses")).toBe(true);
    expect(metric(report, "revenue.estimated").value).toBe(100_000);
    expect(metric(report, "revenue.actual").value).toBe(150_000);
    expect(metric(report, "revenue.actualAvailable").value).toBe(1);
    expect(metric(report, "costs.estimated").value).toBe(summary.revenue.estimatedCostOre);
    expect(metric(report, "margin.estimated").value).toBe(summary.revenue.estimatedProfitOre);
    expect(metric(report, "hours.work").value).toBe(60);
    expect(metric(report, "hours.total").value).toBe(85);
    expect(metric(report, "orders.total").value).toBe(1);
    expect(metric(report, "orders.completed").value).toBe(1);
    expect(metric(report, "orders.completionRate").value).toBe(100);
    expect(metric(report, "invoices.count").value).toBe(1);
    expect(metric(report, "invoices.orders").value).toBe(1);
    expect(report.redactedFields).toEqual([]);
  });

  it("maskerer beløp når feltpolicyen skjuler dem og lekker aldri rå tall", () => {
    const masked = redactProfitability(
      { id: "tech-1", role: "TECHNICIAN", isActive: true },
      sampleSummary(),
      {},
      FIELD_POLICY_MATRIX,
    );
    const report = buildReportData({
      summary: masked,
      sections: ["revenue", "costs", "margin", "orders"],
    });

    for (const id of ["revenue.estimated", "revenue.actual", "costs.estimated", "margin.estimated"]) {
      const entry = metric(report, id);
      expect(entry.masked).toBe(true);
      expect(entry.value).toBeNull();
    }
    // Ikke-beløpsfelter er fortsatt synlige.
    expect(metric(report, "revenue.actualAvailable").masked).toBe(false);
    expect(metric(report, "orders.total").value).toBe(1);
    expect(JSON.stringify(report.metrics)).not.toContain("100000");
    expect(JSON.stringify(report.metrics)).not.toContain("150000");
  });

  it("maskerer utleggsbeløp når payrollAmounts er maskert", () => {
    const report = buildReportData({
      summary: sampleSummary(),
      sections: ["expenses"],
      expenses: { available: true, count: 3, amountOre: 123_400, vatOre: 24_680 },
      expensesMasked: true,
    });

    expect(metric(report, "expenses.available").value).toBe(1);
    expect(metric(report, "expenses.count").value).toBe(3);
    expect(metric(report, "expenses.amount").masked).toBe(true);
    expect(metric(report, "expenses.amount").value).toBeNull();
    expect(metric(report, "expenses.vat").masked).toBe(true);
    expect(report.redactedFields).toContain("expenses.amount");
    expect(report.redactedFields).toContain("expenses.vat");
    expect(JSON.stringify(report.metrics)).not.toContain("123400");
  });

  it("viser utleggsbeløp når feltpolicyen tillater det", () => {
    const report = buildReportData({
      summary: sampleSummary(),
      sections: ["expenses"],
      expenses: { available: true, count: 3, amountOre: 123_400, vatOre: 24_680 },
      expensesMasked: false,
    });
    expect(metric(report, "expenses.amount").masked).toBe(false);
    expect(metric(report, "expenses.amount").value).toBe(123_400);
    expect(metric(report, "expenses.vat").value).toBe(24_680);
  });

  it("markerer utlegg utilgjengelig når modulen er av", () => {
    const report = buildReportData({
      summary: sampleSummary(),
      sections: ["expenses"],
      expenses: null,
    });
    expect(metric(report, "expenses.available").value).toBe(0);
    expect(metric(report, "expenses.count").value).toBe(0);
    expect(metric(report, "expenses.amount").value).toBeNull();
    expect(metric(report, "expenses.amount").masked).toBe(false);
  });
});

describe("formatReportMetricCsv", () => {
  it("formaterer hver enhet og maskerte verdier", () => {
    const base = { id: "x", section: "revenue" as const };
    expect(formatReportMetricCsv({ ...base, unit: "money", value: 123_450, masked: false })).toBe("1234.50");
    expect(formatReportMetricCsv({ ...base, unit: "minutes", value: 90, masked: false })).toBe("1.50");
    expect(formatReportMetricCsv({ ...base, unit: "percent", value: 42.46, masked: false })).toBe("42.5");
    expect(formatReportMetricCsv({ ...base, unit: "count", value: 7, masked: false })).toBe("7");
    expect(formatReportMetricCsv({ ...base, unit: "flag", value: 1, masked: false })).toBe("ja");
    expect(formatReportMetricCsv({ ...base, unit: "flag", value: 0, masked: false })).toBe("nei");
    expect(formatReportMetricCsv({ ...base, unit: "money", value: null, masked: false })).toBe("");
    expect(formatReportMetricCsv({ ...base, unit: "money", value: null, masked: true })).toBe("••••");
  });
});

describe("buildReportCsv", () => {
  it("lager BOM, semikolon-CSV og masker verdier uten å lekke tall", () => {
    const masked = redactProfitability(
      { id: "tech-1", role: "TECHNICIAN", isActive: true },
      sampleSummary(),
      {},
      FIELD_POLICY_MATRIX,
    );
    const report = buildReportData({
      summary: masked,
      sections: ["revenue", "orders"],
      name: 'Test "semi";navn',
    });
    const csv = buildReportCsv(report);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Omsetning";"revenue.estimated"');
    expect(csv).toContain('"Test ""semi"";navn"');
    expect(csv).toContain('"••••"');
    expect(csv).toContain('"orders.total"');
    expect(csv).toContain('"1"');
    expect(csv).not.toContain("1000.00");
    expect(csv).not.toContain("1500.00");
  });

  it("skriver tall med punktum-desimaler og riktig enhetskolonne", () => {
    const report = buildReportData({
      summary: sampleSummary(),
      sections: ["revenue", "hours", "invoices"],
    });
    const csv = buildReportCsv(report);
    expect(csv).toContain('"Omsetning";"revenue.estimated";"Estimert omsetning";"1000.00";"NOK";"nei"');
    expect(csv).toContain('"Timer";"hours.work";"Arbeidstimer";"1.00";"timer";"nei"');
    expect(csv).toContain('"Omsetning";"revenue.actualAvailable";"Faktisk omsetning tilgjengelig";"ja";"ja/nei";"nei"');
  });
});

describe("reportBuilderFileName", () => {
  it("lager et trygt filnavn med translitterering", () => {
    const report = buildReportData({
      summary: sampleSummary(),
      sections: ["revenue"],
      name: "Økonomi / Årsrapport æ",
    });
    expect(reportBuilderFileName(report, "csv")).toBe(
      "rapportbygger-okonomi-arsrapport-ae-2026-11-01-2026-11-30.csv",
    );
    expect(reportBuilderFileName({ ...report, name: null }, "pdf")).toBe(
      "rapportbygger-rapport-2026-11-01-2026-11-30.pdf",
    );
  });
});
