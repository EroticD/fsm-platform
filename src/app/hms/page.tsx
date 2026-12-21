import { requireModulePage } from "@/lib/module-guards";
import Link from "next/link";
import Icon from "@/components/icons";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { HMS_FORM_GROUPS } from "@/lib/hms";
import { formatDateLocalized } from "@/lib/dates";
import StatusBadge from "@/components/StatusBadge";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import { Field, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import SubmitButton from "@/components/SubmitButton";
import HmsTemplateCard from "@/components/hms/HmsTemplateCard";
import { getHmsOverview } from "@/server/hms";
import { linkHmsTemplate } from "./actions";

const CHIP =
  "inline-flex items-center gap-1.5 rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-0.5 text-xs font-bold text-[var(--ink,#101310)]";

const STATUS_LABEL_KEYS: Record<string, string> = {
  OPEN: "statusOpen",
  PENDING: "statusPending",
  PLANNED: "statusPlanned",
  WAITING: "statusWaiting",
  IN_PROGRESS: "statusInProgress",
  COMPLETED: "statusCompleted",
  CANCELLED: "statusCancelled",
};

const ERROR_KEYS: Record<string, string> = {
  forbidden: "hms.error.forbidden",
  invalid: "hms.error.invalid",
  "not_found": "hms.error.notFound",
  conflict: "hms.error.locked",
  error: "hms.error.unknown",
};

export default async function HmsPage({
  searchParams,
}: {
  searchParams: Promise<{ template?: string; linked?: string; error?: string }>;
}) {
  await requireModulePage("reports");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");

  // HMS-biblioteket er internt. Kundeportalbrukere har sin egen inngang.
  if (user.role === "CUSTOMER") redirect("/kundeportal");

  const canViewLibrary = hasPermission(user, "templates.view");
  const canViewReports = hasPermission(user, "reports.view");
  if (!canViewLibrary && !canViewReports) redirect("/");

  const overview = await getHmsOverview(user);
  if (!overview.ok) redirect("/");

  const {
    templates,
    recentReports,
    workOrders,
    countsByType,
    permissions,
  } = overview.data;

  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const errorKey = params.error ? ERROR_KEYS[params.error] : undefined;

  const groupByType = new Map(
    HMS_FORM_GROUPS.map((group) => [group.type, group]),
  );
  const countByType = new Map(
    countsByType.map((item) => [item.type, item.count]),
  );
  const groupsWithTemplates = HMS_FORM_GROUPS.map((group) => ({
    ...group,
    templates: templates.filter((template) => template.hmsType === group.type),
  })).filter((group) => group.templates.length > 0);

  const typeLabel = (type: string | null) => {
    if (!type) return t("hms.template.untyped");
    const group = groupByType.get(type as (typeof HMS_FORM_GROUPS)[number]["type"]);
    return group ? t(group.labelKey) : t("hms.template.untyped");
  };

  const workOrderHref = (id: string) =>
    user.role === "TECHNICIAN" ? `/mine-oppdrag/${id}` : `/oppdrag/${id}`;

  const workOrderLabel = (option: (typeof workOrders)[number]) => {
    const customer =
      option.kind === "internal"
        ? t("hms.internalWorkOrder")
        : option.customerName || t("hms.customerWorkOrder");
    const number = option.orderNumber ? `#${option.orderNumber} ` : "";
    return `${customer} – ${number}${option.title}`;
  };

  return (
    <PageShell size="narrow">
      <div className="space-y-4">
        <PageHeader
          eyebrow={t("hms.badge")}
          title={t("hms.title")}
          subtitle={t("hms.subtitle")}
          icon={<Icon name="shield" className="h-5 w-5" />}
          actions={
            <Link
              href="/"
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("hms.backToDashboard")}
            </Link>
          }
        />

        <nav
          aria-label={t("hms.navigationLabel")}
          className="office-card flex flex-wrap gap-1.5 p-2"
        >
          <a
            href="#hms-skjemaer"
            className={buttonClassName({ variant: "ghost", size: "sm" })}
          >
            <Icon name="folder" className="h-4 w-4 shrink-0" />
            {t("hms.libraryTitle")}
          </a>
          {groupsWithTemplates.map((group) => (
            <a
              key={group.type}
              href={`#hms-type-${group.type.toLowerCase()}`}
              className={buttonClassName({ variant: "ghost", size: "sm" })}
            >
              {t(group.labelKey)}
              <span className={CHIP}>
                {countByType.get(group.type) ?? 0}
              </span>
            </a>
          ))}
          {permissions.canManageTemplates && (
            <Link
              href="/innstillinger?tab=maler&category=HMS"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              <Icon name="settings" className="h-4 w-4 shrink-0" />
              {t("hms.templatesAdmin")}
            </Link>
          )}
        </nav>

        {params.linked === "1" && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3 text-sm font-bold text-[var(--ink,#101310)]"
          >
            <Icon name="check" className="h-4 w-4 shrink-0" />
            {t("hms.linked")}
          </p>
        )}
        {errorKey ? <ErrorBanner message={t(errorKey)} /> : null}

        {permissions.canLinkTemplates && templates.length > 0 && (
          <Card as="section" id="knytt-til-oppdrag" className="scroll-mt-6 p-4 sm:p-5">
            <h2
              id="knytt-til-oppdrag-title"
              className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
            >
              <Icon name="route" className="h-4 w-4 shrink-0" />
              {t("hms.link.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("hms.link.description")}
            </p>

            {workOrders.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 text-sm font-medium text-[var(--muted,#62685f)]">
                {t("hms.link.noWorkOrders")}
              </p>
            ) : (
              <form
                action={linkHmsTemplate}
                className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
              >
                <Field label={t("hms.link.templateLabel")} required>
                  <Select
                    name="templateId"
                    required
                    defaultValue={params.template || ""}
                  >
                    <option value="" disabled>
                      {t("hms.link.selectTemplate")}
                    </option>
                    {groupsWithTemplates.map((group) => (
                      <optgroup key={group.type} label={t(group.labelKey)}>
                        {group.templates.map((template) => (
                          <option key={template.id} value={template.id}>
                            {template.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </Field>

                <Field label={t("hms.link.workOrderLabel")} required>
                  <Select name="workOrderId" required defaultValue="">
                    <option value="" disabled>
                      {t("hms.link.selectWorkOrder")}
                    </option>
                    {workOrders.map((option) => (
                      <option key={option.id} value={option.id}>
                        {workOrderLabel(option)} —{" "}
                        {t(
                          STATUS_LABEL_KEYS[option.status] ?? "status",
                        )}
                      </option>
                    ))}
                  </Select>
                </Field>

                <div className="sm:col-span-2">
                  <SubmitButton className={buttonClassName({ variant: "primary" })}>
                    {t("hms.link.submit")}
                  </SubmitButton>
                </div>
              </form>
            )}
          </Card>
        )}

        {canViewLibrary && (
          <section id="hms-skjemaer" aria-labelledby="hms-skjemaer-title" className="scroll-mt-6 space-y-4">
            <Card className="flex flex-wrap items-end justify-between gap-3 p-4 sm:p-5">
              <div>
                <h2 id="hms-skjemaer-title" className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]">
                  <Icon name="folder" className="h-5 w-5 shrink-0" />
                  {t("hms.libraryTitle")}
                </h2>
                <p className="type-meta text-[var(--muted,#62685f)]">
                  {t("hms.libraryDescription")}
                </p>
              </div>
              <span className={CHIP}>
                {t("hms.templateCount", { count: templates.length })}
              </span>
            </Card>

            {templates.length === 0 ? (
              <EmptyState
                title={t("hms.empty.title")}
                description={t("hms.empty.description")}
                action={
                  permissions.canManageTemplates ? (
                    <Link
                      href="/innstillinger?tab=maler&category=HMS"
                      className={buttonClassName({ variant: "primary", size: "sm" })}
                    >
                      {t("hms.empty.adminLink")}
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <div className="space-y-6">
                {groupsWithTemplates.map((group) => (
                  <section
                    key={group.type}
                    id={`hms-type-${group.type.toLowerCase()}`}
                    aria-labelledby={`hms-type-${group.type.toLowerCase()}-title`}
                    className="scroll-mt-6 space-y-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--line,#dedcd1)] pb-2">
                      <div>
                        <h3
                          id={`hms-type-${group.type.toLowerCase()}-title`}
                          className="type-title-3 text-[var(--ink,#101310)]"
                        >
                          {t(group.labelKey)}
                        </h3>
                        <p className="type-meta text-[var(--muted,#62685f)]">
                          {t(group.descriptionKey)}
                        </p>
                      </div>
                      <span className={CHIP}>
                        {countByType.get(group.type) ?? 0}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {group.templates.map((template) => (
                        <HmsTemplateCard
                          key={template.id}
                          template={template}
                          typeLabel={typeLabel(template.hmsType)}
                          canManage={permissions.canManageTemplates}
                          canLink={permissions.canLinkTemplates}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </section>
        )}

        {/* SISTE HMS-DOKUMENTASJON */}
        {canViewReports && (
          <Card
            as="section"
            aria-labelledby="hms-dokumentasjon-title"
            className="p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
              <div>
                <h2 id="hms-dokumentasjon-title" className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]">
                  <Icon name="file" className="h-5 w-5 shrink-0" />
                  {t("hms.recent.title")}
                </h2>
                <p className="type-meta text-[var(--muted,#62685f)]">
                  {t("hms.recent.description")}
                </p>
              </div>
              <span className={CHIP}>
                {t("hms.recent.count", { count: recentReports.length })}
              </span>
            </div>

            {recentReports.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  variant="plain"
                  title={t("hms.recent.emptyTitle")}
                  description={t("hms.recent.emptyDescription")}
                />
              </div>
            ) : (
              <>
              <div className="mt-4 hidden overflow-x-auto sm:block" role="region" aria-label={t("hms.recent.title")} tabIndex={0}>
                <table className="office-table">
                  <caption className="sr-only">{t("hms.recent.title")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("hms.recent.workOrder")}</th>
                      <th scope="col">{t("hms.recent.report")}</th>
                      <th scope="col">{t("hms.recent.completed")}</th>
                      <th scope="col">{t("hms.recent.status")}</th>
                      <th scope="col">{t("hms.recent.actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentReports.map((report) => (
                      <tr key={report.id} className="align-top">
                        <td>
                          <Link
                            href={workOrderHref(report.workOrder.id)}
                            className="font-bold text-[var(--ink,#101310)] underline-offset-2 hover:underline"
                          >
                            {report.workOrder.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-[var(--muted,#62685f)]">
                            {report.workOrder.customerId ? (
                              <span className="inline-flex items-center gap-1">
                                <Icon name="building" className="h-3.5 w-3.5 shrink-0" />
                                {report.workOrder.customerName || t("hms.customerWorkOrder")}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <Icon name="home" className="h-3.5 w-3.5 shrink-0" />
                                {t("hms.internalWorkOrder")}
                              </span>
                            )}
                            {report.workOrder.orderNumber
                              ? ` • #${report.workOrder.orderNumber}`
                              : ""}
                          </p>
                        </td>
                        <td>
                          <p className="font-semibold text-[var(--ink,#101310)]">
                            {report.reportName || t("hms.recent.unknownReport")}
                          </p>
                          <p className="text-xs text-[var(--muted,#62685f)]">
                            {typeLabel(report.hmsType)}
                          </p>
                        </td>
                        <td className="whitespace-nowrap text-xs text-[var(--muted,#62685f)]">
                          {formatDateLocalized(
                            report.completedAt,
                            locale,
                            undefined,
                            t("hms.recent.noDate"),
                          )}
                        </td>
                        <td>
                          <StatusBadge status={report.workOrder.status} />
                        </td>
                        <td>
                          <div className="flex flex-col gap-1 text-xs font-bold">
                            <Link
                              href={`/rapporter/${report.workOrder.id}?rapport=${report.id}`}
                              className="inline-flex min-h-6 items-center gap-1.5 text-[var(--ink,#101310)] underline-offset-2 hover:underline"
                            >
                              <Icon name="file" className="h-3.5 w-3.5 shrink-0" />
                              {t("hms.recent.viewPdf")}
                            </Link>
                            <Link
                              href={workOrderHref(report.workOrder.id)}
                              className="inline-flex min-h-6 items-center gap-1.5 text-[var(--muted,#62685f)] underline-offset-2 hover:text-[var(--ink,#101310)] hover:underline"
                            >
                              <Icon name="folder" className="h-3.5 w-3.5 shrink-0" />
                              {t("hms.recent.openWorkOrder")}
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* På mobil blir den brede tabellen korte, stablede rader. */}
              <ul className="mt-4 divide-y divide-[var(--line,#dedcd1)] sm:hidden">
                {recentReports.map((report) => (
                  <li key={report.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <Link
                        href={workOrderHref(report.workOrder.id)}
                        className="min-w-0 break-words font-bold text-[var(--ink,#101310)] underline-offset-2 hover:underline"
                      >
                        {report.workOrder.title}
                      </Link>
                      <StatusBadge status={report.workOrder.status} />
                    </div>
                    <p className="break-words text-xs text-[var(--muted,#62685f)]">
                      {report.workOrder.customerId ? (
                        <span className="inline-flex items-center gap-1">
                          <Icon name="building" className="h-3.5 w-3.5 shrink-0" />
                          {report.workOrder.customerName || t("hms.customerWorkOrder")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Icon name="home" className="h-3.5 w-3.5 shrink-0" />
                          {t("hms.internalWorkOrder")}
                        </span>
                      )}
                      {report.workOrder.orderNumber
                        ? ` • #${report.workOrder.orderNumber}`
                        : ""}
                    </p>
                    <dl className="space-y-1 text-xs">
                      <div className="flex flex-wrap gap-x-2">
                        <dt className="font-bold text-[var(--muted,#62685f)]">
                          {t("hms.recent.report")}:
                        </dt>
                        <dd className="min-w-0 break-words text-[var(--ink,#101310)]">
                          {report.reportName || t("hms.recent.unknownReport")}
                          {" • "}
                          {typeLabel(report.hmsType)}
                        </dd>
                      </div>
                      <div className="flex flex-wrap gap-x-2">
                        <dt className="font-bold text-[var(--muted,#62685f)]">
                          {t("hms.recent.completed")}:
                        </dt>
                        <dd className="text-[var(--muted,#62685f)]">
                          {formatDateLocalized(
                            report.completedAt,
                            locale,
                            undefined,
                            t("hms.recent.noDate"),
                          )}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex flex-wrap gap-3 text-xs font-bold">
                      <Link
                        href={`/rapporter/${report.workOrder.id}?rapport=${report.id}`}
                        className="inline-flex min-h-11 items-center gap-1.5 text-[var(--ink,#101310)] underline-offset-2 hover:underline"
                      >
                        <Icon name="file" className="h-3.5 w-3.5 shrink-0" />
                        {t("hms.recent.viewPdf")}
                      </Link>
                      <Link
                        href={workOrderHref(report.workOrder.id)}
                        className="inline-flex min-h-11 items-center gap-1.5 text-[var(--muted,#62685f)] underline-offset-2 hover:text-[var(--ink,#101310)] hover:underline"
                      >
                        <Icon name="folder" className="h-3.5 w-3.5 shrink-0" />
                        {t("hms.recent.openWorkOrder")}
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
              </>
            )}
          </Card>
        )}
      </div>
    </PageShell>
  );
}
