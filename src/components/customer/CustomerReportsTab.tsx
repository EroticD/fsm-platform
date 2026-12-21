import Link from "next/link";
import Icon from "@/components/icons";
import EmptyState from "@/components/EmptyState";
import SectionCard from "@/components/SectionCard";
import StatusBadge from "@/components/StatusBadge";
import { buttonClassName } from "@/components/ui/Button";
import { getLocale, getTranslations } from "next-intl/server";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { reportWorkOrderScope } from "@/lib/report-scope";
import type { AccessUser } from "@/lib/access";
import { formatDateLocalized } from "@/lib/dates";
import {
  reportAcknowledgement,
  reportDisplayName,
  reportUnitSummary,
} from "@/lib/report-display";
import { CUSTOMER_LINK, CUSTOMER_MUTED } from "./customerStyles";

const REPORT_LIMIT = 30;

/**
 * Kundens rapporter. Ligger under Oppdrag-fanen og bruker samme
 * rapportomfang som resten av kundekortet: ansatte ser egen avdeling,
 * administrator og reports.viewAllDepartments ser alle, og montører ser ikke
 * rapporter fra kansellerte oppdrag.
 */
export default async function CustomerReportsTab({
  customerId,
  user,
}: {
  customerId: string;
  user: AccessUser;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();

  const workOrderWhere: Prisma.WorkOrderWhereInput = {
    AND: [
      { customerId, deletedAt: null },
      reportWorkOrderScope(user),
      ...(user.role === "TECHNICIAN"
        ? [{ status: { not: "CANCELLED" as const } }]
        : []),
    ],
  };

  const where: Prisma.ReportWhereInput = {
    deletedAt: null,
    workOrder: workOrderWhere,
  };

  const [totalReports, reports] = await Promise.all([
    prisma.report.count({ where }),
    prisma.report.findMany({
      where,
      orderBy: [{ completedAt: "desc" }, { id: "asc" }],
      take: REPORT_LIMIT,
      include: {
        template: { select: { title: true } },
        workOrder: {
          select: {
            id: true,
            title: true,
            orderNumber: true,
            status: true,
          },
        },
        units: { select: { id: true, label: true, status: true } },
      },
    }),
  ]);

  const returnTo = `/kunder/${customerId}?tab=oppdrag&vis=rapporter`;
  const listHref = `/rapporter?vis=alle&kunde=${encodeURIComponent(customerId)}`;

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <Icon name="clipboard" className="h-4 w-4 shrink-0" />
          <span className="min-w-0">{t("customers.reports.title")}</span>
        </span>
      }
      description={t("customers.reports.description")}
      action={
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {totalReports > 0 && (
            <span className={`type-meta type-tabular ${CUSTOMER_MUTED}`}>
              {t("customers.reports.showing", {
                shown: reports.length,
                total: totalReports,
              })}
            </span>
          )}
          <Link
            href={listHref}
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            {t("customers.reports.allReports")}
            <Icon name="arrowRight" className="h-3.5 w-3.5 shrink-0" />
          </Link>
        </div>
      }
    >
      <div className="space-y-4">
        {reports.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("customers.reports.empty")}
            description={t("customers.reports.emptyHint")}
          />
        ) : (
          <div className="space-y-2">
            {reports.map((report) => {
              const summary = reportUnitSummary(report);
              const acknowledgement = reportAcknowledgement(report);
              const unitNames = summary.usesUnits
                ? report.units
                    .map((unit) => unit.label)
                    .filter((label): label is string => Boolean(label))
                : [];
              const shownUnitNames = unitNames.slice(0, 3);
              const extraUnits = unitNames.length - shownUnitNames.length;

              const viewerHref = `/rapporter/${report.workOrderId}?rapport=${encodeURIComponent(report.id)}&returnTo=${encodeURIComponent(returnTo)}`;
              const revisionsHref = `/rapporter/${report.workOrderId}/revisjoner?rapport=${encodeURIComponent(report.id)}&returnTo=${encodeURIComponent(returnTo)}`;

              const lockTitle = report.isLocked
                ? report.lockedAt
                  ? t("customers.reports.lockedTooltip", {
                      date: formatDateLocalized(report.lockedAt, locale),
                      name:
                        report.lockedByName ||
                        t("customers.reports.unknownUser"),
                    })
                  : report.lockedByName
                    ? t("customers.reports.lockedTooltipNoDate", {
                        name: report.lockedByName,
                      })
                    : undefined
                : undefined;

              return (
                <article
                  key={report.id}
                  className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 transition hover:border-[var(--ink,#101310)] sm:p-4"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="type-title-3 truncate text-[var(--ink,#101310)]">
                        {reportDisplayName(
                          report,
                          t("orders.reportsPage.defaultTitle"),
                        )}
                      </h3>
                      <p className="type-meta mt-1 flex flex-wrap items-center gap-x-1.5 text-[var(--muted,#62685f)]">
                        <Icon name="calendar" className="h-3.5 w-3.5 shrink-0" />
                        {formatDateLocalized(
                          report.completedAt,
                          locale,
                          undefined,
                          t("orders.reportsPage.noDate"),
                        )}
                        {report.reportNumber
                          ? ` • ${t("customers.reports.reportNumber", {
                              number: report.reportNumber,
                            })}`
                          : ""}
                        <span aria-hidden>•</span>
                        <Icon name="folder" className="h-3.5 w-3.5 shrink-0" />
                        {report.workOrder.title}
                        {report.workOrder.orderNumber
                          ? ` • #${report.workOrder.orderNumber}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <span title={lockTitle} className="inline-flex">
                        <StatusBadge
                          status={report.isLocked ? "PLANNED" : "WAITING"}
                          label={
                            report.isLocked
                              ? t("customers.reports.locked")
                              : t("customers.reports.openForEdit")
                          }
                        />
                      </span>
                      <span
                        title={
                          acknowledgement.by
                            ? t("customers.reportList.acknowledgedBy", {
                                name: acknowledgement.by,
                              })
                            : undefined
                        }
                        className="inline-flex"
                      >
                        <StatusBadge
                          status={
                            acknowledgement.acknowledged ? "COMPLETED" : "OPEN"
                          }
                          label={
                            acknowledgement.acknowledged
                              ? t("customers.reports.acknowledged", {
                                  date: formatDateLocalized(
                                    acknowledgement.at,
                                    locale,
                                  ),
                                })
                              : t("customers.reports.notAcknowledged")
                          }
                        />
                      </span>
                    </div>
                  </div>

                  <div className="type-meta mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--muted,#62685f)]">
                    {summary.usesUnits ? (
                      <>
                        <span className="inline-flex items-center gap-1 font-bold">
                          <Icon name="wrench" className="h-3.5 w-3.5 shrink-0" />
                          {t("customers.reports.unitCount", {
                            count: summary.unitCount,
                          })}
                        </span>
                        {shownUnitNames.length > 0 && (
                          <span
                            className="min-w-0 truncate"
                            title={unitNames.join(", ")}
                          >
                            {t("customers.reports.unitNames", {
                              names: shownUnitNames.join(", "),
                            })}
                            {extraUnits > 0
                              ? ` ${t("customers.reports.moreUnits", {
                                  count: extraUnits,
                                })}`
                              : ""}
                          </span>
                        )}
                        {summary.deviationCount > 0 && (
                          <span className="font-bold text-[var(--risk-text,#b42318)]">
                            {t("customers.reports.deviations", {
                              count: summary.deviationCount,
                            })}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className={CUSTOMER_MUTED}>
                        {t("customers.reports.noUnits")}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line,#dedcd1)] pt-3">
                    <span className="type-meta inline-flex items-center gap-1.5 text-[var(--muted,#62685f)]">
                      <Icon name="pen" className="h-3.5 w-3.5 shrink-0" />
                      {report.technicianName ||
                        report.lockedByName ||
                        t("orders.reportsPage.unsigned")}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={viewerHref}
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("customers.reports.openReport")}
                      </Link>
                      <Link
                        href={revisionsHref}
                        className={buttonClassName({
                          variant: "ghost",
                          size: "sm",
                        })}
                      >
                        {report.revision > 0
                          ? t("customers.reports.revisions", {
                              count: report.revision,
                            })
                          : t("customers.reports.revisionsLabel")}
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}

            {totalReports > reports.length && (
              <p className={`type-meta pt-1 text-center ${CUSTOMER_MUTED}`}>
                {t("customers.reports.showing", {
                  shown: reports.length,
                  total: totalReports,
                })}{" "}
                <Link
                  href={listHref}
                  className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
                >
                  {t("customers.reports.allReports")}
                  <Icon name="arrowRight" className="h-3.5 w-3.5 shrink-0" />
                </Link>
              </p>
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
