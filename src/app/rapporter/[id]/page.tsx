import type { ReactNode } from "react";
import { requireModulePage } from "@/lib/module-guards";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import prisma from "@/lib/prisma";
import Link from "next/link";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { canAccessReportWorkOrder } from "@/lib/report-scope";
import { formatDateLocalized } from "@/lib/dates";
import Icon from "@/components/icons";
import PdfViewer from "@/components/PdfViewer";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import EmptyState from "@/components/EmptyState";
import StatusBadge from "@/components/StatusBadge";
import { buttonClassName } from "@/components/ui/Button";
import {
  reportAcknowledgement,
  reportUnitSummary,
} from "@/lib/report-display";
import { pdfViewerUrls } from "@/lib/pdf-viewer";

function ViewerState({
  icon,
  message,
  href,
  action,
}: {
  icon: ReactNode;
  message: string;
  href: string;
  action: string;
}) {
  return (
    <PageShell className="flex flex-col justify-center">
      <EmptyState
        icon={icon}
        title={message}
        action={
          <Link
            href={href}
            className={buttonClassName({ variant: "secondary" })}
          >
            {action}
          </Link>
        }
      />
    </PageShell>
  );
}

/** Bare interne stier godtas som «tilbake»-mål. */
function safeReturnTo(value: string | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > 1000) return null;
  if (raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  return raw;
}

