import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { formatDateLocalized } from "@/lib/dates";
import { getCurrentUser } from "@/lib/session";
import { getPortalReportHistory } from "@/server/portal";
import { reportDisplayName } from "@/lib/report-display";
import { brandInset } from "@/components/ui/brandStyles";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";
import AcknowledgeReportForm from "./AcknowledgeReportForm";
import {
  portalCardTitle,
  portalLink,
  portalPageTitle,
  successNotice,
} from "./portalStyles";

type ReportView = {
  id: string;
  name: string | null;
  templateTitle: string | null;
  reportNumber: string | null;
  requiresUnits: boolean;
  completedAt: Date | null;
  isLocked: boolean;
  revision: number;
  pdfUrl: string | null;
  customerAcknowledgedAt: Date | null;
  customerAcknowledgedBy: string | null;
  customerAcknowledgedComment: string | null;
};

type WorkOrderView = {
  id: string;
  title: string;
  orderNumber: string | null;
  scheduledFor: Date | null;
  reports: ReportView[];
};

/**
 * Rapporthistorikk med nedlasting og kvittering for kundeportalen.
 *
 * Hver side viser alle rapporter for oppdragene på siden, og pagineringen
 * beholder de andre listeposisjonene i kundeportalen.
 */
export default async function ReportHistory({
  page = 1,
  upcomingPage = 1,
  historyPage = 1,
}: {
  page?: number;
  upcomingPage?: number;
  historyPage?: number;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user || user.role !== "CUSTOMER" || !user.customerId) return null;

  const result = await getPortalReportHistory(user, { page });
  if (!result.ok) return null;
  const data = result.data as {
    items: WorkOrderView[];
    total: number;
    page: number;
    totalPages: number;
  };

  const pageLink = (target: number) => {
    const params = new URLSearchParams();
    if (upcomingPage > 1) params.set("u", String(upcomingPage));
    if (historyPage > 1) params.set("h", String(historyPage));
    if (target > 1) params.set("r", String(target));
    const qs = params.toString();
    return `/kundeportal${qs ? `?${qs}` : ""}#rapporter`;
  };

  return (
    <Card as="section" id="rapporter" className="scroll-mt-24 p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <h2 className={portalPageTitle}>{t("p3.portalReports.title")}</h2>
        <span className="type-meta text-muted">
          {t("p3.portalReports.count", { count: data.total })}
        </span>
      </div>

      <p
        id="kvittering-hjelp"
        className="type-meta mb-4 rounded-xl border border-line bg-paper px-3 py-2 text-muted"
      >
        {t("p3.portalReports.acknowledgeExplain")}
      </p>

      {data.items.length === 0 ? (
        <EmptyState variant="plain" title={t("p3.portalReports.empty")} />
      ) : (
        <ul className="divide-y divide-line">
          {data.items.map((workOrder) => (
            <li key={workOrder.id} className="space-y-4 py-4">
              <div>
                <p className="type-ui text-ink">{workOrder.title}</p>
                <p className="type-meta text-muted">
                  {t("p3.portalReports.workOrderPerformed", {
                    date: formatDateLocalized(
                      workOrder.scheduledFor,
                      locale,
                      undefined,
                      t("p3.portalReports.unknownDate"),
                    ),
                  })}
                  {workOrder.orderNumber
                    ? ` · ${t("p3.portalReports.orderNumber", {
                        number: workOrder.orderNumber,
                      })}`
                    : ""}
                </p>
              </div>

              {workOrder.reports.length === 0 ? (
                <p className="type-meta rounded-xl border border-line bg-paper px-3 py-2 text-muted">
                  {t("p3.portalReports.noReport")}
                </p>
              ) : (
                <ul className="space-y-3">
                  {workOrder.reports.map((report) => (
                    <li
                      key={report.id}
                      className={`${brandInset} space-y-2 p-3`}
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <p className={portalCardTitle}>
                            {reportDisplayName(report, workOrder.title)}
                          </p>
                          <p className="type-meta text-muted">
                            {t("p3.portalReports.performed", {
                              date: formatDateLocalized(
                                report.completedAt || workOrder.scheduledFor,
                                locale,
                                undefined,
                                t("p3.portalReports.unknownDate"),
                              ),
                            })}
                            {report.isLocked
                              ? ` · ${t("p3.portalReports.signed")}`
                              : ""}
                            {report.reportNumber
                              ? ` · ${t("p3.portalReports.reportNumber", {
                                  number: report.reportNumber,
                                })}`
                              : ""}
                            {report.revision > 0
                              ? ` · ${t("p3.portalReports.revision", {
                                  revision: report.revision,
                                })}`
                              : ""}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/rapporter/${workOrder.id}?rapport=${encodeURIComponent(report.id)}&returnTo=${encodeURIComponent("/kundeportal/rapporter")}`}
                            className={buttonClassName({ variant: "secondary", size: "sm" })}
                          >
                            {t("p3.portalReports.view")}
                          </Link>
                          <Link
                            href={`/api/rapporter/${workOrder.id}/pdf?rapport=${encodeURIComponent(report.id)}`}
                            className={`type-meta inline-flex min-h-11 items-center ${portalLink}`}
                          >
                            {t("p3.portalReports.download")}
                          </Link>
                          {report.revision > 0 && (
                            <Link
                              href={`/rapporter/${workOrder.id}/revisjoner?rapport=${report.id}`}
                              className={`type-meta inline-flex min-h-11 items-center ${portalLink}`}
                            >
                              {t("p3.portalReports.history")}
                            </Link>
                          )}
                        </div>
                      </div>

                      {report.customerAcknowledgedAt ? (
                        <div className={successNotice}>
                          <p className="font-bold">
                            {t("p3.portalReports.acknowledged", {
                              date: formatDateLocalized(report.customerAcknowledgedAt, locale),
                            })}
                            {report.customerAcknowledgedBy
                              ? ` · ${report.customerAcknowledgedBy}`
                              : ""}
                          </p>
                          {report.customerAcknowledgedComment && (
                            <p className="mt-1 whitespace-pre-wrap font-normal">
                              {report.customerAcknowledgedComment}
                            </p>
                          )}
                        </div>
                      ) : (
                        <AcknowledgeReportForm
                          workOrderId={workOrder.id}
                          reportId={report.id}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      {data.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-3 border-t border-line pt-3">
          {data.page > 1 && (
            <Link
              href={pageLink(data.page - 1)}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              <Icon name="arrowRight" className="h-3.5 w-3.5 rotate-180" />
              {t("p3.portalReports.previous")}
            </Link>
          )}
          <span className="type-meta text-muted">
            {t("p3.portalReports.pageOf", {
              page: data.page,
              pages: data.totalPages,
            })}
          </span>
          {data.page < data.totalPages && (
            <Link
              href={pageLink(data.page + 1)}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              {t("p3.portalReports.next")}
              <Icon name="arrowRight" className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      )}
    </Card>
  );
}
