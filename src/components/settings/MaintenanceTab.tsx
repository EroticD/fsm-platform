"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import {
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  type MaintenanceModeView,
} from "@/lib/maintenance-mode";

type ApiPayload = Partial<MaintenanceModeView> & {
  ok?: boolean;
  error?: string;
  details?: { code?: string; max?: number };
};

type MaintenanceTabProps = {
  initialView?: MaintenanceModeView | null;
};

const CARD = "office-card space-y-4 p-4 sm:p-5";
const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)] disabled:cursor-wait disabled:opacity-60";
const LABEL =
  "block text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]";
const INPUT =
  "mt-1 w-full rounded-[10px] border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2 text-sm text-[var(--ink,#101310)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink,#101310)]";
const MUTED = "text-xs text-[var(--muted,#62685f)]";

function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function errorKeyFromPayload(payload: ApiPayload | null): string {
  switch (payload?.error) {
    case "unauthenticated":
      return "maintenance.settings.errorUnauthenticated";
    case "forbidden":
      return "maintenance.settings.errorForbidden";
    case "invalid-origin":
      return "maintenance.settings.errorInvalidOrigin";
    case "invalid": {
      switch (payload.details?.code) {
        case "maintenance.messageTooLong":
          return "maintenance.settings.errorMessageTooLong";
        case "maintenance.plannedEndInPast":
          return "maintenance.settings.errorPlannedEndInPast";
        case "maintenance.invalidPlannedEnd":
          return "maintenance.settings.errorInvalidDate";
        default:
          return "maintenance.settings.errorInvalid";
      }
    }
    default:
      return "maintenance.settings.error";
  }
}

function applyViewToForm(
  view: MaintenanceModeView,
): {
  enabled: boolean;
  message: string;
  plannedEnd: string;
} {
  return {
    // Skjemaet redigerer DB-innstillingen; env-overstyringen vises som varsel.
    enabled: view.dbEnabled,
    message: view.message ?? "",
    plannedEnd: toLocalInputValue(view.plannedEndAt),
  };
}

/**
 * Administrasjon av global vedlikeholdsmodus (PLAT-11).
 *
 * Viser tydelig advarsel om at hele appen stopper for andre enn administrator,
 * og at MAINTENANCE_MODE overstyrer databasen. Lagring går mot det
 * sesjonsautentiserte API-et, som krever ADMIN og same-origin og reviderer
 * endringen.
 */
