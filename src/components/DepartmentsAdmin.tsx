import { getTranslations } from "next-intl/server";
import type { AutoCloseMode } from "@prisma/client";
import Icon from "@/components/icons";
import EmptyState from "@/components/EmptyState";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import {
  AUTO_CLOSE_MODES,
  DEFAULT_AUTO_CLOSE_DELAY_MINUTES,
  DEFAULT_AUTO_CLOSE_TIME,
  MAX_AUTO_CLOSE_DELAY_MINUTES,
} from "@/lib/work-order-auto-close";
import {
  createDepartment,
  setDefaultDepartment,
  toggleDepartment,
  updateDepartment,
} from "@/app/innstillinger/department-actions";

type DepartmentRow = {
  id: string;
  name: string;
  description: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  isActive: boolean;
  isDefault: boolean;
  trackingEnabled: boolean;
  autoCloseMode: AutoCloseMode;
  autoCloseTime: string;
  autoCloseDelayMinutes: number;
  users: number;
  workOrders: number;
  contracts: number;
};

const AUTO_CLOSE_MODE_LABEL_KEYS: Record<AutoCloseMode, string> = {
  OFF: "autoClose.modes.off",
  FIXED_TIME: "autoClose.modes.fixedTime",
  AFTER_LAST_VISIT: "autoClose.modes.afterLastVisit",
};

const CHIP =
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold uppercase";

