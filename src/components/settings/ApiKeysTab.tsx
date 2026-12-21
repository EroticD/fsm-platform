import { getLocale, getTranslations } from "next-intl/server";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import EmptyState from "@/components/EmptyState";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import CreateApiKeyForm from "@/components/settings/CreateApiKeyForm";
import RotateApiKeyForm from "@/components/settings/RotateApiKeyForm";
import { formatDateLocalized, formatDateTimeLocalized } from "@/lib/dates";
import type { ApiKeyActionState } from "@/app/innstillinger/api-actions";
import {
  apiKeyDefaultLifetimeDays,
  apiKeyMaxLifetimeDays,
  type ApiKeySummary,
} from "@/server/api-keys";

const ERROR_KEYS: Record<string, string> = {
  forbidden: "settings.apiKeys.errors.forbidden",
  validation_error: "settings.apiKeys.errors.invalid",
  not_found: "settings.apiKeys.errors.not_found",
  server_error: "settings.apiKeys.errors.error",
};

const SCOPE_LABEL_KEYS: Record<string, string> = {
  "workorders:read": "settings.apiKeys.scopes.workordersRead",
  "workorders:write": "settings.apiKeys.scopes.workordersWrite",
  "visits:read": "settings.apiKeys.scopes.visitsRead",
  "visits:write": "settings.apiKeys.scopes.visitsWrite",
  "customers:read": "settings.apiKeys.scopes.customersRead",
  "contracts:read": "settings.apiKeys.scopes.contractsRead",
  "contracts:write": "settings.apiKeys.scopes.contractsWrite",
  "sla:read": "settings.apiKeys.scopes.slaRead",
  "equipment:read": "settings.apiKeys.scopes.equipmentRead",
  "equipment:write": "settings.apiKeys.scopes.equipmentWrite",
  "maintenance:read": "settings.apiKeys.scopes.maintenanceRead",
  "maintenance:write": "settings.apiKeys.scopes.maintenanceWrite",
  "reports:read": "settings.apiKeys.scopes.reportsRead",
  "documents:read": "settings.apiKeys.scopes.documentsRead",
};

/**
 * Administrasjon av API-nøkler. Selve klartekstnøkkelen finnes aldri her –
 * raden viser bare det lagrede visningsprefikset. En ny nøkkel vises én gang i
 * den klientside skjema-komponenten.
 */