export default async function ReportViewerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ rapport?: string; returnTo?: string }>;
}) {
  await requireModulePage("reports");
  const t = await getTranslations("common");
  const locale = await getLocale();
  const viewer = await getCurrentUser();
  if (!viewer?.isActive) redirect("/logg-inn");

  const resolvedParams = await params;
  const query = await searchParams;

  const workOrder = await prisma.workOrder.findFirst({
    where: { id: resolvedParams.id, deletedAt: null },
    select: {
      id: true,
      title: true,
      orderNumber: true,
      customerId: true,
      departmentId: true,
      department: { select: { isActive: true } },
      status: true,
      customer: { select: { id: true, name: true } },
    },
  });

  if (!workOrder) {
    return (
      <ViewerState
        icon={<Icon name="alert" className="h-5 w-5" />}
        message={t("orders.reportViewer.notFoundWorkOrder")}
        href="/"
        action={t("orders.reportViewer.back")}
      />
    );
  }

  // Kundeportalbrukere kan kun se rapporter som tilhører deres egen kundekonto.
  // Sjekkes før alt annet, slik at man ikke engang kan se at oppdraget finnes.
  if (viewer?.role === "CUSTOMER") {
    if (!viewer.customerId || workOrder.customerId !== viewer.customerId) {
      redirect("/kundeportal");
    }
  }
  if (viewer.role !== "CUSTOMER" && !hasPermission(viewer, "reports.view")) {
    redirect("/");
  }
  // Ansatte ser bare rapporter i egen avdeling med mindre de er eksplisitt gitt
  // reports.viewAllDepartments. Administrator ser alle. Kansellerte oppdrag er
  // fortsatt lukket for montørene, også rapportene deres.
  if (
    viewer.role !== "CUSTOMER" &&
    !canAccessReportWorkOrder(viewer, {
      departmentId: workOrder.departmentId,
      departmentIsActive: workOrder.department?.isActive,
    })
  ) {
    redirect("/rapporter");
  }
  if (viewer.role === "TECHNICIAN" && workOrder.status === "CANCELLED") {
    redirect("/rapporter");
  }

  // Antall rapporter er en egen, avgrenset spørring. Selve visningen slår bare
  // opp den ene rapporten brukeren ba om.
  const reportCount = await prisma.report.count({
    where: { workOrderId: workOrder.id, deletedAt: null },
  });

  if (reportCount === 0) {
    return (
      <ViewerState
        icon={<Icon name="clipboard" className="h-5 w-5" />}
        message={t("orders.reportViewer.noReport")}
        href="/"
        action={t("orders.reportViewer.back")}
      />
    );
  }

  const requestedReportId = String(query.rapport ?? "").trim();
  const selectedReport = requestedReportId
    ? await prisma.report.findFirst({
        where: {
          id: requestedReportId,
          workOrderId: workOrder.id,
          deletedAt: null,
        },
        select: {
          id: true,
          name: true,
          templateTitle: true,
          reportNumber: true,
          isLocked: true,
          lockedAt: true,
          lockedByName: true,
          customerAcknowledgedAt: true,
          customerAcknowledgedBy: true,
          requiresUnits: true,
          revision: true,
          units: { select: { label: true, status: true } },
        },
      })
    : null;

  // En eksplisitt rapport-id som ikke hører til oppdraget skal ikke falle
  // tilbake til den kombinerte PDF-en – da ville lenken vist feil dokument.
  if (requestedReportId && !selectedReport) {
    return (
      <ViewerState
        icon={<Icon name="alert" className="h-5 w-5" />}
        message={t("orders.reportViewer.reportNotFound")}
        href={`/rapporter/${workOrder.id}`}
        action={t("orders.reportViewer.back")}
      />
    );
  }

  const returnTo = safeReturnTo(query.returnTo);
  const fallbackBackHref =
    viewer?.role === "CUSTOMER" ? "/kundeportal" : `/kunder/${workOrder.customer?.id}`;
  const backHref = returnTo ?? fallbackBackHref;
  const backLabel = returnTo?.startsWith("/sok")
    ? t("orders.reportViewer.backToSearch")
    : returnTo?.startsWith("/rapporter")
      ? t("orders.reportViewer.backToReports")
      : returnTo?.startsWith("/kunder")
        ? t("customers.reports.backToCustomer")
        : returnTo?.startsWith("/kundeportal") || viewer?.role === "CUSTOMER"
          ? t("orders.reportViewer.backToPortal")
          : t("orders.reportViewer.closePdf");

  // PDF-en genereres på serveren og vises i appens PDF-vindu. Viseren ber
  // eksplisitt om inline, mens direkte lenker og nedlastingsknappen beholder
  // attachment: /api/rapporter/<oppdragsId>/pdf[?rapport=<rapportId>]
  const pdfQuery = selectedReport
    ? `?rapport=${encodeURIComponent(selectedReport.id)}`
    : "";
  const pdfUrls = pdfViewerUrls(
    `/api/rapporter/${resolvedParams.id}/pdf${pdfQuery}`,
  );
  const pdfUrl = pdfUrls.inline;
  const downloadUrl = pdfUrls.download;
  const reportName =
    selectedReport?.name ||
    selectedReport?.templateTitle ||
    t("orders.reportViewer.singleReportFallback");
  const heading = selectedReport
    ? t("orders.reportViewer.reportName", { name: reportName })
    : t("orders.reportViewer.reportFor", { title: workOrder.title });
  const iframeTitle = selectedReport ? reportName : workOrder.title;

  const acknowledgement = selectedReport
    ? reportAcknowledgement(selectedReport)
    : null;
  const summary = selectedReport ? reportUnitSummary(selectedReport) : null;
  const viewerUrl = selectedReport
    ? `/rapporter/${workOrder.id}?rapport=${encodeURIComponent(selectedReport.id)}`
    : `/rapporter/${workOrder.id}`;
  const revisionsHref = selectedReport
    ? `/rapporter/${workOrder.id}/revisjoner?rapport=${encodeURIComponent(selectedReport.id)}&returnTo=${encodeURIComponent(returnTo ?? viewerUrl)}`
    : null;
  const lockTitle = selectedReport?.isLocked
    ? selectedReport.lockedAt
      ? t("customers.reports.lockedTooltip", {
          date: formatDateLocalized(selectedReport.lockedAt, locale),
          name:
            selectedReport.lockedByName || t("customers.reports.unknownUser"),
        })
      : selectedReport.lockedByName
        ? t("customers.reports.lockedTooltipNoDate", {
            name: selectedReport.lockedByName,
          })
        : undefined
    : undefined;
  const acknowledgementTitle = acknowledgement?.by
    ? t("customers.reportList.acknowledgedBy", {
        name: acknowledgement.by,
      })
    : undefined;
  const canOpenCustomer =
    viewer.role !== "CUSTOMER" && hasPermission(viewer, "customers.view");
  const canOpenWorkOrder =
    viewer.role !== "CUSTOMER" && hasPermission(viewer, "workorders.view");
  const workOrderHref =
    viewer.role === "TECHNICIAN"
      ? `/mine-oppdrag/${workOrder.id}`
      : `/oppdrag/${workOrder.id}`;

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-[var(--canvas,#f4f5f2)]">
      <PageShell className="flex min-h-full flex-col">
        <PageHeader
          title={heading}
          icon={<Icon name="file" className="h-5 w-5" />}
          subtitle={
            <div className="space-y-2">
              <p className="type-meta flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--muted,#62685f)]">
                <Icon name="folder" className="h-3.5 w-3.5 shrink-0" />
                {canOpenWorkOrder ? (
                  <Link
                    href={workOrderHref}
                    className="font-bold text-[var(--ink,#101310)] underline decoration-[var(--signal,#d8ff3e)] decoration-2 underline-offset-2 transition hover:decoration-[var(--ink,#101310)]"
                  >
                    {workOrder.title}
                  </Link>
                ) : (
                  <span className="font-bold text-[var(--ink,#101310)]">
                    {workOrder.title}
                  </span>
                )}
                {workOrder.customer?.name && (
                  <>
                    <span aria-hidden>·</span>
                    <Icon name="building" className="h-3.5 w-3.5 shrink-0" />
                    {canOpenCustomer && workOrder.customer ? (
                      <Link
                        href={`/kunder/${workOrder.customer.id}`}
                        className="font-bold text-[var(--ink,#101310)] underline decoration-[var(--signal,#d8ff3e)] decoration-2 underline-offset-2 transition hover:decoration-[var(--ink,#101310)]"
                      >
                        {workOrder.customer.name}
                      </Link>
                    ) : (
                      <span>{workOrder.customer.name}</span>
                    )}
                  </>
                )}
                {workOrder.orderNumber && (
                  <>
                    <span aria-hidden>·</span>
                    <span className="font-mono tabular-nums">
                      #{workOrder.orderNumber}
                    </span>
                  </>
                )}
              </p>

              {selectedReport && (
                <div className="flex flex-wrap items-center gap-1">
                  {selectedReport.reportNumber && (
                    <span className="type-micro shrink-0 rounded-full border border-[var(--ink,#101310)] bg-[var(--paper,#f2efe6)] px-2 py-0.5 font-mono font-bold text-[var(--ink,#101310)]">
                      {t("orders.detail.report.reportNumber", {
                        number: selectedReport.reportNumber,
                      })}
                    </span>
                  )}
                  <span title={lockTitle}>
                    <StatusBadge
                      status={selectedReport.isLocked ? "COMPLETED" : "WAITING"}
                      label={
                        selectedReport.isLocked
                          ? t("customers.reports.locked")
                          : t("customers.reports.openForEdit")
                      }
                    />
                  </span>
                  {acknowledgement && (
                    <span title={acknowledgementTitle}>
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
                  )}
                  {summary && (
                    <StatusBadge
                      status={
                        summary.deviationCount > 0 ? "REJECTED" : "COMPLETED"
                      }
                      label={
                        summary.usesUnits
                          ? t("orders.revisions.unitSummary", {
                              count: summary.unitCount,
                              deviations: summary.deviationCount,
                            })
                          : t("orders.revisions.noUnits")
                      }
                    />
                  )}
                  {revisionsHref && (
                    <Link
                      href={revisionsHref}
                      className={buttonClassName({
                        variant: "ghost",
                        size: "sm",
                      })}
                    >
                      <Icon name="clock" className="h-3.5 w-3.5 shrink-0" />
                      {selectedReport.revision > 0
                        ? t("customers.reports.revisions", {
                            count: selectedReport.revision,
                          })
                        : t("customers.reports.revisionsLabel")}
                    </Link>
                  )}
                </div>
              )}
            </div>
          }
          actions={
            <>
              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`${buttonClassName({ variant: "secondary" })} flex-1 whitespace-nowrap sm:flex-none`}
              >
                <Icon name="file" className="h-4 w-4 shrink-0" />
                {t("orders.pdfViewer.openInNewTab")}
              </a>
              <a
                href={downloadUrl}
                download
                className={`${buttonClassName({ variant: "primary" })} flex-1 whitespace-nowrap sm:flex-none`}
              >
                <Icon
                  name="arrowRight"
                  className="h-4 w-4 shrink-0 rotate-90"
                />
                {t("orders.reportViewer.download")}
              </a>
              <Link
                href={backHref}
                className={`${buttonClassName({ variant: "secondary" })} flex-1 whitespace-nowrap sm:flex-none`}
              >
                <Icon
                  name="arrowRight"
                  className="h-4 w-4 shrink-0 rotate-180"
                />
                {backLabel}
              </Link>
            </>
          }
        />

        <div className="flex min-h-0 flex-1 flex-col">
          <PdfViewer
            src={pdfUrl}
            title={iframeTitle}
            downloadHref={downloadUrl}
            openHref={pdfUrl}
          />
        </div>
      </PageShell>
    </div>
  );
}
