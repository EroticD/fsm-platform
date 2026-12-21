"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";

type PushStatus = {
  providers: {
    fcm: { configured: boolean; projectId: string | null };
    apns: {
      configured: boolean;
      bundleId: string | null;
      environment: "production" | "sandbox";
    };
  };
  devices: { total: number; active: number; stale: number };
  queue: { pending: number; deadLetter: number; sent24h: number };
  staleDays: number;
  lastSentAt: string | null;
};

type TestResult = {
  queued: number;
  sent: number;
  skipped: number;
  configured: boolean;
};

class PushStatusError extends Error {
  constructor(readonly code: string | undefined) {
    super("push-status");
  }
}

async function requestStatus(): Promise<PushStatus> {
  const response = await fetch("/api/innstillinger/push", {
    cache: "no-store",
    credentials: "same-origin",
  });
  const payload = (await response.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string } & Partial<PushStatus>)
    | null;
  if (!response.ok || !payload?.ok) {
    throw new PushStatusError(payload?.error);
  }
  return payload as PushStatus;
}

function errorKey(code: string | null | undefined): string {
  if (code === "forbidden") return "push.settings.errorForbidden";
  if (code === "rate-limited") return "push.settings.errorRateLimited";
  if (code === "unauthenticated") return "push.settings.errorUnauthenticated";
  return "push.settings.error";
}

/**
 * Administrasjon av pushvarsler. Viser bare om leverandørene er konfigurert,
 * aldri hemmeligheter eller tokens. Testvarselet går til administratorens egne
 * registrerte enheter, og oppryddingen sletter deaktiverte/foreldede enheter.
 */
