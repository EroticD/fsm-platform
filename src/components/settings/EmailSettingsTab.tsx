import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import { buttonClassName } from "@/components/ui/Button";
import { EMAIL_EVENT_KEYS, type EmailEventKey } from "@/lib/email-events";
import type { EmailSettingsView } from "@/server/email-outbox";

type Props = {
  settings: EmailSettingsView;
  smtpConfigured: boolean;
  error?: string;
  ok?: string;
  saveSettings: (formData: FormData) => Promise<void>;
  sendTest: (formData: FormData) => Promise<void>;
};

const EVENT_LABEL_KEYS: Record<EmailEventKey, string> = {
  quoteSent: "email.settings.events.quoteSent",
  invoiceSent: "email.settings.events.invoiceSent",
  paymentReceived: "email.settings.events.paymentReceived",
  bookingRequested: "email.settings.events.bookingRequested",
  bookingConfirmed: "email.settings.events.bookingConfirmed",
  bookingCancelled: "email.settings.events.bookingCancelled",
  workOrderAssigned: "email.settings.events.workOrderAssigned",
};

function errorKey(error: string | undefined): string | null {
  if (error === "forbidden") return "email.settings.errorForbidden";
  if (error === "invalid") return "email.settings.errorInvalid";
  if (error === "smtp_not_configured") return "email.settings.errorSmtp";
  if (error === "send_failed" || error === "enqueue_failed") {
    return "email.settings.errorSend";
  }
  return error ? "email.settings.errorSend" : null;
}

export default async function EmailSettingsTab({
  settings,
  smtpConfigured,
  error,
  ok,
  saveSettings,
  sendTest,
}: Props) {
  const t = await getTranslations("common");
  const errorMessage = errorKey(error);

  return (
    <div data-email-settings className="space-y-5">
      {errorMessage && <ErrorBanner message={t(errorMessage)} />}
      {ok === "settings" && (
        <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
          {t("email.settings.saved")}
        </p>
      )}
      {ok === "test" && (
        <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
          {t("email.settings.testSent")}
        </p>
      )}

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Icon name="mail" className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h2 className="type-title-3 text-[var(--ink,#101310)]">
              {t("email.settings.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("email.settings.description")}
            </p>
          </div>
        </div>

        <p
          className={`type-ui rounded-xl border p-3 ${
            smtpConfigured
              ? "border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]"
              : "border-[var(--line,#dedcd1)] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]"
          }`}
        >
          {smtpConfigured
            ? t("email.settings.smtpOn")
            : t("email.settings.smtpOff")}
        </p>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("email.settings.smtpHint")}
        </p>

        <ValidatedForm action={saveSettings} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("email.settings.fromName")}>
              <Input
                id="email-from-name"
                name="fromName"
                defaultValue={settings.fromName ?? ""}
                maxLength={200}
              />
            </Field>
            <Field label={t("email.settings.fromAddress")}>
              <Input
                id="email-from-address"
                name="fromAddress"
                type="email"
                defaultValue={settings.fromAddress ?? ""}
                maxLength={254}
                placeholder={t("email.settings.fromPlaceholder")}
              />
            </Field>
            <Field label={t("email.settings.replyTo")}>
              <Input
                id="email-reply-to"
                name="replyTo"
                type="email"
                defaultValue={settings.replyTo ?? ""}
                maxLength={254}
                placeholder={t("email.settings.replyPlaceholder")}
              />
            </Field>
          </div>
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("email.settings.fromHint")}
          </p>

          <div>
            <h3 className="type-ui text-[var(--ink,#101310)]">
              {t("email.settings.eventsTitle")}
            </h3>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("email.settings.eventsHint")}
            </p>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {EMAIL_EVENT_KEYS.map((eventKey) => (
                <li key={eventKey}>
                  <label className="flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] px-3 py-2 text-sm font-bold text-[var(--ink,#101310)]">
                    <input
                      type="checkbox"
                      name={`event_${eventKey}`}
                      defaultChecked={settings.events[eventKey]}
                      className="h-4 w-4"
                    />
                    {t(EVENT_LABEL_KEYS[eventKey])}
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <SubmitButton
            pendingLabel={t("email.settings.save")}
            className={buttonClassName({ variant: "primary" })}
          >
            {t("email.settings.save")}
          </SubmitButton>
        </ValidatedForm>
      </Card>

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <h2 className="type-title-3 text-[var(--ink,#101310)]">
          {t("email.settings.testTitle")}
        </h2>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("email.settings.testHint")}
        </p>
        <ValidatedForm action={sendTest} className="grid gap-4 sm:grid-cols-2">
          <Field label={t("email.settings.testRecipient")} required>
            <Input
              id="email-test-to"
              name="to"
              type="email"
              required
              maxLength={254}
            />
          </Field>
          <div className="flex items-end">
            <SubmitButton
              pendingLabel={t("email.settings.testSend")}
              className={buttonClassName({ variant: "secondary" })}
            >
              {t("email.settings.testSend")}
            </SubmitButton>
          </div>
        </ValidatedForm>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("email.settings.testPrivacy")}
        </p>
      </Card>
    </div>
  );
}
