import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { buttonClassName } from "@/components/ui/Button";
import type { SmsProviderInfo } from "@/lib/sms/provider";
import { SMS_EVENT_KEYS, SMS_LOCALES } from "@/lib/sms/templates";
import { formatDateTimeLocalized } from "@/lib/dates";

type Template = {
  id: string;
  eventKey: string;
  locale: string;
  body: string;
  variables: string[];
  isActive: boolean;
};

type Settings = {
  defaultLocale: string;
  optOutKeywords: string[];
  optInKeywords: string[];
  monthlyCap: number | null;
};

type ReminderRule = {
  id: string;
  departmentId: string;
  channel: string;
  offsetHours: number;
  templateKey: string;
  quietStartHour: number | null;
  quietEndHour: number | null;
  timezone: string;
  maxPerVisit: number;
  isActive: boolean;
  department: { id: string; name: string };
};

type ReminderDispatch = {
  id: string;
  channel: string;
  offsetHours: number;
  status: string;
  scheduledFor: Date;
  sentAt: Date | null;
  skipReason: string | null;
  lastError: string | null;
  attempts: number;
  locale: string;
  createdAt: Date;
  visit: {
    startsAt: Date;
    workOrder: { id: string; title: string };
  };
  department: { name: string } | null;
};

type ReminderView = {
  departments: Array<{ id: string; name: string }>;
  rules: ReminderRule[];
  dispatches: ReminderDispatch[];
};

type Props = {
  settings: Settings;
  templates: Template[];
  provider: SmsProviderInfo;
  senderId: string;
  reminders: ReminderView;
  error?: string;
  ok?: string;
  saveSettings: (formData: FormData) => Promise<void>;
  saveTemplate: (formData: FormData) => Promise<void>;
  saveReminder: (formData: FormData) => Promise<void>;
  deleteReminder: (formData: FormData) => Promise<void>;
};

