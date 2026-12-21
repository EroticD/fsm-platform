import { getTranslations } from "next-intl/server";
import QRCode from "qrcode";
import CopyButton from "@/components/CopyButton";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import { buttonClassName } from "@/components/ui/Button";
import { buildTotpUri, isTwoFactorSetupFresh } from "@/lib/two-factor";
import { readRecoveryCodesForDisplay } from "@/lib/session-token";
import {
  cancelSetupAction,
  confirmSetupAction,
  disableTwoFactorAction,
  dismissRecoveryCodesAction,
  regenerateRecoveryCodesAction,
  startSetupAction,
} from "@/app/innstillinger/security-actions";

type SecurityUser = {
  id: string;
  email: string | null;
  name: string | null;
  isTwoFactorEnabled: boolean;
  twoFactorSecret: string | null;
  twoFactorSetupStartedAt: Date | null;
};

export default async function SecuritySettings({
  user,
  setup,
  error,
  ok,
}: {
  user: SecurityUser;
  setup?: string;
  error?: string;
  ok?: string;
}) {
  const isEnabled = Boolean(user.isTwoFactorEnabled);
  const t = await getTranslations("common");
  const recoveryCodes = await readRecoveryCodesForDisplay(user.id);
  // Et påbegynt oppsett skal ikke vise en hemmelighet som er utløpt.
  const setupActive =
    setup === "1" &&
    !isEnabled &&
    Boolean(user.twoFactorSecret) &&
    isTwoFactorSetupFresh(user.twoFactorSetupStartedAt);
  const recoveryFile =
    recoveryCodes && recoveryCodes.length > 0
      ? `data:text/plain;charset=utf-8,${encodeURIComponent(
          `${t("settings.security.recoveryCodes.fileHeader", {
            name: user.email || user.name || "",
          })}\n\n${recoveryCodes.join("\n")}\n\n${t(
            "settings.security.recoveryCodes.fileWarning",
          )}\n`,
        )}`
      : null;

  let qrDataUrl: string | null = null;
  let manualKey: string | null = null;
  if (setupActive && user.twoFactorSecret) {
    manualKey = user.twoFactorSecret;
    const uri = buildTotpUri(user.twoFactorSecret, user.email || "konto");
    qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 220 });
  }

  return (
    <div className="space-y-4">
      {ok === "enabled" && (
        <div className="type-ui flex items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--paper,#f2efe6)] px-4 py-3 text-[var(--ink,#101310)]">
          <Icon name="check" className="h-4 w-4 shrink-0" />
          {t("settings.security.enabled")}
        </div>
      )}
      {ok === "disabled" && (
        <div className="type-ui flex items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] px-4 py-3 text-[var(--warning-text,#7a4f0c)]">
          <Icon name="alert" className="h-4 w-4 shrink-0" />
          {t("settings.security.disabled")}
        </div>
      )}
      {ok === "recovery" && (
        <div className="type-ui flex items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--paper,#f2efe6)] px-4 py-3 text-[var(--ink,#101310)]">
          <Icon name="check" className="h-4 w-4 shrink-0" />
          {t("settings.security.recoveryCodes.regenerated")}
        </div>
      )}

      {recoveryCodes && recoveryFile && (
        <div className="space-y-4 rounded-card border border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] p-5">
          <div>
            <h2 className="type-title-3 flex items-center gap-2 text-[var(--warning-text,#7a4f0c)]">
              <Icon name="shield" className="h-4 w-4 shrink-0" />
              {t("settings.security.recoveryCodes.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--warning-text,#7a4f0c)]">
              {t("settings.security.recoveryCodes.desc")}
            </p>
          </div>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {recoveryCodes.map((code) => (
              <li key={code}>
                <code className="block rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-center font-mono text-sm tracking-wider text-[var(--ink,#101310)]">
                  {code}
                </code>
              </li>
            ))}
          </ul>
          <div className="flex flex-col gap-2 sm:flex-row">
            <CopyButton
              value={recoveryCodes.join("\n")}
              label={t("settings.security.recoveryCodes.copy")}
            />
            <a
              href={recoveryFile}
              download="gjenopprettingskoder.txt"
              className={`${buttonClassName({ variant: "secondary" })} text-center`}
            >
              {t("settings.security.recoveryCodes.download")}
            </a>
          </div>
          <p className="type-meta text-[var(--warning-text,#7a4f0c)]">
            {t("settings.security.recoveryCodes.warning")}
          </p>
          <form action={dismissRecoveryCodesAction}>
            <button
              type="submit"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              {t("settings.security.recoveryCodes.saved")}
            </button>
          </form>
        </div>
      )}
      {error === "kode" && (
        <ErrorBanner
          id="security-code-error"
          autoFocus={false}
          message={t("settings.security.errorCode")}
        />
      )}
      {error === "passord" && (
        <ErrorBanner
          id="security-password-error"
          autoFocus={false}
          message={t("settings.security.errorPassword")}
        />
      )}
      {error === "setup-expired" && (
        <ErrorBanner
          id="security-setup-expired-error"
          autoFocus={false}
          message={t("settings.security.errorSetupExpired")}
        />
      )}

      <Card className="space-y-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line,#dedcd1)] pb-3">
          <div>
            <h2 className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]">
              <Icon name="shield" className="h-4 w-4 shrink-0" />
              {t("settings.security.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.security.desc")}
            </p>
          </div>
          <span
            className={`rounded-full border px-2 py-1 text-xs font-bold uppercase whitespace-nowrap ${
              isEnabled
                ? "border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]"
                : "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--muted,#62685f)]"
            }`}
          >
            {isEnabled ? t("settings.security.on") : t("settings.security.off")}
          </span>
        </div>

        {/* Oppsett */}
        {setupActive && qrDataUrl && (
          <div className="space-y-4 border-t border-[var(--line,#dedcd1)] pt-4">
            <p className="type-body text-[var(--ink,#101310)]">{t("settings.security.step1")}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt={t("settings.security.qrAlt")} className="mx-auto rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-2" />
            <div className="type-meta text-[var(--muted,#62685f)]">
              {t("settings.security.manual")}
              <code className="mt-1 block break-all rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-2 font-mono text-[var(--ink,#101310)]">{manualKey}</code>
            </div>
            <form action={confirmSetupAction} className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-4">
              <Field
                id="security-setup-password"
                label={t("settings.security.passwordLabel")}
                error={error === "passord" ? t("settings.security.errorPassword") : undefined}
                required
              >
                <Input
                  id="security-setup-password"
                  type="password"
                  name="password"
                  required
                  autoComplete="current-password"
                  placeholder={t("settings.security.passwordPlaceholder")}
                  aria-invalid={error === "passord" || undefined}
                />
              </Field>
              <Field
                id="security-setup-code"
                label={t("settings.security.step2")}
                error={error === "kode" ? t("settings.security.errorCode") : undefined}
                required
              >
                <Input
                  id="security-setup-code"
                  type="text"
                  name="code"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  pattern="[0-9]{6}"
                  placeholder="000000"
                  aria-invalid={error === "kode" || undefined}
                  className="text-center text-lg font-bold tracking-[0.4em]"
                />
              </Field>
              <SubmitButton
                pendingLabel={t("settings.security.confirm")}
                className={`${buttonClassName({ variant: "primary" })} w-full`}
              >
                {t("settings.security.confirm")}
              </SubmitButton>
            </form>
            <form action={cancelSetupAction} className="space-y-2">
              <Field
                id="security-cancel-password"
                label={t("settings.security.passwordLabel")}
                className="[&>label]:sr-only"
              >
                <Input
                  id="security-cancel-password"
                  type="password"
                  name="password"
                  required
                  autoComplete="current-password"
                  placeholder={t("settings.security.cancelPlaceholder")}
                  aria-invalid={error === "passord" || undefined}
                />
              </Field>
              <button
                type="submit"
                className={`${buttonClassName({ variant: "ghost" })} w-full`}
              >
                {t("settings.security.cancel")}
              </button>
            </form>
          </div>
        )}

        {/* Ikke satt opp */}
        {!isEnabled && !setupActive && (
          <form action={startSetupAction} className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-4">
            <Field
              id="security-start-password"
              label={t("settings.security.passwordConfirm")}
              error={error === "passord" ? t("settings.security.errorPassword") : undefined}
              required
            >
              <Input
                id="security-start-password"
                type="password"
                name="password"
                required
                autoComplete="current-password"
                placeholder={t("settings.security.passwordPlaceholder")}
                aria-invalid={error === "passord" || undefined}
              />
            </Field>
            <SubmitButton
              pendingLabel={t("settings.security.enable")}
              className={`${buttonClassName({ variant: "primary" })} w-full`}
            >
              {t("settings.security.enable")}
            </SubmitButton>
          </form>
        )}

        {/* Slå av */}
        {isEnabled && (
          <form action={disableTwoFactorAction} className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-4">
            <p className="type-body text-[var(--ink,#101310)]">{t("settings.security.disableDesc")}</p>
            <Field
              id="security-disable-password"
              label={t("settings.security.passwordLabel")}
              className="[&>label]:sr-only"
            >
              <Input
                id="security-disable-password"
                type="password"
                name="password"
                required
                autoComplete="current-password"
                placeholder={t("settings.security.passwordPlaceholder")}
                aria-invalid={error === "passord" || undefined}
              />
            </Field>
            <Field
              id="security-disable-code"
              label={t("settings.security.codeLabel")}
              className="[&>label]:sr-only"
            >
              <Input
                id="security-disable-code"
                type="text"
                name="code"
                required
                inputMode="numeric"
                maxLength={6}
                pattern="[0-9]{6}"
                placeholder="000000"
                aria-invalid={error === "kode" || undefined}
                className="text-center text-lg font-bold tracking-[0.4em]"
              />
            </Field>
            <SubmitButton
              pendingLabel={t("settings.security.disable")}
              className={`${buttonClassName({ variant: "danger-outline" })} w-full`}
            >
              {t("settings.security.disable")}
            </SubmitButton>
          </form>
        )}

        {isEnabled && (
          <form action={regenerateRecoveryCodesAction} className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-4">
            <div>
              <p className="type-ui text-[var(--ink,#101310)]">
                {t("settings.security.recoveryCodes.regenerateTitle")}
              </p>
              <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
                {t("settings.security.recoveryCodes.regenerateDesc")}
              </p>
            </div>
            <Field
              id="security-regenerate-password"
              label={t("settings.security.passwordLabel")}
              className="[&>label]:sr-only"
            >
              <Input
                id="security-regenerate-password"
                type="password"
                name="password"
                required
                autoComplete="current-password"
                placeholder={t("settings.security.passwordPlaceholder")}
                aria-invalid={error === "passord" || undefined}
              />
            </Field>
            <Field
              id="security-regenerate-code"
              label={t("settings.security.codeLabel")}
              className="[&>label]:sr-only"
            >
              <Input
                id="security-regenerate-code"
                type="text"
                name="code"
                required
                inputMode="numeric"
                maxLength={6}
                pattern="[0-9]{6}"
                placeholder="000000"
                aria-invalid={error === "kode" || undefined}
                className="text-center text-lg font-bold tracking-[0.4em]"
              />
            </Field>
            <SubmitButton
              pendingLabel={t("settings.security.recoveryCodes.regenerate")}
              className={`${buttonClassName({ variant: "secondary" })} w-full`}
            >
              {t("settings.security.recoveryCodes.regenerate")}
            </SubmitButton>
          </form>
        )}
      </Card>

      <div className="type-meta text-[var(--muted,#62685f)]">
        {t("settings.security.loggedInAs", { name: user.name || user.email || "" })}
      </div>
    </div>
  );
}
