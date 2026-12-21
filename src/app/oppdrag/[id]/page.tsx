import { Fragment } from "react";
import { redirect } from "next/navigation";
import { WorkStatus } from "@prisma/client";
import { readableTextColor } from "@/lib/colors";
import prisma from "@/lib/prisma";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import NavigateLink from "@/components/NavigateLink";
import TagSelector from "@/components/TagSelector";
import AuditLogTable from "@/components/AuditLogTable";
import CommentSection from "@/components/CommentSection";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import Card from "@/components/ui/Card";
import SectionCard from "@/components/SectionCard";
import { brandInset } from "@/components/ui/brandStyles";
import { buttonClassName } from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import StatusBadge from "@/components/StatusBadge";
import WorkOrderStatusOptions from "@/components/WorkOrderStatusOptions";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import EmptyState from "@/components/EmptyState";
import MarkdownView from "@/components/MarkdownView";
import WorkOrderAttachments from "@/components/WorkOrderAttachments";
import ReportSubmissionCleanup from "@/components/ReportSubmissionCleanup";
import SubmitButton from "@/components/SubmitButton";
import Icon from "@/components/icons";
import { needsComment, parseImageUrls, readLineComment } from "@/lib/report-answers";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { staffForDepartment, workOrderScope } from "@/lib/access";
import { statusSelectOptions } from "@/lib/work-order-status";
import {
  loadWorkOrderStatusConfig,
  selectableCustomStatuses,
  workOrderStatusDisplayLabel,
} from "@/server/work-order-status-settings";
import {
  addContactToCustomer,
  assignTechnician,
  cloneWorkOrder,
  deleteWorkOrder,
  setContact,
  setReportLegalHold,
  setReportLock,
  setTags,
  setTemplate,
  setWorkOrderLegalHold,
  unassignTechnician,
  updateStatus,
} from "./actions";
import CustomerToast from "@/components/customer/CustomerToast";
import { renderDayTimeSummary } from "./day-time-summary";
import {
  formatDateLocalized,
  formatDateRangeLocalized,
  formatDateTimeLocalized,
  parseDateOnly,
  toDateOnly,
  todayInOslo,
} from "@/lib/dates";
import {
  reportAcknowledgement,
  reportDisplayName,
  reportUnitSummary,
} from "@/lib/report-display";
import {
  HMS_TYPE_MESSAGE_KEYS,
  isHmsTemplate,
  splitTemplatesByCategory,
} from "@/lib/template-categories";
import { verifiedSubmittedTemplateId } from "@/lib/report-submission";
import { slaRemainingMinutes, slaStateAt } from "@/lib/sla";
import { moduleEnabled } from "@/server/modules";
import { workOrderAddress } from "@/lib/address";

type ReportField = {
  id: string;
  type?: string;
  label?: string;
  options?: string[];
  commentOptions?: string[];
};

type ReportUnitView = {
  id: string;
  label: string;
  serialNumber: string | null;
  location: string | null;
  status: string;
  answersJson: string;
  comment: string | null;
};

/** Handlingskoder action-wrappers redirecter tilbake med etter vellykket lagring. */
const DETAIL_FEEDBACK_MESSAGE_KEYS: Record<string, string> = {
  tags: "orders.feedback.tagsSaved",
  status: "orders.feedback.statusUpdated",
  montor: "orders.feedback.technicianAssigned",
  "montor-fjernet": "orders.feedback.technicianRemoved",
  kontakt: "orders.feedback.contactSelected",
  "kontakt-lagt-til": "orders.feedback.contactAdded",
  sjekkliste: "orders.feedback.templateAdded",
  "rapport-las": "orders.feedback.reportLockUpdated",
  bevaring: "orders.feedback.legalHoldUpdated",
  "rapport-bevaring": "orders.feedback.reportLegalHoldUpdated",
  klonet: "orders.feedback.cloned",
  oppdatert: "orders.feedback.workOrderUpdated",
  dato: "orders.feedback.workOrderUpdated",
  rekkefolge: "orders.feedback.routeSequenceSaved",
};

const SLA_STATE_KEYS: Record<string, string> = {
  ON_TRACK: "orders.detail.sla.onTrack",
  AT_RISK: "orders.detail.sla.atRisk",
  BREACHED: "orders.detail.sla.breached",
  MET: "orders.detail.sla.met",
  CANCELLED: "orders.detail.sla.cancelled",
};

const SLA_STATE_TONES: Record<string, string> = {
  ON_TRACK:
    "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  AT_RISK:
    "border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)]",
  BREACHED:
    "border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]",
  MET:
    "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  CANCELLED:
    "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--ink,#101310)]",
};