export default async function SmsSettingsTab({
  settings,
  templates,
  provider,
  senderId,
  reminders,
  error,
  ok,
  saveSettings,
  saveTemplate,
  saveReminder,
  deleteReminder,
}: Props) {
  const t = await getTranslations("common");
  const locale = await getLocale();

  const errorKey =
    error === "forbidden"
      ? "sms.settings.errorForbidden"
      : error === "conflict"
        ? "sms.reminders.conflict"
        : error
          ? "sms.settings.errorInvalid"
          : null;

  return (
    <div className="space-y-5">
      {errorKey && <ErrorBanner message={t(errorKey)} />}
      {ok === "settings" && (
        <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
          {t("sms.settings.saved")}
        </p>
      )}
      {ok === "template" && (
        <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
          {t("sms.settings.templateSaved")}
        </p>
      )}
      {(ok === "reminder" || ok === "reminderDeleted") && (
        <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
          {t("sms.reminders.saved")}
        </p>
      )}

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Icon name="mail" className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h2 className="type-title-3 text-[var(--ink,#101310)]">
              {t("sms.settings.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("sms.settings.description")}
            </p>
          </div>
        </div>

        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="type-eyebrow text-[var(--muted,#62685f)]">
              {t("sms.settings.provider")}
            </dt>
            <dd className="font-bold text-[var(--ink,#101310)]">
              {provider.provider}
            </dd>
          </div>
          <div>
            <dt className="type-eyebrow text-[var(--muted,#62685f)]">
              {t("sms.settings.sender")}
            </dt>
            <dd className="font-bold text-[var(--ink,#101310)]">{senderId}</dd>
          </div>
          <div>
            <dt className="type-eyebrow text-[var(--muted,#62685f)]">
              {t("sms.settings.signature")}
            </dt>
            <dd className="font-bold text-[var(--ink,#101310)]">
              {provider.signatureConfigured
                ? t("sms.settings.signatureOn")
                : t("sms.settings.signatureOff")}
            </dd>
          </div>
        </dl>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {provider.dryRun
            ? t("sms.settings.dryRunOn")
            : t("sms.settings.dryRunOff")}
        </p>

        <ValidatedForm action={saveSettings} className="grid gap-4 sm:grid-cols-2">
          <Field label={t("sms.settings.defaultLocale")}>
            <Select name="defaultLocale" defaultValue={settings.defaultLocale}>
              {SMS_LOCALES.map((locale) => (
                <option key={locale} value={locale}>
                  {locale}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t("sms.settings.monthlyCap")}
            hint={t("sms.settings.monthlyCapHint")}
          >
            <Input
              name="monthlyCap"
              type="number"
              min={0}
              max={1_000_000}
              defaultValue={settings.monthlyCap ?? 0}
            />
          </Field>
          <Field label={t("sms.settings.optOutKeywords")}>
            <Textarea
              name="optOutKeywords"
              rows={3}
              defaultValue={settings.optOutKeywords.join("\n")}
            />
          </Field>
          <Field label={t("sms.settings.optInKeywords")}>
            <Textarea
              name="optInKeywords"
              rows={3}
              defaultValue={settings.optInKeywords.join("\n")}
            />
          </Field>
          <p className="type-meta text-[var(--muted,#62685f)] sm:col-span-2">
            {t("sms.settings.keywordsHint")}
          </p>
          <div className="sm:col-span-2">
            <SubmitButton
              pendingLabel={t("sms.settings.save")}
              className={buttonClassName({ variant: "primary" })}
            >
              {t("sms.settings.save")}
            </SubmitButton>
          </div>
        </ValidatedForm>
      </Card>

      <section className="space-y-4">
        <Card className="p-4 sm:p-5">
          <h2 className="type-title-3 text-[var(--ink,#101310)]">
            {t("sms.reminders.title")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("sms.reminders.description")}
          </p>
          <p className="type-meta mt-2 text-[var(--muted,#62685f)]">
            {t("sms.reminders.quietHint")}
          </p>
        </Card>

        {reminders.departments.length === 0 ? (
          <Card className="p-4">
            <p className="type-meta text-[var(--muted,#62685f)]">
              {t("sms.reminders.noDepartments")}
            </p>
          </Card>
        ) : (
          <ValidatedForm action={saveReminder} className="office-card space-y-4 p-4 sm:p-5">
            <h3 className="type-ui text-[var(--ink,#101310)]">
              {t("sms.reminders.create")}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("sms.reminders.department")} required>
                <Select name="departmentId" required>
                  {reminders.departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("sms.reminders.channel")}>
                <Select name="channel">
                  {["SMS", "EMAIL", "BOTH"].map((channel) => (
                    <option key={channel} value={channel}>
                      {t(`sms.reminders.channels.${channel}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("sms.reminders.offsetHours")} required>
                <Input
                  name="offsetHours"
                  type="number"
                  min={1}
                  max={336}
                  defaultValue={24}
                  required
                />
              </Field>
              <Field label={t("sms.reminders.templateKey")}>
                <Select name="templateKey" defaultValue="VISIT_REMINDER">
                  {SMS_EVENT_KEYS.map((eventKey) => (
                    <option key={eventKey} value={eventKey}>
                      {t(`sms.events.${eventKey}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("sms.reminders.quietStart")}>
                <Input
                  name="quietStartHour"
                  type="number"
                  min={0}
                  max={23}
                  placeholder="22"
                />
              </Field>
              <Field label={t("sms.reminders.quietEnd")}>
                <Input
                  name="quietEndHour"
                  type="number"
                  min={0}
                  max={23}
                  placeholder="07"
                />
              </Field>
              <Field label={t("sms.reminders.timezone")}>
                <Input name="timezone" defaultValue="Europe/Oslo" />
              </Field>
              <Field label={t("sms.reminders.maxPerVisit")}>
                <Input
                  name="maxPerVisit"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={2}
                />
              </Field>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-[var(--ink,#101310)]">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked
                className="h-4 w-4"
              />
              {t("sms.reminders.active")}
            </label>
            <SubmitButton
              pendingLabel={t("sms.reminders.createButton")}
              className={buttonClassName({ variant: "secondary" })}
            >
              {t("sms.reminders.createButton")}
            </SubmitButton>
          </ValidatedForm>
        )}

        {reminders.rules.length === 0 ? (
          <Card className="p-4">
            <p className="type-meta text-[var(--muted,#62685f)]">
              {t("sms.reminders.noRules")}
            </p>
          </Card>
        ) : (
          reminders.rules.map((rule) => (
            <div key={rule.id} className="space-y-2">
              <ValidatedForm
                action={saveReminder}
                className="office-card space-y-4 p-4 sm:p-5"
              >
                <input type="hidden" name="id" value={rule.id} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="type-ui text-[var(--ink,#101310)]">
                    {rule.department.name} ·{" "}
                    {t("sms.reminders.ruleSummary", {
                      hours: rule.offsetHours,
                      channel: t(`sms.reminders.channels.${rule.channel}`),
                    })}
                  </h3>
                  <label className="flex min-h-11 items-center gap-2 text-xs font-bold text-[var(--ink,#101310)]">
                    <input
                      type="checkbox"
                      name="isActive"
                      defaultChecked={rule.isActive}
                      className="h-4 w-4"
                    />
                    {t("sms.reminders.active")}
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("sms.reminders.department")}>
                    <Select name="departmentId" defaultValue={rule.departmentId}>
                      {reminders.departments.map((department) => (
                        <option key={department.id} value={department.id}>
                          {department.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("sms.reminders.channel")}>
                    <Select name="channel" defaultValue={rule.channel}>
                      {["SMS", "EMAIL", "BOTH"].map((channel) => (
                        <option key={channel} value={channel}>
                          {t(`sms.reminders.channels.${channel}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("sms.reminders.offsetHours")}>
                    <Input
                      name="offsetHours"
                      type="number"
                      min={1}
                      max={336}
                      defaultValue={rule.offsetHours}
                    />
                  </Field>
                  <Field label={t("sms.reminders.templateKey")}>
                    <Select name="templateKey" defaultValue={rule.templateKey}>
                      {SMS_EVENT_KEYS.map((eventKey) => (
                        <option key={eventKey} value={eventKey}>
                          {t(`sms.events.${eventKey}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={t("sms.reminders.quietStart")}>
                    <Input
                      name="quietStartHour"
                      type="number"
                      min={0}
                      max={23}
                      defaultValue={rule.quietStartHour ?? ""}
                    />
                  </Field>
                  <Field label={t("sms.reminders.quietEnd")}>
                    <Input
                      name="quietEndHour"
                      type="number"
                      min={0}
                      max={23}
                      defaultValue={rule.quietEndHour ?? ""}
                    />
                  </Field>
                  <Field label={t("sms.reminders.timezone")}>
                    <Input name="timezone" defaultValue={rule.timezone} />
                  </Field>
                  <Field label={t("sms.reminders.maxPerVisit")}>
                    <Input
                      name="maxPerVisit"
                      type="number"
                      min={1}
                      max={10}
                      defaultValue={rule.maxPerVisit}
                    />
                  </Field>
                </div>
                <SubmitButton
                  pendingLabel={t("sms.reminders.save")}
                  className={buttonClassName({ variant: "secondary" })}
                >
                  {t("sms.reminders.save")}
                </SubmitButton>
              </ValidatedForm>
              <form action={deleteReminder} className="px-1">
                <input type="hidden" name="id" value={rule.id} />
                <button
                  type="submit"
                  className={buttonClassName({ variant: "danger-outline" })}
                >
                  {t("sms.reminders.delete")}
                </button>
              </form>
            </div>
          ))
        )}

        <Card className="space-y-3 p-4 sm:p-5">
          <h3 className="type-ui text-[var(--ink,#101310)]">
            {t("sms.reminders.history")}
          </h3>
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("sms.reminders.historyHint")}
          </p>
          {reminders.dispatches.length === 0 ? (
            <p className="type-meta text-[var(--muted,#62685f)]">
              {t("sms.reminders.noHistory")}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--line,#dedcd1)] text-sm">
              {reminders.dispatches.map((dispatch) => (
                <li key={dispatch.id} className="py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--ink,#101310)]">
                      {dispatch.department?.name ?? "–"} ·{" "}
                      {t("sms.reminders.historyRow", {
                        hours: dispatch.offsetHours,
                        channel: t(
                          `sms.reminders.channels.${dispatch.channel}`,
                        ),
                      })}
                    </span>
                    <span className="rounded-full border border-[var(--line,#dedcd1)] px-2 py-0.5 text-xs font-bold">
                      {t(`sms.reminders.status.${dispatch.status}`)}
                    </span>
                  </div>
                  <p className="type-meta text-[var(--muted,#62685f)]">
                    {dispatch.visit.workOrder.title} ·{" "}
                    {formatDateTimeLocalized(
                      dispatch.visit.startsAt,
                      locale,
                    )}
                  </p>
                  <p className="type-meta text-[var(--muted,#62685f)]">
                    {dispatch.sentAt
                      ? t("sms.reminders.sentAt", {
                          time: formatDateTimeLocalized(
                            dispatch.sentAt,
                            locale,
                          ),
                        })
                      : t("sms.reminders.scheduledAt", {
                          time: formatDateTimeLocalized(
                            dispatch.scheduledFor,
                            locale,
                          ),
                        })}
                    {dispatch.skipReason
                      ? ` · ${t(
                          `sms.reminders.reasons.${dispatch.skipReason}`,
                        )}`
                      : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <section className="space-y-3">
        <Card className="p-4 sm:p-5">
          <h2 className="type-title-3 text-[var(--ink,#101310)]">
            {t("sms.settings.templates")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("sms.settings.templatesHint")}
          </p>
        </Card>

        {SMS_EVENT_KEYS.map((eventKey) => (
          <div key={eventKey} className="space-y-3">
            <h3 className="type-eyebrow text-[var(--ink,#101310)]">
              {t(`sms.events.${eventKey}`)}
            </h3>
            {templates
              .filter((template) => template.eventKey === eventKey)
              .map((template) => (
                <ValidatedForm
                  key={template.id}
                  action={saveTemplate}
                  className="office-card space-y-4 p-4 sm:p-5"
                >
                  <input
                    type="hidden"
                    name="eventKey"
                    value={template.eventKey}
                  />
                  <input
                    type="hidden"
                    name="locale"
                    value={template.locale}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-0.5 text-xs font-bold uppercase text-[var(--ink,#101310)]">
                      {template.locale}
                    </span>
                    <label className="flex min-h-11 items-center gap-2 text-xs font-bold text-[var(--ink,#101310)]">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={template.isActive}
                        className="h-4 w-4"
                      />
                      {t("sms.settings.active")}
                    </label>
                  </div>

                  <Field label={t("sms.settings.body")}>
                    <Textarea
                      name="body"
                      rows={4}
                      defaultValue={template.body}
                    />
                  </Field>

                  <p className="type-meta text-[var(--muted,#62685f)]">
                    <span className="font-bold">
                      {t("sms.settings.variables")}:
                    </span>{" "}
                    {template.variables.join(", ")}
                  </p>

                  <SubmitButton
                    pendingLabel={t("sms.settings.saveTemplate")}
                    className={buttonClassName({ variant: "secondary" })}
                  >
                    {t("sms.settings.saveTemplate")}
                  </SubmitButton>
                </ValidatedForm>
              ))}
          </div>
        ))}
        {templates.length === 0 && (
          <Card className="p-4">
            <p className="type-meta text-[var(--muted,#62685f)]">
              {t("sms.settings.noTemplates")}
            </p>
          </Card>
        )}
      </section>
    </div>
  );
}
