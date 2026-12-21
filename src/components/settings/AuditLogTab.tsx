import Link from "next/link";
import { getTranslations } from "next-intl/server";
import AuditLogTable from "@/components/AuditLogTable";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import { buttonClassName } from "@/components/ui/Button";
import type { AuditLog } from "@prisma/client";
import type { AuditHoldView } from "@/server/audit-retention";

type AuditLogTabProps = {
  logs: AuditLog[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  dateFrom: string;
  dateTo: string;
  canManageAudit?: boolean;
  retentionDays?: number | null;
  holds?: AuditHoldView[];
  departmentId?: string | null;
  message?: string | null;
  saveRetention?: (formData: FormData) => Promise<void>;
  setHold?: (formData: FormData) => Promise<void>;
  releaseHold?: (formData: FormData) => Promise<void>;
};

export default async function AuditLogTab({
  logs,
  total,
  page,
  pageSize,
  search,
  dateFrom,
  dateTo,
  canManageAudit = false,
  retentionDays = null,
  holds = [],
  departmentId = null,
  message = null,
  saveRetention,
  setHold,
  releaseHold,
}: AuditLogTabProps) {
  const t = await getTranslations("common");
  // Bevar alle aktive filtre når man blar, og kod verdiene riktig.
  const baseParams = new URLSearchParams({ tab: "auditlog" });
  if (search) baseParams.set("search", search);
  if (dateFrom) baseParams.set("dateFrom", dateFrom);
  if (dateTo) baseParams.set("dateTo", dateTo);
  const baseUrl = `/innstillinger?${baseParams.toString()}`;

  const exportParams = new URLSearchParams();
  if (dateFrom) exportParams.set("fra", dateFrom);
  if (dateTo) exportParams.set("til", dateTo);
  if (departmentId) exportParams.set("avdeling", departmentId);
  const exportUrl = `/api/innstillinger/audit/eksport${
    exportParams.size ? `?${exportParams.toString()}` : ""
  }`;
  const messageIsError = Boolean(message && !message.startsWith("ok:"));

  return (
    <Card as="section" className="space-y-5 p-5 sm:p-6">
      <div className="flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
        <Icon name="note" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
        <h2 className="type-title-3 text-[var(--ink,#101310)]">
          {t("settings.auditLog.title")}
        </h2>
      </div>
      <p className="type-meta text-[var(--muted,#62685f)]">
        {t("settings.auditLog.desc")}
      </p>

      {message &&
        (messageIsError ? (
          <ErrorBanner autoFocus={false} message={t("settings.auditLog.holdError")} />
        ) : (
          <p
            role="status"
            className="type-ui rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--paper,#f2efe6)] px-3 py-2 text-[var(--ink,#101310)]"
          >
            {message === "ok:retention"
              ? t("settings.auditLog.retentionSaved")
              : message === "ok:hold"
                ? t("settings.auditLog.holdSaved")
                : t("settings.auditLog.holdReleased")}
          </p>
        ))}

      {canManageAudit && (
        <div className="space-y-4 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 sm:p-4">
          <div>
            <h3 className="type-ui text-[var(--ink,#101310)]">
              {t("settings.auditLog.retentionTitle")}
            </h3>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.auditLog.retentionDesc")}
            </p>
            {saveRetention && (
              <form
                action={saveRetention}
                className="mt-3 flex flex-wrap items-end gap-2"
              >
                <Field label={t("settings.auditLog.retentionDays")}>
                  <Input
                    type="number"
                    name="retentionDays"
                    min={0}
                    max={3650}
                    defaultValue={retentionDays ?? 365}
                  />
                </Field>
                <SubmitButton
                  pendingLabel={t("settings.auditLog.save")}
                  className={buttonClassName({ variant: "primary" })}
                >
                  {t("settings.auditLog.save")}
                </SubmitButton>
              </form>
            )}
          </div>

          <div className="border-t border-[var(--line,#dedcd1)] pt-3">
            <h3 className="type-ui text-[var(--ink,#101310)]">
              {t("settings.auditLog.exportTitle")}
            </h3>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.auditLog.exportDesc")}
            </p>
            <a
              href={exportUrl}
              className={`${buttonClassName({ variant: "secondary" })} mt-3`}
            >
              <Icon name="file" className="h-4 w-4" />
              {t("settings.auditLog.exportButton")}
            </a>
          </div>

          {setHold && (
            <div className="border-t border-[var(--line,#dedcd1)] pt-3">
              <h3 className="type-ui text-[var(--ink,#101310)]">
                {t("settings.auditLog.holdTitle")}
              </h3>
              <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
                {t("settings.auditLog.holdDesc")}
              </p>
              <form
                action={setHold}
                className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
              >
                <Field label={t("settings.auditLog.holdLogId")} required>
                  <Input type="text" name="auditLogId" required />
                </Field>
                <Field label={t("settings.auditLog.holdReason")} required>
                  <Input
                    type="text"
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                  />
                </Field>
                <SubmitButton
                  pendingLabel={t("settings.auditLog.holdSet")}
                  className={buttonClassName({ variant: "secondary" })}
                >
                  {t("settings.auditLog.holdSet")}
                </SubmitButton>
              </form>
              {holds.length > 0 && releaseHold && (
                <ul className="mt-3 space-y-2">
                  {holds.map((hold) => (
                    <li
                      key={hold.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-xs"
                    >
                      <span className="min-w-0 break-words text-[var(--ink,#101310)]">
                        <strong>
                          {hold.auditLogId ??
                            `${hold.entityType}#${hold.entityId}`}
                        </strong>
                        {" – "}
                        {hold.reason}
                      </span>
                      <form action={releaseHold}>
                        <input type="hidden" name="holdId" value={hold.id} />
                        <button
                          type="submit"
                          className={buttonClassName({
                            variant: "secondary",
                            size: "sm",
                          })}
                        >
                          {t("settings.auditLog.holdRelease")}
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {/* FILTER OG SØK */}
      <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 sm:p-4">
        <form method="GET" className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <input type="hidden" name="tab" value="auditlog" />
          <Field label={t("settings.auditLog.searchPlaceholder")} className="flex-1">
            <Input type="text" name="search" defaultValue={search} />
          </Field>
          <Field label={t("settings.auditLog.fromDate")}>
            <Input type="date" name="dateFrom" defaultValue={dateFrom} />
          </Field>
          <Field label={t("settings.auditLog.toDate")}>
            <Input type="date" name="dateTo" defaultValue={dateTo} />
          </Field>
          <button
            type="submit"
            className={`${buttonClassName({ variant: "primary" })} whitespace-nowrap`}
          >
            {t("settings.auditLog.search")}
          </button>
          {(search || dateFrom || dateTo) && (
            <Link
              href="?tab=auditlog"
              className={`${buttonClassName({ variant: "secondary" })} whitespace-nowrap`}
            >
              {t("settings.auditLog.reset")}
            </Link>
          )}
        </form>
      </div>

      <AuditLogTable
        logs={logs}
        showEntityFilter
        page={page}
        pageSize={pageSize}
        totalCount={total}
        baseUrl={baseUrl}
      />
    </Card>
  );
}
