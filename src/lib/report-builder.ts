// i18n-ignore-file: CSV-kolonner, filnavn og metrikk-nøkler er filformat/data,
// ikke UI-tekst. Grensesnittet oversetter med `reportBuilder.*`-nøklene.
/**
 * Ren rapportbygger-logikk for BI-01.
 *
 * Modulen er bevisst uten databaseavhengigheter. Serverlaget gjenbruker
 * `summarizeProfitability`-resultatet fra `src/lib/bi.ts` (allerede maskert av
 * feltpolicyen) og sender det inn hit. Da kan seksjonsvalg, validering,
 * tallformatering, CSV og filnavn testes uten database eller nettleser, og
 * eksporten bruker nøyaktig samme tallgrunnlag som forhåndsvisningen.
 *
 * En rapportdefinisjon består av et navn, en liste valgbare seksjoner,
 * normaliserte filtere og en valgfri `allowedRoles`-liste. Tom `allowedRoles`
 * betyr at alle med grunnleggende BI-tilgang (kontor/admin med `reports.view`)
 * kan kjøre rapporten; en ikke-tom liste begrenser den ytterligere og håndheves
 * server-side.
 */

import { normalizeBiFilters, type BiFilterInput, type BiFilters, type BiOptions, type BiSummary } from "@/lib/bi";
import { toCsv } from "@/lib/csv";
import { reportBuilderLabels } from "@/lib/report-builder-labels";

export const REPORT_SECTIONS = [
  "revenue",
  "costs",
  "margin",
  "hours",
  "orders",
  "invoices",
  "expenses",
] as const;

export type ReportSectionId = (typeof REPORT_SECTIONS)[number];

export const REPORT_NAME_MAX_LENGTH = 80;
export const REPORT_DESCRIPTION_MAX_LENGTH = 300;
export const REPORT_ALLOWED_ROLES_MAX = 10;
const ROLE_KEY_PATTERN = /^[A-Z][A-Z0-9_-]{0,39}$/;

export type ReportDefinitionInput = {
  name?: unknown;
  description?: unknown;
  sections?: unknown;
  filters?: unknown;
  allowedRoles?: unknown;
};

export type NormalizedReportDefinition = {
  name: string;
  description: string | null;
  sections: ReportSectionId[];
  filters: BiFilters;
  allowedRoles: string[];
};

export type ReportDefinition = NormalizedReportDefinition & {
  id: string;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ReportMetricUnit = "money" | "minutes" | "percent" | "count" | "flag";

export type ReportMetric = {
  /** Stabil id, f.eks. `revenue.estimated`. */
  id: string;
  section: ReportSectionId;
  value: number | null;
  /** `money` er øre, `minutes` er minutter. Formatering skjer i UI/eksport. */
  unit: ReportMetricUnit;
  /** True når feltpolicyen har maskert verdien. Da er `value` alltid null. */
  masked: boolean;
};

export type ReportExpenses = {
  available: boolean;
  count: number;
  amountOre: number | null;
  vatOre: number | null;
};

export type ReportData = {
  name: string | null;
  description: string | null;
  sections: ReportSectionId[];
  filters: BiFilters;
  options: BiOptions;
  metrics: ReportMetric[];
  redactedFields: string[];
};

export type BuildReportInput = {
  summary: BiSummary;
  sections: ReportSectionId[];
  expenses?: ReportExpenses | null;
  /** True når utleggsbeløp er maskert av feltpolicyen (payrollAmounts). */
  expensesMasked?: boolean;
  name?: string | null;
  description?: string | null;
};

function pickString(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : "";
  return "";
}

function readField(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    if (key in record) return pickString(record[key]);
  }
  return "";
}

/**
 * Normaliserer filterinput fra klient, lagret JSON eller URL. Både kanoniske
 * nøkler (`from`, `departmentId`, …) og de norske URL-navnene godtas.
 * Perioden valideres med BI-reglene (maks 366 dager).
 */