export default async function DepartmentsAdmin({ departments }: { departments: DepartmentRow[] }) {
  const t = await getTranslations("common");

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3 lg:gap-6">
      <div className="lg:col-span-1">
        <Card className="sticky top-8 p-5 sm:p-6">
          <h2 className="type-title-3 mb-4 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
            <Icon name="plus" className="h-4 w-4 shrink-0" />
            {t("settings.departments.new")}
          </h2>
          <form action={createDepartment} className="space-y-4">
            <Field label={t("settings.departments.name")} required>
              <Input
                id="new-department-name"
                type="text"
                name="name"
                required
                placeholder={t("settings.departments.namePlaceholder")}
              />
            </Field>
            <Field
              label={
                <>
                  {t("settings.departments.descriptionLabel")}{" "}
                  <span className="font-normal normal-case tracking-normal text-[var(--muted,#62685f)]">
                    {t("settings.departments.optional")}
                  </span>
                </>
              }
            >
              <Input
                id="new-department-description"
                type="text"
                name="description"
                placeholder={t("settings.departments.descriptionPlaceholder")}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("settings.departments.phone")}>
                <Input
                  id="new-department-phone"
                  type="tel"
                  name="phone"
                  placeholder={t("settings.departments.phonePlaceholder")}
                />
              </Field>
              <Field label={t("settings.departments.email")}>
                <Input
                  id="new-department-email"
                  type="email"
                  name="email"
                  placeholder={t("settings.departments.emailPlaceholder")}
                />
              </Field>
            </div>
            <Field label={t("settings.departments.address")}>
              <Input
                id="new-department-address"
                type="text"
                name="address"
                placeholder={t("settings.departments.addressPlaceholder")}
              />
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("settings.departments.postalCode")}>
                <Input
                  id="new-department-postal-code"
                  type="text"
                  name="postalCode"
                />
              </Field>
              <Field label={t("settings.departments.city")}>
                <Input id="new-department-city" type="text" name="city" />
              </Field>
            </div>
            <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 text-xs text-[var(--muted,#62685f)]">
              {t("settings.departments.info")}
            </div>
            <fieldset className="space-y-3 rounded-xl border border-[var(--line,#dedcd1)] bg-surface p-3">
              <legend className="type-eyebrow px-1 text-[var(--muted,#62685f)]">
                {t("autoClose.settings.title")}
              </legend>
              <p className="type-meta text-[var(--muted,#62685f)]">
                {t("autoClose.settings.hint")}
              </p>
              <Field label={t("autoClose.settings.mode")}>
                <Select
                  id="new-department-auto-close-mode"
                  name="autoCloseMode"
                  defaultValue="FIXED_TIME"
                >
                  {AUTO_CLOSE_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(AUTO_CLOSE_MODE_LABEL_KEYS[mode])}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label={t("autoClose.settings.time")}
                  hint={t("autoClose.settings.timeHint")}
                  required
                >
                  <Input
                    id="new-department-auto-close-time"
                    type="time"
                    name="autoCloseTime"
                    defaultValue={DEFAULT_AUTO_CLOSE_TIME}
                    pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                    required
                  />
                </Field>
                <Field
                  label={t("autoClose.settings.delayMinutes")}
                  hint={t("autoClose.settings.delayHint")}
                  required
                >
                  <Input
                    id="new-department-auto-close-delay"
                    type="number"
                    name="autoCloseDelayMinutes"
                    defaultValue={DEFAULT_AUTO_CLOSE_DELAY_MINUTES}
                    min={0}
                    max={MAX_AUTO_CLOSE_DELAY_MINUTES}
                    step={1}
                    required
                  />
                </Field>
              </div>
            </fieldset>
            <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border border-[var(--line,#dedcd1)] bg-surface px-3 py-2 text-sm font-medium text-[var(--ink,#101310)]">
              <input
                type="checkbox"
                name="trackingEnabled"
                className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--ink,#101310)]"
              />
              <span>
                <span className="block font-bold">
                  {t("settings.departments.trackingEnabled")}
                </span>
                <span className="type-meta mt-0.5 block text-[var(--muted,#62685f)]">
                  {t("settings.departments.trackingHint")}
                </span>
              </span>
            </label>
            <SubmitButton
              pendingLabel={t("settings.departments.create")}
              className={`${buttonClassName({ variant: "primary" })} w-full`}
            >
              {t("settings.departments.create")}
            </SubmitButton>
          </form>
        </Card>
      </div>

      <div className="space-y-3 lg:col-span-2">
        {departments.length === 0 && (
          <EmptyState
            variant="plain"
            title={t("settings.departments.empty")}
            icon={<Icon name="building" className="h-6 w-6" />}
          />
        )}

        {departments.map((department) => (
          <div
            key={department.id}
            className="office-card relative overflow-hidden p-4 pl-5 sm:p-5"
          >
            {department.isDefault && (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 w-1 bg-[var(--signal,#d8ff3e)]"
              />
            )}
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
              <div className="min-w-0">
                <h3 className="type-ui flex flex-wrap items-center gap-2 text-[var(--ink,#101310)]">
                  <Icon name="building" className="h-4 w-4 shrink-0" />
                  <span className="break-words">{department.name}</span>
                  {department.isDefault && (
                    <span className={`${CHIP} border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]`}>
                      {t("settings.departments.default")}
                    </span>
                  )}
                  <span
                    className={`${CHIP} ${
                      department.isActive
                        ? "border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]"
                        : "border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)]"
                    }`}
                  >
                    {department.isActive
                      ? t("settings.departments.active")
                      : t("settings.departments.inactive")}
                  </span>
                </h3>
                {department.description && (
                  <p className="type-meta mt-1 text-[var(--muted,#62685f)]">{department.description}</p>
                )}
                <p className="type-meta mt-2 flex items-center gap-1.5 text-[var(--muted,#62685f)]">
                  <Icon name="users" className="h-3.5 w-3.5 shrink-0" />
                  {t("settings.departments.stats", {
                    users: department.users,
                    workOrders: department.workOrders,
                    contracts: department.contracts,
                  })}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!department.isDefault && department.isActive && (
                  <form action={setDefaultDepartment}>
                    <input type="hidden" name="id" value={department.id} />
                    <button
                      type="submit"
                      className={buttonClassName({ variant: "secondary", size: "sm" })}
                    >
                      {t("settings.departments.setDefault")}
                    </button>
                  </form>
                )}
                {!department.isDefault && (
                  <form action={toggleDepartment}>
                    <input type="hidden" name="id" value={department.id} />
                    <input
                      type="hidden"
                      name="active"
                      value={department.isActive ? "false" : "true"}
                    />
                    <button
                      type="submit"
                      className={buttonClassName({
                        variant: department.isActive ? "secondary" : "primary",
                        size: "sm",
                      })}
                    >
                      {department.isActive
                        ? t("settings.departments.deactivate")
                        : t("settings.departments.activate")}
                    </button>
                  </form>
                )}
              </div>
            </div>

            <details className="group mt-4 border-t border-[var(--line,#dedcd1)] pt-3">
              <summary
                className={`${buttonClassName({ variant: "secondary", size: "sm" })} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
              >
                {t("settings.departments.edit")}
              </summary>
              <form action={updateDepartment} className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                <input type="hidden" name="id" value={department.id} />
                <Field label={t("settings.departments.name")} required>
                  <Input
                    id={`department-${department.id}-name`}
                    type="text"
                    name="name"
                    required
                    defaultValue={department.name}
                  />
                </Field>
                <Field label={t("settings.departments.descriptionLabel")}>
                  <Input
                    id={`department-${department.id}-description`}
                    type="text"
                    name="description"
                    defaultValue={department.description ?? ""}
                  />
                </Field>
                <Field label={t("settings.departments.phone")}>
                  <Input
                    id={`department-${department.id}-phone`}
                    type="tel"
                    name="phone"
                    defaultValue={department.phone ?? ""}
                  />
                </Field>
                <Field label={t("settings.departments.email")}>
                  <Input
                    id={`department-${department.id}-email`}
                    type="email"
                    name="email"
                    defaultValue={department.email ?? ""}
                  />
                </Field>
                <Field label={t("settings.departments.address")}>
                  <Input
                    id={`department-${department.id}-address`}
                    type="text"
                    name="address"
                    defaultValue={department.address ?? ""}
                  />
                </Field>
                <Field label={t("settings.departments.postalCode")}>
                  <Input
                    id={`department-${department.id}-postal-code`}
                    type="text"
                    name="postalCode"
                    defaultValue={department.postalCode ?? ""}
                  />
                </Field>
                <Field label={t("settings.departments.city")}>
                  <Input
                    id={`department-${department.id}-city`}
                    type="text"
                    name="city"
                    defaultValue={department.city ?? ""}
                  />
                </Field>
                <fieldset className="space-y-3 rounded-xl border border-[var(--line,#dedcd1)] bg-surface p-3 md:col-span-2">
                  <legend className="type-eyebrow px-1 text-[var(--muted,#62685f)]">
                    {t("autoClose.settings.title")}
                  </legend>
                  <p className="type-meta text-[var(--muted,#62685f)]">
                    {t("autoClose.settings.hint")}
                  </p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <Field label={t("autoClose.settings.mode")}>
                      <Select
                        id={`department-${department.id}-auto-close-mode`}
                        name="autoCloseMode"
                        defaultValue={department.autoCloseMode ?? "FIXED_TIME"}
                      >
                        {AUTO_CLOSE_MODES.map((mode) => (
                          <option key={mode} value={mode}>
                            {t(AUTO_CLOSE_MODE_LABEL_KEYS[mode])}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field
                      label={t("autoClose.settings.time")}
                      hint={t("autoClose.settings.timeHint")}
                      required
                    >
                      <Input
                        id={`department-${department.id}-auto-close-time`}
                        type="time"
                        name="autoCloseTime"
                        defaultValue={department.autoCloseTime ?? DEFAULT_AUTO_CLOSE_TIME}
                        pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
                        required
                      />
                    </Field>
                    <Field
                      label={t("autoClose.settings.delayMinutes")}
                      hint={t("autoClose.settings.delayHint")}
                      required
                    >
                      <Input
                        id={`department-${department.id}-auto-close-delay`}
                        type="number"
                        name="autoCloseDelayMinutes"
                        defaultValue={
                          department.autoCloseDelayMinutes ??
                          DEFAULT_AUTO_CLOSE_DELAY_MINUTES
                        }
                        min={0}
                        max={MAX_AUTO_CLOSE_DELAY_MINUTES}
                        step={1}
                        required
                      />
                    </Field>
                  </div>
                </fieldset>
                <div className="md:col-span-2">
                  <label className="flex min-h-11 cursor-pointer items-start gap-2 rounded-xl border border-[var(--line,#dedcd1)] bg-surface px-3 py-2 text-sm font-medium text-[var(--ink,#101310)]">
                    <input
                      type="checkbox"
                      name="trackingEnabled"
                      defaultChecked={department.trackingEnabled}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--ink,#101310)]"
                    />
                    <span>
                      <span className="block font-bold">
                        {t("settings.departments.trackingEnabled")}
                      </span>
                      <span className="type-meta mt-0.5 block text-[var(--muted,#62685f)]">
                        {t("settings.departments.trackingHint")}
                      </span>
                    </span>
                  </label>
                </div>
                <div className="md:col-span-2">
                  <SubmitButton
                    pendingLabel={t("settings.departments.saveChanges")}
                    className={buttonClassName({ variant: "secondary" })}
                  >
                    {t("settings.departments.saveChanges")}
                  </SubmitButton>
                </div>
              </form>
            </details>
          </div>
        ))}
      </div>
    </div>
  );
}
