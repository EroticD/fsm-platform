import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized } from "@/lib/dates";
import { formatQuantity } from "@/lib/inventory";
import { STOCK_COUNT_STATUSES } from "@/lib/stock-count";
import { listInventory } from "@/server/inventory";
import { listStockCounts } from "@/server/stock-counts";
import { createStockCountAction } from "./actions";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("inventory.stockCount.title") };
}

export default async function StockCountsPage({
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
  const canManage = hasPermission(user, "equipment.manage");

  const resolved = await searchParams;
  const q = param(resolved.q);
  const status = param(resolved.status);
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);

  const [countsResult, inventoryResult] = await Promise.all([
    listStockCounts(user, { q, status }),
    listInventory(user),
  ]);
  if (!countsResult.ok || !inventoryResult.ok) redirect("/");
  const counts = countsResult.data;
  const locations = inventoryResult.data.locations.filter((location) => location.isActive);

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("inventory.stockCount.eyebrow")}
        title={t("inventory.stockCount.title")}
        subtitle={t("inventory.stockCount.description")}
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          <Link
            href="/lager"
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("inventory.stockCount.backToInventory")}
          </Link>
        }
      />

      {meldt && (
        <p className="rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]">
          {t("inventory.feedback.saved")}
        </p>
      )}
      <ErrorBanner message={feil ? t("inventory.feedback.error") : undefined} />

      {canManage && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className="type-eyebrow text-ink">
            {t("inventory.stockCount.new.title")}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t("inventory.stockCount.new.description")}
          </p>
          {locations.length === 0 ? (
            <EmptyState
              variant="plain"
              icon={<Icon name="map" className="h-6 w-6" />}
              title={t("inventory.stockCount.new.noLocations")}
            />
          ) : (
            <form action={createStockCountAction} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="returnTo" value="/lager/varetelling" />
              <Field
                id="stock-count-location"
                label={t("inventory.stockCount.new.location")}
                required
              >
                <Select id="stock-count-location" name="locationId" required>
                  <option value="">
                    {t("inventory.stockCount.new.chooseLocation")}
                  </option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="stock-count-notes"
                label={t("inventory.stockCount.new.notes")}
              >
                <Input
                  id="stock-count-notes"
                  name="notes"
                  placeholder={t("inventory.stockCount.new.notesPlaceholder")}
                />
              </Field>
              <div className="sm:col-span-2">
                <button
                  className={buttonClassName({ variant: "primary" })}
                  type="submit"
                >
                  {t("inventory.stockCount.new.createButton")}
                </button>
              </div>
            </form>
          )}
        </Card>
      )}

      <Card as="section" className="p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="type-eyebrow text-ink">
            {t("inventory.stockCount.list.title")}
          </h2>
          <form className="flex flex-wrap items-end gap-2" action="/lager/varetelling">
            <Input
              name="q"
              defaultValue={q}
              placeholder={t("inventory.stockCount.detail.searchPlaceholder")}
              aria-label={t("inventory.stockCount.detail.searchPlaceholder")}
              className="w-auto min-w-40"
            />
            <Select
              name="status"
              defaultValue={status}
              aria-label={t("inventory.stockCount.list.filterStatus")}
              className="w-auto"
            >
              <option value="">{t("inventory.stockCount.list.allStatuses")}</option>
              {STOCK_COUNT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`inventory.stockCount.status.${value.toLowerCase()}`)}
                </option>
              ))}
            </Select>
            <button
              className={buttonClassName({ variant: "secondary", size: "sm" })}
              type="submit"
            >
              {t("inventory.stockCount.list.apply")}
            </button>
          </form>
        </div>

        {counts.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="file" className="h-6 w-6" />}
            title={t("inventory.stockCount.list.empty")}
          />
        ) : (
          <div
            className="mt-3 overflow-x-auto"
            role="region"
            aria-label={t("inventory.stockCount.list.title")}
            tabIndex={0}
          >
            <table className="office-table min-w-[48rem]">
              <thead>
                <tr>
                  <th scope="col">{t("inventory.stockCount.list.number")}</th>
                  <th scope="col">{t("inventory.stockCount.list.location")}</th>
                  <th scope="col">{t("inventory.stockCount.list.status")}</th>
                  <th scope="col" className="text-right">
                    {t("inventory.stockCount.list.lines")}
                  </th>
                  <th scope="col" className="text-right">
                    {t("inventory.stockCount.list.deviations")}
                  </th>
                  <th scope="col">{t("inventory.stockCount.list.created")}</th>
                  <th scope="col">{t("inventory.stockCount.list.createdBy")}</th>
                </tr>
              </thead>
              <tbody>
                {counts.map((count) => (
                  <tr key={count.id}>
                    <td className="font-mono text-xs font-bold">
                      <Link
                        className="underline underline-offset-4"
                        href={`/lager/varetelling/${count.id}`}
                      >
                        {count.countNumber}
                      </Link>
                    </td>
                    <td>{count.locationName ?? "—"}</td>
                    <td className="text-xs font-bold">
                      {t(`inventory.stockCount.status.${count.status.toLowerCase()}`)}
                    </td>
                    <td className="text-right tabular-nums">
                      {count.summary.countedCount}/{count.summary.lineCount}
                    </td>
                    <td className="text-right tabular-nums">
                      {count.summary.deviationCount > 0
                        ? `${count.summary.deviationCount} (${formatQuantity(count.summary.totalDifference)})`
                        : "0"}
                    </td>
                    <td className="text-xs">
                      {formatDateLocalized(count.createdAt, locale, undefined, "—")}
                    </td>
                    <td className="text-xs">{count.createdByName ?? "—"}</td>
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
