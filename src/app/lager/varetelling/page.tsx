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
import StatusBadge from "@/components/StatusBadge";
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
  return { title: t("stockCountUi.title") };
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
        eyebrow={t("stockCountUi.eyebrow")}
        title={t("stockCountUi.title")}
        subtitle={t("stockCountUi.description")}
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          <Link
            href="/lager"
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("stockCountUi.backToInventory")}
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
            {t("stockCountUi.new.title")}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t("stockCountUi.new.description")}
          </p>
          {locations.length === 0 ? (
            <EmptyState
              variant="plain"
              icon={<Icon name="map" className="h-6 w-6" />}
              title={t("stockCountUi.new.noLocations")}
            />
          ) : (
            <form action={createStockCountAction} className="mt-4 grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="returnTo" value="/lager/varetelling" />
              <Field
                id="stock-count-location"
                label={t("stockCountUi.new.location")}
                required
              >
                <Select id="stock-count-location" name="locationId" required>
                  <option value="">
                    {t("stockCountUi.new.chooseLocation")}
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
                label={t("stockCountUi.new.notes")}
              >
                <Input
                  id="stock-count-notes"
                  name="notes"
                  placeholder={t("stockCountUi.new.notesPlaceholder")}
                />
              </Field>
              <div className="sm:col-span-2">
                <button
                  className={buttonClassName({ variant: "primary" })}
                  type="submit"
                >
                  {t("stockCountUi.new.createButton")}
                </button>
              </div>
            </form>
          )}
        </Card>
      )}

      <Card as="section" className="p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="type-eyebrow text-ink">
            {t("stockCountUi.list.title")}
          </h2>
          <form className="flex flex-wrap items-end gap-2" action="/lager/varetelling">
            <Input
              name="q"
              defaultValue={q}
              placeholder={t("stockCountUi.detail.searchPlaceholder")}
              aria-label={t("stockCountUi.detail.searchPlaceholder")}
              className="w-auto min-w-40"
            />
            <Select
              name="status"
              defaultValue={status}
              aria-label={t("stockCountUi.list.filterStatus")}
              className="w-auto"
            >
              <option value="">{t("stockCountUi.list.allStatuses")}</option>
              {STOCK_COUNT_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(`stockCountUi.status.${value.toLowerCase()}`)}
                </option>
              ))}
            </Select>
            <button
              className={buttonClassName({ variant: "secondary" })}
              type="submit"
            >
              {t("stockCountUi.list.apply")}
            </button>
          </form>
        </div>

        {counts.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="file" className="h-6 w-6" />}
            title={t("stockCountUi.list.empty")}
          />
        ) : (
          <div
            className="mt-3 overflow-x-auto"
            role="region"
            aria-label={t("stockCountUi.list.title")}
            tabIndex={0}
          >
            <table className="office-table min-w-[48rem]">
              <thead>
                <tr>
                  <th scope="col">{t("stockCountUi.list.number")}</th>
                  <th scope="col">{t("stockCountUi.list.location")}</th>
                  <th scope="col">{t("stockCountUi.list.status")}</th>
                  <th scope="col" className="text-right">
                    {t("stockCountUi.list.lines")}
                  </th>
                  <th scope="col" className="text-right">
                    {t("stockCountUi.list.deviations")}
                  </th>
                  <th scope="col">{t("stockCountUi.list.created")}</th>
                  <th scope="col">{t("stockCountUi.list.createdBy")}</th>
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
                    <td>
                      <StatusBadge
                        status={count.status === "COUNTING" ? "IN_PROGRESS" : count.status}
                        label={t(`stockCountUi.status.${count.status.toLowerCase()}`)}
                      />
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
