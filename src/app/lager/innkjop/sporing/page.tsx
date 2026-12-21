import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateTimeLocalized, formatDateLocalized } from "@/lib/dates";
import { formatQuantity } from "@/lib/inventory";
import { searchTracking } from "@/server/inventory-tracking";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import StatusBadge from "@/components/StatusBadge";
import EmptyState from "@/components/EmptyState";
import Card from "@/components/ui/Card";
import { Input } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";
import { TRACKING_STATUS_BADGE_STATUS, sectionTitle } from "../../_ui";
import SubmitButton from "@/components/SubmitButton";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("purchasing.tracking.title") };
}

export default async function TrackingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModulePage("inventory");
  const t = await getTranslations("common");
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "equipment.view")) redirect("/");

  const resolved = await searchParams;
  const query = param(resolved.q);
  const result = await searchTracking(user, { q: query });
  if (!result.ok) redirect("/");
  const { serials, movements } = result.data;

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("purchasing.tracking.eyebrow")}
        title={t("purchasing.tracking.title")}
        subtitle={t("purchasing.tracking.description")}
        icon={<Icon name="search" className="h-5 w-5" />}
        actions={
          <Link href="/lager/innkjop" className={buttonClassName({ variant: "secondary", size: "sm" })}>
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("purchasing.common.back")}
          </Link>
        }
      />
      <Card as="section" className="p-4 sm:p-5">
        <form className="flex flex-wrap gap-2" action="/lager/innkjop/sporing">
          <Input
            name="q"
            defaultValue={query}
            placeholder={t("purchasing.tracking.searchPlaceholder")}
            aria-label={t("purchasing.tracking.searchPlaceholder")}
            className="w-auto min-w-60"
          />
          <SubmitButton className={buttonClassName({ variant: "primary", size: "sm" })}>
            {t("purchasing.tracking.searchButton")}
          </SubmitButton>
        </form>
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className={sectionTitle}>{t("purchasing.tracking.serialsTitle")}</h2>
        {serials.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="search" className="h-6 w-6" />}
            title={t("purchasing.tracking.serialsEmpty")}
          />
        ) : (
          <div className="mt-3 overflow-x-auto" role="region" aria-label={t("purchasing.tracking.serialsTitle")} tabIndex={0}>
            <table className="office-table min-w-[48rem]">
              <thead>
                <tr>
                  <th scope="col">{t("purchasing.tracking.serialNumber")}</th>
                  <th scope="col">{t("purchasing.tracking.lotNumber")}</th>
                  <th scope="col">{t("purchasing.tracking.item")}</th>
                  <th scope="col">{t("purchasing.tracking.location")}</th>
                  <th scope="col">{t("purchasing.tracking.status")}</th>
                  <th scope="col">{t("purchasing.tracking.updated")}</th>
                </tr>
              </thead>
              <tbody>
                {serials.map((serial) => (
                  <tr key={serial.id}>
                    <td className="font-mono text-xs font-bold">{serial.serialNumber}</td>
                    <td className="font-mono text-xs">{serial.lotNumber ?? "—"}</td>
                    <td>
                      <Link className="font-bold hover:underline" href={`/lager/varer/${serial.itemId}`}>
                        {serial.itemName}
                      </Link>
                      <span className="block font-mono text-xs text-muted">{serial.sku}</span>
                    </td>
                    <td>{serial.locationName ?? "—"}</td>
                    <td>
                      <StatusBadge
                        status={TRACKING_STATUS_BADGE_STATUS[serial.status] ?? serial.status}
                        label={t(`purchasing.tracking.statusLabels.${serial.status}` as never)}
                      />
                    </td>
                    <td className="text-xs">{formatDateTimeLocalized(serial.updatedAt, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className={sectionTitle}>{t("purchasing.tracking.movementsTitle")}</h2>
        {movements.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="clock" className="h-6 w-6" />}
            title={t("purchasing.tracking.movementsEmpty")}
          />
        ) : (
          <div className="mt-3 overflow-x-auto" role="region" aria-label={t("purchasing.tracking.movementsTitle")} tabIndex={0}>
            <table className="office-table min-w-[52rem]">
              <thead>
                <tr>
                  <th scope="col">{t("purchasing.tracking.at")}</th>
                  <th scope="col">{t("purchasing.tracking.type")}</th>
                  <th scope="col">{t("purchasing.tracking.item")}</th>
                  <th scope="col">{t("purchasing.tracking.location")}</th>
                  <th scope="col" className="text-right">{t("purchasing.tracking.quantity")}</th>
                  <th scope="col">{t("purchasing.tracking.serialNumber")}</th>
                  <th scope="col">{t("purchasing.tracking.lotNumber")}</th>
                  <th scope="col">{t("purchasing.tracking.expiry")}</th>
                  <th scope="col">{t("purchasing.tracking.reason")}</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id}>
                    <td className="text-xs">{formatDateTimeLocalized(movement.createdAt, locale)}</td>
                    <td className="text-xs font-bold">{movement.type}</td>
                    <td>
                      <span className="font-bold">{movement.itemName}</span>
                      <span className="block font-mono text-xs text-muted">{movement.sku}</span>
                    </td>
                    <td>{movement.locationName}</td>
                    <td className="text-right tabular-nums">{formatQuantity(movement.quantity)}</td>
                    <td className="font-mono text-xs">{movement.serialNumbers.join(", ") || "—"}</td>
                    <td className="font-mono text-xs">{movement.lotNumbers.join(", ") || "—"}</td>
                    <td className="text-xs">
                      {formatDateLocalized(movement.expiryDate, locale, undefined, "—")}
                    </td>
                    <td className="text-xs">{movement.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </PageShell>
  );
}