export function normalizeReportFilters(
  input: unknown,
): { ok: true; data: BiFilters } | { ok: false; reason: "invalid" } {
  if (input === undefined || input === null) {
    return normalizeBiFilters({});
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, reason: "invalid" };
  }
  const record = input as Record<string, unknown>;
  const raw: BiFilterInput = {
    from: readField(record, ["from", "fra"]),
    to: readField(record, ["to", "til"]),
    departmentId: readField(record, ["departmentId", "avdeling"]),
    customerId: readField(record, ["customerId", "kunde"]),
    technicianId: readField(record, ["technicianId", "tekniker"]),
  };
  return normalizeBiFilters(raw);
}

/** Validerer og normaliserer seksjonsvalget. Ukjente seksjoner avvises. */
export function normalizeReportSections(value: unknown): ReportSectionId[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const selected = new Set<ReportSectionId>();
  for (const entry of value) {
    if (typeof entry !== "string") return null;
    if (!(REPORT_SECTIONS as readonly string[]).includes(entry)) return null;
    selected.add(entry as ReportSectionId);
  }
  if (selected.size === 0) return null;
  // Kanonisk rekkefølge gjør CSV/PDF deterministisk uavhengig av klikkrekkefølge.
  return REPORT_SECTIONS.filter((section) => selected.has(section));
}

/** Tolerant lesing av lagrede seksjoner. Ukjente verdier filtreres bort. */
export function parseStoredReportSections(value: unknown): ReportSectionId[] {
  if (!Array.isArray(value)) return [];
  const selected = new Set<ReportSectionId>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    if ((REPORT_SECTIONS as readonly string[]).includes(entry)) {
      selected.add(entry as ReportSectionId);
    }
  }
  return REPORT_SECTIONS.filter((section) => selected.has(section));
}

function normalizeAllowedRoles(
  value: unknown,
): { ok: true; data: string[] } | { ok: false } {
  if (value === undefined || value === null) return { ok: true, data: [] };
  if (!Array.isArray(value)) return { ok: false };
  const roles = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") return { ok: false };
    const role = entry.trim().toUpperCase();
    if (!ROLE_KEY_PATTERN.test(role)) return { ok: false };
    roles.add(role);
  }
  if (roles.size > REPORT_ALLOWED_ROLES_MAX) return { ok: false };
  return { ok: true, data: [...roles].sort() };
}

/**
 * Validerer og normaliserer en hel rapportdefinisjon. Returnerer `invalid`
 * ved ukjent seksjon, ugyldig navn/beskrivelse, ugyldig rolleliste eller
 * ugyldig periode – ingenting lagres halvveis.
 */
export function normalizeReportDefinitionInput(
  input: ReportDefinitionInput | null | undefined,
): { ok: true; data: NormalizedReportDefinition } | { ok: false; reason: "invalid" } {
  if (!input || typeof input !== "object") return { ok: false, reason: "invalid" };

  const rawName = typeof input.name === "string" ? input.name.trim() : "";
  if (
    !rawName ||
    rawName.length > REPORT_NAME_MAX_LENGTH ||
    /[\u0000-\u001f\u007f]/.test(rawName)
  ) {
    return { ok: false, reason: "invalid" };
  }

  let description: string | null = null;
  if (input.description !== undefined && input.description !== null) {
    if (typeof input.description !== "string") return { ok: false, reason: "invalid" };
    const trimmed = input.description.trim();
    if (trimmed.length > REPORT_DESCRIPTION_MAX_LENGTH) return { ok: false, reason: "invalid" };
    if (/[\u0000-\u0008\u000b-\u001f\u007f]/.test(trimmed)) return { ok: false, reason: "invalid" };
    description = trimmed || null;
  }

  const sections = normalizeReportSections(input.sections);
  if (!sections) return { ok: false, reason: "invalid" };

  const filters = normalizeReportFilters(input.filters);
  if (!filters.ok) return { ok: false, reason: "invalid" };

  const allowedRoles = normalizeAllowedRoles(input.allowedRoles);
  if (!allowedRoles.ok) return { ok: false, reason: "invalid" };

  return {
    ok: true,
    data: {
      name: rawName,
      description,
      sections,
      filters: filters.data,
      allowedRoles: allowedRoles.data,
    },
  };
}

