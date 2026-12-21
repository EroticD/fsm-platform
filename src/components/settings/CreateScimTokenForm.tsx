"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import { controlClassName } from "@/components/ui/controlStyles";
import type { ScimTokenActionState } from "@/app/innstillinger/scim-actions";

const INITIAL_STATE: ScimTokenActionState = { status: "idle" };

const ERROR_KEYS: Record<string, string> = {
  forbidden: "settings.ssoScim.errors.forbidden",
  validation_error: "settings.ssoScim.errors.invalid",
  not_found: "settings.ssoScim.errors.not_found",
  server_error: "settings.ssoScim.errors.error",
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function maxExpiryIso(maxDays: number): string {
  return new Date(Date.now() + maxDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

/**
 * Oppretter et SCIM-token og viser klarteksttokenet nøyaktig én gang. Tokenet
 * holdes bare i React-tilstanden og havner aldri i URL, cookie eller lager.
 */
export default function CreateScimTokenForm({
  createToken,
  defaultLifetimeDays,
  maxLifetimeDays,
}: {
  createToken: (
    state: ScimTokenActionState,
    formData: FormData,
  ) => Promise<ScimTokenActionState>;
  defaultLifetimeDays: number;
  maxLifetimeDays: number;
}) {
  const t = useTranslations("common");
  const formRef = useRef<HTMLFormElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);
  const [state, formAction, pending] = useActionState(
    createToken,
    INITIAL_STATE,
  );
  const [dismissedToken, setDismissedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const token =
    state.status === "created" && state.token !== dismissedToken
      ? state.token
      : null;

  useEffect(() => {
    if (state.status === "created") formRef.current?.reset();
  }, [state.status, state.token]);

  useEffect(() => {
    if (!copied) return;
    const timeout = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  async function copyToken() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      tokenRef.current?.select();
    }
  }

  return (
    <div className="space-y-4">
      {token && (
        <div
          role="status"
          className="rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--paper,#f2efe6)] p-4"
        >
          <h3 className="type-ui flex items-center gap-2 text-[var(--ink,#101310)]">
            <Icon name="check" className="h-4 w-4 shrink-0" />
            {t("settings.ssoScim.createdTitle")}
            {state.tokenName ? ` · ${state.tokenName}` : ""}
          </h3>
          <p className="type-meta mt-1.5 flex items-start gap-1.5 text-[var(--warning-text,#7a4f0c)]">
            <Icon name="alert" className="mt-px h-3.5 w-3.5 shrink-0" />
            {t("settings.ssoScim.createdWarning")}
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              ref={tokenRef}
              readOnly
              value={token}
              aria-label={t("settings.ssoScim.copy")}
              onFocus={(event) => event.currentTarget.select()}
              className={controlClassName("min-w-0 flex-1 font-mono text-xs")}
            />
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={copyToken}>
                <Icon name="clipboard" className="h-4 w-4 shrink-0" />
                {copied
                  ? t("settings.ssoScim.copied")
                  : t("settings.ssoScim.copy")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDismissedToken(token)}
              >
                {t("settings.ssoScim.done")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {state.status === "error" && state.error && (
        <ErrorBanner
          autoFocus={false}
          message={t(ERROR_KEYS[state.error] ?? "settings.ssoScim.errors.error")}
        />
      )}

      <form ref={formRef} action={formAction} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("settings.ssoScim.name")} required>
            <Input
              type="text"
              name="name"
              required
              maxLength={80}
              autoComplete="off"
              placeholder={t("settings.ssoScim.namePlaceholder")}
            />
          </Field>
          <Field label={t("settings.ssoScim.expiresAt")}>
            <Input
              type="date"
              name="expiresAt"
              min={todayIso()}
              max={maxExpiryIso(maxLifetimeDays)}
            />
          </Field>
        </div>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("settings.ssoScim.expiresHint", { days: defaultLifetimeDays })}
        </p>
        <Button type="submit" pending={pending} variant="primary">
          {pending
            ? t("settings.ssoScim.creating")
            : t("settings.ssoScim.create")}
        </Button>
      </form>
    </div>
  );
}
