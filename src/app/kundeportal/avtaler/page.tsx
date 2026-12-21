import { getTranslations, getLocale } from "next-intl/server";
import { formatDateLocalized } from "@/lib/dates";
import { parsePage } from "@/lib/pagination";
import Pagination, { paginationLabels } from "@/components/Pagination";
import PortalShell from "@/components/portal/PortalShell";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import StatusBadge from "@/components/StatusBadge";
import { brandInset } from "@/components/ui/brandStyles";
import {
  CONTRACT_BADGE_STATUS,
  portalPageTitle,
} from "@/components/portal/portalStyles";
import { getPortalContracts } from "@/server/portal-expansion";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { requireModulePage } from "@/lib/module-guards";

export default async function PortalContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string }>;
}) {
  await requireModulePage("contracts");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;

  if (!context.access.capabilities.canViewContracts) {
    return (
      <PortalShell
        active="avtaler"
        customer={context.customer}
        userName={context.user.name ?? context.user.email ?? ""}
      >
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={portalPageTitle}>
            {t("portal.expansion.contracts.title")}
          </h2>
          <p className="type-meta mt-2 text-muted">
            {t("portal.expansion.contracts.forbidden")}
          </p>
        </Card>
      </PortalShell>
    );
  }

  const result = await getPortalContracts(context.user, {
    page: parsePage(params.side),
  });

  return (
    <PortalShell
      active="avtaler"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>
            {t("portal.expansion.contracts.title")}
          </h2>
          <p className="type-meta mt-1 text-muted">
            {t("portal.expansion.contracts.intro")}
          </p>
        </div>

        {!result.ok ? (
          <p className="type-meta text-muted">
            {t("portal.expansion.contracts.forbidden")}
          </p>
        ) : result.data.items.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("portal.expansion.contracts.empty")}
          />
        ) : (
          <ul className="space-y-3">
            {result.data.items.map((contract) => (
              <li key={contract.id} className={`${brandInset} min-w-0 p-3`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="type-ui break-words text-ink">
                      {contract.title}
                    </p>
                    <p className="type-meta text-muted">
                      {contract.contractNumber
                        ? t("portal.expansion.contracts.number", {
                            number: contract.contractNumber,
                          })
                        : t("portal.expansion.contracts.noNumber")}
                    </p>
                  </div>
                  <StatusBadge
                    status={
                      CONTRACT_BADGE_STATUS[contract.status] ?? contract.status
                    }
                    label={t(
                      `portal.expansion.contracts.statuses.${contract.status}`,
                    )}
                  />
                </div>
                <dl className="type-meta mt-2 space-y-1 text-muted">
                  <div className="flex flex-wrap gap-x-1.5">
                    <dt className="font-bold text-ink">
                      {t("portal.expansion.contracts.periodLabel")}:
                    </dt>
                    <dd>
                      {formatDateLocalized(contract.startDate, locale)} –{" "}
                      {contract.endDate
                        ? formatDateLocalized(contract.endDate, locale)
                        : t("portal.expansion.contracts.openEnded")}
                    </dd>
                  </div>
                  <div className="flex flex-wrap gap-x-1.5">
                    <dt className="font-bold text-ink">
                      {t("portal.expansion.contracts.intervalLabel")}:
                    </dt>
                    <dd>
                      {t("portal.expansion.contracts.months", {
                        count: contract.intervalMonths,
                      })}
                    </dd>
                  </div>
                  <div className="flex flex-wrap gap-x-1.5">
                    <dt className="font-bold text-ink">
                      {t("portal.expansion.contracts.nextServiceLabel")}:
                    </dt>
                    <dd>
                      {formatDateLocalized(contract.nextServiceDate, locale)}
                    </dd>
                  </div>
                  {contract.slaPolicyName && (
                    <div className="flex flex-wrap gap-x-1.5">
                      <dt className="font-bold text-ink">
                        {t("portal.expansion.contracts.slaLabel")}:
                      </dt>
                      <dd>{contract.slaPolicyName}</dd>
                    </div>
                  )}
                </dl>
                {contract.lines.length > 0 && (
                  <ul className="type-meta mt-2 space-y-1 border-t border-line pt-2">
                    {contract.lines.map((line) => (
                      <li key={line.id} className="text-muted">
                        <span className="font-bold text-ink">
                          {line.productModel ||
                            t("portal.expansion.contracts.allEquipment")}
                        </span>
                        {line.scope ? ` · ${line.scope}` : ""}
                        {line.visitsPerYear
                          ? ` · ${t("portal.expansion.contracts.visits", {
                              count: line.visitsPerYear,
                            })}`
                          : ""}
                        {line.responseMinutes
                          ? ` · ${t("portal.expansion.contracts.response", {
                              minutes: line.responseMinutes,
                            })}`
                          : ""}
                        {line.resolutionMinutes
                          ? ` · ${t("portal.expansion.contracts.resolution", {
                              minutes: line.resolutionMinutes,
                            })}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}

        {result.ok && (
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            hrefFor={(page) =>
              `/kundeportal/avtaler${page > 1 ? `?side=${page}` : ""}`
            }
            labels={paginationLabels(t)}
            className="pt-3"
          />
        )}
      </Card>
    </PortalShell>
  );
}