/**
 * Rangerer en aktør mot definisjonens `allowedRoles`. Selve BI-tilgangen
 * (kontor/admin + `reports.view`) sjekkes alltid før dette; her begrenses bare
 * hvilke av de autoriserte rollene en delt definisjon kan kjøres av.
 */
export function canRunReportRole(actorRole: string, allowedRoles: string[]): boolean {
  if (allowedRoles.length === 0) return true;
  return allowedRoles.includes(actorRole);
}

/**
 * Bygger rapportens metrikker fra et allerede maskert BI-sammendrag.
 * Maskerte felter får `masked: true` og `value: null` – rå beløp følger aldri
 * med inn i rapporten, verken for skjerm, CSV eller PDF.
 */
export function buildReportData(input: BuildReportInput): ReportData {
  const { summary, sections } = input;
  const redacted = new Set<string>(summary.redactedFields ?? []);
  if (input.expensesMasked) {
    redacted.add("expenses.amount");
    redacted.add("expenses.vat");
  }
  const metrics: ReportMetric[] = [];

  const add = (
    section: ReportSectionId,
    id: string,
    unit: ReportMetricUnit,
    value: number | null,
    redactedPath?: string,
  ) => {
    if (redactedPath && redacted.has(redactedPath)) {
      metrics.push({ id, section, value: null, unit, masked: true });
      return;
    }
    metrics.push({ id, section, value, unit, masked: false });
  };

  for (const section of sections) {
    switch (section) {
      case "revenue":
        add("revenue", "revenue.estimated", "money", summary.revenue.estimatedRevenueOre, "revenue.estimatedRevenueOre");
        add("revenue", "revenue.actual", "money", summary.revenue.actualRevenueOre, "revenue.actualRevenueOre");
        add("revenue", "revenue.actualAvailable", "flag", summary.revenue.actualAvailable ? 1 : 0);
        break;
      case "costs":
        add("costs", "costs.estimated", "money", summary.revenue.estimatedCostOre, "revenue.estimatedCostOre");
        break;
      case "margin":
        add("margin", "margin.estimated", "money", summary.revenue.estimatedProfitOre, "revenue.estimatedProfitOre");
        break;
      case "hours":
        add("hours", "hours.work", "minutes", summary.time.workMinutes);
        add("hours", "hours.travel", "minutes", summary.time.travelMinutes);
        add("hours", "hours.total", "minutes", summary.time.totalMinutes);
        add("hours", "hours.available", "minutes", summary.capacity.availableMinutes);
        add("hours", "hours.utilization", "percent", summary.capacity.utilizationPercent);
        break;
      case "orders":
        add("orders", "orders.total", "count", summary.orders.total);
        add("orders", "orders.completed", "count", summary.orders.completed);
        add("orders", "orders.cancelled", "count", summary.orders.cancelled);
        add("orders", "orders.open", "count", summary.orders.open);
        add("orders", "orders.completionRate", "percent", summary.orders.completionRate);
        add("orders", "orders.firstTimeFixRate", "percent", summary.firstTimeFix.rate);
        add("orders", "orders.deviations", "count", summary.firstTimeFix.deviations);
        break;
      case "invoices":
        add("invoices", "invoices.available", "flag", summary.revenue.actualAvailable ? 1 : 0);
        add("invoices", "invoices.count", "count", summary.revenue.actualInvoiceCount);
        add("invoices", "invoices.orders", "count", summary.revenue.actualOrderCount);
        break;
      case "expenses": {
        const expenses = input.expenses ?? null;
        add("expenses", "expenses.available", "flag", expenses?.available ? 1 : 0);
        add("expenses", "expenses.count", "count", expenses?.count ?? 0);
        add("expenses", "expenses.amount", "money", expenses?.amountOre ?? null, "expenses.amount");
        add("expenses", "expenses.vat", "money", expenses?.vatOre ?? null, "expenses.vat");
        break;
      }
    }
  }

  return {
    name: input.name ?? null,
    description: input.description ?? null,
    sections,
    filters: summary.filters,
    options: summary.options,
    metrics,
    redactedFields: [...redacted].sort(),
  };
}

