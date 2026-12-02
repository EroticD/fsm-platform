import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import { WORK_ORDER_STATUS_LABEL_KEYS } from "@/lib/work-order-status-colors";
import type { WorkOrderStatusSettingsView } from "@/server/work-order-status-settings";
import type { WorkOrderStatusCategory } from "@/lib/work-order-status";

const LABEL = "mb-1 block text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]";
const INPUT =
  "min-h-10 w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1.5 text-sm";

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
        <p role="alert" className="rounded-xl border border-[#e7b5ae] bg-[var(--risk-surface,#fdf4f2)] p-3 text-sm font-bold text-[var(--risk-text,#b42318)]">
          {error === "duplikat"
            ? t("settings.workOrderStatus.custom.errors.duplicate")
            : t("settings.workOrderStatus.error")}
        </p>
      ) : null}
      {ok ? (
        <p role="status" className="rounded-xl border border-[#b9c99a] bg-[var(--success-surface,#eef7d6)] p-3 text-sm font-bold text-[var(--success-text,#283509)]">
          {t("settings.workOrderStatus.saved")}
        </p>
      ) : null}

      <ValidatedForm action={save} className="office-card space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3 border-b border-[var(--line,#dedcd1)] pb-3">
          <Icon name="settings" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <h2 className="text-base font-extrabold">{t("settings.workOrderStatus.title")}</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted,#62685f)]">
              {t("settings.workOrderStatus.description")}
            </p>
          </div>
        </div>

        <label className="block max-w-md">
          <span className={LABEL}>{t("settings.workOrderStatus.defaultStatus")}</span>
          <select name="defaultStatus" defaultValue={view.defaultStatus} className={INPUT}>
            {view.rows
              .filter((row) => row.category !== "CLOSED")
              .map((row) => (
                <option key={row.status} value={row.status}>
                  {t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}
                </option>
              ))}
          </select>
          <span className="mt-1 block text-xs leading-5 text-[var(--muted,#62685f)]">
            {t("settings.workOrderStatus.defaultHint")}
          </span>
        </label>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                <th scope="col" className="px-2 py-2">{t("settings.workOrderStatus.status")}</th>
                <th scope="col" className="px-2 py-2">{t("settings.workOrderStatus.category")}</th>
                <th scope="col" className="px-2 py-2">{t("settings.workOrderStatus.order")}</th>
                <th scope="col" className="px-2 py-2">{t("settings.workOrderStatus.active")}</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <tr key={row.status} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                  <th scope="row" className="px-2 py-2 text-left font-bold">
                    {t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}
                    <code className="ml-1 text-2xs font-normal text-[var(--muted,#62685f)]">{row.status}</code>
                  </th>
                  <td className="px-2 py-2">
                    <select
                      name={`category_${row.status}`}
                      defaultValue={row.category}
                      aria-label={`${t("settings.workOrderStatus.category")}: ${t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}`}
                      className={INPUT}
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {t(`settings.workOrderStatus.categories.${category}`)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <input
                      type="number"
                      name={`sortOrder_${row.status}`}
                      min={0}
                      max={9999}
                      defaultValue={row.sortOrder}
                      aria-label={`${t("settings.workOrderStatus.order")}: ${t(WORK_ORDER_STATUS_LABEL_KEYS[row.status])}`}
                      className={`${INPUT} w-24 text-center tabular-nums`}
                    />
                  </td>
                  <td className="px-2 py-2">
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

        <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("settings.workOrderStatus.hint")}
        </p>

        <div className="flex flex-wrap gap-2">
          <button type="submit" className="signal-button min-h-11 text-xs">
            <Icon name="check" className="h-4 w-4" />
            {t("settings.workOrderStatus.save")}
          </button>
          <button
            type="submit"
            formAction={reset}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold"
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
      <section className="office-card space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3 border-b border-[var(--line,#dedcd1)] pb-3">
          <Icon name="plus" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <h2 className="text-base font-extrabold">
              {t("settings.workOrderStatus.custom.title")}
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted,#62685f)]">
              {t("settings.workOrderStatus.custom.description")}
            </p>
          </div>
        </div>

        {view.customStatuses.length === 0 ? (
          <p className="text-sm italic text-[var(--muted,#62685f)]">
            {t("settings.workOrderStatus.custom.empty")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line,#dedcd1)] text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                  <th scope="col" className="px-2 py-2">
                    {t("settings.workOrderStatus.custom.label")}
                  </th>
                  <th scope="col" className="px-2 py-2">
                    {t("settings.workOrderStatus.category")}
                  </th>
                  <th scope="col" className="px-2 py-2">
                    {t("settings.workOrderStatus.custom.state")}
                  </th>
                  <th scope="col" className="px-2 py-2">
                    <span className="sr-only">
                      {t("settings.workOrderStatus.custom.toggle")}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.customStatuses.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-[var(--line,#dedcd1)] last:border-0"
                  >
                    <th scope="row" className="px-2 py-2 text-left font-bold">
                      {row.label}
                    </th>
                    <td className="px-2 py-2">
                      {t(`settings.workOrderStatus.categories.${row.category}`)}
                    </td>
                    <td className="px-2 py-2">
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
                    <td className="px-2 py-2 text-right">
                      <form action={toggleCustom}>
                        <input type="hidden" name="id" value={row.id} />
                        <input
                          type="hidden"
                          name="isActive"
                          value={row.isActive ? "false" : "true"}
                        />
                        <button
                          type="submit"
                          className="min-h-9 rounded-lg border border-[var(--line,#dedcd1)] px-2.5 py-1 text-xs font-bold"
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
          <label className="block">
            <span className={LABEL}>
              {t("settings.workOrderStatus.custom.label")}
            </span>
            <input
              type="text"
              name="label"
              required
              maxLength={60}
              placeholder={t("settings.workOrderStatus.custom.labelPlaceholder")}
              className={INPUT}
            />
          </label>
          <label className="block">
            <span className={LABEL}>
              {t("settings.workOrderStatus.category")}
            </span>
            <select name="category" defaultValue="PLANNED" className={INPUT}>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {t(`settings.workOrderStatus.categories.${category}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>
              {t("settings.workOrderStatus.order")}
            </span>
            <input
              type="number"
              name="sortOrder"
              min={0}
              max={9999}
              defaultValue={0}
              className={`${INPUT} text-center tabular-nums`}
            />
          </label>
          <button type="submit" className="signal-button min-h-10 text-xs">
            <Icon name="plus" className="h-4 w-4" />
            {t("settings.workOrderStatus.custom.add")}
          </button>
        </form>

        <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("settings.workOrderStatus.custom.hint")}
        </p>
      </section>
    </div>
  );
}
