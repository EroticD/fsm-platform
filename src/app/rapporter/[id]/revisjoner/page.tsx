import { requireModulePage } from "@/lib/module-guards";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { formatDateLocalized, formatDateTimeLocalized } from "@/lib/dates";
import { isLineCommentKey, readLineComment } from "@/lib/report-answers";
import {
  revisionFields,
  revisionLegacyAnswers,
  revisionStatus,
} from "@/lib/report-revision";
import {
  getReportRevision,
  getWorkOrderRevisionOverview,
  type ReportRevisionSnapshot,
} from "@/server/report-revisions";
import MarkdownView from "@/components/MarkdownView";
import Icon from "@/components/icons";
import Card from "@/components/ui/Card";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import SectionCard from "@/components/SectionCard";
import StatusBadge from "@/components/StatusBadge";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import { buttonClassName } from "@/components/ui/Button";

const EYEBROW = "type-eyebrow text-[var(--muted,#62685f)]";
const MUTED = "text-[var(--muted,#62685f)]";
const INSET =
  "rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3";

function safeImageSrc(url: string | null | undefined): string | null {
  const value = (url ?? "").trim();
  if (value.startsWith("/uploads/")) return value;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(value)) return value;
  return null;
}

function FieldRows({
  fields,
  answers,
  notAnswered,
  yes,
  no,
}: {
  fields: Array<Record<string, unknown>>;
  answers: Record<string, unknown>;
  notAnswered: string;
  yes: string;
  no: string;
}) {
  if (fields.length === 0) {
    return (
      <>
        {Object.entries(answers)
          .filter(([key]) => !isLineCommentKey(key))
          .map(([key, value]) => (
            <div key={key} className="type-ui">
              <span className="font-bold text-[var(--ink,#101310)]">{key}: </span>
              <span className={MUTED}>{String(value)}</span>
            </div>
          ))}
      </>
    );
  }

  return (
    <>
      {fields.map((field) => {
        const id = typeof field.id === "string" ? field.id : "";
        const label = typeof field.label === "string" ? field.label : id;
        const type = typeof field.type === "string" ? field.type : "";
        const answer = answers[id];
        const comment = id ? readLineComment(answers, id) : "";

        let rendered: string;
        if (type === "CHECKBOX") rendered = answer ? yes : no;
        else if (answer === undefined || answer === null || answer === "")
          rendered = notAnswered;
        else rendered = String(answer);

        return (
          <div key={id} className="type-ui space-y-1">
            <div>
              <span className="font-bold text-[var(--ink,#101310)]">{label}: </span>
              {type === "TEXT" || type === "TEXTAREA" ? (
                typeof answer === "string" && answer.trim() ? (
                  <div className="mt-1 border-l-2 border-[var(--line,#dedcd1)] pl-2">
                    <MarkdownView value={answer} size="sm" />
                  </div>
                ) : (
                  <span className={MUTED}>{notAnswered}</span>
                )
              ) : (
                <span className="text-[var(--ink,#101310)]">{rendered}</span>
              )}
            </div>
            {comment && (
              <div className="type-meta rounded-r border-l-2 border-[var(--warning-text,#7a4f0c)] bg-[var(--warning-surface,#fdf5e4)] px-2 py-1 text-[var(--warning-text,#7a4f0c)]">
                <MarkdownView value={comment} size="xs" />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export async function RevisionSnapshot({
  revision,
  reportName,
}: {
  revision: ReportRevisionSnapshot;
  reportName: string;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const fields = revisionFields(revision);
  const status = revisionStatus(revision);
  const legacyAnswers = revisionLegacyAnswers(revision);
  const signaturesRedacted = revision.signaturesRedacted === true;
  const technicianSignature = signaturesRedacted
    ? null
    : safeImageSrc(revision.technicianSignatureUrl);
  const customerSignature = signaturesRedacted
    ? null
    : safeImageSrc(revision.customerSignatureUrl);

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-1.5">
          <Icon name="clock" className="h-4 w-4 shrink-0" />
          {t("orders.revisions.snapshotTitle", {
            revision: revision.revision,
          })}
        </span>
      }
      description={`${reportName}${
        revision.completedAt
          ? ` · ${formatDateLocalized(revision.completedAt, locale)}`
          : ""
      }`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/rapporter/${revision.workOrder.id}/revisjoner/${revision.id}`}
            className={`${buttonClassName({ variant: "secondary" })} shrink-0`}
          >
            <Icon name="file" className="h-4 w-4 shrink-0" />
            {t("orders.revisions.openPdf")}
          </Link>
          <a
            href={`/api/rapporter/revisjoner/${revision.id}/pdf?download=1`}
            className={`${buttonClassName({ variant: "primary" })} shrink-0`}
          >
            <Icon name="arrowRight" className="h-4 w-4 shrink-0 rotate-90" />
            {t("orders.revisions.downloadPdf")}
          </a>
        </div>
      }
    >
      <div className="space-y-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className={INSET}>
          <p className={EYEBROW}>{t("orders.revisions.reason")}</p>
          <p className="type-ui mt-1 text-[var(--ink,#101310)]">
            {revision.reason || t("orders.revisions.noReason")}
          </p>
          {revision.reportNumber && (
            <p className={`type-meta mt-1 ${MUTED}`}>
              {t("orders.revisions.reportNumber")}:{" "}
              <span className="font-mono font-bold text-[var(--ink,#101310)]">
                {revision.reportNumber}
              </span>
            </p>
          )}
          <p className={`type-meta mt-1 ${MUTED}`}>
            {t("orders.revisions.actor")}:{" "}
            <span className="font-bold text-[var(--ink,#101310)]">
              {revision.actorName || t("orders.revisions.unknownActor")}
            </span>
          </p>
          <p className={`type-meta mt-1 font-mono ${MUTED}`}>
            {t("orders.revisions.createdAt")}:{" "}
            {formatDateTimeLocalized(revision.createdAt, locale)}
          </p>
        </div>
        <div className={INSET}>
          {revision.requiresUnits && (
            <>
              <p className={EYEBROW}>{t("orders.revisions.status")}</p>
              <p className="mt-1">
                <StatusBadge
                  status={status === "AVVIK" ? "REJECTED" : "COMPLETED"}
                  label={
                    status === "AVVIK"
                      ? t("orders.detail.report.deviation")
                      : t("orders.detail.report.approved")
                  }
                />
              </p>
            </>
          )}
          <p className={`type-meta ${MUTED} ${revision.requiresUnits ? "mt-1" : ""}`}>
            {revision.requiresUnits
              ? t("orders.revisions.unitSummary", {
                  count: revision.unitCount,
                  deviations: revision.deviationCount,
                })
              : t("orders.revisions.noUnits")}
          </p>
          {revision.customerAcknowledgedAt && (
            <p className="type-meta mt-1 inline-flex items-center gap-1.5 text-[var(--ink,#101310)]">
              <Icon name="check" className="h-3.5 w-3.5 shrink-0" />
              {t("p3.portalReports.acknowledged", {
                date: formatDateLocalized(
                  revision.customerAcknowledgedAt,
                  locale,
                ),
              })}
              {revision.customerAcknowledgedBy
                ? ` · ${revision.customerAcknowledgedBy}`
                : ""}
            </p>
          )}
        </div>
      </div>

      {revision.requiresUnits ? (
        <div className="space-y-2">
          {revision.units.map((unit, index) => {
            let answers: Record<string, unknown> = {};
            try {
              answers = JSON.parse(unit.answersJson || "{}");
            } catch {}
            return (
              <div
                key={unit.id}
                className="overflow-hidden rounded-xl border border-[var(--line,#dedcd1)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2">
                  <div className="min-w-0">
                    <p className="type-ui flex items-center gap-1.5 text-[var(--ink,#101310)]">
                      <Icon name="wrench" className="h-3.5 w-3.5 shrink-0" />
                      {index + 1}.{" "}
                      {unit.label || t("orders.revisions.noUnitLabel")}
                    </p>
                    <p className={`type-meta mt-0.5 font-mono ${MUTED}`}>
                      {unit.serialNumber ||
                        t("orders.detail.report.noSerialNumber")}
                      {unit.location ? ` · ${unit.location}` : ""}
                    </p>
                  </div>
                  <StatusBadge
                    status={unit.status === "AVVIK" ? "REJECTED" : "COMPLETED"}
                    label={
                      unit.status === "AVVIK"
                        ? t("orders.detail.report.deviationShort")
                        : t("orders.detail.report.approvedShort")
                    }
                  />
                </div>
                <div className="space-y-2 bg-[var(--surface,#fffdf8)] p-3">
                  <FieldRows
                    fields={fields}
                    answers={answers}
                    notAnswered={t("orders.detail.report.notAnswered")}
                    yes={t("orders.detail.report.yesDone")}
                    no={t("orders.detail.report.noUnchecked")}
                  />
                </div>
                {unit.comment && (
                  <div className="border-t border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2">
                    <MarkdownView value={unit.comment} size="sm" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
          <FieldRows
            fields={fields}
            answers={
              revision.units[0]
                ? (() => {
                    try {
                      return JSON.parse(
                        revision.units[0].answersJson || "{}",
                      ) as Record<string, unknown>;
                    } catch {
                      return legacyAnswers;
                    }
                  })()
                : legacyAnswers
            }
            notAnswered={t("orders.detail.report.notAnswered")}
            yes={t("orders.detail.report.yesDone")}
            no={t("orders.detail.report.noUnchecked")}
          />
          {revision.units[0]?.comment && (
            <MarkdownView value={revision.units[0].comment} size="sm" />
          )}
        </div>
      )}

      {(technicianSignature || customerSignature || signaturesRedacted) && (
        <div className="grid grid-cols-1 gap-2 border-t border-[var(--line,#dedcd1)] pt-3 sm:grid-cols-2">
          <div className={INSET}>
            <p className={`mb-1 ${EYEBROW}`}>
              {t("orders.detail.report.technicianSignature")}
            </p>
            {signaturesRedacted ? (
              <p className={`type-meta rounded border border-dashed border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2 py-3 ${MUTED}`}>
                {t("orders.detail.report.reportNoAccess")}
              </p>
            ) : technicianSignature ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={technicianSignature}
                alt={t("orders.detail.report.technicianSignature")}
                className="h-20 rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]"
              />
            ) : null}
            <p className="type-ui mt-1 text-[var(--ink,#101310)]">
              {revision.technicianName || t("orders.detail.report.noName")}
            </p>
          </div>
          <div className={INSET}>
            <p className={`mb-1 ${EYEBROW}`}>
              {t("orders.detail.report.customerSignature")}
            </p>
            {signaturesRedacted ? (
              <p className={`type-meta rounded border border-dashed border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2 py-3 ${MUTED}`}>
                {t("orders.detail.report.reportNoAccess")}
              </p>
            ) : customerSignature ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={customerSignature}
                alt={t("orders.detail.report.customerSignature")}
                className="h-20 rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]"
              />
            ) : null}
            <p className="type-ui mt-1 text-[var(--ink,#101310)]">
              {revision.customerName || t("orders.detail.report.noName")}
            </p>
          </div>
        </div>
      )}

      {revision.comments && (
        <div className="border-t border-[var(--line,#dedcd1)] pt-3">
          <p className={`mb-1 ${EYEBROW}`}>
            {t("orders.detail.report.generalNotes")}
          </p>
          <MarkdownView value={revision.comments} />
        </div>
      )}
      </div>
    </SectionCard>
  );
}

export default async function ReportRevisionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ rapport?: string; revisjon?: string; returnTo?: string }>;
}) {
  await requireModulePage("reports");
  const user = await getCurrentUser();
  if (!user?.isActive) redirect("/logg-inn");

  const t = await getTranslations("common");
  const locale = await getLocale();
  const { id } = await params;
  const query = await searchParams;
  const returnTo = (() => {
    const raw = String(query.returnTo ?? "").trim();
    if (!raw || raw.length > 1000) return null;
    if (raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return null;
    if (!raw.startsWith("/") || raw.startsWith("//")) return null;
    return raw;
  })();
  const backHref =
    returnTo ?? (user.role === "CUSTOMER" ? "/kundeportal" : "/rapporter");
  const withReturnTo = (href: string) =>
    returnTo
      ? `${href}${href.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(returnTo)}`
      : href;

  const overview = await getWorkOrderRevisionOverview(user, id);
  if (!overview.ok) {
    if (overview.error === "forbidden") {
      redirect(user.role === "CUSTOMER" ? "/kundeportal" : "/rapporter");
    }
    return (
      <PageShell className="flex flex-col justify-center">
        <EmptyState
          icon={<Icon name="clock" className="h-5 w-5" />}
          title={t("orders.revisions.notFound")}
          action={
            <Link
              href={user.role === "CUSTOMER" ? "/kundeportal" : "/rapporter"}
              className={buttonClassName({ variant: "secondary" })}
            >
              {t("orders.detail.back")}
            </Link>
          }
        />
      </PageShell>
    );
  }

  const { workOrder, reports } = overview.data;
  const selectedReport =
    reports.find((entry) => entry.report.id === query.rapport) ??
    reports.find((entry) => entry.revisions.length > 0) ??
    reports[0] ??
    null;
  const selectedRevisionId =
    selectedReport?.revisions.find((revision) => revision.id === query.revisjon)
      ?.id ?? selectedReport?.revisions[0]?.id ?? null;

  const snapshot =
    selectedReport && selectedRevisionId
      ? await getReportRevision(user, selectedReport.report.id, selectedRevisionId)
      : null;
  const selectedName = selectedReport
    ? selectedReport.report.name ||
      selectedReport.report.templateTitle ||
      workOrder.title
    : "";

  return (
    <PageShell>
      <div className="space-y-4">
        <PageHeader
          title={t("orders.revisions.title")}
          subtitle={
            <>
              {workOrder.title}
              {workOrder.orderNumber
                ? ` · ${t("orders.detail.orderNumber")}: ${workOrder.orderNumber}`
                : ""}
              {workOrder.customerName ? ` · ${workOrder.customerName}` : ""}
            </>
          }
          icon={<Icon name="clock" className="h-5 w-5" />}
          actions={
            <>
              <Link
                href={withReturnTo(
                  selectedReport
                    ? `/rapporter/${workOrder.id}?rapport=${selectedReport.report.id}`
                    : `/rapporter/${workOrder.id}`,
                )}
                className={buttonClassName({ variant: "secondary" })}
              >
                <Icon name="file" className="h-4 w-4 shrink-0" />
                {t("orders.revisions.openCurrentPdf")}
              </Link>
              <Link
                href={backHref}
                className={buttonClassName({ variant: "secondary" })}
              >
                <Icon
                  name="arrowRight"
                  className="h-4 w-4 shrink-0 rotate-180"
                />
                {t("orders.revisions.back")}
              </Link>
            </>
          }
        />

        {reports.length === 0 && (
          <EmptyState
            variant="plain"
            icon={<Icon name="clock" className="h-5 w-5" />}
            title={t("orders.revisions.noReports")}
          />
        )}

        {reports.map(({ report, revisions }) => {
          const active = selectedReport?.report.id === report.id;
          const name =
            report.name ||
            report.templateTitle ||
            t("orders.revisions.defaultName");
          return (
            <Card
              as="section"
              key={report.id}
              className={`relative overflow-hidden p-3 transition sm:p-4 ${
                active
                  ? "border-[var(--ink,#101310)] shadow-[0_2px_0_var(--signal,#d8ff3e)]"
                  : ""
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 w-1 bg-[var(--signal,#d8ff3e)]"
                />
              )}
              <div className="mb-2 flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line,#dedcd1)] pb-2">
                <div className="min-w-0">
                  <h2 className="type-ui flex items-center gap-1.5 text-[var(--ink,#101310)]">
                    <Icon name="file" className="h-4 w-4 shrink-0" />
                    {name}
                  </h2>
                  <p className={`type-meta mt-0.5 flex flex-wrap items-center gap-x-1.5 ${MUTED}`}>
                    <span>
                      {t("orders.revisions.currentRevision", {
                        revision: report.revision,
                      })}
                    </span>
                    {report.reportNumber && (
                      <>
                        <span aria-hidden>·</span>
                        <span className="font-mono">
                          {t("orders.revisions.reportNumber")}:{" "}
                          {report.reportNumber}
                        </span>
                      </>
                    )}
                    {report.legalHold && (
                      <>
                        <span aria-hidden>·</span>
                        <StatusBadge
                          status="WAITING"
                          label={t("orders.detail.legalHoldBadge")}
                        />
                      </>
                    )}
                  </p>
                </div>
                {revisions.length === 0 && (
                  <StatusBadge
                    status="OPEN"
                    label={t("orders.revisions.noRevisions")}
                  />
                )}
              </div>

              {revisions.length > 0 && (
                <ul className="space-y-1.5">
                  {revisions.map((revision) => {
                    const selected =
                      active && revision.id === selectedRevisionId;
                    return (
                      <li key={revision.id}>
                        <Link
                          href={withReturnTo(
                            `/rapporter/${workOrder.id}/revisjoner?rapport=${report.id}&revisjon=${revision.id}`,
                          )}
                          className={`block rounded-lg border p-2.5 transition ${
                            selected
                              ? "border-[var(--ink,#101310)] bg-[color-mix(in_srgb,var(--signal,#d8ff3e)_18%,var(--surface,#fffdf8))]"
                              : "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] hover:border-[var(--ink,#101310)]"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="type-ui flex items-center gap-1.5 text-[var(--ink,#101310)]">
                              <Icon name="clock" className="h-3.5 w-3.5 shrink-0" />
                              {t("orders.revisions.revisionLabel", {
                                revision: revision.revision,
                              })}
                              {revision.reason ? ` – ${revision.reason}` : ""}
                            </span>
                            <span className={`type-meta font-mono tabular-nums ${MUTED}`}>
                              {formatDateTimeLocalized(revision.createdAt, locale)}
                            </span>
                          </div>
                          <p className={`type-meta mt-0.5 ${MUTED}`}>
                            {t("orders.revisions.actor")}:{" "}
                            {revision.actorName ||
                              t("orders.revisions.unknownActor")}
                            {revision.requiresUnits
                              ? ` · ${t("orders.revisions.unitSummary", {
                                  count: revision.unitCount,
                                  deviations: revision.deviationCount,
                                })}`
                              : ` · ${t("orders.revisions.noUnits")}`}
                          </p>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          );
        })}

        {snapshot?.ok && (
          <RevisionSnapshot
            revision={snapshot.data}
            reportName={selectedName}
          />
        )}
        {snapshot && !snapshot.ok && (
          <ErrorBanner message={t("orders.revisions.snapshotMissing")} />
        )}
      </div>
    </PageShell>
  );
}
