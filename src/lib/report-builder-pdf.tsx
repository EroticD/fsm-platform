import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import React from "react";
import {
  formatReportMetricDisplay,
  type ReportData,
  type ReportMetric,
} from "@/lib/report-builder";
import { reportBuilderLabels } from "@/lib/report-builder-labels";

/**
 * PDF for en rapportbygger-definisjon.
 *
 * Rendrer nøyaktig samme `ReportData` som forhåndsvisning og CSV – inkludert
 * maskerte felt, som vises som «••••». PDF-motoren har ikke tilgang til
 * next-intl, så etikettene kommer fra `report-builder-labels`.
 */

const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingHorizontal: 36,
    paddingBottom: 44,
    fontSize: 9.5,
    fontFamily: "Helvetica",
    color: "#101310",
    lineHeight: 1.35,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 2,
    borderBottomColor: "#101310",
    paddingBottom: 12,
    marginBottom: 16,
  },
  company: { fontSize: 8, letterSpacing: 1.2, color: "#62685f" },
  title: { fontSize: 21, fontFamily: "Helvetica-Bold", marginTop: 2 },
  metaBlock: { alignItems: "flex-end" },
  metaLine: { fontSize: 8.5, color: "#62685f", marginBottom: 2 },
  metaValue: { fontFamily: "Helvetica-Bold", color: "#101310" },
  description: { fontSize: 9.5, color: "#3d423c", marginBottom: 12 },
  notice: {
    borderWidth: 1,
    borderColor: "#b42318",
    padding: 8,
    marginBottom: 14,
    fontSize: 8.5,
    color: "#b42318",
  },
  section: { marginBottom: 14 },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    borderBottomWidth: 1,
    borderBottomColor: "#101310",
    paddingBottom: 3,
    marginBottom: 4,
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 3,
    borderBottomWidth: 0.5,
    borderBottomColor: "#dedcd1",
  },
  label: { flex: 1, color: "#3d423c" },
  value: { fontFamily: "Helvetica-Bold", textAlign: "right" },
  empty: { fontSize: 9, color: "#62685f" },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 36,
    right: 36,
    fontSize: 7.5,
    color: "#62685f",
    borderTopWidth: 0.5,
    borderTopColor: "#dedcd1",
    paddingTop: 6,
  },
});

export function ReportBuilderDocument({
  report,
  locale,
}: {
  report: ReportData;
  locale?: string | null;
}) {
  const labels = reportBuilderLabels(locale);
  const displayLabels = {
    masked: labels.maskedValue,
    empty: labels.notAvailable,
    yes: labels.yes,
    no: labels.no,
    hourSuffix: labels.hourSuffix,
    percentSuffix: labels.percentSuffix,
  };
  const title = report.name?.trim() || labels.documentTitle;
  const filterLine = [
    `${labels.csv.from}: ${report.filters.from}`,
    `${labels.csv.to}: ${report.filters.to}`,
    report.filters.departmentName ?? report.filters.departmentId ?? null,
    report.filters.customerName ?? report.filters.customerId ?? null,
    report.filters.technicianName ?? report.filters.technicianId ?? null,
  ]
    .filter(Boolean)
    .join("  •  ");

  return (
    <Document title={title} author="FSM">
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.company}>FSM</Text>
            <Text style={styles.title}>{title}</Text>
          </View>
          <View style={styles.metaBlock}>
            <Text style={styles.metaLine}>
              {labels.period}:{" "}
              <Text style={styles.metaValue}>
                {report.filters.from} – {report.filters.to}
              </Text>
            </Text>
            {report.description ? (
              <Text style={styles.metaLine}>{report.description}</Text>
            ) : null}
          </View>
        </View>

        <Text style={styles.description}>{filterLine}</Text>

        {report.redactedFields.length > 0 ? (
          <Text style={styles.notice}>{labels.maskedNotice}</Text>
        ) : null}

        {report.sections.map((section) => {
          const metrics = report.metrics.filter(
            (metric: ReportMetric) => metric.section === section,
          );
          return (
            <View key={section} style={styles.section}>
              <Text style={styles.sectionTitle}>
                {labels.sections[section] ?? section}
              </Text>
              {metrics.length === 0 ? (
                <Text style={styles.empty}>{labels.notAvailable}</Text>
              ) : (
                metrics.map((metric) => (
                  <View key={metric.id} style={styles.row}>
                    <Text style={styles.label}>
                      {labels.metrics[metric.id] ?? metric.id}
                    </Text>
                    <Text style={styles.value}>
                      {formatReportMetricDisplay(
                        metric,
                        locale ?? "nb",
                        displayLabels,
                      )}
                    </Text>
                  </View>
                ))
              )}
            </View>
          );
        })}

        <Text style={styles.footer} fixed>
          {labels.generated}: {report.filters.from} – {report.filters.to}
        </Text>
      </Page>
    </Document>
  );
}

export async function renderReportBuilderPdf(
  report: ReportData,
  options: { locale?: string | null } = {},
): Promise<Buffer> {
  const element = React.createElement(ReportBuilderDocument, {
    report,
    locale: options.locale,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return renderToBuffer(element as any);
}
