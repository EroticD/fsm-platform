import { requireModulePage } from "@/lib/module-guards";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { getReportRevisionForPdf } from "@/server/report-revisions";
import { pdfViewerUrls } from "@/lib/pdf-viewer";
import PdfViewer from "@/components/PdfViewer";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import EmptyState from "@/components/EmptyState";
import { buttonClassName } from "@/components/ui/Button";

/** Bare interne stier godtas som «tilbake»-mål. */
function safeReturnTo(value: string | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > 1000) return null;
  if (raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  return raw;
}

export default async function ReportRevisionPdfViewerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; revisjonId: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  await requireModulePage("reports");
  const t = await getTranslations("common");
  const viewer = await getCurrentUser();
  if (!viewer?.isActive) redirect("/logg-inn");

  const { id, revisjonId } = await params;
  const query = await searchParams;
  const returnTo = safeReturnTo(query.returnTo);
  const result = await getReportRevisionForPdf(viewer, revisjonId);

  // Revisjonen må tilhøre oppdraget i adressen. Uten denne kontrollen kunne en
  // gyldig revisjons-id vises under feil oppdrag i nettleserfanen.
  if (!result.ok || result.data.workOrder.id !== id) {
    const message = result.ok
      ? t("orders.pdfViewer.errors.notFound")
      : result.error === "forbidden"
        ? t("orders.pdfViewer.errors.forbidden")
        : t("orders.pdfViewer.errors.notFound");
    return (
      <PageShell className="flex flex-col justify-center">
        <EmptyState
          icon={<Icon name="alert" className="h-5 w-5" />}
          title={message}
          action={
            <Link
              href={`/rapporter/${id}/revisjoner`}
              className={buttonClassName({ variant: "secondary" })}
            >
              {t("orders.revisions.back")}
            </Link>
          }
        />
      </PageShell>
    );
  }

  const revision = result.data;
  const reportName =
    revision.name ||
    revision.templateTitle ||
    revision.workOrder.title ||
    t("orders.revisions.defaultName");
  const heading = t("orders.revisions.viewerTitle", {
    revision: revision.revision,
    name: reportName,
  });
  const revisionsHref = `/rapporter/${id}/revisjoner?rapport=${encodeURIComponent(
    revision.report.id,
  )}${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ""}`;
  const backHref = returnTo ?? revisionsHref;
  const backLabel = returnTo
    ? t("orders.revisions.back")
    : t("orders.revisions.backToRevisions");
  const { inline: pdfUrl, download: downloadUrl } = pdfViewerUrls(
    `/api/rapporter/revisjoner/${revision.id}/pdf`,
  );

  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-[var(--canvas,#f4f5f2)]">
      <PageShell className="flex min-h-full flex-col">
        <PageHeader
          title={heading}
          icon={<Icon name="clock" className="h-5 w-5" />}
          subtitle={
            <p className="type-meta flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--muted,#62685f)]">
              <Icon name="folder" className="h-3.5 w-3.5 shrink-0" />
              <span className="font-bold text-[var(--ink,#101310)]">
                {revision.workOrder.title}
              </span>
              {revision.report.reportNumber && (
                <>
                  <span aria-hidden>·</span>
                  <span className="font-mono">
                    {t("orders.revisions.reportNumber")}:{" "}
                    {revision.report.reportNumber}
                  </span>
                </>
              )}
            </p>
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
                {t("orders.revisions.downloadPdf")}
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
            title={reportName}
            downloadHref={downloadUrl}
            openHref={pdfUrl}
          />
        </div>
      </PageShell>
    </div>
  );
}
