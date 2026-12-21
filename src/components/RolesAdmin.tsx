import { getTranslations } from "next-intl/server";
import {
  createRole,
  deleteRole,
  updateRole,
} from "@/app/innstillinger/role-actions";
import { PERMISSIONS, roleLabel } from "@/lib/permissions";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import { buttonClassName } from "@/components/ui/Button";

type RoleRow = {
  key: string;
  label: string;
  description: string | null;
  permissions: string[];
  isSystem: boolean;
  users: number;
};

const ROLE_ERROR_CODES = new Set([
  "mangler_navn",
  "rollen_finnes",
  "ukjent_rolle",
  "systemrolle",
  "rolle_i_bruk",
]);

const ROLE_MESSAGE_CODES = new Set(["created", "updated", "deleted"]);

export default async function RolesAdmin({
  roles,
  error,
  message,
}: {
  roles: RoleRow[];
  error?: string | null;
  message?: string | null;
}) {
  const t = await getTranslations("common");
  const permissionGroups = Array.from(
    new Set(PERMISSIONS.map((permission) => permission.group)),
  ).map((group) => ({
    group,
    groupKey:
      PERMISSIONS.find((permission) => permission.group === group)?.groupKey ??
      "settings.permissions.groups.administration",
    permissions: PERMISSIONS.filter((permission) => permission.group === group),
  }));

  const reportsViewLabel = t(
    "settings.permissions.items.reports_view.label",
  );
  const permissionLabel = (key: string) => {
    const definition = PERMISSIONS.find((permission) => permission.key === key);
    return definition ? t(definition.labelKey) : key;
  };

  const lockedRole = (key: string) => key === "ADMIN" || key === "CUSTOMER";
  const messageText =
    message && ROLE_MESSAGE_CODES.has(message)
      ? t(`settings.roles.messages.${message}`)
      : null;

  const summaryClass =
    "flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 transition-colors hover:bg-[var(--paper,#f2efe6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ink,#101310)] sm:gap-3 sm:px-4 [&::-webkit-details-marker]:hidden";
  const summaryChevronClass =
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--muted,#62685f)] transition-transform group-open:rotate-180";
  const permissionChipClass =
    "rounded border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-1.5 py-0.5 font-medium text-[var(--ink,#101310)]";
  const infoBoxClass =
    "rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 text-xs text-[var(--muted,#62685f)]";

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
      <div className="lg:col-span-1">
        <details className="group office-card sticky top-8">
          <summary className={summaryClass}>
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--ink,#101310)]"
            >
              <Icon name="plus" className="h-5 w-5" />
            </span>
            <span className="type-ui min-w-0 flex-1 text-[var(--ink,#101310)]">
              {t("settings.roles.newRole")}
            </span>
            <span aria-hidden="true" className={summaryChevronClass}>
              <Icon name="chevronDown" className="h-4 w-4" />
            </span>
          </summary>
          <div className="border-t border-[var(--line,#dedcd1)] p-4 sm:p-6">
            <form action={createRole} className="space-y-4">
              <Field label={t("settings.roles.name")} required>
                <Input
                  id="role-new-label"
                  type="text"
                  name="label"
                  required
                  placeholder={t("settings.roles.namePlaceholder")}
                />
              </Field>
              <Field
                label={
                  <>
                    {t("settings.roles.descriptionLabel")}{" "}
                    <span className="font-normal normal-case tracking-normal text-[var(--muted,#62685f)]">
                      {t("settings.roles.optional")}
                    </span>
                  </>
                }
              >
                <Input
                  id="role-new-description"
                  type="text"
                  name="description"
                  placeholder={t("settings.roles.descriptionPlaceholder")}
                />
              </Field>

              <div className="space-y-3">
                <p className="type-eyebrow text-[var(--ink,#101310)]">
                  {t("settings.roles.permissions")}
                </p>
                {permissionGroups.map((group) => (
                  <fieldset
                    key={group.group}
                    className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3"
                  >
                    <legend className="type-eyebrow px-1 text-[var(--muted,#62685f)]">
                      {t(group.groupKey)}
                    </legend>
                    <div className="space-y-2">
                      {group.permissions.map((permission) => (
                        <label
                          key={permission.key}
                          className="flex items-start gap-2 text-xs text-[var(--ink,#101310)]"
                          title={t(permission.descriptionKey)}
                        >
                          <input
                            type="checkbox"
                            name="permissions"
                            value={permission.key}
                            className="mt-0.5"
                          />
                          <span>
                            <span className="font-semibold">{t(permission.labelKey)}</span>
                            <span className="block text-xs text-[var(--muted,#62685f)]">
                              {t(permission.descriptionKey)}
                            </span>
                            {permission.key === "reports.viewAllDepartments" && (
                              <span className="mt-0.5 block rounded bg-[var(--warning-surface,#fdf5e4)] px-1.5 py-0.5 text-xs font-semibold text-[var(--warning-text,#7a4f0c)]">
                                {t("settings.roles.requiresPermission", {
                                  permission: reportsViewLabel,
                                })}
                              </span>
                            )}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>

              <div className={infoBoxClass}>
                {t("settings.roles.keyInfo")}
              </div>

              <SubmitButton
                pendingLabel={t("settings.roles.create")}
                className={`${buttonClassName({ variant: "primary" })} w-full`}
              >
                {t("settings.roles.create")}
              </SubmitButton>
            </form>
          </div>
        </details>
      </div>

      <div className="space-y-4 lg:col-span-2">
        {error && ROLE_ERROR_CODES.has(error) && (
          <ErrorBanner
            autoFocus={false}
            message={t(`settings.roles.errors.${error}`)}
          />
        )}
        {messageText && (
          <div className="type-ui flex items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--paper,#f2efe6)] px-4 py-3 text-[var(--ink,#101310)]">
            <Icon name="check" className="h-4 w-4 shrink-0" />
            {messageText}
          </div>
        )}

        {roles.map((role) => {
          const locked = lockedRole(role.key);
          return (
            <details
              key={role.key}
              className="group office-card"
              data-role-row
            >
              <summary className={summaryClass}>
                <span
                  aria-hidden="true"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--ink,#101310)]"
                >
                  <Icon name="shield" className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="type-ui min-w-0 truncate text-[var(--ink,#101310)]">
                      {role.isSystem ? roleLabel(role.key, t) : role.label}
                    </span>
                    {role.isSystem && (
                      <span className="shrink-0 rounded border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2 py-0.5 text-xs font-bold uppercase text-[var(--ink,#101310)]">
                        {t("settings.roles.system")}
                      </span>
                    )}
                  </span>
                  <span className="type-meta mt-0.5 block truncate text-[var(--muted,#62685f)]">
                    {t("settings.roles.stats", {
                      users: role.users,
                      permissions: role.permissions.length,
                    })}
                  </span>
                </span>
                <span aria-hidden="true" className={summaryChevronClass}>
                  <Icon name="chevronDown" className="h-4 w-4" />
                </span>
              </summary>

              <div className="border-t border-[var(--line,#dedcd1)] p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-[var(--muted,#62685f)]">{role.key}</p>
                    {role.description && (
                      <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
                        {role.description}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-[var(--muted,#62685f)]">
                      <span className="font-semibold text-[var(--muted,#62685f)]">
                        {t("settings.roles.selectedPermissions")}:
                      </span>
                      {role.permissions.length === 0 ? (
                        <span>{t("settings.roles.noPermissions")}</span>
                      ) : (
                        <>
                          {role.permissions.slice(0, 6).map((permissionKey) => (
                            <span key={permissionKey} className={permissionChipClass}>
                              {permissionLabel(permissionKey)}
                            </span>
                          ))}
                          {role.permissions.length > 6 && (
                            <span className="rounded border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-1.5 py-0.5 font-bold text-[var(--ink,#101310)]">
                              +{role.permissions.length - 6}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {!role.isSystem && (
                    <ConfirmSubmitForm
                      action={deleteRole}
                      confirmMessage={t("components.confirm.deleteRole", {
                        name: role.label,
                      })}
                      confirmLabel={t("components.confirm.deleteRoleLabel")}
                      danger
                    >
                      <input type="hidden" name="key" value={role.key} />
                      <button
                        type="submit"
                        disabled={role.users > 0}
                        className={buttonClassName({
                          variant: "danger-outline",
                          size: "sm",
                        })}
                        title={
                          role.users > 0
                            ? t("settings.roles.deleteBlocked")
                            : t("settings.roles.deleteTitle")
                        }
                      >
                        {t("settings.roles.deleteRole")}
                      </button>
                    </ConfirmSubmitForm>
                  )}
                </div>

                <form action={updateRole} className="mt-4 space-y-4 border-t border-[var(--line,#dedcd1)] pt-4">
                  <input type="hidden" name="key" value={role.key} />
                  <p className="type-eyebrow text-[var(--muted,#62685f)]">
                    {t("settings.roles.edit")}
                  </p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label={t("settings.roles.displayName")} required>
                      <Input
                        id={`role-${role.key}-label`}
                        type="text"
                        name="label"
                        required
                        defaultValue={role.label}
                      />
                    </Field>
                    <Field label={t("settings.roles.descriptionLabel")}>
                      <Input
                        id={`role-${role.key}-description`}
                        type="text"
                        name="description"
                        defaultValue={role.description ?? ""}
                      />
                    </Field>
                  </div>

                  {locked ? (
                    <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] p-3 text-xs text-[var(--warning-text,#7a4f0c)]">
                      {role.key === "ADMIN"
                        ? t("settings.roles.adminLocked")
                        : t("settings.roles.customerLocked")}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {permissionGroups.map((group) => (
                        <fieldset
                          key={group.group}
                          className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3"
                        >
                          <legend className="type-eyebrow px-1 text-[var(--muted,#62685f)]">
                            {t(group.groupKey)}
                          </legend>
                          <div className="space-y-2">
                            {group.permissions.map((permission) => (
                              <label
                                key={permission.key}
                                className="flex items-start gap-2 text-xs text-[var(--ink,#101310)]"
                                title={t(permission.descriptionKey)}
                              >
                                <input
                                  type="checkbox"
                                  name="permissions"
                                  value={permission.key}
                                  defaultChecked={role.permissions.includes(
                                    permission.key,
                                  )}
                                  className="mt-0.5"
                                />
                                <span>
                                  <span className="font-semibold">
                                    {t(permission.labelKey)}
                                  </span>
                                  <span className="block text-xs text-[var(--muted,#62685f)]">
                                    {t(permission.descriptionKey)}
                                  </span>
                                  {permission.key === "reports.viewAllDepartments" && (
                                    <span className="mt-0.5 block rounded bg-[var(--warning-surface,#fdf5e4)] px-1.5 py-0.5 text-xs font-semibold text-[var(--warning-text,#7a4f0c)]">
                                      {t("settings.roles.requiresPermission", {
                                        permission: reportsViewLabel,
                                      })}
                                    </span>
                                  )}
                                </span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ))}
                    </div>
                  )}

                  <SubmitButton
                    pendingLabel={t("settings.roles.save")}
                    className={buttonClassName({ variant: "secondary" })}
                  >
                    {t("settings.roles.save")}
                  </SubmitButton>
                </form>
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
