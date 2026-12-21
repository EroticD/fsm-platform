import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import { formatDateLocalized } from "@/lib/dates";

type Policy = {
  id: string;
  name: string;
  departmentId: string | null;
  department: { id: string; name: string } | null;
  responseMinutes: number;
  resolutionMinutes: number;
  businessHoursOnly: boolean;
  isActive: boolean;
  _count: { contracts: number; clocks: number };
};

type Department = { id: string; name: string; isDefault: boolean };

type Holiday = {
  id: string;
  date: Date;
  name: string;
  department: { id: string; name: string } | null;
};

type PriceList = {
  id: string;
  name: string;
  isActive: boolean;
  items: Array<{
    id: string;
    code: string;
    label: string;
    unit: string;
    amount: { toString(): string } | number;
  }>;
  _count: { contracts: number };
};

type Props = {
  policies: Policy[];
  departments: Department[];
  departmentId: string | null;
  hours: Array<{
    weekday: number;
    openMinute: number;
    closeMinute: number;
  }>;
  holidays: Holiday[];
  priceLists: PriceList[];
  canManageContracts: boolean;
  error?: string;
  ok?: string;
  savePolicy: (formData: FormData) => Promise<void>;
  deactivatePolicy: (formData: FormData) => Promise<void>;
  saveHours: (formData: FormData) => Promise<void>;
  saveHoliday: (formData: FormData) => Promise<void>;
  deleteHoliday: (formData: FormData) => Promise<void>;
  createPriceList: (formData: FormData) => Promise<void>;
  addPriceItem: (formData: FormData) => Promise<void>;
  deletePriceItem: (formData: FormData) => Promise<void>;
};