export default async function ApiKeysTab({
  keys,
  error,
  createKey,
  revokeKey,
  rotateKey,
}: {
  keys: ApiKeySummary[];
  error?: string;
  createKey: (
    state: ApiKeyActionState,
    formData: FormData,
  ) => Promise<ApiKeyActionState>;
  revokeKey: (formData: FormData) => void | Promise<void>;
  rotateKey: (
    state: ApiKeyActionState,
    formData: FormData,
  ) => Promise<ApiKeyActionState>;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const now = new Date().getTime();

  return (
    <div data-api-settings className="space-y-5">
      <Card as="section" className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line,#dedcd1)] pb-3">
          <div className="min-w-0">
            <h2 className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]">
              <Icon name="shield" className="h-4 w-4 shrink-0" />
              {t("settings.apiKeys.title")}
            </h2>
            <p className="type-meta mt-1 max-w-2xl text-[var(--muted,#62685f)]">
              {t("settings.apiKeys.description")}
            </p>
          </div>
          <a
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noreferrer"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="file" className="h-4 w-4 shrink-0" />
            {t("settings.apiKeys.docsLink")}
          </a>
        </div>

        <h3 className="type-ui text-[var(--ink,#101310)]">
          {t("settings.apiKeys.createTitle")}
        </h3>
        <p className="type-meta mb-3 mt-1 text-[var(--muted,#62685f)]">
          {t("settings.apiKeys.createDesc")}
        </p>
        <CreateApiKeyForm
          createKey={createKey}
          defaultLifetimeDays={apiKeyDefaultLifetimeDays()}
          maxLifetimeDays={apiKeyMaxLifetimeDays()}
        />
      </Card>

      <Card as="section" className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
          <h2 className="type-title-3 text-[var(--ink,#101310)]">
            {t("settings.apiKeys.listTitle")}
          </h2>
          <span className="type-eyebrow text-[var(--muted,#62685f)]">
            {t("settings.apiKeys.listCount", { count: keys.length })}
          </span>
        </div>

        {error && (
          <ErrorBanner
            className="mb-4"
            autoFocus={false}
            message={t(ERROR_KEYS[error] ?? "settings.apiKeys.errors.error")}
          />
        )}

        {keys.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("settings.apiKeys.empty")}
            icon={<Icon name="folder" className="h-6 w-6" />}
          />
        ) : (
          <ul className="space-y-2">
            {keys.map((key) => {
              const revoked = Boolean(key.revokedAt);
              const expired =
                !revoked && key.expiresAt
                  ? key.expiresAt.getTime() <= now
                  : false;
              const statusKey = revoked
                ? "revoked"
                : expired
                  ? "expired"
                  : "active";
              const status = t(`settings.apiKeys.${statusKey}`);
              const statusClass = revoked
                ? "border-[var(--line,#dedcd1)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]"
                : expired
                  ? "border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)]"
                  : "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--ink,#101310)]";

              return (
                <li
                  key={key.id}
                  className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 sm:p-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="type-ui min-w-0 break-words text-[var(--ink,#101310)]">
                          {key.name}
                        </span>
                        <code className="rounded-md border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-1.5 py-0.5 font-mono text-xs text-[var(--muted,#62685f)]">
                          {key.prefix}…
                        </code>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${statusClass}`}
                        >
                          {statusKey === "active" && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-[var(--signal,#d8ff3e)]"
                            />
                          )}
                          {status}
                        </span>
                        {key.readOnly && (
                          <span className="inline-flex items-center rounded-full border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-0.5 text-xs font-bold text-[var(--muted,#62685f)]">
                            {t("settings.apiKeys.readOnly")}
                          </span>
                        )}
                      </div>

                      <p className="type-meta mt-2 text-[var(--muted,#62685f)]">
                        <span className="font-bold uppercase tracking-[0.06em]">
                          {t("settings.apiKeys.scopesColumn")}:
                        </span>{" "}
                        {key.scopes.length === 0
                          ? t("settings.apiKeys.scopes.allLegacy")
                          : key.scopes
                              .map((scope) =>
                                SCOPE_LABEL_KEYS[scope]
                                  ? t(SCOPE_LABEL_KEYS[scope])
                                  : scope,
                              )
                              .join(", ")}
                      </p>

                      <dl className="type-meta mt-2 grid grid-cols-1 gap-x-5 gap-y-1.5 text-[var(--muted,#62685f)] sm:grid-cols-2 lg:grid-cols-4">
                        <div className="min-w-0">
                          <dt className="font-bold uppercase tracking-[0.06em]">
                            {t("settings.apiKeys.ownerColumn")}
                          </dt>
                          <dd className="truncate text-[var(--ink,#101310)]">
                            {key.user?.name ||
                              key.user?.email ||
                              t("settings.apiKeys.unknownOwner")}
                          </dd>
                          {key.user?.name && key.user.email && (
                            <dd className="truncate">{key.user.email}</dd>
                          )}
                        </div>
                        <div className="min-w-0">
                          <dt className="font-bold uppercase tracking-[0.06em]">
                            {t("settings.apiKeys.createdColumn")}
                          </dt>
                          <dd className="text-[var(--ink,#101310)]">
                            {formatDateTimeLocalized(key.createdAt, locale)}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="font-bold uppercase tracking-[0.06em]">
                            {t("settings.apiKeys.lastUsedColumn")}
                          </dt>
                          <dd className="text-[var(--ink,#101310)]">
                            {formatDateTimeLocalized(
                              key.lastUsedAt,
                              locale,
                              t("settings.apiKeys.never"),
                            )}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="font-bold uppercase tracking-[0.06em]">
                            {t("settings.apiKeys.expiresColumn")}
                          </dt>
                          <dd className="text-[var(--ink,#101310)]">
                            {formatDateLocalized(
                              key.expiresAt,
                              locale,
                              undefined,
                              t("settings.apiKeys.noExpiry"),
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {!revoked && (
                      <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
                        <RotateApiKeyForm
                          id={key.id}
                          name={key.name}
                          rotateKey={rotateKey}
                        />
                        <ConfirmSubmitForm
                          action={revokeKey}
                          confirmMessage={t("settings.apiKeys.revokeConfirm", {
                            name: key.name,
                          })}
                          confirmLabel={t("settings.apiKeys.revokeLabel")}
                          danger
                          className="shrink-0"
                        >
                          <input type="hidden" name="id" value={key.id} />
                          <button
                            type="submit"
                            className={buttonClassName({ variant: "danger-outline" })}
                          >
                            <Icon name="close" className="mr-1 h-4 w-4 shrink-0" />
                            {t("settings.apiKeys.revoke")}
                          </button>
                        </ConfirmSubmitForm>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