const MASKED_VALUE = "••••";

/** CSV-verdi med punktum-desimaler (samme konvensjon som BI-eksporten). */
export function formatReportMetricCsv(metric: ReportMetric): string {
  if (metric.masked) return MASKED_VALUE;
  if (metric.value === null) return "";
  switch (metric.unit) {
    case "money":
      return (metric.value / 100).toFixed(2);
    case "minutes":
      return (metric.value / 60).toFixed(2);
    case "percent":
      return metric.value.toFixed(1);
    case "count":
      return String(metric.value);
    case "flag":
      return metric.value ? "ja" : "nei";
  }
}

export type ReportDisplayLabels = {
  masked: string;
  empty: string;
  yes: string;
  no: string;
  hourSuffix: string;
  percentSuffix: string;
};

/** Lokalisert visningsverdi for skjerm og PDF. */
export function formatReportMetricDisplay(
  metric: ReportMetric,
  locale: string,
  labels: ReportDisplayLabels,
): string {
  if (metric.masked) return labels.masked;
  if (metric.value === null) return labels.empty;
  const tag = locale.toLowerCase().startsWith("en") ? "en-GB" : "nb-NO";
  switch (metric.unit) {
    case "money":
      return new Intl.NumberFormat(tag, {
        style: "currency",
        currency: "NOK",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(metric.value / 100);
    case "minutes": {
      const hours = new Intl.NumberFormat(tag, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(metric.value / 60);
      return `${hours}${labels.hourSuffix}`;
    }
    case "percent":
      return `${new Intl.NumberFormat(tag, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(metric.value)}${labels.percentSuffix}`;
    case "count":
      return new Intl.NumberFormat(tag).format(metric.value);
    case "flag":
      return metric.value ? labels.yes : labels.no;
  }
}

/**
 * Flat CSV med én rad per metrikk. Samme kilde som forhåndsvisningen, slik at
 * eksporten aldri kan vise et annet tall eller en umaskert verdi. `toCsv`
 * legger på BOM og nøytraliserer formelinjeksjon.
 */
export function buildReportCsv(report: ReportData): string {
  const labels = reportBuilderLabels("nb");
  const header = [
    labels.csv.section,
    labels.csv.key,
    labels.csv.metric,
    labels.csv.value,
    labels.csv.unit,
    labels.csv.masked,
    labels.csv.from,
    labels.csv.to,
    labels.csv.department,
    labels.csv.customer,
    labels.csv.technician,
    labels.csv.report,
  ];

  const meta = [
    report.filters.from,
    report.filters.to,
    report.filters.departmentName ?? report.filters.departmentId ?? "",
    report.filters.customerName ?? report.filters.customerId ?? "",
    report.filters.technicianName ?? report.filters.technicianId ?? "",
    report.name ?? "",
  ];

  const rows = report.metrics.map((metric) => [
    labels.sections[metric.section] ?? metric.section,
    metric.id,
    labels.metrics[metric.id] ?? metric.id,
    formatReportMetricCsv(metric),
    labels.units[metric.unit] ?? metric.unit,
    metric.masked ? labels.yes : labels.no,
    ...meta,
  ]);

  return toCsv(header, rows);
}

function slugPart(value: string | null | undefined): string {
  const cleaned = (value ?? "")
    .replace(/[æÆ]/g, "ae")
    .replace(/[øØ]/g, "o")
    .replace(/[åÅ]/g, "a")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || "rapport";
}

/** Sikkert filnavn for CSV/PDF-eksport. */
export function reportBuilderFileName(
  report: ReportData,
  extension: "csv" | "pdf",
): string {
  return `rapportbygger-${slugPart(report.name)}-${report.filters.from}-${report.filters.to}.${extension}`;
}
