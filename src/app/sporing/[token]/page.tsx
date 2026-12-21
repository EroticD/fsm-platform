import { requireModulePage } from "@/lib/module-guards";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import PublicShell from "@/components/public/PublicShell";
import StatusBadge from "@/components/StatusBadge";
import { brandInset } from "@/components/ui/brandStyles";
import { errorNotice, VISIT_BADGE_STATUS } from "@/components/portal/portalStyles";
import { VISIT_STATUS_LABEL_KEYS } from "@/lib/visit-status";
import { getPublicTracking } from "@/server/tracking";
import TrackingEtaLive from "./TrackingEtaLive";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return {
    title: t("tracking.public.metaTitle"),
    robots: { index: false, follow: false },
  };
}

/**
 * Offentlig sporingsside. Den krever ingen innlogging, men viser bare data så
 * lenge lenken er gyldig og visitten faktisk er EN_ROUTE eller ON_SITE.
 * Koordinater sendes aldri til nettleseren.
 */
export default async function PublicTrackingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  await requireModulePage("tracking");
  const { token } = await params;
  const result = await getPublicTracking(token);

  if (!result.ok) {
    if (result.reason === "rate_limited") {
      const t = await getTranslations("common");
      return (
        <PublicShell>
          <h1 className="type-title-2 text-ink">
            {t("tracking.public.rateLimitedTitle")}
          </h1>
          <p className={`mt-2 ${errorNotice}`}>
            {t("tracking.public.rateLimitedText", {
              seconds: result.retryAfterSeconds,
            })}
          </p>
        </PublicShell>
      );
    }
    notFound();
  }

  const t = await getTranslations("common");
  const locale = await getLocale();
  const tracking = result.data;
  const technician =
    tracking.technicianFirstName ?? t("tracking.public.technicianFallback");

  return (
    <PublicShell>
      <p className="type-eyebrow text-muted">
        {t("tracking.public.eyebrow")}
      </p>
      <h1 className="type-title-2 mt-2 text-ink">
        {t("tracking.public.title")}
      </h1>
      <p className="type-ui mt-2 text-muted">
        {t("tracking.public.intro", { technician })}
      </p>

      <div className={`${brandInset} mt-5 p-4`}>
        <p className="type-eyebrow text-muted">
          {t("tracking.public.statusLabel")}
        </p>
        <div className="mt-1">
          <StatusBadge
            status={VISIT_BADGE_STATUS[tracking.status] ?? tracking.status}
            label={t(VISIT_STATUS_LABEL_KEYS[tracking.status])}
          />
        </div>

        {tracking.status === "EN_ROUTE" && (
          <TrackingEtaLive
            token={token}
            locale={locale}
            initial={{
              status: tracking.status,
              etaSource: tracking.etaSource,
              etaMinutes: tracking.etaMinutes,
              estimatedArrivalAt:
                tracking.estimatedArrivalAt?.toISOString() ?? null,
              plannedStartsAt: tracking.plannedStartsAt.toISOString(),
              lastUpdatedAt: tracking.lastUpdatedAt?.toISOString() ?? null,
              pingAgeMinutes: tracking.pingAgeMinutes,
              stale: tracking.stale,
              hasLivePosition: tracking.hasLivePosition,
            }}
          />
        )}

        {tracking.status === "ON_SITE" && (
          <p className="type-ui mt-3 border-t border-line pt-3 text-ink">
            {t("tracking.public.onSite")}
          </p>
        )}
      </div>

      <p className="type-micro mt-4 text-muted">
        {t("tracking.public.privacy")}
      </p>
      <p className="type-micro mt-1 text-muted">
        {t("tracking.public.refreshHint")}
      </p>
    </PublicShell>
  );
}