function minuteToTime(minute: number): string {
  if (!Number.isFinite(minute) || minute <= 0) return "";
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(
    minute % 60,
  ).padStart(2, "0")}`;
}

function defaultHours(weekday: number) {
  if (weekday >= 5) return { openMinute: 0, closeMinute: 0 };
  return { openMinute: 8 * 60, closeMinute: 16 * 60 };
}

export default async function SlaSettingsTab({
  policies,
  departments,
  departmentId,
  hours,
  holidays,
  priceLists,
  canManageContracts,
  error,
  ok,
  savePolicy,
  deactivatePolicy,
  saveHours,
  saveHoliday,
  deleteHoliday,
  createPriceList,
  addPriceItem,
  deletePriceItem,
}: Props) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const hoursByWeekday = new Map(hours.map((row) => [row.weekday, row]));
  const selectedDepartment = departments.find(
    (department) => department.id === departmentId,
  );

  const errorKey =
    error === "forbidden"
      ? "settings.sla.errors.forbidden"
      : error === "not_found"
        ? "settings.sla.errors.notFound"
        : error === "conflict"
          ? "settings.sla.errors.conflict"
          : error
            ? "settings.sla.errors.invalid"
            : null;
  const okKey =
    ok === "policy"
      ? "settings.sla.feedback.policy"
      : ok === "policy-deactivated"
        ? "settings.sla.feedback.policyDeactivated"
        : ok === "hours"
          ? "settings.sla.feedback.hours"
          : ok === "holiday"
            ? "settings.sla.feedback.holiday"
            : ok === "holiday-deleted"
              ? "settings.sla.feedback.holidayDeleted"
              : ok === "price-list"
                ? "settings.sla.feedback.priceList"
                : ok === "price-item"
                  ? "settings.sla.feedback.priceItem"
                  : ok === "price-item-deleted"
                    ? "settings.sla.feedback.priceItemDeleted"
                    : null;

  return (
    <div className="space-y-4">
      {errorKey ? <ErrorBanner message={t(errorKey)} /> : null}
      {okKey ? (
        <p
          role="status"
          className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]"
        >
          {t(okKey)}
        </p>
      ) : null}

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2
            id="sla-policies-title"
            className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
          >
            <Icon name="clock" className="h-4 w-4" />
            {t("settings.sla.sections.policies")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("settings.sla.sections.policiesHint")}
          </p>
        </div>

        <ValidatedForm action={savePolicy} className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t("settings.sla.policy.name")}
            required
            className="sm:col-span-2"
          >
            <Input name="name" required maxLength={200} />
          </Field>
          <Field label={t("settings.sla.policy.department")}>
            <Select name="departmentId" defaultValue="">
              <option value="">{t("settings.sla.policy.global")}</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex items-end">
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input
                name="isActive"
                type="checkbox"
                defaultChecked
                className="h-5 w-5"
              />
              {t("settings.sla.policy.active")}
            </label>
          </div>
          <Field label={t("settings.sla.policy.responseMinutes")} required>
            <Input
              name="responseMinutes"
              type="number"
              min={1}
              max={43200}
              required
              defaultValue={240}
            />
          </Field>
          <Field label={t("settings.sla.policy.resolutionMinutes")} required>
            <Input
              name="resolutionMinutes"
              type="number"
              min={1}
              max={43200}
              required
              defaultValue={1440}
            />
          </Field>
          <label className="flex min-h-11 items-center gap-2 text-sm font-bold sm:col-span-2">
            <input
              type="checkbox"
              name="businessHoursOnly"
              defaultChecked
              className="h-5 w-5"
            />
            {t("settings.sla.policy.businessHoursOnly")}
          </label>
          <div className="sm:col-span-2">
            <SubmitButton
              pendingLabel={t("settings.sla.policy.create")}
              className={buttonClassName({ variant: "primary" })}
            >
              <Icon name="plus" className="h-4 w-4" />
              {t("settings.sla.policy.create")}
            </SubmitButton>
          </div>
        </ValidatedForm>

        {policies.length === 0 ? (
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("settings.sla.policy.empty")}
          </p>
        ) : (
          <div className="space-y-2">
            {policies.map((policy) => (
              <details
                key={policy.id}
                className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
              >
                <summary className="type-ui flex min-h-11 cursor-pointer flex-wrap items-center gap-2">
                  <span>{policy.name}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-2xs font-black uppercase ${
                      policy.isActive
                        ? "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)]"
                        : "border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)]"
                    }`}
                  >
                    {policy.isActive
                      ? t("settings.sla.policy.activeLabel")
                      : t("settings.sla.policy.inactiveLabel")}
                  </span>
                  <span className="type-meta text-[var(--muted,#62685f)]">
                    {t("settings.sla.policy.linked", {
                      contracts: policy._count.contracts,
                      clocks: policy._count.clocks,
                    })}
                  </span>
                </summary>
                <ValidatedForm
                  action={savePolicy}
                  className="mt-3 grid gap-3 sm:grid-cols-2"
                >
                  <input type="hidden" name="id" value={policy.id} />
                  <Field
                    label={t("settings.sla.policy.name")}
                    required
                    className="sm:col-span-2"
                  >
                    <Input
                      name="name"
                      required
                      maxLength={200}
                      defaultValue={policy.name}
                    />
                  </Field>
                  <Field label={t("settings.sla.policy.department")}>
                    <Select
                      name="departmentId"
                      defaultValue={policy.departmentId ?? ""}
                    >
                      <option value="">
                        {t("settings.sla.policy.global")}
                      </option>
                      {departments.map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex items-end">
                    <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={policy.isActive}
                        className="h-5 w-5"
                      />
                      {t("settings.sla.policy.active")}
                    </label>
                  </div>
                  <Field label={t("settings.sla.policy.responseMinutes")} required>
                    <Input
                      name="responseMinutes"
                      type="number"
                      min={1}
                      max={43200}
                      required
                      defaultValue={policy.responseMinutes}
                    />
                  </Field>
                  <Field label={t("settings.sla.policy.resolutionMinutes")} required>
                    <Input
                      name="resolutionMinutes"
                      type="number"
                      min={1}
                      max={43200}
                      required
                      defaultValue={policy.resolutionMinutes}
                    />
                  </Field>
                  <label className="flex min-h-11 items-center gap-2 text-sm font-bold sm:col-span-2">
                    <input
                      type="checkbox"
                      name="businessHoursOnly"
                      defaultChecked={policy.businessHoursOnly}
                      className="h-5 w-5"
                    />
                    {t("settings.sla.policy.businessHoursOnly")}
                  </label>
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <SubmitButton
                      pendingLabel={t("save")}
                      className={buttonClassName({ variant: "secondary" })}
                    >
                      <Icon name="check" className="h-4 w-4" />
                      {t("save")}
                    </SubmitButton>
                    {policy.isActive ? (
                      <button
                        type="submit"
                        formAction={deactivatePolicy}
                        className={buttonClassName({ variant: "danger-outline" })}
                      >
                        <Icon name="close" className="h-4 w-4" />
                        {t("settings.sla.policy.deactivate")}
                      </button>
                    ) : null}
                  </div>
                </ValidatedForm>
              </details>
            ))}
          </div>
        )}
      </Card>

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2
            id="sla-hours-title"
            className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
          >
            <Icon name="calendar" className="h-4 w-4" />
            {t("settings.sla.sections.hours")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("settings.sla.sections.hoursHint")}
          </p>
        </div>

        <form method="get" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="tab" value="sla" />
          <Field
            label={t("settings.sla.hours.department")}
            className="min-w-56 flex-1"
          >
            <Select
              name="department"
              defaultValue={departmentId ?? ""}
            >
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
          <button
            type="submit"
            className={buttonClassName({ variant: "secondary" })}
          >
            {t("settings.sla.hours.show")}
          </button>
        </form>

        {departmentId ? (
          <ValidatedForm action={saveHours} className="space-y-2">
            <input type="hidden" name="departmentId" value={departmentId} />
            {Array.from({ length: 7 }, (_, weekday) => {
              const row = hoursByWeekday.get(weekday);
              const fallback = defaultHours(weekday);
              const openMinute = row?.openMinute ?? fallback.openMinute;
              const closeMinute = row?.closeMinute ?? fallback.closeMinute;
              const closed = closeMinute <= openMinute;
              return (
                <div
                  key={weekday}
                  className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(6rem,1fr)_auto_auto_auto]"
                >
                  <span className="type-ui min-h-11 py-3 text-[var(--ink,#101310)]">
                    {t(`settings.sla.weekdays.${weekday}`)}
                  </span>
                  <Field label={t("settings.sla.hours.open")}>
                    <Input
                      name={`open-${weekday}`}
                      type="time"
                      defaultValue={minuteToTime(openMinute) || "08:00"}
                    />
                  </Field>
                  <Field label={t("settings.sla.hours.close")}>
                    <Input
                      name={`close-${weekday}`}
                      type="time"
                      defaultValue={minuteToTime(closeMinute) || "16:00"}
                    />
                  </Field>
                  <label className="flex min-h-11 items-center gap-2 pb-2 text-xs font-bold">
                    <input
                      type="checkbox"
                      name={`closed-${weekday}`}
                      defaultChecked={closed}
                      className="h-5 w-5"
                    />
                    {t("settings.sla.hours.closed")}
                  </label>
                </div>
              );
            })}
            <SubmitButton
              pendingLabel={t("settings.sla.hours.save")}
              className={buttonClassName({ variant: "primary" })}
            >
              <Icon name="check" className="h-4 w-4" />
              {t("settings.sla.hours.save")}
            </SubmitButton>
            {selectedDepartment ? (
              <p className="type-meta text-[var(--muted,#62685f)]">
                {t("settings.sla.hours.forDepartment", {
                  department: selectedDepartment.name,
                })}
              </p>
            ) : null}
          </ValidatedForm>
        ) : null}
      </Card>

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2
            id="sla-holidays-title"
            className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
          >
            <Icon name="flag" className="h-4 w-4" />
            {t("settings.sla.sections.holidays")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("settings.sla.sections.holidaysHint")}
          </p>
        </div>

        <ValidatedForm
          action={saveHoliday}
          className="grid gap-3 sm:grid-cols-[1fr_1.5fr_1fr_auto] sm:items-end"
        >
          <Field label={t("settings.sla.holidays.date")} required>
            <Input name="date" type="date" required />
          </Field>
          <Field label={t("settings.sla.holidays.name")} required>
            <Input name="name" required maxLength={200} />
          </Field>
          <Field label={t("settings.sla.holidays.department")}>
            <Select name="departmentId" defaultValue="">
              <option value="">{t("settings.sla.holidays.global")}</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </Select>
          </Field>
          <SubmitButton
            pendingLabel={t("settings.sla.holidays.add")}
            className={buttonClassName({ variant: "primary" })}
          >
            <Icon name="plus" className="h-4 w-4" />
            {t("settings.sla.holidays.add")}
          </SubmitButton>
        </ValidatedForm>

        {holidays.length === 0 ? (
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("settings.sla.holidays.empty")}
          </p>
        ) : (
          <ul className="divide-y divide-[var(--line,#dedcd1)]">
            {holidays.map((holiday) => (
              <li
                key={holiday.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <span className="text-sm">
                  <span className="font-bold">
                    {formatDateLocalized(holiday.date, locale, {
                      dateStyle: "medium",
                    })}
                  </span>{" "}
                  {holiday.name}
                  <span className="type-meta text-[var(--muted,#62685f)]">
                    {" "}
                    ·{" "}
                    {holiday.department?.name ??
                      t("settings.sla.holidays.global")}
                  </span>
                </span>
                <form action={deleteHoliday}>
                  <input type="hidden" name="id" value={holiday.id} />
                  <button
                    type="submit"
                    className={buttonClassName({
                      variant: "danger-outline",
                      size: "sm",
                    })}
                  >
                    <Icon name="trash" className="h-4 w-4" />
                    {t("delete")}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {canManageContracts ? (
        <Card as="section" className="space-y-4 p-4 sm:p-5">
          <div>
            <h2
              id="sla-prices-title"
              className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
            >
              <Icon name="file" className="h-4 w-4" />
              {t("settings.sla.sections.priceLists")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.sla.priceLists.referenceOnly")}
            </p>
          </div>

          <ValidatedForm action={createPriceList} className="flex flex-wrap items-end gap-2">
            <Field
              label={t("settings.sla.priceLists.name")}
              required
              className="min-w-56 flex-1"
            >
              <Input name="name" required maxLength={200} />
            </Field>
            <SubmitButton
              pendingLabel={t("settings.sla.priceLists.create")}
              className={buttonClassName({ variant: "primary" })}
            >
              <Icon name="plus" className="h-4 w-4" />
              {t("settings.sla.priceLists.create")}
            </SubmitButton>
          </ValidatedForm>

          {priceLists.length === 0 ? (
            <p className="type-meta text-[var(--muted,#62685f)]">
              {t("settings.sla.priceLists.empty")}
            </p>
          ) : (
            <div className="space-y-3">
              {priceLists.map((list) => (
                <details
                  key={list.id}
                  className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
                >
                  <summary className="type-ui flex min-h-11 cursor-pointer flex-wrap items-center gap-2">
                    {list.name}
                    <span className="type-meta text-[var(--muted,#62685f)]">
                      {t("settings.sla.priceLists.linked", {
                        count: list._count.contracts,
                      })}
                    </span>
                  </summary>
                  {list.items.length === 0 ? (
                    <p className="type-meta mt-2 text-[var(--muted,#62685f)]">
                      {t("settings.sla.priceLists.noItems")}
                    </p>
                  ) : (
                    <div className="mt-2 overflow-x-auto">
                      <table className="office-table">
                        <thead>
                          <tr>
                            <th scope="col">
                              {t("settings.sla.priceLists.code")}
                            </th>
                            <th scope="col">
                              {t("settings.sla.priceLists.label")}
                            </th>
                            <th scope="col">
                              {t("settings.sla.priceLists.unit")}
                            </th>
                            <th scope="col">
                              {t("settings.sla.priceLists.amount")}
                            </th>
                            <th scope="col" />
                          </tr>
                        </thead>
                        <tbody>
                          {list.items.map((item) => (
                            <tr key={item.id}>
                              <td className="font-mono">{item.code}</td>
                              <td>{item.label}</td>
                              <td>{item.unit}</td>
                              <td className="type-tabular">
                                {Number(item.amount.toString()).toLocaleString(
                                  locale,
                                  { minimumFractionDigits: 2 },
                                )}
                              </td>
                              <td className="text-right">
                                <form action={deletePriceItem}>
                                  <input
                                    type="hidden"
                                    name="id"
                                    value={item.id}
                                  />
                                  <input
                                    type="hidden"
                                    name="priceListId"
                                    value={list.id}
                                  />
                                  <button
                                    type="submit"
                                    className={buttonClassName({
                                      variant: "danger-outline",
                                      size: "sm",
                                    })}
                                  >
                                    <Icon name="trash" className="h-3.5 w-3.5" />
                                    {t("delete")}
                                  </button>
                                </form>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <ValidatedForm
                    action={addPriceItem}
                    className="mt-3 grid gap-2 sm:grid-cols-[0.7fr_1.6fr_0.7fr_0.7fr_auto] sm:items-end"
                  >
                    <input type="hidden" name="priceListId" value={list.id} />
                    <Field label={t("settings.sla.priceLists.code")} required>
                      <Input name="code" required maxLength={60} />
                    </Field>
                    <Field label={t("settings.sla.priceLists.label")} required>
                      <Input name="label" required maxLength={200} />
                    </Field>
                    <Field label={t("settings.sla.priceLists.unit")} required>
                      <Input name="unit" required maxLength={30} />
                    </Field>
                    <Field label={t("settings.sla.priceLists.amount")} required>
                      <Input
                        name="amount"
                        type="number"
                        min={0}
                        step="0.01"
                        required
                      />
                    </Field>
                    <SubmitButton
                      pendingLabel={t("settings.sla.priceLists.addItem")}
                      className={buttonClassName({ variant: "secondary" })}
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      {t("settings.sla.priceLists.addItem")}
                    </SubmitButton>
                  </ValidatedForm>
                </details>
              ))}
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
