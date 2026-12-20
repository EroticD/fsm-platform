// i18n-ignore-file: PDF- og CSV-etiketter er locale-nøklede data. react-pdf
// rendres utenfor next-intl-konteksten, og CSV-formatet er stabilt norsk.
/**
 * Etiketter for rapportbyggerens PDF og CSV.
 *
 * Norsk er standard og fallback for ukjente språk. UI-en bruker de vanlige
 * `reportBuilder.*`-nøklene; denne tabellen dekker eksportformatene som ikke
 * har tilgang til next-intl.
 */

import type { ReportMetricUnit, ReportSectionId } from "@/lib/report-builder";

export type ReportBuilderLabels = {
  documentTitle: string;
  report: string;
  period: string;
  generated: string;
  maskedNotice: string;
  maskedValue: string;
  notAvailable: string;
  hourSuffix: string;
  percentSuffix: string;
  yes: string;
  no: string;
  sections: Record<ReportSectionId, string>;
  units: Record<ReportMetricUnit, string>;
  metrics: Record<string, string>;
  csv: {
    section: string;
    key: string;
    metric: string;
    value: string;
    unit: string;
    masked: string;
    from: string;
    to: string;
    department: string;
    customer: string;
    technician: string;
    report: string;
  };
};

const nb: ReportBuilderLabels = {
  documentTitle: "Rapport",
  report: "Rapport",
  period: "Periode",
  generated: "Generert",
  maskedNotice:
    "Maskerte felt vises som •••• fordi feltpolicyen skjuler beløp for rollen din.",
  maskedValue: "••••",
  notAvailable: "–",
  hourSuffix: " h",
  percentSuffix: " %",
  yes: "ja",
  no: "nei",
  sections: {
    revenue: "Omsetning",
    costs: "Kostnader",
    margin: "Margin",
    hours: "Timer",
    orders: "Oppdrag",
    invoices: "Fakturaer",
    expenses: "Utlegg",
  },
  units: {
    money: "NOK",
    minutes: "timer",
    percent: "prosent",
    count: "antall",
    flag: "ja/nei",
  },
  metrics: {
    "revenue.estimated": "Estimert omsetning",
    "revenue.actual": "Faktisk omsetning",
    "revenue.actualAvailable": "Faktisk omsetning tilgjengelig",
    "costs.estimated": "Estimert kostnad",
    "margin.estimated": "Estimert margin",
    "hours.work": "Arbeidstimer",
    "hours.travel": "Reisetimer",
    "hours.total": "Totaltimer",
    "hours.available": "Tilgjengelighetstimer",
    "hours.utilization": "Utnyttelse",
    "orders.total": "Oppdrag totalt",
    "orders.completed": "Fullførte oppdrag",
    "orders.cancelled": "Kansellerte oppdrag",
    "orders.open": "Åpne oppdrag",
    "orders.completionRate": "Fullføringsgrad",
    "orders.firstTimeFixRate": "First-time-fix",
    "orders.deviations": "Avvik i rapporter",
    "invoices.available": "Fakturaer tilgjengelig",
    "invoices.count": "Antall fakturaer",
    "invoices.orders": "Fakturerte oppdrag",
    "expenses.available": "Utlegg tilgjengelig",
    "expenses.count": "Antall utlegg",
    "expenses.amount": "Utleggsbeløp",
    "expenses.vat": "MVA på utlegg",
  },
  csv: {
    section: "Seksjon",
    key: "Nøkkel",
    metric: "Metrikk",
    value: "Verdi",
    unit: "Enhet",
    masked: "Maskert",
    from: "Fra",
    to: "Til",
    department: "Avdelingsfilter",
    customer: "Kundefilter",
    technician: "Teknikerfilter",
    report: "Rapport",
  },
};

const en: ReportBuilderLabels = {
  documentTitle: "Report",
  report: "Report",
  period: "Period",
  generated: "Generated",
  maskedNotice:
    "Masked fields are shown as •••• because the field policy hides amounts for your role.",
  maskedValue: "••••",
  notAvailable: "–",
  hourSuffix: " h",
  percentSuffix: " %",
  yes: "yes",
  no: "no",
  sections: {
    revenue: "Revenue",
    costs: "Costs",
    margin: "Margin",
    hours: "Hours",
    orders: "Work orders",
    invoices: "Invoices",
    expenses: "Expenses",
  },
  units: {
    money: "NOK",
    minutes: "hours",
    percent: "percent",
    count: "count",
    flag: "yes/no",
  },
  metrics: {
    "revenue.estimated": "Estimated revenue",
    "revenue.actual": "Actual revenue",
    "revenue.actualAvailable": "Actual revenue available",
    "costs.estimated": "Estimated cost",
    "margin.estimated": "Estimated margin",
    "hours.work": "Work hours",
    "hours.travel": "Travel hours",
    "hours.total": "Total hours",
    "hours.available": "Available hours",
    "hours.utilization": "Utilisation",
    "orders.total": "Work orders total",
    "orders.completed": "Completed work orders",
    "orders.cancelled": "Cancelled work orders",
    "orders.open": "Open work orders",
    "orders.completionRate": "Completion rate",
    "orders.firstTimeFixRate": "First-time fix",
    "orders.deviations": "Report deviations",
    "invoices.available": "Invoices available",
    "invoices.count": "Invoice count",
    "invoices.orders": "Invoiced work orders",
    "expenses.available": "Expenses available",
    "expenses.count": "Expense count",
    "expenses.amount": "Expense amount",
    "expenses.vat": "Expense VAT",
  },
  csv: {
    section: "Section",
    key: "Key",
    metric: "Metric",
    value: "Value",
    unit: "Unit",
    masked: "Masked",
    from: "From",
    to: "To",
    department: "Department filter",
    customer: "Customer filter",
    technician: "Technician filter",
    report: "Report",
  },
};

export function reportBuilderLabels(locale?: string | null): ReportBuilderLabels {
  const value = (locale ?? "nb").trim().toLowerCase();
  return value.startsWith("en") ? en : nb;
}