export default function MaintenanceTab({ initialView = null }: MaintenanceTabProps) {
  const t = useTranslations("common");
  const [view, setView] = useState<MaintenanceModeView | null>(initialView);
  const [loading, setLoading] = useState(initialView === null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(
    initialView ? applyViewToForm(initialView).enabled : false,
  );
  const [message, setMessage] = useState(
    initialView ? applyViewToForm(initialView).message : "",
  );
  const [plannedEnd, setPlannedEnd] = useState(
    initialView ? applyViewToForm(initialView).plannedEnd : "",
  );

  const applyView = useCallback((next: MaintenanceModeView) => {
    setView(next);
    const form = applyViewToForm(next);
    setEnabled(form.enabled);
    setMessage(form.message);
    setPlannedEnd(form.plannedEnd);
  }, []);

  useEffect(() => {
    if (initialView) return;
    let active = true;
    const initial = async () => {
      try {
        const response = await fetch("/api/innstillinger/maintenance", {
          cache: "no-store",
          credentials: "same-origin",
        });
        const payload = (await response.json().catch(() => null)) as
          | ApiPayload
          | null;
        if (!active) return;
        if (!response.ok || !payload?.ok) {
          setErrorKey(errorKeyFromPayload(payload));
          return;
        }
        applyView(payload as MaintenanceModeView);
        setErrorKey(null);
      } catch {
        if (active) setErrorKey("maintenance.settings.loadError");
      } finally {
        if (active) setLoading(false);
      }
    };
    void initial();
    return () => {
      active = false;
    };
  }, [initialView, applyView]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setErrorKey(null);

    const trimmedMessage = message.trim();
    if (trimmedMessage.length > MAINTENANCE_MESSAGE_MAX_LENGTH) {
      setErrorKey("maintenance.settings.errorMessageTooLong");
      return;
    }

    let plannedEndIso: string | null = null;
    if (plannedEnd.trim()) {
      const parsed = new Date(plannedEnd);
      if (Number.isNaN(parsed.getTime())) {
        setErrorKey("maintenance.settings.errorInvalidDate");
        return;
      }
      plannedEndIso = parsed.toISOString();
    }

    setBusy(true);
    try {
      const response = await fetch("/api/innstillinger/maintenance", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled,
          message: trimmedMessage.length > 0 ? trimmedMessage : null,
          plannedEndAt: plannedEndIso,
        }),
      });
      const payload = (await response.json().catch(() => null)) as ApiPayload | null;
      if (!response.ok || !payload?.ok) {
        setErrorKey(errorKeyFromPayload(payload));
        return;
      }
      applyView(payload as MaintenanceModeView);
      setSaved(true);
    } catch {
      setErrorKey("maintenance.settings.error");
    } finally {
      setBusy(false);
    }
  }

  const effectiveOn = view?.enabled === true;

  return (
    <div data-maintenance-settings className="space-y-5">
      {errorKey && (
        <p
          role="alert"
          className="rounded-xl border border-[#e7b5ae] bg-[var(--risk-surface,#fdf4f2)] p-3 text-sm font-bold text-[var(--risk-text,#b42318)]"
        >
          {t(errorKey, { max: MAINTENANCE_MESSAGE_MAX_LENGTH })}
        </p>
      )}

      <section
        className={`${CARD} border-[#e7b5ae] bg-[var(--risk-surface,#fdf4f2)]`}
      >
        <div className="flex items-start gap-3">
          <Icon name="shield" className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[var(--risk-text,#b42318)]">
              {t("maintenance.settings.warningTitle")}
            </h2>
            <p className="mt-1 text-sm text-[var(--risk-text,#b42318)]">
              {t("maintenance.settings.warning")}
            </p>
          </div>
        </div>
        {view?.envOverride && (
          <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
            <p className="text-sm font-extrabold text-[var(--ink,#101310)]">
              {t("maintenance.settings.envOverrideTitle")}
            </p>
            <p className="mt-1 text-sm text-[var(--muted,#62685f)]">
              {t("maintenance.settings.envOverride")}
            </p>
          </div>
        )}
      </section>

      <section className={CARD}>
        <div className="flex items-start gap-3">
          <Icon name="settings" className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[var(--ink,#101310)]">
              {t("maintenance.settings.title")}
            </h2>
            <p className="mt-1 text-sm text-[var(--muted,#62685f)]">
              {t("maintenance.settings.description")}
            </p>
          </div>
        </div>

        <p className={MUTED}>{t("maintenance.settings.retryNotice")}</p>

        {loading && !view ? (
          <p className="text-sm text-[var(--muted,#62685f)]">
            {t("maintenance.settings.statusTitle")} …
          </p>
        ) : view ? (
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
              <dt className={LABEL}>{t("maintenance.settings.statusTitle")}</dt>
              <dd
                className={`mt-1 font-bold ${
                  effectiveOn
                    ? "text-[var(--risk-text,#b42318)]"
                    : "text-[var(--ink,#101310)]"
                }`}
              >
                {effectiveOn
                  ? t("maintenance.settings.effectiveOn")
                  : t("maintenance.settings.effectiveOff")}
              </dd>
              <dd className={MUTED}>
                {t("maintenance.settings.dbState", {
                  state: view.dbEnabled
                    ? t("maintenance.settings.stateOn")
                    : t("maintenance.settings.stateOff"),
                })}
                {view.envOverride
                  ? ` · ${t("maintenance.settings.envControlled")}`
                  : ""}
              </dd>
            </div>
            <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
              <dt className={LABEL}>{t("maintenance.settings.updatedAt")}</dt>
              <dd className="mt-1 font-bold text-[var(--ink,#101310)]">
                {view.updatedAt ? (
                  <time dateTime={view.updatedAt} suppressHydrationWarning>
                    {new Date(view.updatedAt).toLocaleString()}
                  </time>
                ) : (
                  t("maintenance.settings.neverUpdated")
                )}
              </dd>
              {view.updatedById && (
                <dd className={MUTED}>
                  {t("maintenance.settings.updatedBy")}: {view.updatedById}
                </dd>
              )}
            </div>
          </dl>
        ) : null}
      </section>

      <section className={CARD}>
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-[var(--line,#dedcd1)] p-3">
            <input
              id="maintenance-enabled"
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="mt-1 h-4 w-4"
            />
            <div className="min-w-0">
              <label
                htmlFor="maintenance-enabled"
                className="text-sm font-extrabold text-[var(--ink,#101310)]"
              >
                {t("maintenance.settings.toggleLabel")}
              </label>
              <p className="mt-1 text-xs text-[var(--muted,#62685f)]">
                {t("maintenance.settings.warning")}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="maintenance-message" className={LABEL}>
              {t("maintenance.settings.messageLabel")}
            </label>
            <textarea
              id="maintenance-message"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={4}
              placeholder={t("maintenance.settings.messagePlaceholder")}
              className={INPUT}
            />
            <p className={`${MUTED} mt-1`}>
              {t("maintenance.settings.messageHint", {
                max: MAINTENANCE_MESSAGE_MAX_LENGTH,
              })}{" "}
              ({message.trim().length}/{MAINTENANCE_MESSAGE_MAX_LENGTH})
            </p>
          </div>

          <div>
            <label htmlFor="maintenance-planned-end" className={LABEL}>
              {t("maintenance.settings.plannedEndLabel")}
            </label>
            <input
              id="maintenance-planned-end"
              type="datetime-local"
              value={plannedEnd}
              onChange={(event) => setPlannedEnd(event.target.value)}
              className={INPUT}
            />
            <p className={`${MUTED} mt-1`}>
              {t("maintenance.settings.plannedEndHint")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className={BUTTON}>
              <Icon name="check" className="h-4 w-4" />
              {busy
                ? t("maintenance.settings.saving")
                : t("maintenance.settings.save")}
            </button>
            {saved && (
              <p
                role="status"
                className="rounded-xl border border-[#b9c99a] bg-[var(--success-surface,#eef7d6)] px-3 py-2 text-sm font-bold text-[var(--success-text,#283509)]"
              >
                {t("maintenance.settings.saved")}
              </p>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