async function ReportContent({ report, template }: { report: any; template: any }) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  let reportStatus = "UKJENT";
  let parsedAnswers: Record<string, unknown> = {};

  if (report?.dataJson) {
    try {
      const parsed = JSON.parse(report.dataJson);
      reportStatus = parsed.status || "UKJENT";
      parsedAnswers = parsed.answers || {};
    } catch {}
  }

  let fields: ReportField[] = [];
  // Bruk øyeblikksbildet fra da rapporten ble signert, med den levende malen
  // som fallback for eldre rapporter.
  const fieldsSource = report?.templateSnapshotJson ?? template?.fieldsJson;
  if (fieldsSource) {
    try {
      const parsed = JSON.parse(fieldsSource);
      if (Array.isArray(parsed)) fields = parsed;
    } catch {}
  }

  const units: ReportUnitView[] = report?.units ?? [];
  const summary = reportUnitSummary(report ?? {});
  const acknowledgement = reportAcknowledgement(report ?? {});
  // Rapporter uten enheter lagrer svarene på én anonym rad. Den raden skal
  // vises som vanlige sjekkpunkter, ikke som et enhetskort.
  const anonymousUnit = !summary.usesUnits ? units[0] : undefined;
  let anonymousAnswers: Record<string, unknown> = parsedAnswers;
  if (anonymousUnit) {
    try {
      const parsed = JSON.parse(anonymousUnit.answersJson || "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        anonymousAnswers = parsed as Record<string, unknown>;
      }
    } catch {}
  }

  // Viser svaret på ett sjekkpunkt. Brukes både for enheter og for eldre rapporter.
  const renderAnswer = (field: ReportField, answer: unknown) => {
    if (field.type === "CHECKBOX") {
      return (
        <span className={answer ? "font-black text-[var(--success-text,#283509)]" : "font-bold text-[var(--muted,#62685f)]"}>
          {answer ? t("orders.detail.report.yesDone") : t("orders.detail.report.noUnchecked")}
        </span>
      );
    }
    if (field.type === "STATUS") {
      return answer ? (
        <span className={needsComment(field, answer) ? "font-black text-[var(--risk-text,#b42318)]" : "font-black text-[var(--success-text,#283509)]"}>
          {String(answer)}
        </span>
      ) : (
        <span className="text-[var(--muted,#62685f)]">{t("orders.detail.report.notAssessed")}</span>
      );
    }
    if (field.type === "SIGNATURE") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2 py-0.5 font-bold text-[var(--ink,#101310)]">
          <Icon name="pen" className="h-3.5 w-3.5 shrink-0" />
          {answer ? t("orders.detail.report.signedBy", { name: String(answer) }) : t("orders.detail.report.notSigned")}
        </span>
      );
    }
    if (field.type === "IMAGE") {
      const urls = parseImageUrls(answer);
      if (urls.length === 0) return <span className="text-[var(--muted,#62685f)]">{t("orders.detail.report.notAttached")}</span>;
      return (
        <span className="flex flex-wrap gap-2">
          {urls.map((url, index) => (
            <a key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer" className="block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={t("orders.detail.report.attachmentAlt", { number: index + 1 })}
                className="h-20 w-20 rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] object-cover transition hover:border-[var(--ink,#101310)]"
              />
            </a>
          ))}
        </span>
      );
    }
    return (
      <span className="font-medium italic text-[var(--ink,#101310)]">
        {answer !== undefined && answer !== "" ? `"${String(answer)}"` : <span className="text-[var(--muted,#62685f)]">{t("orders.detail.report.notAnswered")}</span>}
      </span>
    );
  };

  /** Én linje i rapporten: sjekkpunktet, svaret og eventuell kommentar til linjen. */
  const fieldRow = (field: ReportField, answers: Record<string, unknown>, key: string) => {
    const comment = readLineComment(answers, field.id);
    const alert = needsComment(field, answers[field.id]);
    const answer = answers[field.id];
    // Fritekstsvar kan inneholde Markdown, og vises derfor som eget avsnitt.
    const longText =
      field.type === "TEXTAREA" || field.type === "TEXT" || !field.type || field.type === undefined;

    return (
      <div key={key} className="text-sm">
        <div className={alert ? "font-bold text-[var(--risk-text,#b42318)]" : undefined}>
          <span className="font-bold text-[var(--ink,#101310)]">{field.label}: </span>
          {!longText && renderAnswer(field, answer)}
        </div>
        {longText && (
          <div className="mt-1 border-l-2 border-[var(--line,#dedcd1)] pl-2 text-[var(--ink,#101310)]">
            {typeof answer === "string" && answer.trim() ? (
              <MarkdownView value={answer} />
            ) : (
              <span className="font-medium text-[var(--muted,#62685f)]">{t("orders.detail.report.notAnswered")}</span>
            )}
          </div>
        )}
        {comment && (
          <div className="mt-1 flex gap-1.5 rounded-r border-l-4 border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] py-1 pl-2 text-[13px] text-[var(--warning-text,#7a4f0c)]">
            <Icon name="note" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="flex-1">
              <MarkdownView value={comment} size="xs" />
            </div>
          </div>
        )}
      </div>
    );
  };

  const signatureBlock = (label: string, url?: string | null, name?: string | null) => {
    if (!url && !name) return null;
    return (
      <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
        <p className="mb-1 text-xs font-black uppercase tracking-[0.12em] text-[var(--muted,#62685f)]">{label}</p>
        {url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt={label} className="h-20 rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]" />
        )}
        <p className="mt-1 text-sm font-bold text-[var(--ink,#101310)]">{name || t("orders.detail.report.noName")}</p>
      </div>
    );
  };

  const technicianSignature = signatureBlock(t("orders.detail.report.technicianSignature"), report?.technicianSignatureUrl, report?.technicianName);
  const customerSignature = signatureBlock(t("orders.detail.report.customerSignature"), report?.customerSignatureUrl, report?.customerName);

  return (
    <div className="space-y-4 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3 text-sm sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        {report?.reportNumber && (
          <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-1 text-xs font-bold tracking-wide text-[var(--muted,#62685f)]">
            {t("orders.detail.report.reportNumber", {
              number: report.reportNumber,
            })}
          </span>
        )}
        {summary.usesUnits && (
          <>
            <span className="text-xs font-black uppercase tracking-wider text-[var(--muted,#62685f)]">{t("orders.detail.report.mainResult")}</span>
            <span className={`rounded-full border px-3 py-1 text-xs font-bold ${reportStatus === "GODKJENT" ? "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]" : "border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]"}`}>
              {reportStatus === "GODKJENT" ? t("orders.detail.report.approved") : t("orders.detail.report.deviation")}
            </span>
          </>
        )}
        {report?.legalHold && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-3 py-1 text-xs font-black uppercase tracking-wide text-[var(--risk-text,#b42318)]">
            <Icon name="shield" className="h-3.5 w-3.5 shrink-0" />
            {t("orders.detail.legalHoldBadge")}
          </span>
        )}
        {acknowledgement.acknowledged && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-3 py-1 text-xs font-bold text-[var(--success-text,#283509)]">
            <Icon name="check" className="h-3.5 w-3.5 shrink-0" />
            {t("orders.detail.report.customerAcknowledged", { date: formatDateLocalized(acknowledgement.at, locale) })}
          </span>
        )}
      </div>

      {acknowledgement.acknowledged && acknowledgement.comment && (
        <div className="rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-3 py-2 text-sm text-[var(--success-text,#283509)]">
          <p className="text-xs font-black uppercase tracking-wider text-[var(--success-text,#283509)]">
            {t("orders.detail.report.customerAcknowledgementComment")}
          </p>
          <p className="mt-1 whitespace-pre-wrap">{acknowledgement.comment}</p>
          {acknowledgement.by && (
            <p className="mt-1 text-xs text-[var(--success-text,#283509)]">{acknowledgement.by}</p>
          )}
        </div>
      )}

      {/* ENHETER */}
      {summary.usesUnits && units.length > 0 && (
        <div className="mt-3 space-y-3 border-t border-[var(--line,#dedcd1)] pt-3">
          <p className="text-xs font-black uppercase tracking-wider text-[var(--muted,#62685f)]">
            {t("orders.detail.report.unitsChecked", { count: units.length })}
          </p>

          {units.map((unit, index: number) => {
            let answers: Record<string, unknown> = {};
            try {
              answers = JSON.parse(unit.answersJson || "{}");
            } catch {}

            return (
              <div key={unit.id} className="overflow-hidden rounded-xl border border-[var(--line,#dedcd1)]">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2">
                  <div>
                    <p className="text-sm font-black text-[var(--ink,#101310)]">{index + 1}. {unit.label}</p>
                    <p className="text-xs text-[var(--muted,#62685f)]">
                      {unit.serialNumber ? t("orders.detail.report.serialNumber", { number: unit.serialNumber }) : t("orders.detail.report.noSerialNumber")}
                      {unit.location ? ` • ${unit.location}` : ""}
                    </p>
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 text-xs font-bold ${unit.status === "AVVIK" ? "border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]" : "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]"}`}>
                    {unit.status === "AVVIK" ? t("orders.detail.report.deviationShort") : t("orders.detail.report.approvedShort")}
                  </span>
                </div>

                {fields.length > 0 && (
                  <div className="space-y-2 bg-[var(--surface,#fffdf8)] p-3">
                    {fields.map((field) => fieldRow(field, answers, field.id))}
                  </div>
                )}

                {unit.comment && (
                  <div className="border-t border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2 text-sm italic text-[var(--ink,#101310)]">
                    <MarkdownView value={unit.comment} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* SJEKKPUNKTER (rapporter uten enheter, eller eldre rapporter) */}
      {!summary.usesUnits && fields.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-[var(--line,#dedcd1)] pt-3">
          <p className="text-xs font-black uppercase tracking-wider text-[var(--muted,#62685f)]">{t("orders.detail.report.answersTitle")}</p>
          <div className="space-y-2 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
            {fields.map((field) => fieldRow(field, anonymousAnswers, field.id))}
          </div>
          {anonymousUnit?.comment && (
            <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2 text-sm italic">
              <MarkdownView value={anonymousUnit.comment} />
            </div>
          )}
        </div>
      )}

      {summary.usesUnits && units.length === 0 && fields.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-[var(--line,#dedcd1)] pt-3">
          <p className="text-xs font-black uppercase tracking-wider text-[var(--muted,#62685f)]">{t("orders.detail.report.answersTitle")}</p>
          <div className="space-y-2 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
            {fields.map((field) => fieldRow(field, parsedAnswers, field.id))}
          </div>
        </div>
      )}

      {/* SIGNATURER */}
      {(technicianSignature || customerSignature) && (
        <div className="grid grid-cols-1 gap-3 border-t border-[var(--line,#dedcd1)] pt-3 sm:grid-cols-2">
          {technicianSignature}
          {customerSignature}
        </div>
      )}

      {report?.comments && (
        <div className="border-t border-[var(--line,#dedcd1)] pt-3">
          <span className="mb-1 block text-xs font-black uppercase tracking-wider text-[var(--muted,#62685f)]">{t("orders.detail.report.generalNotes")}</span>
          <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 italic text-[var(--ink,#101310)]">
            <MarkdownView value={report.comments} />
          </div>
        </div>
      )}
    </div>
  );
}

export default async function AdminWorkOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    error?: string;
    reportSubmitted?: string;
    ok?: string;
  }>;
}) {
  const resolvedParams = await params;
  const workOrderId = resolvedParams.id;
  const { error, reportSubmitted, ok } = await searchParams;
  const t = await getTranslations("common");
  const locale = await getLocale();

  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "workorders.view")) redirect("/");

  // Avdelingssperren gjelder også direkte lenker: en montør kan ikke åpne et
  // oppdrag som hører til en annen avdeling.
  const workOrder = await prisma.workOrder.findFirst({
    where: { id: workOrderId, ...workOrderScope(user) },
    include: {
      department: true,
      customer: { include: { contacts: true } },
      site: true,
      contact: true,
      technicians: true,
      templates: true,
      tags: true,
      customStatus: true,
      skillRequirements: { include: { skill: true } },
      reports: {
        where: { deletedAt: null },
        include: { units: { orderBy: { sortOrder: "asc" } } },
        orderBy: { createdAt: "desc" },
      },
      workComments: { orderBy: { createdAt: "desc" } },
      attachments: { orderBy: { id: "desc" } },
      product: true,
      salesOrder: {
        select: { id: true, orderNumber: true, title: true, status: true },
      },
      externalOrder: {
        select: { id: true, source: true, externalId: true, priority: true },
      },
      visits: {
        select: {
          id: true,
          startsAt: true,
          routeSequence: true,
          status: true,
          enRouteAt: true,
          onSiteAt: true,
          doneAt: true,
          travelFromEndedAt: true,
          timePauses: {
            select: { phase: true, startedAt: true, endedAt: true },
            orderBy: { startedAt: "asc" },
          },
          workSessions: {
            select: { startedAt: true, endedAt: true, endReason: true },
            orderBy: { startedAt: "asc" },
          },
        },
        orderBy: [{ startsAt: "asc" }, { sequence: "asc" }],
      },
      slaClocks: {
        where: { state: { not: "CANCELLED" } },
        orderBy: { startedAt: "desc" },
        take: 5,
        include: { policy: { select: { id: true, name: true } } },
      },
    }
  });

  // Historikken skal vise hele oppdraget, ikke bare rader skrevet direkte på
  // WorkOrder. Montørens handlinger logges på visitten (entityType «Visit»)
  // med workOrderId i metadata; uten dette filteret forsvant de fra
  // oppdragssiden selv om de lå i revisjonsloggen.
  const auditLogs = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entityType: "WorkOrder", entityId: workOrderId },
        { metadata: { path: ["workOrderId"], equals: workOrderId } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  if (!workOrder) {
    return (
      <PageShell size="narrow">
        <EmptyState
          icon={<Icon name="alert" className="h-6 w-6" />}
          title={t("orders.detail.notFoundTitle")}
          action={
            <Link
              href="/"
              className={buttonClassName({ variant: "primary" })}
            >
              {t("orders.detail.goToDashboard")}
            </Link>
          }
        />
      </PageShell>
    );
  }

  // Kansellerte oppdrag er avsluttet og skal ikke vises til montørene.
  // Kontoret kan fortsatt åpne dem for oppfølging og historikk.
  if (user.role === "TECHNICIAN" && workOrder.status === "CANCELLED") {
    redirect("/oppdrag");
  }

  // Bare en faktisk låst rapport for denne malen gir kvittering og rydding.
  const reportSubmittedVerified = verifiedSubmittedTemplateId(
    reportSubmitted,
    workOrder.reports,
  );

  const isAdmin = user.role === "ADMIN";
  const isClosed =
    workOrder.status === "COMPLETED" || workOrder.status === "CANCELLED";
  const canUpdate = hasPermission(user, "workorders.update");
  // Kansellering krever workorders.edit, også når administrator gjenåpner et
  // lukket oppdrag til en annen lukket status.
  const canCancel = hasPermission(user, "workorders.edit");
  // Selve oppdraget låses først når det er fullført. En låst rapport skal
  // ikke hindre redigering av et oppdrag som fortsatt er under arbeid.
  const canEdit = canCancel && !isClosed;
  const canModify = canUpdate && !isClosed;
  const canAssign = hasPermission(user, "workorders.assign") && !isClosed;
  const canDeleteWorkOrder = hasPermission(user, "workorders.delete") && !isClosed;
  const canCreate = hasPermission(user, "workorders.create");
  const [reportsEnabled, smsEnabled, inventoryEnabled, expensesEnabled] = await Promise.all([
    moduleEnabled("reports"),
    moduleEnabled("sms"),
    moduleEnabled("inventory"),
    moduleEnabled("fieldExpenses"),
  ]);
  const canWriteReports =
    reportsEnabled && hasPermission(user, "reports.write");
  const canViewReports =
    reportsEnabled && hasPermission(user, "reports.view");
  const canManageCustomers = hasPermission(user, "customers.manage");

  const statusLabels: Record<WorkStatus, string> = {
    OPEN: t("orders.detail.statusOpen"),
    PENDING: t("orders.detail.statusPending"),
    PLANNED: t("orders.detail.statusPlanned"),
    IN_PROGRESS: t("orders.detail.statusInProgress"),
    WAITING: t("orders.detail.statusWaiting"),
    COMPLETED: t("orders.detail.statusCompleted"),
    CANCELLED: t("orders.detail.statusCancelled"),
  };
  // Alle åpne statuser kan velges fritt, i tillegg til fullført/kansellert.
  // En låst rapport påvirker ikke valgene – den låser bare rapporten.
  // PENDING er systemets startstatus og tilbys ikke som manuelt valg.
  const allowedStatusOptions = statusSelectOptions(workOrder.status, isAdmin);
  // Egne statuser er globale og aktive; de grupperes etter kategori i velgeren.
  const statusConfig = await loadWorkOrderStatusConfig();
  const availableCustomStatuses = selectableCustomStatuses(
    workOrder.status,
    isAdmin,
    statusConfig.customStatuses,
  );
  const currentStatusLabel = workOrderStatusDisplayLabel(
    workOrder.status,
    workOrder.customStatus,
    (status) => statusLabels[status],
  );
  // Kansellering er en egen, avsluttende handling med egen bekreftelse.
  const canCancelNow =
    canUpdate &&
    canCancel &&
    workOrder.status !== "CANCELLED" &&
    allowedStatusOptions.includes("CANCELLED");
  const statusOptions = allowedStatusOptions.filter(
    (status) => status !== "CANCELLED",
  );

  const allTemplates = await prisma.template.findMany({ orderBy: { title: 'asc' } });
  const availableTemplates = allTemplates.filter(template => !workOrder.templates.some(wt => wt.id === template.id));
  const {
    service: serviceTemplates,
    hms: hmsTemplates,
  } = splitTemplatesByCategory(workOrder.templates);
  // Service-sjekklistene vises først, deretter HMS-dokumentasjonen, slik at
  // eksisterende serviceflyt er uendret og HMS får en tydelig seksjon.
  const orderedTemplates = [...serviceTemplates, ...hmsTemplates];
  // En rapport skal vises selv om malen er fjernet fra oppdraget. Rapporter
  // som matcher en mal vises i malblokken; resten havner i «Rapport uten mal».
  // Rapporten mappes på mal-id slik at samme rapport aldri kan vises to steder.
  const linkedTemplateIds = new Set(
    workOrder.templates.map((template) => template.id),
  );
  const reportByTemplateId = new Map<
    string,
    (typeof workOrder.reports)[number]
  >();
  const orphanReports: typeof workOrder.reports = [];
  for (const report of workOrder.reports) {
    if (report.templateId && linkedTemplateIds.has(report.templateId)) {
      reportByTemplateId.set(report.templateId, report);
    } else {
      orphanReports.push(report);
    }
  }
  const {
    service: availableServiceTemplates,
    hms: availableHmsTemplates,
  } = splitTemplatesByCategory(availableTemplates);
  const allTags = await prisma.tag.findMany({ orderBy: { name: 'asc' } });

  const staffUsers = await prisma.user.findMany({
    where: staffForDepartment(workOrder.departmentId),
    orderBy: { name: 'asc' },
    take: 100,
  });
  const availableTechnicians = staffUsers.filter(u => !workOrder.technicians.some((tech) => tech.id === u.id));

  const scheduledLabel = formatDateRangeLocalized(
    workOrder.scheduledFor,
    workOrder.scheduledTo,
    locale,
  );
  const scheduledEnd = workOrder.scheduledTo ?? workOrder.scheduledFor;
  const startOfToday = parseDateOnly(todayInOslo()) ?? new Date();
  const isOverdue = Boolean(
    scheduledEnd && !isClosed && scheduledEnd < startOfToday,
  );
  const resolvedAddress = workOrderAddress(workOrder);
  const hasAddress = Boolean(resolvedAddress.address);
  const feedbackKey = ok ? DETAIL_FEEDBACK_MESSAGE_KEYS[ok] : undefined;
  const canCompleteNow =
    canUpdate && !isClosed && statusOptions.includes("COMPLETED");

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("metadata.routes.oppdrag")}
        title={workOrder.title}
        icon={<Icon name="clipboard" className="h-5 w-5" />}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge
              status={workOrder.status}
              label={currentStatusLabel}
            />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-0.5 text-xs font-bold text-[var(--muted,#62685f)]">
              <span className="type-eyebrow">{t("date")}</span>
              <span className="tabular-nums">
                {scheduledLabel || t("orders.detail.noDate")}
              </span>
            </span>
            {isOverdue && (
              <span className="rounded-full border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-2.5 py-0.5 text-xs font-bold text-[var(--risk-text,#b42318)]">
                {t("orders.list.overdue")}
              </span>
            )}
            <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-0.5 text-xs font-bold text-[var(--muted,#62685f)]">
              {t("orders.detail.department", {
                name: workOrder.department.name,
              })}
            </span>
            {workOrder.legalHold && (
              <span
                className="rounded-full border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-2.5 py-0.5 text-xs font-bold text-[var(--risk-text,#b42318)]"
                title={t("orders.detail.legalHoldHint")}
              >
                {t("orders.detail.legalHoldBadge")}
              </span>
            )}
            {!workOrder.legalHold &&
              workOrder.reports.some((report) => report.legalHold) && (
                <span
                  className="rounded-full border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-2.5 py-0.5 text-xs font-bold text-[var(--risk-text,#b42318)]"
                  title={t("orders.detail.legalHoldReportHint")}
                >
                  {t("orders.detail.legalHoldReportBadge")}
                </span>
              )}
          </span>
        }
        actions={
          <>
            {canAssign && (
              <a
                href="#tildel"
                className={buttonClassName({ variant: "secondary" })}
              >
                {t("orders.detail.assign")}
              </a>
            )}
            {canEdit && (
              <>
                <Link
                  href={`/oppdrag/${workOrder.id}/rediger`}
                  className={buttonClassName({
                    variant: canCompleteNow ? "secondary" : "primary",
                  })}
                >
                  {t("orders.detail.editWorkOrder")}
                </Link>
                <Link
                  href={`/oppdrag/${workOrder.id}/rediger#office-edit-scheduled-for`}
                  className={buttonClassName({ variant: "secondary" })}
                >
                  {t("orders.detail.moveDate")}
                </Link>
              </>
            )}
            {canCompleteNow && (
              <ConfirmSubmitForm
                action={updateStatus}
                confirmMessage={t("orders.detail.completeConfirm")}
              >
                <input type="hidden" name="workOrderId" value={workOrder.id} />
                <input type="hidden" name="status" value="COMPLETED" />
                <button
                  type="submit"
                  className={buttonClassName({ variant: "primary" })}
                >
                  {t("orders.detail.completeWorkOrder")}
                </button>
              </ConfirmSubmitForm>
            )}
            {canCreate && isClosed && (
              <form action={cloneWorkOrder}>
                <input type="hidden" name="workOrderId" value={workOrder.id} />
                <button
                  type="submit"
                  className={buttonClassName({ variant: "secondary" })}
                >
                  {t("orders.detail.cloneWorkOrder")}
                </button>
              </form>
            )}
            {isAdmin && (
              <form
                action={setWorkOrderLegalHold}
                className="flex flex-wrap items-center gap-2"
              >
                <input type="hidden" name="workOrderId" value={workOrder.id} />
                <input
                  type="hidden"
                  name="hold"
                  value={workOrder.legalHold ? "false" : "true"}
                />
                {workOrder.legalHold && (
                  <input
                    type="text"
                    name="reason"
                    required
                    maxLength={1000}
                    placeholder={t("orders.detail.legalHoldReleaseReason")}
                    aria-label={t("orders.detail.legalHoldReleaseReason")}
                    title={t("orders.detail.legalHoldReleaseReasonHint")}
                    className="min-h-11 min-w-[12rem] rounded-xl border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-xs font-medium text-[var(--ink,#101310)] outline-none focus:border-[var(--risk-text,#b42318)]"
                  />
                )}
                <button
                  type="submit"
                  title={t("orders.detail.legalHoldHint")}
                  className={buttonClassName({
                    variant: workOrder.legalHold ? "danger-outline" : "secondary",
                    size: "sm",
                  })}
                >
                  {workOrder.legalHold
                    ? t("orders.detail.legalHoldDisable")
                    : t("orders.detail.legalHoldEnable")}
                </button>
              </form>
            )}
            {canDeleteWorkOrder && (
              <ConfirmSubmitForm
                action={deleteWorkOrder}
                confirmMessage={t("orders.detail.deleteConfirm", {
                  title: workOrder.title,
                })}
                confirmLabel={t("orders.detail.moveToTrash")}
                danger
              >
                <input type="hidden" name="workOrderId" value={workOrder.id} />
                <button
                  type="submit"
                  className={buttonClassName({
                    variant: "danger-outline",
                    size: "sm",
                  })}
                >
                  {t("orders.detail.deleteWorkOrder")}
                </button>
              </ConfirmSubmitForm>
            )}
            {inventoryEnabled && hasPermission(user, "equipment.view") && (
              <Link
                href={`/lager/oppdrag/${workOrder.id}`}
                className={buttonClassName({ variant: "secondary" })}
              >
                {t("inventory.workOrderLink")}
              </Link>
            )}
            {expensesEnabled && hasPermission(user, "workorders.view") && (
              <Link
                href={`/utlegg?oppdrag=${workOrder.id}`}
                className={buttonClassName({ variant: "secondary" })}
              >
                {t("expenses.workOrderLink")}
              </Link>
            )}
            <Link href="/" className={buttonClassName({ variant: "ghost" })}>
              {t("orders.detail.back")}
            </Link>
          </>
        }
      />

      <Card as="section" className="p-4 sm:p-5">
        <p className="type-meta mb-2 flex flex-wrap items-center gap-2 text-[var(--muted,#62685f)]">
          <span className="rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-1.5 py-0.5">
            {t("orders.detail.reference")} {workOrder.reference}
          </span>
          {workOrder.orderNumber ? (
            <span className="rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-1.5 py-0.5">
              {t("orders.list.orderNumber")} {workOrder.orderNumber}
            </span>
          ) : null}
          {workOrder.salesOrder ? (
            <Link
              href={`/ordre/${workOrder.salesOrder.id}`}
              className="rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-1.5 py-0.5 font-bold hover:underline"
            >
              Salgsordre {workOrder.salesOrder.orderNumber}
            </Link>
          ) : null}
          {workOrder.externalOrder ? (
            <span className="rounded border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-1.5 py-0.5">
              Kilde {workOrder.externalOrder.source} · {workOrder.externalOrder.externalId}
            </span>
          ) : null}
        </p>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className={`${brandInset} min-w-0 px-3 py-2`}>
            <p className="type-eyebrow text-[var(--ink,#101310)]">
              {t("customer")}
            </p>
            <div className="mt-0.5 line-clamp-2 text-sm font-bold leading-5">
              {workOrder.customer ? (
                <Link
                  href={`/kunder/${workOrder.customerId}`}
                  className="hover:underline"
                >
                  {workOrder.customer.name}
                </Link>
              ) : (
                <span>{t("orders.detail.internalOrder")}</span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--muted,#62685f)]">
              {hasAddress ? (
                <NavigateLink
                  latitude={workOrder.site?.latitude ?? workOrder.latitude}
                  longitude={workOrder.site?.longitude ?? workOrder.longitude}
                  address={resolvedAddress.address ?? undefined}
                  postalCode={resolvedAddress.postalCode ?? undefined}
                  city={resolvedAddress.city ?? undefined}
                  label={t("fieldTools.navigate")}
                  newTabLabel={t("fieldTools.newTab")}
                />
              ) : (
                <span className="italic">{t("orders.detail.noAddress")}</span>
              )}
            </p>
            {workOrder.site && (
              <p className="mt-0.5 truncate text-xs font-bold text-[var(--ink,#101310)]">
                {t("orders.detail.site")}: {workOrder.site.name}
              </p>
            )}
          </div>

          <div className={`${brandInset} min-w-0 px-3 py-2`}>
            <p className="type-eyebrow text-[var(--ink,#101310)]">
              {t("orders.detail.contact")}
            </p>
            {workOrder.contact ? (
              <>
                <p className="mt-0.5 truncate text-sm font-bold">
                  {workOrder.contact.name}
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-xs font-bold">
                  {workOrder.contact.phone && (
                    <a
                      href={`tel:${workOrder.contact.phone}`}
                      className="text-[var(--ink,#101310)] hover:underline"
                    >
                      {workOrder.contact.phone}
                    </a>
                  )}
                  {workOrder.contact.email && (
                    <a
                      href={`mailto:${workOrder.contact.email}`}
                      className="truncate text-[var(--ink,#101310)] hover:underline"
                    >
                      {workOrder.contact.email}
                    </a>
                  )}
                </p>
                {smsEnabled && (
                  <Link
                    href={`/meldinger?oppdrag=${workOrder.id}`}
                    className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs font-bold text-[var(--ink,#101310)] hover:underline"
                  >
                    <Icon name="mail" className="h-3.5 w-3.5 shrink-0" />
                    {t("sms.nav")}
                  </Link>
                )}
              </>
            ) : (
              <p className="mt-1 text-xs italic text-[var(--muted,#62685f)]">
                {t("orders.detail.noContact")}
              </p>
            )}
          </div>

          <div className={`${brandInset} min-w-0 px-3 py-2`}>
            <p className="type-eyebrow text-[var(--ink,#101310)]">
              {t("technician")}
            </p>
            {workOrder.technicians.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {workOrder.technicians.map((tech) => (
                  <a
                    key={tech.id}
                    href="#tildel"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-2 py-0.5 text-xs font-bold text-[var(--success-text,#283509)] hover:border-[var(--success-text,#283509)]"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[var(--success-text,#283509)]"
                      aria-hidden
                    />
                    {tech.name}
                  </a>
                ))}
              </div>
            ) : (
              <a
                href="#tildel"
                className="mt-1 inline-flex text-xs font-bold text-[var(--risk-text,#b42318)] hover:underline"
              >
                {t("orders.detail.noTechnicians")}
              </a>
            )}
          </div>
        </div>

        <details className={`${brandInset} group mt-2`}>
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 py-2 text-xs font-bold [&::-webkit-details-marker]:hidden">
            <span
              aria-hidden
              className="text-[var(--muted,#62685f)] transition group-open:rotate-90"
            >
              ▸
            </span>
            {t("orders.detail.tagsCount", {
              count: workOrder.tags.length,
            })}
          </summary>
          <div className="space-y-2 border-t border-[var(--line,#dedcd1)] p-3">
            {workOrder.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {workOrder.tags.map((tag) => (
                  <span
                    key={tag.id}
                    className="rounded-full px-2.5 py-1 text-xs font-bold"
                    suppressHydrationWarning
                    style={{
                      backgroundColor: tag.color || "#3b82f6",
                      color: readableTextColor(tag.color || "#3b82f6"),
                    }}
                  >
                    {tag.name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs italic text-[var(--muted,#62685f)]">
                {t("orders.detail.noTags")}
              </p>
            )}
            {canEdit && (
              <form action={setTags} className="space-y-2">
                <input type="hidden" name="workOrderId" value={workOrder.id} />
                {/* TagSelector viser egne valgknapper. Den separate «valgte tags»-
                    forhåndsvisningen skjules her for å unngå dobbelt visning. */}
                <div className="[&>div>div.border-t]:hidden">
                  <TagSelector
                    allTags={allTags}
                    selectedTagNames={workOrder.tags.map((tag) => tag.name)}
                  />
                </div>
                <button
                  type="submit"
                  className={buttonClassName({
                    variant: "secondary",
                    size: "sm",
                  })}
                >
                  {t("orders.detail.saveTags")}
                </button>
              </form>
            )}
          </div>
        </details>
      </Card>

        {feedbackKey ? (
          <CustomerToast message={t(feedbackKey)} tone="success" />
        ) : null}

        {error === "locked" && (
          <div className="rounded-lg border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-4 py-3 text-sm font-bold text-[var(--warning-text,#7a4f0c)]">
            {t("orders.errors.locked")}
          </div>
        )}

        {error === "ugyldig-status" && (
          <div className="rounded-lg border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm font-bold text-[var(--risk-text,#b42318)]">
            {t("orders.errors.invalidStatus")}
          </div>
        )}

        {error === "legal-hold" && (
          <div className="rounded-lg border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm font-bold text-[var(--risk-text,#b42318)]">
            {t("orders.errors.legalHold")}
          </div>
        )}

        {error && !["locked", "ugyldig-status", "legal-hold"].includes(error) && (
          <div className="rounded-lg border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm font-bold text-[var(--risk-text,#b42318)]">
            {t("orders.errors.generic")}
          </div>
        )}

        {reportSubmittedVerified && (
          <ReportSubmissionCleanup
            userId={user.id}
            workOrderId={workOrder.id}
            templateId={reportSubmittedVerified}
            verified
          />
        )}

        <div className="space-y-4">

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-start-3 lg:row-start-1">

              <Card as="section" id="status" className="scroll-mt-4 p-4">
                <h2 className="type-eyebrow mb-3 border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
                  {t("orders.detail.changeStatus")}
                </h2>
                {isClosed && (
                  <p className="mb-3 rounded-lg border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-3 py-2 text-xs font-bold text-[var(--warning-text,#7a4f0c)]">
                    {t("orders.detail.closedLocked")}
                  </p>
                )}
                {canUpdate && (!isClosed || isAdmin) ? (
                  <>
                    {/*
                      Uten en egen klientkomponent kan vi ikke lese select-verdien
                      i React. CSS-en bytter derfor mellom en deaktivert knapp
                      (gjeldende status valgt) og den aktive knappen (ny status
                      valgt). Dagens status er dessuten disabled og kan ikke
                      velges på nytt.
                    */}
                    <style>{`
                      .status-form .status-submit-ready { display: none; }
                      .status-form:has(select[name="status"] option:checked:not([value="${workOrder.status}"])) .status-submit-disabled { display: none; }
                      .status-form:has(select[name="status"] option:checked:not([value="${workOrder.status}"])) .status-submit-ready { display: inline-block; }
                    `}</style>
                    <ConfirmSubmitForm
                      action={updateStatus}
                      confirmMessage={t("orders.detail.completeConfirm")}
                      confirmWhenField="status"
                      confirmWhenValue="COMPLETED"
                      className="status-form flex flex-col gap-3"
                    >
                      <input type="hidden" name="workOrderId" value={workOrder.id} />
                      <Select
                        name="status"
                        defaultValue={workOrder.status}
                        className="w-full font-bold disabled:opacity-60"
                      >
                        <option value={workOrder.status} disabled>
                          {currentStatusLabel} ({t("orders.detail.currentStatus")})
                        </option>
                        <WorkOrderStatusOptions
                          statusOptions={statusOptions}
                          customStatuses={availableCustomStatuses}
                          statusLabels={statusLabels}
                          currentCustomStatusId={workOrder.customStatusId}
                          groupLabels={{
                            OPEN: t("settings.workOrderStatus.categories.OPEN"),
                            PLANNED: t(
                              "settings.workOrderStatus.categories.PLANNED",
                            ),
                            CLOSED: t(
                              "settings.workOrderStatus.categories.CLOSED",
                            ),
                          }}
                        />
                      </Select>
                      {isAdmin && isClosed && (
                        <label className="text-xs font-bold text-[var(--muted,#62685f)]">
                          {t("orders.detail.reopenReason")}
                          <Textarea
                            name="reason"
                            rows={2}
                            maxLength={1000}
                            required={isClosed}
                            placeholder={t("orders.detail.reopenReasonPlaceholder")}
                            className="mt-1"
                          />
                        </label>
                      )}
                      <SubmitButton
                        disabled
                        pendingLabel={t("orders.detail.updatingStatus")}
                        className={`${buttonClassName({
                          variant: "secondary",
                        })} status-submit-disabled w-full`}
                      >
                        {t("orders.detail.updateStatus")}
                      </SubmitButton>
                      <SubmitButton
                        disabled={statusOptions.length === 0}
                        pendingLabel={t("orders.detail.updatingStatus")}
                        className={`${buttonClassName({
                          variant: "secondary",
                        })} status-submit-ready w-full`}
                      >
                        {t("orders.detail.updateStatus")}
                      </SubmitButton>
                    </ConfirmSubmitForm>
                    {canCancelNow && (
                      <ConfirmSubmitForm
                        action={updateStatus}
                        confirmMessage={t("orders.detail.cancelConfirm")}
                        confirmWhenField="status"
                        confirmWhenValue="CANCELLED"
                        danger
                        className="mt-3 flex flex-col gap-2"
                      >
                        <input type="hidden" name="workOrderId" value={workOrder.id} />
                        <input type="hidden" name="status" value="CANCELLED" />
                        {isAdmin && isClosed && (
                          <label className="text-xs font-bold text-[var(--muted,#62685f)]">
                            {t("orders.detail.cancelReason")}
                            <Textarea
                              name="reason"
                              rows={2}
                              maxLength={1000}
                              required
                              placeholder={t("orders.detail.cancelReasonPlaceholder")}
                              className="mt-1"
                            />
                          </label>
                        )}
                        <SubmitButton
                          pendingLabel={t("orders.detail.updatingStatus")}
                          className={`${buttonClassName({
                            variant: "danger-outline",
                          })} w-full`}
                        >
                          {t("orders.detail.cancelWorkOrder")}
                        </SubmitButton>
                      </ConfirmSubmitForm>
                    )}
                  </>
                ) : (
                  <p className="text-sm italic text-[var(--muted,#62685f)]">
                    {t("orders.detail.noStatusPermission")}
                  </p>
                )}
              </Card>

              <Card as="section" className="p-4 text-sm">
                <h2 className="type-eyebrow mb-3 border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
                  {t("orders.detail.locationTitle")}
                </h2>
                <div className="space-y-1">
                  <p className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                    {t("orders.detail.address")}
                  </p>
                  <p className="font-bold">
                    {hasAddress ? (
                      <NavigateLink
                        latitude={workOrder.site?.latitude ?? workOrder.latitude}
                        longitude={workOrder.site?.longitude ?? workOrder.longitude}
                        address={workOrder.site?.address ?? workOrder.address ?? workOrder.customer?.address}
                        postalCode={workOrder.site?.postalCode ?? workOrder.postalCode ?? workOrder.customer?.postalCode}
                        city={workOrder.site?.city ?? workOrder.city ?? workOrder.customer?.city}
                        label={t("fieldTools.navigate")}
                        newTabLabel={t("fieldTools.newTab")}
                      />
                    ) : (
                      <span className="text-xs italic text-[var(--muted,#62685f)]">{t("orders.detail.noAddress")}</span>
                    )}
                  </p>
                  {workOrder.site && (
                    <p className="text-xs font-bold text-[var(--ink,#101310)]">
                      {t("orders.detail.site")}: {workOrder.site.name}
                    </p>
                  )}
                </div>

                {workOrder.creatorName && (
                  <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
                    <strong>{t("orders.detail.createdBy")}</strong> {workOrder.creatorName}
                  </p>
                )}

                {canEdit && canManageCustomers && workOrder.customer && (
                  <div className="mt-3 space-y-3 border-t border-[var(--line,#dedcd1)] pt-3">
                    <form action={setContact} className="flex flex-col gap-2">
                      <input type="hidden" name="workOrderId" value={workOrder.id} />
                      <Select
                        name="contactId"
                        defaultValue={workOrder.contactId || ""}
                        className="min-w-0 flex-1 font-bold"
                      >
                        <option value="">{t("orders.edit.noContact")}</option>
                        {workOrder.customer.contacts.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}{c.role ? ` (${c.role})` : ""}
                          </option>
                        ))}
                      </Select>
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("orders.detail.saveContact")}
                      </button>
                    </form>

                    <details className={brandInset}>
                      <summary className="cursor-pointer select-none px-3 py-2 text-xs font-bold">
                        {t("orders.detail.newContact")}
                      </summary>
                      <form action={addContactToCustomer} className="space-y-2 border-t border-[var(--line,#dedcd1)] p-3">
                        <input type="hidden" name="workOrderId" value={workOrder.id} />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <Input required name="name" placeholder={t("orders.detail.namePlaceholder")} />
                          <Input name="role" placeholder={t("orders.detail.rolePlaceholder")} />
                          <Input type="email" name="email" placeholder={t("orders.detail.emailPlaceholder")} />
                          <Input type="tel" name="phone" placeholder={t("orders.detail.phonePlaceholder")} />
                        </div>
                        <button
                          type="submit"
                          className={`${buttonClassName({
                            variant: "secondary",
                            size: "sm",
                          })} w-full`}
                        >
                          {t("orders.detail.addAndSelect")}
                        </button>
                      </form>
                    </details>
                  </div>
                )}
              </Card>

              <Card as="section" id="tildel" className="scroll-mt-4 p-4 text-sm">
                <h2 className="type-eyebrow mb-3 border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
                  {t("orders.detail.techniciansTitle")}
                </h2>
                {workOrder.technicians.length > 0 ? (
                  <div className="space-y-2">
                    {workOrder.technicians.map(tech => (
                      <div key={tech.id} className={`${brandInset} flex min-w-0 items-center gap-2 p-2.5 font-bold text-[var(--ink,#101310)]`}>
                        <span className="h-2 w-2 flex-shrink-0 rounded-full bg-[var(--success-text,#283509)]" />
                        <span className="min-w-0 flex-1 truncate">{tech.name}</span>
                        {canAssign && (
                          <form action={unassignTechnician} className="flex-shrink-0">
                            <input type="hidden" name="workOrderId" value={workOrder.id} />
                            <input type="hidden" name="technicianId" value={tech.id} />
                            <button
                              type="submit"
                              className={buttonClassName({
                                variant: "danger-outline",
                                size: "sm",
                              })}
                            >
                              {t("orders.detail.remove")}
                            </button>
                          </form>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-bold text-[var(--risk-text,#b42318)]">{t("orders.detail.noTechnicians")}</p>
                )}

                {canAssign && availableTechnicians.length > 0 && (
                  <form action={assignTechnician} className="mt-3 flex flex-col gap-2 border-t border-[var(--line,#dedcd1)] pt-3">
                    <input type="hidden" name="workOrderId" value={workOrder.id} />
                    <Select
                      name="technicianId"
                      required
                      defaultValue=""
                      className="min-w-0 flex-1 font-bold"
                    >
                      <option value="" disabled>{t("orders.detail.selectTechnician")}</option>
                      {availableTechnicians.map((tech) => (
                        <option key={tech.id} value={tech.id}>
                          {tech.name} ({tech.role === 'ADMIN' ? t("orders.detail.roleAdmin") : tech.role === 'OFFICE' ? t("orders.detail.roleOffice") : t("orders.detail.roleTechnician")})
                        </option>
                      ))}
                    </Select>
                    <button
                      type="submit"
                      className={buttonClassName({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      {t("orders.detail.addTechnician")}
                    </button>
                  </form>
                )}
              </Card>

              {(workOrder.skillRequirements ?? []).length > 0 && (
                <Card as="section" className="p-4 text-sm">
                  <h2 className="type-eyebrow mb-3 border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
                    {t("orders.skills.title")}
                  </h2>
                  <ul className="space-y-2">
                    {(workOrder.skillRequirements ?? []).map((requirement) => (
                      <li
                        key={requirement.skillId}
                        className={`${brandInset} flex min-w-0 flex-wrap items-center gap-2 p-2.5`}
                      >
                        <span className="min-w-0 flex-1 break-words font-bold text-[var(--ink,#101310)]">
                          {requirement.skill.label}
                          {requirement.skill.category
                            ? ` · ${requirement.skill.category}`
                            : ""}
                        </span>
                        <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-0.5 text-2xs font-black uppercase">
                          {requirement.mandatory
                            ? t("orders.skills.requiredBadge")
                            : t("orders.skills.optionalBadge")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <WorkOrderAttachments
                workOrderId={workOrderId}
                attachments={workOrder.attachments.map((a) => ({
                  id: a.id,
                  fileName: a.fileName,
                  dataUrl: a.dataUrl,
                }))}
                canUpload={canModify}
                canDelete={isAdmin && !isClosed}
              />

              {/* Kommentarer ligger i sidepanelet sammen med vedlegg. */}
              <CommentSection
                entityType="workOrder"
                entityId={workOrderId}
                existingComments={workOrder.workComments?.map(c => ({
                  id: c.id,
                  content: c.content,
                  authorName: c.authorName,
                  createdAt: c.createdAt.toISOString(),
                })) || []}
                currentUserName={user?.name || null}
                canWrite={canUpdate}
              />

            </div>

            <div className="space-y-4 lg:col-span-2 lg:col-start-1 lg:row-start-1">

              {/* SLA – klokken er beregnet server-side med åpningstider. */}
              {(workOrder.slaClocks?.length ?? 0) > 0 && (
                <SectionCard
                  title={t("orders.detail.sla.title")}
                  action={
                    <span className="text-xs font-bold text-[var(--muted,#62685f)]">
                      {t("orders.detail.sla.hint")}
                    </span>
                  }
                >
                  <div className="space-y-2">
                    {workOrder.slaClocks.map((clock) => {
                      const slaNow = new Date();
                      const state = slaStateAt(clock, slaNow);
                      const remaining = slaRemainingMinutes(clock, slaNow);
                      const terminal =
                        Boolean(clock.resolvedAt) ||
                        state === "MET" ||
                        state === "CANCELLED";
                      return (
                        <div
                          key={clock.id}
                          className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold">
                              {clock.policy.name}
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-2xs font-black uppercase ${
                                SLA_STATE_TONES[state] ??
                                SLA_STATE_TONES.ON_TRACK
                              }`}
                            >
                              {t(SLA_STATE_KEYS[state] ?? SLA_STATE_KEYS.ON_TRACK)}
                            </span>
                          </div>
                          <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                            <div className="flex gap-1.5">
                              <dt className="font-bold text-[var(--muted,#62685f)]">
                                {t("orders.detail.sla.respondBy")}:
                              </dt>
                              <dd>
                                {formatDateTimeLocalized(
                                  clock.respondBy,
                                  locale,
                                  "–",
                                )}
                              </dd>
                            </div>
                            <div className="flex gap-1.5">
                              <dt className="font-bold text-[var(--muted,#62685f)]">
                                {t("orders.detail.sla.resolveBy")}:
                              </dt>
                              <dd>
                                {formatDateTimeLocalized(
                                  clock.resolveBy,
                                  locale,
                                  "–",
                                )}
                              </dd>
                            </div>
                            {clock.respondedAt ? (
                              <div className="flex gap-1.5">
                                <dt className="font-bold text-[var(--muted,#62685f)]">
                                  {t("orders.detail.sla.respondedAt")}:
                                </dt>
                                <dd>
                                  {formatDateTimeLocalized(
                                    clock.respondedAt,
                                    locale,
                                    "–",
                                  )}
                                </dd>
                              </div>
                            ) : null}
                            {clock.resolvedAt ? (
                              <div className="flex gap-1.5">
                                <dt className="font-bold text-[var(--muted,#62685f)]">
                                  {t("orders.detail.sla.resolvedAt")}:
                                </dt>
                                <dd>
                                  {formatDateTimeLocalized(
                                    clock.resolvedAt,
                                    locale,
                                    "–",
                                  )}
                                </dd>
                              </div>
                            ) : null}
                          </dl>
                          {!terminal ? (
                            <p className="mt-1 text-xs font-bold">
                              {remaining >= 0
                                ? t("orders.detail.sla.timeLeft", {
                                    minutes: remaining,
                                  })
                                : t("orders.detail.sla.overdue", {
                                    minutes: Math.abs(remaining),
                                  })}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </SectionCard>
              )}

              {/* DAGER OG TID – skrivebeskyttet sammendrag. Kontoret styrer
                  datoene på oppdraget; felten registrerer tid per arbeidsdag. */}
              <Card as="section" id="dager" className="scroll-mt-4 p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line,#dedcd1)] pb-2">
                  <h2 className="type-eyebrow text-[var(--ink,#101310)]">
                    {t("orders.detail.time.title")}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="/kalender/dispatch"
                      className={buttonClassName({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      {t("orders.detail.time.dispatch")}
                    </a>
                    <a
                      href={`/kalender?dato=${toDateOnly(workOrder.scheduledFor)}`}
                      className={buttonClassName({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      {t("orders.detail.time.calendar")}
                    </a>
                  </div>
                </div>
                <p className="mb-3 text-xs font-medium text-[var(--muted,#62685f)]">
                  {t("orders.detail.time.hint")}
                </p>
                {renderDayTimeSummary({
                  visits: workOrder.visits,
                  workOrderId: workOrder.id,
                  scheduledFor: workOrder.scheduledFor,
                  scheduledTo: workOrder.scheduledTo,
                  locale,
                  t,
                })}
              </Card>

              <Card as="section" className="p-4 sm:p-5">
                <h2 className="type-eyebrow mb-2 text-[var(--ink,#101310)]">
                  {t("orders.detail.descriptionTitle")}
                </h2>
                {workOrder.description ? (
                  <MarkdownView value={workOrder.description} className="font-medium text-[var(--ink,#101310)]" />
                ) : (
                  <p className="text-sm font-medium text-[var(--ink,#101310)]">{t("orders.detail.noDescription")}</p>
                )}
              </Card>

              <Card as="section" className="p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line,#dedcd1)] pb-2">
                  <h2 className="type-eyebrow text-[var(--ink,#101310)]">
                    {t("orders.detail.checklistsTitle")}
                  </h2>
                  <span className="text-xs font-bold text-[var(--muted,#62685f)]">
                    {t("orders.detail.checklistsCount", {
                      done: workOrder.reports.length,
                      total: workOrder.templates.length,
                    })}
                  </span>
                </div>

                {!isClosed && workOrder.reports.some((report) => report.isLocked) && (
                  <p className="mb-3 rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] px-3 py-2 text-xs font-bold text-[var(--success-text,#283509)]">
                    {t("orders.detail.checklistLockedOnly")}
                  </p>
                )}

                {workOrder.templates.length === 0 && workOrder.reports.length === 0 && (
                  <p className="mb-4 text-sm italic text-[var(--muted,#62685f)]">{t("orders.detail.noChecklists")}</p>
                )}

                {workOrder.templates.length > 0 && (
                  <div className="space-y-4 mb-6">
                    {orderedTemplates.map((template, templateIndex) => {
                      const report = reportByTemplateId.get(template.id);
                      // Skjemaet kan fylles ut både fra feltportalen og herfra.
                      const fillHref = `/mine-oppdrag/${workOrder.id}/skjema/${template.id}?returnTo=${encodeURIComponent(`/oppdrag/${workOrder.id}`)}`;
                      const startsHmsSection =
                        templateIndex === serviceTemplates.length &&
                        hmsTemplates.length > 0;

                      return (
                        <Fragment key={template.id}>
                        {startsHmsSection && (
                          <div className="flex items-center gap-2 pt-2">
                            <span className="text-xs font-black uppercase tracking-[0.14em] text-[var(--success-text,#283509)]">
                              {t("orders.templateGroups.hms")}
                            </span>
                            <span className="h-px flex-1 bg-[var(--line,#dedcd1)]" />
                          </div>
                        )}
                        <div className="rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 sm:p-4">
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="flex flex-wrap items-center gap-2 text-base font-black text-[var(--ink,#101310)]">
                              {template.title}
                              {isHmsTemplate(template) && (
                                <span
                                  className="rounded-full border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-2 py-0.5 text-xs font-black uppercase tracking-wide text-[var(--success-text,#283509)]"
                                  title={t("orders.templateGroups.hms")}
                                >
                                  {template.hmsType
                                    ? t(HMS_TYPE_MESSAGE_KEYS[template.hmsType])
                                    : t("orders.templateGroups.hmsBadge")}
                                </span>
                              )}
                            </span>
                            <div className="flex items-center gap-2 flex-wrap">
                              {report ? (
                                <>
                                  <span className="rounded-full border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-3 py-1 text-xs font-bold text-[var(--success-text,#283509)]">{t("orders.detail.filled")}</span>
                                  {report.isLocked ? (
                                    <span className="rounded-full border border-[var(--ink,#101310)] bg-[var(--ink,#101310)] px-3 py-1 text-xs font-bold text-[var(--paper,#f2efe6)]">{t("orders.detail.locked")}</span>
                                  ) : (
                                    <span className="rounded-full border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-3 py-1 text-xs font-bold text-[var(--warning-text,#7a4f0c)]">{t("orders.detail.unlocked")}</span>
                                  )}
                                  {canViewReports && (
                                    <>
                                      <Link
                                        href={`/rapporter/${workOrder.id}?rapport=${report.id}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="whitespace-nowrap rounded-md bg-[var(--ink,#101310)] px-2.5 py-1.5 text-xs font-bold text-[var(--paper,#f2efe6)] transition hover:opacity-85"
                                      >
                                        {t("orders.detail.openPdf")}
                                      </Link>
                                      <Link
                                        href={`/rapporter/${workOrder.id}/revisjoner?rapport=${report.id}`}
                                        className="whitespace-nowrap rounded-md border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink,#101310)] transition hover:border-[var(--ink,#101310)]"
                                      >
                                        {t("orders.detail.revisions", { count: report.revision })}
                                      </Link>
                                    </>
                                  )}
                                  {canWriteReports && canModify && !report.isLocked && (
                                    <Link
                                      href={fillHref}
                                      className="whitespace-nowrap rounded-md border border-[var(--ink,#101310)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink,#101310)] transition hover:bg-[var(--ink,#101310)] hover:text-[var(--paper,#f2efe6)]"
                                    >
                                      {t("orders.detail.fillAgain")}
                                    </Link>
                                  )}
                                  {isAdmin && (
                                    <form action={setReportLock} className="flex items-center gap-2 flex-wrap">
                                      <input type="hidden" name="workOrderId" value={workOrder.id} />
                                      <input type="hidden" name="reportId" value={report.id} />
                                      <input type="hidden" name="lock" value={report.isLocked ? "0" : "1"} />
                                      {report.isLocked && (
                                        <input
                                          type="text"
                                          name="reason"
                                          required
                                          maxLength={1000}
                                          aria-label={t("orders.detail.unlockReason")}
                                          placeholder={t("orders.detail.unlockReasonPlaceholder")}
                                          title={t("orders.detail.unlockReasonRequired")}
                                          className="min-w-[12rem] rounded-md border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink,#101310)] outline-none focus:border-[var(--warning-text,#7a4f0c)]"
                                        />
                                      )}
                                      <button
                                        type="submit"
                                        className={`whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-bold transition ${
                                          report.isLocked
                                            ? "border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)] hover:border-[var(--warning-text,#7a4f0c)]"
                                            : "border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] text-[var(--ink,#101310)] hover:border-[var(--ink,#101310)]"
                                        }`}
                                      >
                                        {report.isLocked ? t("orders.detail.unlockForEdit") : t("orders.detail.lockAgain")}
                                      </button>
                                    </form>
                                  )}
                                  {isAdmin && (
                                    <form action={setReportLegalHold} className="flex items-center gap-2 flex-wrap">
                                      <input type="hidden" name="workOrderId" value={workOrder.id} />
                                      <input type="hidden" name="reportId" value={report.id} />
                                      <input type="hidden" name="hold" value={report.legalHold ? "false" : "true"} />
                                      {report.legalHold && (
                                        <input
                                          type="text"
                                          name="reason"
                                          required
                                          maxLength={1000}
                                          aria-label={t("orders.detail.legalHoldReleaseReason")}
                                          placeholder={t("orders.detail.legalHoldReleaseReason")}
                                          title={t("orders.detail.legalHoldReleaseReasonHint")}
                                          className="min-w-[12rem] rounded-md border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink,#101310)] outline-none focus:border-[var(--risk,#b42318)]"
                                        />
                                      )}
                                      <button
                                        type="submit"
                                        className={`whitespace-nowrap rounded-md border px-2.5 py-1.5 text-xs font-bold transition ${
                                          report.legalHold
                                            ? "border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)] hover:border-[var(--risk,#b42318)]"
                                            : "border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--surface,#fffdf8)] text-[var(--warning-text,#7a4f0c)] hover:border-[var(--warning-text,#7a4f0c)]"
                                        }`}
                                      >
                                        {report.legalHold
                                          ? t("orders.detail.reportLegalHoldDisable")
                                          : t("orders.detail.reportLegalHoldEnable")}
                                      </button>
                                    </form>
                                  )}
                                </>
                              ) : (
                                <>
                                  <span className="rounded-full border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-3 py-1 text-xs font-bold text-[var(--warning-text,#7a4f0c)]">{t("orders.detail.waitingFill")}</span>
                                  {canWriteReports && canModify && (
                                    <Link
                                      href={fillHref}
                                      className="whitespace-nowrap rounded-md border border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] px-2.5 py-1.5 text-xs font-black text-[var(--ink,#101310)] transition hover:opacity-85"
                                    >
                                      {t("orders.detail.fillForm")}
                                    </Link>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {report && !report.isLocked && (
                            <div className="mb-3 rounded-lg border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-3 py-2 text-xs font-bold text-[var(--warning-text,#7a4f0c)]">
                              {t("orders.detail.unlockedWarning")}
                            </div>
                          )}

                          {report ? (
                            canViewReports ? (
                              <ReportContent report={report} template={template} />
                            ) : (
                              <p className="text-xs italic text-[var(--muted,#62685f)]">
                                {t("orders.detail.reportNoAccess")}
                              </p>
                            )
                          ) : (
                            <p className="text-xs italic text-[var(--muted,#62685f)]">{t("orders.detail.waitingForm")}</p>
                          )}
                        </div>
                        </Fragment>
                      );
                    })}
                  </div>
                )}

                {orphanReports.length > 0 && (
                  <div className="mb-6 space-y-4">
                    <div className="flex items-center gap-2 pt-2">
                      <span className="text-xs font-black uppercase tracking-[0.14em] text-[var(--warning-text,#7a4f0c)]">
                        {t("orders.detail.orphanReport")}
                      </span>
                      <span className="h-px flex-1 bg-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)]" />
                    </div>
                    {orphanReports.map((report) => {
                      const summary = reportUnitSummary(report);
                      return (
                        <div
                          key={report.id}
                          className="rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 sm:p-4"
                        >
                          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="flex flex-wrap items-center gap-2 text-base font-black text-[var(--ink,#101310)]">
                              {reportDisplayName(
                                report,
                                t("orders.reportsPage.defaultTitle"),
                              )}
                              <span className="rounded-full border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-2 py-0.5 text-xs font-black uppercase tracking-wide text-[var(--warning-text,#7a4f0c)]">
                                {t("orders.detail.orphanReport")}
                              </span>
                            </span>
                            <div className="flex flex-wrap items-center gap-2">
                              {report.isLocked ? (
                                <span className="rounded-full bg-[var(--ink,#101310)] px-2.5 py-1 text-xs font-bold text-[var(--paper,#f2efe6)]">
                                  {t("orders.detail.locked")}
                                </span>
                              ) : (
                                <span className="rounded-full border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_28%,transparent)] bg-[var(--warning-surface,#fdf5e4)] px-2.5 py-1 text-xs font-bold text-[var(--warning-text,#7a4f0c)]">
                                  {t("orders.detail.unlocked")}
                                </span>
                              )}
                              {canViewReports && (
                                <>
                                  <Link
                                    href={`/rapporter/${workOrder.id}?rapport=${report.id}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="whitespace-nowrap rounded-md bg-[var(--ink,#101310)] px-2.5 py-1.5 text-xs font-bold text-[var(--paper,#f2efe6)] transition hover:opacity-85"
                                  >
                                    {t("orders.detail.openPdf")}
                                  </Link>
                                  <Link
                                    href={`/rapporter/${workOrder.id}/revisjoner?rapport=${report.id}`}
                                    className="whitespace-nowrap rounded-md border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5 text-xs font-bold text-[var(--ink,#101310)] transition hover:border-[var(--ink,#101310)]"
                                  >
                                    {t("orders.detail.revisions", { count: report.revision })}
                                  </Link>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                            {report.reportNumber && (
                              <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1 font-bold tracking-wide text-[var(--muted,#62685f)]">
                                {t("orders.detail.report.reportNumber", {
                                  number: report.reportNumber,
                                })}
                              </span>
                            )}
                            <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1 font-bold text-[var(--muted,#62685f)]">
                              {formatDateLocalized(
                                report.completedAt,
                                locale,
                                undefined,
                                t("orders.reportsPage.noDate"),
                              )}
                            </span>
                            <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1 font-bold text-[var(--muted,#62685f)]">
                              {summary.usesUnits
                                ? t("orders.reportsPage.units", {
                                    count: summary.unitCount,
                                  })
                                : t("orders.reportsPage.noUnits")}
                            </span>
                          </div>

                          {canViewReports ? (
                            <ReportContent report={report} template={null} />
                          ) : (
                            <p className="text-xs italic text-[var(--muted,#62685f)]">
                              {t("orders.detail.reportNoAccess")}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {canEdit && availableTemplates.length > 0 && (
                  <div className="border-t border-[var(--line,#dedcd1)] pt-4">
                    <p className="type-eyebrow mb-2 text-[var(--ink,#101310)]">
                      {t("orders.detail.requireChecklists")}
                    </p>
                    <form action={setTemplate} className="flex flex-wrap gap-2">
                      <input type="hidden" name="workOrderId" value={workOrder.id} />
                      <Select
                        name="templateId"
                        required
                        defaultValue=""
                        className="min-w-[200px] flex-1 font-bold"
                      >
                        <option value="" disabled>{t("orders.detail.selectTemplate")}</option>
                        {availableServiceTemplates.length > 0 && (
                          <optgroup label={t("orders.templateGroups.service")}>
                            {availableServiceTemplates.map((template) => (
                              <option key={template.id} value={template.id}>{template.title}</option>
                            ))}
                          </optgroup>
                        )}
                        {availableHmsTemplates.length > 0 && (
                          <optgroup label={t("orders.templateGroups.hms")}>
                            {availableHmsTemplates.map((template) => (
                              <option key={template.id} value={template.id}>{template.title}</option>
                            ))}
                          </optgroup>
                        )}
                      </Select>
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("orders.detail.addTemplate")}
                      </button>
                    </form>
                  </div>
                )}
              </Card>
            </div>
          </div>

          {/* Audit log - full width bottom */}
          <Card as="section" className="p-4 sm:p-5">
            <h2 className="type-eyebrow mb-3 border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
              {t("orders.detail.auditLog")}
            </h2>
            <AuditLogTable logs={auditLogs} />
          </Card>

        </div>
    </PageShell>
  );
}
