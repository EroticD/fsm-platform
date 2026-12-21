import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import StatusBadge from "@/components/StatusBadge";
import { clampPage } from "@/components/Pagination";
import { parsePage } from "@/lib/pagination";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE, SALES_ORDER_STATUSES } from "@/lib/sales-order";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { listSalesOrders } from "@/server/sales-orders";
import { orderErrorMessageKey, orderStatusKey } from "./feedback";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("ordersMinimum.list.title") };
}

const PAGE_SIZE = 25;

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; side?: string; error?: string }>;
}) {
  await requireModulePage(ORDERS_MODULE);
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (
    !hasPermission(user, "customers.view") &&
    !hasPermission(user, "customers.manage") &&
    !hasPermission(user, "workorders.view")
  ) {
    redirect("/");
  }

  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const status = params.status ?? "";
  const query = (params.q ?? "").trim().slice(0, 100);
  const requestedPage = parsePage(params.side);
  const first = await listSalesOrders(user, {
    status: status || undefined,
    query,
    page: requestedPage,
    pageSize: PAGE_SIZE,
  });
  if (!first.ok) redirect("/");

  // En gammel `?side=999` skal lande på siste side, ikke gi en tom liste med
  // gyldig paginering. Sidetallet klemmes derfor mot totalen før vi eventuelt
  // henter siste side på nytt.
  const totalPages = Math.max(1, Math.ceil(first.data.total / PAGE_SIZE));
  const page = clampPage(requestedPage, totalPages);
  const result =
    page === requestedPage
      ? first
      : await listSalesOrders(user, {
          status: status || undefined,
          query,
          page,
          pageSize: PAGE_SIZE,
        });
  if (!result.ok) redirect("/");
  const { orders } = result.data;

  const canManage = hasPermission(user, "customers.manage");
  const errorKey = orderErrorMessageKey(params.error);
  const statusLabel = (value: string) => {
    const key = orderStatusKey(value);
    return key ? t(key) : value;
  };
  const hasActiveFilters = Boolean(status || query);

  const hrefWith = (updates: Record<string, string | null>) => {
    const next = new URLSearchParams();
    if (status) next.set("status", status);
    if (query) next.set("q", query);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const text = next.toString();
    return text ? `/ordre?${text}` : "/ordre";
  };
  const resetHref = hrefWith({ status: null, q: null, side: null });

  return (
    <PageShell>
      <PageHeader
        title={t("ordersMinimum.list.title")}
        subtitle={t("ordersMinimum.list.description")}
        icon={<Icon name="clipboard" className="h-5 w-5" />}
        actions={
          canManage ? (
            <Link
              href="/ordre/ny"
              className={buttonClassName({ variant: "primary" })}
            >
              <Icon name="plus" className="h-4 w-4" />
              {t("ordersMinimum.list.newOrder")}
            </Link>
          ) : null
        }
      />

      {errorKey ? <ErrorBanner message={t(errorKey)} /> : null}

      <Card className="p-3 sm:p-4">
        <form method="get" className="flex flex-wrap items-end gap-2">
          <Field
            label={t("ordersMinimum.list.searchLabel")}
            className="min-w-56 flex-1"
          >
            <Input
              name="q"
              defaultValue={query}
              placeholder={t("ordersMinimum.list.searchPlaceholder")}
            />
          </Field>
          <Field label={t("ordersMinimum.list.statusLabel")}>
            <Select name="status" defaultValue={status}>
              <option value="">{t("ordersMinimum.list.allStatuses")}</option>
              {SALES_ORDER_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {statusLabel(value)}
                </option>
              ))}
            </Select>
          </Field>
          <button
            type="submit"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="search" className="h-4 w-4" />
            {t("ordersMinimum.list.search")}
          </button>
          {hasActiveFilters ? (
            <Link
              href={resetHref}
              className={buttonClassName({ variant: "ghost" })}
            >
              {t("ordersMinimum.list.reset")}
            </Link>
          ) : null}
        </form>
      </Card>

      {orders.length === 0 ? (
        <EmptyState
          icon={<Icon name="clipboard" className="h-6 w-6" />}
          title={
            hasActiveFilters
              ? t("ordersMinimum.list.emptyFiltered")
              : t("ordersMinimum.list.empty")
          }
          action={
            hasActiveFilters ? (
              <Link
                href={resetHref}
                className={buttonClassName({ variant: "primary", size: "sm" })}
              >
                {t("ordersMinimum.list.reset")}
              </Link>
            ) : canManage ? (
              <Link
                href="/ordre/ny"
                className={buttonClassName({ variant: "primary", size: "sm" })}
              >
                <Icon name="plus" className="h-4 w-4" />
                {t("ordersMinimum.list.newOrder")}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Card as="section" className="overflow-hidden">
          <div
            className="overflow-x-auto"
            role="region"
            aria-label={t("ordersMinimum.list.title")}
            tabIndex={0}
          >
            <table className="office-table min-w-[56rem]">
              <caption className="sr-only">{t("ordersMinimum.list.title")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("ordersMinimum.list.columns.orderNumber")}</th>
                  <th scope="col">{t("ordersMinimum.list.columns.title")}</th>
                  <th scope="col">{t("ordersMinimum.list.columns.customer")}</th>
                  <th scope="col">{t("ordersMinimum.list.columns.status")}</th>
                  <th scope="col">{t("ordersMinimum.list.columns.date")}</th>
                  <th scope="col" style={{ textAlign: "right" }}>
                    {t("ordersMinimum.list.columns.total")}
                  </th>
                  <th scope="col" style={{ textAlign: "right" }}>
                    {t("ordersMinimum.list.columns.workOrders")}
                  </th>
                  <th scope="col" style={{ textAlign: "right" }}>
                    {t("ordersMinimum.list.columns.invoices")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td className="whitespace-nowrap font-bold">
                      <Link
                        href={`/ordre/${order.id}`}
                        className="type-ui underline decoration-[var(--signal,#d8ff3e)] decoration-2 underline-offset-4"
                      >
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td>{order.title}</td>
                    <td>{order.customer.name}</td>
                    <td>
                      <StatusBadge
                        status={order.status}
                        label={statusLabel(order.status)}
                      />
                    </td>
                    <td className="whitespace-nowrap">
                      {formatDateLocalized(order.orderDate, locale)}
                    </td>
                    <td className="whitespace-nowrap font-bold" style={{ textAlign: "right" }}>
                      {formatAmount(order.total, order.currency)}
                    </td>
                    <td style={{ textAlign: "right" }}>{order._count.workOrders}</td>
                    <td style={{ textAlign: "right" }}>{order._count.invoices}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {totalPages > 1 ? (
        <nav
          className="flex items-center justify-between gap-2 text-xs font-bold"
          aria-label={t("ordersMinimum.list.pagination.label")}
        >
          {page > 1 ? (
            <Link
              href={hrefWith({ side: page > 2 ? String(page - 1) : null })}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              {t("ordersMinimum.list.pagination.previous")}
            </Link>
          ) : (
            <span />
          )}
          <span className="type-meta text-[var(--muted,#62685f)]">
            {t("ordersMinimum.list.pagination.page", { page, totalPages })}
          </span>
          {page < totalPages ? (
            <Link
              href={hrefWith({ side: String(page + 1) })}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              {t("ordersMinimum.list.pagination.next")}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </PageShell>
  );
}
