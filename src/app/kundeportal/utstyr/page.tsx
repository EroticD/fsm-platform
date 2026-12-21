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
  EQUIPMENT_BADGE_STATUS,
  portalPageTitle,
} from "@/components/portal/portalStyles";
import { getPortalEquipment } from "@/server/portal-expansion";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { requireModulePage } from "@/lib/module-guards";

export default async function PortalEquipmentPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string }>;
}) {
  await requireModulePage("equipment");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;

  if (!context.access.capabilities.canViewEquipment) {
    return (
      <PortalShell
        active="utstyr"
        customer={context.customer}
        userName={context.user.name ?? context.user.email ?? ""}
      >
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={portalPageTitle}>
            {t("portal.expansion.equipment.title")}
          </h2>
          <p className="type-meta mt-2 text-muted">
            {t("portal.expansion.equipment.forbidden")}
          </p>
        </Card>
      </PortalShell>
    );
  }

  const result = await getPortalEquipment(context.user, {
    page: parsePage(params.side),
  });

  return (
    <PortalShell
      active="utstyr"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>
            {t("portal.expansion.equipment.title")}
          </h2>
          <p className="type-meta mt-1 text-muted">
            {t("portal.expansion.equipment.intro")}
          </p>
        </div>

        {!result.ok ? (
          <p className="type-meta text-muted">
            {t("portal.expansion.equipment.forbidden")}
          </p>
        ) : result.data.items.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("portal.expansion.equipment.empty")}
          />
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {result.data.items.map((item) => (
              <li key={item.id} className={`${brandInset} min-w-0 p-3`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="type-ui break-words text-ink">{item.model}</p>
                    <p className="type-meta text-muted">
                      {item.serialNumber
                        ? t("portal.expansion.equipment.serial", {
                            serial: item.serialNumber,
                          })
                        : t("portal.expansion.equipment.noSerial")}
                    </p>
                  </div>
                  <StatusBadge
                    status={
                      EQUIPMENT_BADGE_STATUS[item.status] ?? item.status
                    }
                    label={t(
                      `portal.expansion.equipment.statuses.${item.status}`,
                    )}
                  />
                </div>
                <dl className="type-meta mt-2 space-y-1 text-muted">
                  <div className="flex flex-wrap gap-x-1.5">
                    <dt className="font-bold text-ink">
                      {t("portal.expansion.equipment.siteLabel")}:
                    </dt>
                    <dd>
                      {item.siteName ||
                        item.location ||
                        t("portal.expansion.equipment.noSite")}
                    </dd>
                  </div>
                  {item.categoryName && (
                    <div className="flex flex-wrap gap-x-1.5">
                      <dt className="font-bold text-ink">
                        {t("portal.expansion.equipment.categoryLabel")}:
                      </dt>
                      <dd>{item.categoryName}</dd>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-x-1.5">
                    <dt className="font-bold text-ink">
                      {t("portal.expansion.equipment.warrantyLabel")}:
                    </dt>
                    <dd>
                      {item.warrantyUntil
                        ? formatDateLocalized(item.warrantyUntil, locale)
                        : t("portal.expansion.equipment.noWarranty")}
                    </dd>
                  </div>
                  {item.lastReading && (
                    <div className="flex flex-wrap gap-x-1.5">
                      <dt className="font-bold text-ink">
                        {t("portal.expansion.equipment.lastReadingLabel")}:
                      </dt>
                      <dd>
                        {t("portal.expansion.equipment.lastReading", {
                          value: item.lastReading.value,
                          unit: item.meterUnit ?? "",
                          date: formatDateLocalized(
                            item.lastReading.readAt,
                            locale,
                          ),
                        })}
                      </dd>
                    </div>
                  )}
                  {item.activePlanCount > 0 && (
                    <div className="flex flex-wrap gap-x-1.5">
                      <dt className="font-bold text-ink">
                        {t("portal.expansion.equipment.plansLabel")}:
                      </dt>
                      <dd>
                        {t("portal.expansion.equipment.planCount", {
                          count: item.activePlanCount,
                        })}
                      </dd>
                    </div>
                  )}
                </dl>
              </li>
            ))}
          </ul>
        )}

        {result.ok && (
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            hrefFor={(page) =>
              `/kundeportal/utstyr${page > 1 ? `?side=${page}` : ""}`
            }
            labels={paginationLabels(t)}
            className="pt-3"
          />
        )}
      </Card>
    </PortalShell>
  );
}