export default function PushSettingsTab() {
  const t = useTranslations("common");
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"test" | "cleanup" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [cleanupResult, setCleanupResult] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await requestStatus());
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof PushStatusError
          ? errorKey(caught.code)
          : "push.settings.loadError",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const initial = async () => {
      try {
        const next = await requestStatus();
        if (!active) return;
        setStatus(next);
        setError(null);
      } catch (caught) {
        if (!active) return;
        setError(
          caught instanceof PushStatusError
            ? errorKey(caught.code)
            : "push.settings.loadError",
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    void initial();
    return () => {
      active = false;
    };
  }, []);

  async function sendTest() {
    setBusy("test");
    setError(null);
    setTestResult(null);
    try {
      const response = await fetch("/api/innstillinger/push/test", {
        method: "POST",
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => null)) as
        | ({ ok?: boolean; error?: string } & Partial<TestResult>)
        | null;
      if (!response.ok || !payload?.ok) {
        setError(errorKey(payload?.error));
        return;
      }
      setTestResult({
        queued: payload.queued ?? 0,
        sent: payload.sent ?? 0,
        skipped: payload.skipped ?? 0,
        configured: Boolean(payload.configured),
      });
      await load();
    } catch {
      setError("push.settings.error");
    } finally {
      setBusy(null);
    }
  }

  async function clearStale() {
    setBusy("cleanup");
    setError(null);
    setCleanupResult(null);
    try {
      const response = await fetch("/api/innstillinger/push/cleanup", {
        method: "POST",
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => null)) as
        | { ok?: boolean; error?: string; deleted?: number }
        | null;
      if (!response.ok || !payload?.ok) {
        setError(errorKey(payload?.error));
        return;
      }
      setCleanupResult(payload.deleted ?? 0);
      await load();
    } catch {
      setError("push.settings.error");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div data-push-settings className="space-y-5">
      {error && <ErrorBanner message={t(error)} />}

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Icon name="bell" className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <h2 className="type-title-3 text-[var(--ink,#101310)]">
              {t("push.settings.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("push.settings.description")}
            </p>
          </div>
        </div>

        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("push.settings.noSecrets")}
        </p>

        {loading && !status ? (
          <p className="type-body text-[var(--muted,#62685f)]">
            {t("push.settings.loading")}
          </p>
        ) : status ? (
          <>
            <div>
              <h3 className="type-ui mb-2 text-[var(--ink,#101310)]">
                {t("push.settings.providersTitle")}
              </h3>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
                  <dt className="type-eyebrow text-[var(--muted,#62685f)]">
                    {t("push.settings.fcm")}
                  </dt>
                  <dd className="mt-1 font-bold text-[var(--ink,#101310)]">
                    {status.providers.fcm.configured
                      ? t("push.settings.configured")
                      : t("push.settings.notConfigured")}
                  </dd>
                  {status.providers.fcm.configured &&
                    status.providers.fcm.projectId && (
                      <dd className="type-meta text-[var(--muted,#62685f)]">
                        {t("push.settings.project", {
                          project: status.providers.fcm.projectId,
                        })}
                      </dd>
                    )}
                </div>
                <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
                  <dt className="type-eyebrow text-[var(--muted,#62685f)]">
                    {t("push.settings.apns")}
                  </dt>
                  <dd className="mt-1 font-bold text-[var(--ink,#101310)]">
                    {status.providers.apns.configured
                      ? t("push.settings.configured")
                      : t("push.settings.notConfigured")}
                  </dd>
                  {status.providers.apns.configured && (
                    <dd className="type-meta text-[var(--muted,#62685f)]">
                      {t("push.settings.environment", {
                        environment:
                          status.providers.apns.environment === "sandbox"
                            ? t("push.settings.sandbox")
                            : t("push.settings.production"),
                      })}
                    </dd>
                  )}
                </div>
              </dl>
            </div>

            <div className="grid gap-3 text-sm sm:grid-cols-3">
              <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
                <p className="type-eyebrow text-[var(--muted,#62685f)]">
                  {t("push.settings.devicesTitle")}
                </p>
                <p className="type-tabular mt-1 font-bold text-[var(--ink,#101310)]">
                  {t("push.settings.devicesActive", {
                    active: status.devices.active,
                    total: status.devices.total,
                  })}
                </p>
                <p className="type-meta text-[var(--muted,#62685f)]">
                  {t("push.settings.devicesStale", {
                    count: status.devices.stale,
                    days: status.staleDays,
                  })}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
                <p className="type-eyebrow text-[var(--muted,#62685f)]">
                  {t("push.settings.queueTitle")}
                </p>
                <p className="type-tabular mt-1 font-bold text-[var(--ink,#101310)]">
                  {t("push.settings.queuePending", {
                    count: status.queue.pending,
                  })}
                </p>
                <p className="type-meta text-[var(--muted,#62685f)]">
                  {t("push.settings.queueDeadLetter", {
                    count: status.queue.deadLetter,
                  })}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3">
                <p className="type-eyebrow text-[var(--muted,#62685f)]">
                  {t("push.settings.sentTitle")}
                </p>
                <p className="type-tabular mt-1 font-bold text-[var(--ink,#101310)]">
                  {t("push.settings.queueSent", {
                    count: status.queue.sent24h,
                  })}
                </p>
                <p className="type-meta text-[var(--muted,#62685f)]">
                  {status.lastSentAt
                    ? t("push.settings.lastSent", {
                        time: new Date(status.lastSentAt).toLocaleString(),
                      })
                    : t("push.settings.neverSent")}
                </p>
              </div>
            </div>
          </>
        ) : null}
      </Card>

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <h3 className="type-title-3 text-[var(--ink,#101310)]">
          {t("push.settings.testTitle")}
        </h3>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("push.settings.testDescription")}
        </p>
        <div>
          <Button
            type="button"
            onClick={() => void sendTest()}
            pending={busy === "test"}
            disabled={busy !== null}
            variant="primary"
          >
            <Icon name="sync" className="h-4 w-4" />
            {busy === "test" ? t("push.settings.sending") : t("push.settings.sendTest")}
          </Button>
        </div>
        {testResult && (
          <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
            {!testResult.configured
              ? t("push.settings.testNotConfigured")
              : testResult.queued === 0
                ? t("push.settings.testNoDevices")
                : t("push.settings.testSent", {
                    sent: testResult.sent,
                    queued: testResult.queued,
                  })}
          </p>
        )}
      </Card>

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <h3 className="type-title-3 text-[var(--ink,#101310)]">
          {t("push.settings.cleanupTitle")}
        </h3>
        <p className="type-meta text-[var(--muted,#62685f)]">
          {t("push.settings.cleanupDescription", { days: 90 })}
        </p>
        <div>
          <Button
            type="button"
            onClick={() => void clearStale()}
            pending={busy === "cleanup"}
            disabled={busy !== null}
            variant="secondary"
          >
            <Icon name="trash" className="h-4 w-4" />
            {busy === "cleanup"
              ? t("push.settings.cleaning")
              : t("push.settings.cleanup")}
          </Button>
        </div>
        {cleanupResult !== null && (
          <p className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]">
            {t("push.settings.cleanupResult", { count: cleanupResult })}
          </p>
        )}
      </Card>
    </div>
  );
}
