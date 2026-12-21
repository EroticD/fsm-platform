import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateTimeLocalized } from "@/lib/dates";
import { formatQuantity } from "@/lib/inventory";
import {
  canEditStockCountLines,
  canRunStockCountAction,
} from "@/lib/stock-count";
import { getStockCount } from "@/server/stock-counts";
import {
  cancelStockCountAction,
  completeStockCountAction,
  lockStockCountAction,
  recordStockCountLineAction,
  startStockCountAction,
} from "../actions";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { Field, Input } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { brandInset } from "@/components/ui/brandStyles";
import Icon from "@/components/icons";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function signedQuantity(value: number): string {
  const formatted = formatQuantity(value);
  return value > 0 ? `+${formatted}` : formatted;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const t = await getTranslations("common");
  const { id } = await params;
  return { title: `${t("inventory.stockCount.title")} ${id}` };
}

export default async function StockCountDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModulePage("inventory");
  const t = await getTranslations("common");
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "equipment.view")) redirect("/");
  const canManage = hasPermission(user, "equipment.manage");

  const { id } = await params;
  const resolved = await searchParams;
  const q = param(resolved.q).trim();
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);

  const result = await getStockCount(user, id);
  if (!result.ok) notFound();
  const { count, lines, summary } = result.data;

  const editable = canManage && canEditStockCountLines(count.status);
  const statusLabel = t(`inventory.stockCount.status.${count.status.toLowerCase()}`);
  const returnTo = `/lager/varetelling/${count.id}${q ? `?q=${encodeURIComponent(q)}` : ""}`;

  const normalizedQuery = q.toLocaleLowerCase("nb-NO");
  const visibleLines = normalizedQuery
    ? lines.filter(
        (line) =>
          line.sku.toLocaleLowerCase("nb-NO").includes(normalizedQuery) ||
          line.name.toLocaleLowerCase("nb-NO").includes(normalizedQuery),
      )
    : lines;
  const deviations = lines.filter(
    (line) =>
      line.countedQty !== null &&
      line.differenceQty !== null &&
      line.differenceQty !== 0,
  );

  const feedbackMessage =
    meldt.startsWith("completed")
      ? t("inventory.stockCount.feedback.completed")
      : meldt === "locked"
        ? t("inventory.stockCount.feedback.locked")
        : meldt === "cancelled"
          ? t("inventory.stockCount.feedback.cancelled")
          : meldt
            ? t("inventory.feedback.saved")
            : null;

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("inventory.stockCount.title")}
        title={count.countNumber}
        subtitle={count.locationName ?? "—"}
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          <>
            <Link
              href="/lager/varetelling"
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("inventory.stockCount.back")}
            </Link>
            <div className={`${brandInset} px-4 py-2 text-right`}>
              <p className="type-eyebrow text-muted">
                {t("inventory.stockCount.list.status")}
              </p>
              <p className="text-lg font-black">{statusLabel}</p>
            </div>
          </>
        }
      />

      {feedbackMessage && (
        <p className="rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]">
          {feedbackMessage}
        </p>
      )}
      <ErrorBanner message={feil ? t("inventory.feedback.error") : undefined} />

      <Card as="section" className="grid gap-3 p-4 text-sm sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
        <div>
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.location")}
          </p>
          <p className="font-bold">{count.locationName ?? "—"}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.created")}
          </p>
          <p className="font-bold">
            {formatDateTimeLocalized(count.createdAt, locale)}
          </p>
          <p className="text-xs text-muted">{count.createdByName ?? "—"}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.started")}
          </p>
          <p className="font-bold">
            {formatDateTimeLocalized(count.startedAt, locale, "—")}
          </p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.completed")}
          </p>
          <p className="font-bold">
            {formatDateTimeLocalized(count.completedAt, locale, "—")}
          </p>
          {count.lockedAt && (
            <p className="text-xs text-muted">
              {t("inventory.stockCount.detail.locked")}:{" "}
              {formatDateTimeLocalized(count.lockedAt, locale)}
            </p>
          )}
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.notes")}
          </p>
          <p className="font-bold">
            {count.notes || t("inventory.stockCount.detail.noNotes")}
          </p>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Card as="div" className="p-4">
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.summary.lines")}
          </p>
          <p className="text-2xl font-black tabular-nums">{summary.lineCount}</p>
        </Card>
        <Card as="div" className="p-4">
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.summary.counted")}
          </p>
          <p className="text-2xl font-black tabular-nums">{summary.countedCount}</p>
        </Card>
        <Card as="div" className="p-4">
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.summary.uncounted")}
          </p>
          <p className="text-2xl font-black tabular-nums">{summary.uncountedCount}</p>
        </Card>
        <Card as="div" className="p-4">
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.summary.deviations")}
          </p>
          <p className="text-2xl font-black tabular-nums">{summary.deviationCount}</p>
        </Card>
        <Card as="div" className="p-4">
          <p className="type-eyebrow text-muted">
            {t("inventory.stockCount.detail.summary.totalDifference")}
          </p>
          <p className="text-2xl font-black tabular-nums">
            {signedQuantity(summary.totalDifference)}
          </p>
        </Card>
      </div>

      {canManage && (
        <Card as="section" className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
          {count.status === "DRAFT" && (
            <div>
              <h2 className="type-eyebrow text-ink">
                {t("inventory.stockCount.actions.start")}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {t("inventory.stockCount.actions.startDescription")}
              </p>
              <form action={startStockCountAction} className="mt-3">
                <input type="hidden" name="countId" value={count.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <button
                  className={buttonClassName({ variant: "primary" })}
                  type="submit"
                >
                  {t("inventory.stockCount.actions.start")}
                </button>
              </form>
            </div>
          )}

          {count.status === "COUNTING" && (
            <div>
              <h2 className="type-eyebrow text-ink">
                {t("inventory.stockCount.actions.complete")}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {t("inventory.stockCount.actions.completeDescription")}
              </p>
              <ConfirmSubmitForm
                action={completeStockCountAction}
                className="mt-3 grid gap-3"
                confirmMessage={t("inventory.stockCount.actions.confirmComplete")}
                confirmLabel={t("inventory.stockCount.actions.complete")}
                danger
              >
                <input type="hidden" name="countId" value={count.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <Field
                  id="stock-count-reason"
                  label={t("inventory.stockCount.actions.reason")}
                >
                  <Input
                    id="stock-count-reason"
                    name="reason"
                    placeholder={t("inventory.stockCount.actions.reasonPlaceholder")}
                  />
                </Field>
                <div>
                  <button
                    className={buttonClassName({ variant: "primary" })}
                    type="submit"
                  >
                    {t("inventory.stockCount.actions.complete")}
                  </button>
                </div>
              </ConfirmSubmitForm>
            </div>
          )}

          {count.status === "COMPLETED" && (
            <div>
              <h2 className="type-eyebrow text-ink">
                {t("inventory.stockCount.actions.lock")}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {t("inventory.stockCount.actions.lockDescription")}
              </p>
              <ConfirmSubmitForm
                action={lockStockCountAction}
                className="mt-3"
                confirmMessage={t("inventory.stockCount.actions.confirmLock")}
                confirmLabel={t("inventory.stockCount.actions.lock")}
              >
                <input type="hidden" name="countId" value={count.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <button
                  className={buttonClassName({ variant: "primary" })}
                  type="submit"
                >
                  {t("inventory.stockCount.actions.lock")}
                </button>
              </ConfirmSubmitForm>
            </div>
          )}

          {canRunStockCountAction(count.status, "cancel") && (
            <div>
              <h2 className="type-eyebrow text-ink">
                {t("inventory.stockCount.actions.cancel")}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {t("inventory.stockCount.actions.cancelDescription")}
              </p>
              <ConfirmSubmitForm
                action={cancelStockCountAction}
                className="mt-3"
                confirmMessage={t("inventory.stockCount.actions.confirmCancel")}
                confirmLabel={t("inventory.stockCount.actions.cancel")}
                danger
              >
                <input type="hidden" name="countId" value={count.id} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <button
                  className={buttonClassName({ variant: "secondary" })}
                  type="submit"
                >
                  {t("inventory.stockCount.actions.cancel")}
                </button>
              </ConfirmSubmitForm>
            </div>
          )}
        </Card>
      )}

      <Card as="section" className="p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="type-eyebrow text-ink">
            {t("inventory.stockCount.detail.linesTitle")}
          </h2>
          <form className="flex items-end gap-2" action={`/lager/varetelling/${count.id}`}>
            <Input
              name="q"
              defaultValue={q}
              placeholder={t("inventory.stockCount.detail.searchPlaceholder")}
              aria-label={t("inventory.stockCount.detail.searchPlaceholder")}
              className="w-auto min-w-48"
            />
            <button
              className={buttonClassName({ variant: "secondary", size: "sm" })}
              type="submit"
            >
              {t("inventory.stockCount.detail.search")}
            </button>
          </form>
        </div>

        {!canEditStockCountLines(count.status) && (
          <p className="mt-2 text-xs font-bold text-muted">
            {t("inventory.stockCount.actions.cannotEdit")}
          </p>
        )}

        {lines.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="file" className="h-6 w-6" />}
            title={t("inventory.stockCount.detail.noLines")}
          />
        ) : visibleLines.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="file" className="h-6 w-6" />}
            title={t("inventory.stockCount.detail.noSearchResults")}
          />
        ) : (
          <>
            {editable &&
              visibleLines.map((line) => (
                <form
                  key={`form-${line.id}`}
                  id={`line-form-${line.id}`}
                  action={recordStockCountLineAction}
                  className="hidden"
                >
                  <input type="hidden" name="countId" value={count.id} />
                  <input type="hidden" name="lineId" value={line.id} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                </form>
              ))}
            <div
              className="mt-3 overflow-x-auto"
              role="region"
              aria-label={t("inventory.stockCount.detail.linesTitle")}
              tabIndex={0}
            >
              <table className="office-table min-w-[56rem]">
                <thead>
                  <tr>
                    <th scope="col">{t("inventory.item.sku")}</th>
                    <th scope="col">{t("inventory.item.name")}</th>
                    <th scope="col" className="text-right">
                      {t("inventory.stockCount.detail.expected")}
                    </th>
                    <th scope="col" className="text-right">
                      {t("inventory.stockCount.detail.counted")}
                    </th>
                    <th scope="col" className="text-right">
                      {t("inventory.stockCount.detail.difference")}
                    </th>
                    <th scope="col">{t("inventory.stockCount.detail.comment")}</th>
                    {editable && <th scope="col">{t("inventory.actions")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {visibleLines.map((line) => (
                    <tr key={line.id}>
                      <td className="font-mono text-xs">{line.sku}</td>
                      <td>
                        <span className="font-bold">{line.name}</span>
                        <span className="ml-1 text-xs text-muted">{line.unit}</span>
                      </td>
                      <td className="text-right tabular-nums">
                        {formatQuantity(line.expectedQty)}
                      </td>
                      <td className="text-right tabular-nums">
                        {editable ? (
                          <Input
                            form={`line-form-${line.id}`}
                            name="countedQty"
                            type="number"
                            min={0}
                            step="0.001"
                            defaultValue={line.countedQty ?? ""}
                            aria-label={`${t("inventory.stockCount.detail.counted")} ${line.sku}`}
                            className="w-24 text-right"
                          />
                        ) : line.countedQty === null ? (
                          <span className="text-xs text-muted">
                            {t("inventory.stockCount.detail.uncounted")}
                          </span>
                        ) : (
                          formatQuantity(line.countedQty)
                        )}
                      </td>
                      <td
                        className={`text-right font-bold tabular-nums ${
                          line.differenceQty && line.differenceQty !== 0
                            ? "text-[var(--warning-text,#7a4f0c)]"
                            : ""
                        }`}
                      >
                        {line.countedQty === null || line.differenceQty === null
                          ? "—"
                          : signedQuantity(line.differenceQty)}
                      </td>
                      <td>
                        {editable ? (
                          <Input
                            form={`line-form-${line.id}`}
                            name="comment"
                            defaultValue={line.comment ?? ""}
                            placeholder={t("inventory.stockCount.detail.commentPlaceholder")}
                            aria-label={`${t("inventory.stockCount.detail.comment")} ${line.sku}`}
                            className="min-w-36"
                          />
                        ) : (
                          <span className="text-xs">{line.comment || "—"}</span>
                        )}
                      </td>
                      {editable && (
                        <td>
                          <button
                            form={`line-form-${line.id}`}
                            className={buttonClassName({ variant: "secondary", size: "sm" })}
                            type="submit"
                          >
                            {t("inventory.stockCount.detail.saveLine")}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className="type-eyebrow text-ink">
          {t("inventory.stockCount.detail.deviationsTitle")}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {t("inventory.stockCount.detail.deviationsDescription")}
        </p>
        {deviations.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            {t("inventory.stockCount.detail.deviationsEmpty")}
          </p>
        ) : (
          <div
            className="mt-3 overflow-x-auto"
            role="region"
            aria-label={t("inventory.stockCount.detail.deviationsTitle")}
            tabIndex={0}
          >
            <table className="office-table min-w-[44rem]">
              <thead>
                <tr>
                  <th scope="col">{t("inventory.item.sku")}</th>
                  <th scope="col">{t("inventory.item.name")}</th>
                  <th scope="col" className="text-right">
                    {t("inventory.stockCount.detail.expected")}
                  </th>
                  <th scope="col" className="text-right">
                    {t("inventory.stockCount.detail.counted")}
                  </th>
                  <th scope="col" className="text-right">
                    {t("inventory.stockCount.detail.difference")}
                  </th>
                  <th scope="col">{t("inventory.stockCount.detail.comment")}</th>
                </tr>
              </thead>
              <tbody>
                {deviations.map((line) => (
                  <tr key={`deviation-${line.id}`}>
                    <td className="font-mono text-xs">{line.sku}</td>
                    <td>{line.name}</td>
                    <td className="text-right tabular-nums">
                      {formatQuantity(line.expectedQty)}
                    </td>
                    <td className="text-right tabular-nums">
                      {formatQuantity(line.countedQty ?? 0)}
                    </td>
                    <td className="text-right font-bold tabular-nums text-[var(--warning-text,#7a4f0c)]">
                      {signedQuantity(line.differenceQty ?? 0)}
                    </td>
                    <td className="text-xs">{line.comment || "—"}</td>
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
