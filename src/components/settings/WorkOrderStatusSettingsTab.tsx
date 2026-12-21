import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import { controlClassName } from "@/components/ui/controlStyles";
import { WORK_ORDER_STATUS_LABEL_KEYS } from "@/lib/work-order-status-colors";
import type { WorkOrderStatusSettingsView } from "@/server/work-order-status-settings";
import type { WorkOrderStatusCategory } from "@/lib/work-order-status";

const CATEGORIES: WorkOrderStatusCategory[] = ["OPEN", "PLANNED", "CLOSED"];

export default async function WorkOrderStatusSettingsTab({
  view,
  error,
  ok,
  save,
  reset,
  createCustom,
  toggleCustom,
}: {
  view: WorkOrderStatusSettingsView;
  error?: string;
  ok?: string;
  save: (formData: FormData) => Promise<void>;
  reset: () => Promise<void>;
  createCustom: (formData: FormData) => Promise<void>;
  toggleCustom: (formData: FormData) => Promise<void>;
}) {
  const t = await getTranslations("common");

  return (
    <div className="space-y-4">
      {error ? (
        <ErrorBanner
          message={
            error === "duplikat"
              ? t("settings.workOrderStatus.custom.errors.duplicate")
              : t("settings.workOrderStatus.error")
          }
        />
      ) : null}
      {ok ? (
        <p
          role="status"
          className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]"
        >
          {t("settings.workOrderStatus.saved")}
        </p>
      ) : null}

      <ValidatedForm action={save} className="office-card space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3 border-b border-[var(--line,#dedcd1)] pb-3">
          <Icon name="settings" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <h2 className="type-title-3">
              {t("settings.workOrderStatus.title")}
            </h2>
            <p className="type-meta mt-1 max-w-2xl leading-6 text-[var(--muted,#62685f)]">
              {t("settings.workOrderStatus.description")}
            </p>
          </div>
        </div>

        <Field
          label={t("settings.workOrderStatus.defaultStatus")}
          hint={t("settings.workOrderStatus.defaultHint")}
          className="max-w-md"
        >
          <Select name="defaultStatus" defaultValue={view.defaultStatus}>
            {view.rows
              .filter((row) => row.category !== "CLOSED")
              .map((row) => (
                <option key={row.status} value={row.status}>
                  {t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}
                </option>
              ))}
          </Select>
        </Field>

        <div
          className="overflow-x-auto"
          role="region"
          aria-label={t("settings.workOrderStatus.title")}
          tabIndex={0}
        >
          <table className="office-table min-w-[42rem]">
            <thead>
              <tr>
                <th scope="col">{t("settings.workOrderStatus.status")}</th>
                <th scope="col">{t("settings.workOrderStatus.category")}</th>
                <th scope="col">{t("settings.workOrderStatus.order")}</th>
                <th scope="col">{t("settings.workOrderStatus.active")}</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.status}>
                  <th scope="row" className="text-left font-bold">
                    {t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}
                    <code className="ml-1 text-2xs font-normal text-[var(--muted,#62685f)]">
                      {row.status}
                    </code>
                  </th>
                  <td>
                    <select
                      name={`category_${row.status}`}
                      defaultValue={row.category}
                      aria-label={`${t("settings.workOrderStatus.category")}: ${t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}`}
                      className={controlClassName("min-h-11")}
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {t(`settings.workOrderStatus.categories.${category}`)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="number"
                      name={`sortOrder_${row.status}`}
                      min={0}
                      max={9999}
                      defaultValue={row.sortOrder}
                      aria-label={`${t("settings.workOrderStatus.order")}: ${t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}`}
                      className={controlClassName("min-h-11 w-24 text-center")}
                    />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      name={`active_${row.status}`}
                      defaultChecked={row.isActive}
                      aria-label={`${t("settings.workOrderStatus.active")}: ${t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}`}
                      className="h-5 w-5"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
          {t("settings.workOrderStatus.hint")}
        </p>

        <div className="flex flex-wrap gap-2">
          <SubmitButton
            pendingLabel={t("settings.workOrderStatus.save")}
            className={buttonClassName({ variant: "primary" })}
          >
            <Icon name="check" className="h-4 w-4" />
            {t("settings.workOrderStatus.save")}
          </SubmitButton>
          <button
            type="submit"
            formAction={reset}
            className={buttonClassName({ variant: "secondary" })}
          >
            {t("settings.workOrderStatus.reset")}
          </button>
        </div>
      </ValidatedForm>

      {/*
       * Egne statuser er et visningslag: kategorien bestemmer hvilken
       * innebygd status som faktisk skrives på oppdraget. Deaktiverte
       * statuser skjules i velgeren, men beholdes på oppdrag som bruker dem.
       */}
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3 border-b border-[var(--line,#dedcd1)] pb-3">
          <Icon name="plus" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <h2 className="type-title-3">
              {t("settings.workOrderStatus.custom.title")}
            </h2>
            <p className="type-meta mt-1 max-w-2xl leading-6 text-[var(--muted,#62685f)]">
              {t("settings.workOrderStatus.custom.description")}
            </p>
          </div>
        </div>

        {view.customStatuses.length === 0 ? (
          <p className="type-meta italic text-[var(--muted,#62685f)]">
            {t("settings.workOrderStatus.custom.empty")}
          </p>
        ) : (
          <div
            className="overflow-x-auto"
            role="region"
            aria-label={t("settings.workOrderStatus.custom.title")}
            tabIndex={0}
          >
            <table className="office-table min-w-[32rem]">
              <thead>
                <tr>
                  <th scope="col">{t("settings.workOrderStatus.custom.label")}</th>
                  <th scope="col">{t("settings.workOrderStatus.category")}</th>
                  <th scope="col">{t("settings.workOrderStatus.custom.state")}</th>
                  <th scope="col">
                    <span className="sr-only">
                      {t("settings.workOrderStatus.custom.toggle")}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.customStatuses.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="text-left font-bold">
                      {row.label}
                    </th>
                    <td>
                      {t(`settings.workOrderStatus.categories.${row.category}`)}
                    </td>
                    <td>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
                          row.isActive
                            ? "border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]"
                            : "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--muted,#62685f)]"
                        }`}
                      >
                        {row.isActive
                          ? t("settings.workOrderStatus.custom.active")
                          : t("settings.workOrderStatus.custom.inactive")}
                      </span>
                    </td>
                    <td className="text-right">
                      <form action={toggleCustom}>
                        <input type="hidden" name="id" value={row.id} />
                        <input
                          type="hidden"
                          name="isActive"
                          value={row.isActive ? "false" : "true"}
                        />
                        <button
                          type="submit"
                          className={buttonClassName({
                            variant: "secondary",
                            size: "sm",
                          })}
                        >
                          {row.isActive
                            ? t("settings.workOrderStatus.custom.deactivate")
                            : t("settings.workOrderStatus.custom.activate")}
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form
          action={createCustom}
          className="grid gap-2 border-t border-[var(--line,#dedcd1)] pt-3 sm:grid-cols-[1fr_12rem_7rem_auto] sm:items-end"
        >
          <Field label={t("settings.workOrderStatus.custom.label")} required>
            <Input
              type="text"
              name="label"
              required
              maxLength={60}
              placeholder={t("settings.workOrderStatus.custom.labelPlaceholder")}
            />
          </Field>
          <Field label={t("settings.workOrderStatus.category")}>
            <Select name="category" defaultValue="PLANNED">
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(`settings.workOrderStatus.categories.${category}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("settings.workOrderStatus.order")}>
            <Input
              type="number"
              name="sortOrder"
              min={0}
              max={9999}
              defaultValue={0}
              className="text-center"
            />
          </Field>
          <SubmitButton
            pendingLabel={t("settings.workOrderStatus.custom.add")}
            className={buttonClassName({ variant: "primary" })}
          >
            <Icon name="plus" className="h-4 w-4" />
            {t("settings.workOrderStatus.custom.add")}
          </SubmitButton>
        </form>

        <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
          {t("settings.workOrderStatus.custom.hint")}
        </p>
      </Card>
    </div>
  );
}
