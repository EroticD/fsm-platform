import { getTranslations, getLocale } from "next-intl/server";
import { formatDateTimeLocalized } from "@/lib/dates";
import PortalShell from "@/components/portal/PortalShell";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import StatusBadge from "@/components/StatusBadge";
import { brandInset } from "@/components/ui/brandStyles";
import {
  portalEyebrow,
  portalPageTitle,
  successNotice,
  VISIT_BADGE_STATUS,
} from "@/components/portal/portalStyles";
import { getPortalVisitTimeline, type PortalVisit } from "@/server/portal-expansion";
import {
  openTrackingAction,
  requestReviewAction,
} from "../portal-expansion-actions";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { moduleEnabled } from "@/server/modules";

const ERROR_KEYS: Record<string, string> = {
  forbidden: "portal.expansion.visits.errors.forbidden",
  invalid: "portal.expansion.visits.errors.invalid",
  not_found: "portal.expansion.visits.errors.notFound",
  conflict: "portal.expansion.visits.errors.conflict",
  error: "portal.expansion.visits.errors.generic",
};

async function VisitCard({
  visit,
  trackingEnabled,
  reviewsEnabled,
}: {
  visit: PortalVisit;
  trackingEnabled: boolean;
  reviewsEnabled: boolean;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  return (
    <li className={`${brandInset} min-w-0 p-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="type-ui break-words text-ink">{visit.workOrderTitle}</p>
          <p className="type-meta text-muted">
            {formatDateTimeLocalized(visit.startsAt, locale)} –{" "}
            {formatDateTimeLocalized(visit.endsAt, locale)}
          </p>
        </div>
        <StatusBadge
          status={VISIT_BADGE_STATUS[visit.status] ?? visit.status}
          label={t(`portal.expansion.visits.statuses.${visit.status}`)}
        />
      </div>
      <p className="type-meta mt-1 text-muted">
        {visit.siteName ? `${visit.siteName} · ` : ""}
        {visit.address || t("portal.expansion.visits.addressUnavailable")}
      </p>
      {visit.technicians.length > 0 && (
        <p className="type-meta mt-1 font-bold text-ink">
          {t("portal.expansion.visits.technicians", {
            names: visit.technicians.join(", "),
          })}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {trackingEnabled && visit.canTrack && (
          <form action={openTrackingAction}>
            <input type="hidden" name="visitId" value={visit.id} />
            <Button type="submit" variant="secondary" size="sm">
              {visit.hasActiveTracking
                ? t("portal.expansion.visits.refreshTracking")
                : t("portal.expansion.visits.openTracking")}
            </Button>
          </form>
        )}
        {reviewsEnabled && visit.canReview && (
          <form action={requestReviewAction}>
            <input type="hidden" name="visitId" value={visit.id} />
            <Button type="submit" size="sm">
              {t("portal.expansion.visits.review")}
            </Button>
          </form>
        )}
        {visit.reviewSubmitted && (
          <span className="type-meta inline-flex min-h-11 items-center text-[var(--success-text,#283509)]">
            {t("portal.expansion.visits.reviewDone")}
          </span>
        )}
      </div>
    </li>
  );
}

export default async function PortalVisitsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; review?: string }>;
}) {
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const params = await searchParams;
  const [trackingEnabled, reviewsEnabled] = await Promise.all([
    moduleEnabled("tracking"),
    moduleEnabled("reviews"),
  ]);
  const result = await getPortalVisitTimeline(context.user);

  return (
    <PortalShell
      active="besok"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>
            {t("portal.expansion.visits.title")}
          </h2>
          <p className="type-meta mt-1 text-muted">
            {t("portal.expansion.visits.intro")}
          </p>
        </div>

        {params.error && (
          <ErrorBanner
            message={
              t(ERROR_KEYS[params.error] ?? "portal.expansion.visits.errors.generic")
            }
          />
        )}
        {params.review === "requested" && (
          <p role="status" className={successNotice}>
            {t("portal.expansion.visits.reviewRequested")}
          </p>
        )}

        {!result.ok ? (
          <p className="type-meta text-muted">
            {t("portal.expansion.visits.errors.forbidden")}
          </p>
        ) : (
          <div className="space-y-6">
            <div>
              <h3 className={`${portalEyebrow} mb-2`}>
                {t("portal.expansion.visits.upcoming")}
              </h3>
              {result.data.upcoming.length === 0 ? (
                <EmptyState
                  variant="plain"
                  title={t("portal.expansion.visits.emptyUpcoming")}
                />
              ) : (
                <ul className="space-y-3">
                  {result.data.upcoming.map((visit) => (
                    <VisitCard
                      key={visit.id}
                      visit={visit}
                      trackingEnabled={trackingEnabled}
                      reviewsEnabled={reviewsEnabled}
                    />
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className={`${portalEyebrow} mb-2`}>
                {t("portal.expansion.visits.past")}
              </h3>
              {result.data.past.length === 0 ? (
                <EmptyState
                  variant="plain"
                  title={t("portal.expansion.visits.emptyPast")}
                />
              ) : (
                <ul className="space-y-3">
                  {result.data.past.map((visit) => (
                    <VisitCard
                      key={visit.id}
                      visit={visit}
                      trackingEnabled={trackingEnabled}
                      reviewsEnabled={reviewsEnabled}
                    />
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Card>
    </PortalShell>
  );
}
