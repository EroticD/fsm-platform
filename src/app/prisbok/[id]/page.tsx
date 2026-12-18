import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import ErrorBanner from "@/components/ErrorBanner";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import SubmitButton from "@/components/SubmitButton";
import PriceBookForm from "@/components/price-book/PriceBookForm";
import PriceBookItemForm, {
  type InventoryOption,
} from "@/components/price-book/PriceBookItemForm";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { formatAmount } from "@/lib/billing";
import { formatDateLocalized, toDateOnly } from "@/lib/dates";
import { PRICE_BOOK_TIERS } from "@/lib/schemas/price-book";
import prisma from "@/lib/prisma";
import {
  canManagePriceBooks,
  canReadPriceBooks,
  getPriceBook,
} from "@/server/price-books";
import {
  createPriceBookItemAction,
  deletePriceBookAction,
  deletePriceBookItemAction,
  setPriceBookActiveAction,
  updatePriceBookAction,
  updatePriceBookItemAction,
} from "../actions";
import { priceBookErrorKey } from "../feedback";

export default async function PriceBookDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string; created?: string }>;
}) {
  await requireModulePage("quotes");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!canReadPriceBooks(user)) redirect("/");

  const { id } = await params;
  const query = await searchParams;
  const result = await getPriceBook(user, id);
  if (!result.ok) {
    if (result.reason === "forbidden") redirect("/");
    if (result.reason === "not_found") notFound();
    redirect("/prisbok");
  }

  const { priceBook, items, summaries, redactedFields } = result.data;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const canManage = canManagePriceBooks(user);
  const isAdmin = user.role === "ADMIN";
  const canSeeCost = !redactedFields.includes("costPrice");
  const errorMessage = query.error
    ? t(priceBookErrorKey(query.error) ?? "priceBook.errors.generic")
    : null;

  const inventoryItems: InventoryOption[] = canManage
    ? await prisma.inventoryItem.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        take: 200,
        select: { id: true, sku: true, name: true, unit: true },
      })
    : [];

  const validFrom = priceBook.validFrom
    ? formatDateLocalized(priceBook.validFrom, locale)
    : null;
  const validTo = priceBook.validTo
    ? formatDateLocalized(priceBook.validTo, locale)
    : null;
  const validityText =
    validFrom && validTo
      ? t("priceBook.list.validityRange", { from: validFrom, to: validTo })
      : validFrom
        ? t("priceBook.list.validityFrom", { from: validFrom })
        : validTo
          ? t("priceBook.list.validityUntil", { to: validTo })
          : t("priceBook.list.alwaysValid");

  return (
    <PageShell>
      <PageHeader
        title={priceBook.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{priceBook.currency}</span>
            <span>
              {priceBook.isActive
                ? t("priceBook.list.active")
                : t("priceBook.list.inactive")}
            </span>
            <span>{validityText}</span>
          </span>
        }
        icon={<Icon name="list" className="h-5 w-5" />}
        actions={
          <>
            <Link
              href="/prisbok"
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("priceBook.detail.back")}
            </Link>
            {canManage ? (
              <form action={setPriceBookActiveAction}>
                <input type="hidden" name="id" value={priceBook.id} />
                <input
                  type="hidden"
                  name="isActive"
                  value={priceBook.isActive ? "false" : "true"}
                />
                <SubmitButton
                  className={buttonClassName({ variant: "secondary" })}
                  pendingLabel={t("priceBook.form.saving")}
                >
                  <Icon name="check" className="h-4 w-4" />
                  {priceBook.isActive
                    ? t("priceBook.detail.unpublish")
                    : t("priceBook.detail.publish")}
                </SubmitButton>
              </form>
            ) : null}
            {isAdmin ? (
              <ConfirmSubmitForm
                action={deletePriceBookAction}
                confirmMessage={t("priceBook.detail.deleteConfirm", {
                  name: priceBook.name,
                })}
                confirmLabel={t("priceBook.detail.deleteSubmit")}
                danger
              >
                <input type="hidden" name="id" value={priceBook.id} />
                <SubmitButton
                  className={buttonClassName({ variant: "danger-outline" })}
                  pendingLabel={t("priceBook.form.saving")}
                >
                  <Icon name="trash" className="h-4 w-4" />
                  {t("priceBook.detail.delete")}
                </SubmitButton>
              </ConfirmSubmitForm>
            ) : null}
          </>
        }
      />

      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      {query.saved || query.created ? (
        <p className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3 text-sm font-bold">
          {t("priceBook.detail.saved")}
        </p>
      ) : null}

      <Card as="section" className="p-4 sm:p-5">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("priceBook.form.description")}
            </dt>
            <dd>{priceBook.description || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("priceBook.detail.validity")}
            </dt>
            <dd>{validityText}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("priceBook.form.currency")}
            </dt>
            <dd>{priceBook.currency}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("priceBook.detail.updated")}
            </dt>
            <dd>
              {formatDateLocalized(new Date(toDateOnly(priceBook.updatedAt)), locale)}
            </dd>
          </div>
        </dl>
        {canManage ? (
          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-bold underline">
              {t("priceBook.detail.edit")}
            </summary>
            <div className="mt-3">
              <PriceBookForm
                action={updatePriceBookAction}
                submitLabel={t("priceBook.form.save")}
                defaults={{
                  id: priceBook.id,
                  name: priceBook.name,
                  description: priceBook.description ?? "",
                  currency: priceBook.currency,
                  isActive: priceBook.isActive,
                  validFrom: priceBook.validFrom
                    ? toDateOnly(priceBook.validFrom)
                    : "",
                  validTo: priceBook.validTo ? toDateOnly(priceBook.validTo) : "",
                }}
              />
            </div>
          </details>
        ) : null}
      </Card>

      {redactedFields.length > 0 ? (
        <p className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3 text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("priceBook.detail.maskedHint")}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        {PRICE_BOOK_TIERS.map((tier) => {
          const summary = summaries.find((entry) => entry.tier === tier);
          const tierItems = items.filter((item) => item.tier === tier);
          return (
            <Card
              as="section"
              key={tier}
              className="flex min-w-0 flex-col gap-3 p-4 sm:p-5"
            >
              <header className="border-b border-[var(--line,#dedcd1)] pb-2">
                <h2 className="text-xs font-black uppercase tracking-[0.12em]">
                  {t(`priceBook.tiers.${tier}`)}
                </h2>
                {summary ? (
                  <p className="mt-1 text-xs text-[var(--muted,#62685f)]">
                    {t("priceBook.detail.tierItems", {
                      included: summary.includedCount,
                      total: summary.itemCount,
                    })}
                  </p>
                ) : null}
              </header>

              {summary ? (
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-[var(--muted,#62685f)]">
                      {t("priceBook.detail.totalSales")}
                    </dt>
                    <dd className="font-bold">
                      {formatAmount(summary.totalSales, priceBook.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--muted,#62685f)]">
                      {t("priceBook.detail.totalCost")}
                    </dt>
                    <dd className="font-bold">
                      {formatAmount(summary.totalCost, priceBook.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--muted,#62685f)]">
                      {t("priceBook.detail.totalMargin")}
                    </dt>
                    <dd className="font-bold">
                      {formatAmount(summary.totalMargin, priceBook.currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--muted,#62685f)]">
                      {t("priceBook.detail.marginPercent")}
                    </dt>
                    <dd className="font-bold">
                      {summary.marginPercent === null
                        ? redactedFields.includes("marginPercent")
                          ? "••••"
                          : "—"
                        : `${summary.marginPercent} %`}
                    </dd>
                  </div>
                </dl>
              ) : null}

              {tierItems.length === 0 ? (
                <p className="text-sm text-[var(--muted,#62685f)]">
                  {t("priceBook.detail.emptyTier")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {tierItems.map((item) => {
                    const inventoryItemId = item.inventoryItemId ?? "";
                    const inventoryItemLabel = item.inventoryItem
                      ? `${item.inventoryItem.sku} · ${item.inventoryItem.name}`
                      : "";
                    return (
                      <li
                        key={item.id}
                        className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold">{item.label}</p>
                            {item.description ? (
                              <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
                                {item.description}
                              </p>
                            ) : null}
                            {inventoryItemLabel ? (
                              <p className="text-xs text-[var(--muted,#62685f)]">
                                {inventoryItemLabel}
                              </p>
                            ) : null}
                          </div>
                          {!item.included ? (
                            <span className="shrink-0 rounded-full border border-[var(--line,#dedcd1)] px-2 py-0.5 text-xs font-bold">
                              {t("priceBook.detail.excludedBadge")}
                            </span>
                          ) : null}
                        </div>
                        <dl className="mt-2 grid grid-cols-2 gap-1 text-xs">
                          <div>
                            <dt className="text-[var(--muted,#62685f)]">
                              {t("priceBook.detail.quantity")}
                            </dt>
                            <dd>
                              {item.quantity} {item.unit}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[var(--muted,#62685f)]">
                              {t("priceBook.detail.salesPrice")}
                            </dt>
                            <dd>
                              {formatAmount(item.salesPrice, priceBook.currency)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[var(--muted,#62685f)]">
                              {t("priceBook.detail.costPrice")}
                            </dt>
                            <dd>
                              {formatAmount(item.costPrice, priceBook.currency)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[var(--muted,#62685f)]">
                              {t("priceBook.detail.margin")}
                            </dt>
                            <dd>
                              {formatAmount(item.margin, priceBook.currency)}
                            </dd>
                          </div>
                        </dl>

                        {canManage ? (
                          <>
                            <details className="mt-2">
                              <summary className="cursor-pointer text-xs font-bold underline">
                                {t("priceBook.detail.editItem")}
                              </summary>
                              <div className="mt-2">
                                <PriceBookItemForm
                                  action={updatePriceBookItemAction}
                                  priceBookId={priceBook.id}
                                  inventoryItems={inventoryItems}
                                  canSeeCost={canSeeCost}
                                  submitLabel={t(
                                    "priceBook.detail.updateItemSubmit",
                                  )}
                                  defaults={{
                                    id: item.id,
                                    tier: item.tier,
                                    label: item.label,
                                    description: item.description ?? "",
                                    inventoryItemId,
                                    unit: item.unit,
                                    costPrice: item.costPrice ?? "",
                                    salesPrice: item.salesPrice,
                                    quantity: item.quantity,
                                    included: item.included,
                                    sortOrder: String(item.sortOrder),
                                  }}
                                />
                              </div>
                            </details>
                            <ConfirmSubmitForm
                              action={deletePriceBookItemAction}
                              confirmMessage={t(
                                "priceBook.detail.removeItemConfirm",
                                { label: item.label },
                              )}
                              confirmLabel={t("priceBook.detail.removeItem")}
                              danger
                              className="mt-2"
                            >
                              <input
                                type="hidden"
                                name="id"
                                value={item.id}
                              />
                              <input
                                type="hidden"
                                name="priceBookId"
                                value={priceBook.id}
                              />
                              <SubmitButton
                                className={buttonClassName({
                                  variant: "danger-outline",
                                  size: "sm",
                                })}
                                pendingLabel={t("priceBook.form.saving")}
                              >
                                <Icon name="trash" className="h-4 w-4" />
                                {t("priceBook.detail.removeItem")}
                              </SubmitButton>
                            </ConfirmSubmitForm>
                          </>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}

              {canManage ? (
                <details className="mt-auto">
                  <summary className="cursor-pointer text-xs font-bold underline">
                    {t("priceBook.detail.addItem")}
                  </summary>
                  <div className="mt-2">
                    <PriceBookItemForm
                      action={createPriceBookItemAction}
                      priceBookId={priceBook.id}
                      inventoryItems={inventoryItems}
                      canSeeCost={canSeeCost}
                      submitLabel={t("priceBook.detail.addItemSubmit")}
                      defaults={{
                        tier,
                        label: "",
                        description: "",
                        inventoryItemId: "",
                        unit: "stk",
                        costPrice: "0",
                        salesPrice: "0",
                        quantity: "1",
                        included: true,
                        sortOrder: "0",
                      }}
                    />
                  </div>
                </details>
              ) : null}
            </Card>
          );
        })}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-[var(--muted,#62685f)]">
          {t("priceBook.detail.noItems")}
        </p>
      ) : null}
    </PageShell>
  );
}
