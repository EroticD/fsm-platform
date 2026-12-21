import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE, SALES_ORDER_STATUSES } from "@/lib/sales-order";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { listSalesOrders } from "@/server/sales-orders";
import { orderErrorMessageKey, orderStatusKey } from "./feedback";

const PAGE_SIZE = 25;
const INPUT =
  "min-h-10 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm";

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
  const page = Math.max(1, Number.parseInt(params.side ?? "1", 10) || 1);
  const result = await listSalesOrders(user, {
    status: status || undefined,
    query,
    page,
    pageSize: PAGE_SIZE,
  });
  if (!result.ok) redirect("/");
  const { orders, total } = result.data;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const canManage = hasPermission(user, "customers.manage");
  const errorKey = orderErrorMessageKey(params.error);
  const statusLabel = (value: string) => {
    const key = orderStatusKey(value);
    return key ? t(key) : value;
  };

  const pageHref = (nextPage: number) => {
    const next = new URLSearchParams();
    if (status) next.set("status", status);
    if (query) next.set("q", query);
    if (nextPage > 1) next.set("side", String(nextPage));
    const text = next.toString();
    return text ? `/ordre?${text}` : "/ordre";
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">
            {t("nav.orders")}
          </p>
          <h1 className="text-2xl font-black">{t("ordersMinimum.list.title")}</h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            {t("ordersMinimum.list.description")}
          </p>
        </div>
        {canManage ? (
          <Link
            href="/ordre/ny"
            className="rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
          >
            {t("ordersMinimum.list.newOrder")}
          </Link>
        ) : null}
      </header>

      {errorKey ? (
        <p
          role="alert"
          className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]"
        >
          {t(errorKey)}
        </p>
      ) : null}

      <form
        method="get"
        className="flex flex-wrap items-end gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3"
      >
        <label className="min-w-56 flex-1 text-xs font-bold">
          <span className="mb-1 block">{t("ordersMinimum.list.searchLabel")}</span>
          <input
            name="q"
            defaultValue={query}
            placeholder={t("ordersMinimum.list.searchPlaceholder")}
            className={INPUT}
          />
        </label>
        <label className="text-xs font-bold">
          <span className="mb-1 block">{t("ordersMinimum.list.statusLabel")}</span>
          <select name="status" defaultValue={status} className={INPUT}>
            <option value="">{t("ordersMinimum.list.allStatuses")}</option>
            {SALES_ORDER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusLabel(value)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold"
        >
          {t("ordersMinimum.list.search")}
        </button>
        {status || query ? (
          <Link
            href="/ordre"
            className="inline-flex min-h-10 items-center rounded-[10px] px-3 py-2 text-xs font-bold underline"
          >
            {t("ordersMinimum.list.reset")}
          </Link>
        ) : null}
      </form>

      {orders.length === 0 ? (
        <p className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-6 text-sm">
          {status || query
            ? t("ordersMinimum.list.emptyFiltered")
            : t("ordersMinimum.list.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
                <th className="p-3">{t("ordersMinimum.list.columns.orderNumber")}</th>
                <th className="p-3">{t("ordersMinimum.list.columns.title")}</th>
                <th className="p-3">{t("ordersMinimum.list.columns.customer")}</th>
                <th className="p-3">{t("ordersMinimum.list.columns.status")}</th>
                <th className="p-3">{t("ordersMinimum.list.columns.date")}</th>
                <th className="p-3 text-right">{t("ordersMinimum.list.columns.total")}</th>
                <th className="p-3 text-right">{t("ordersMinimum.list.columns.workOrders")}</th>
                <th className="p-3 text-right">{t("ordersMinimum.list.columns.invoices")}</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                  <td className="p-3 font-bold">
                    <Link href={`/ordre/${order.id}`} className="hover:underline">
                      {order.orderNumber}
                    </Link>
                  </td>
                  <td className="p-3">{order.title}</td>
                  <td className="p-3">{order.customer.name}</td>
                  <td className="p-3">{statusLabel(order.status)}</td>
                  <td className="p-3">{formatDateLocalized(order.orderDate, locale)}</td>
                  <td className="p-3 text-right font-bold">
                    {formatAmount(order.total, order.currency)}
                  </td>
                  <td className="p-3 text-right">{order._count.workOrders}</td>
                  <td className="p-3 text-right">{order._count.invoices}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <nav
          className="flex items-center justify-between text-xs font-bold"
          aria-label={t("ordersMinimum.list.pagination.label")}
        >
          {page > 1 ? (
            <Link href={pageHref(page - 1)}>{t("ordersMinimum.list.pagination.previous")}</Link>
          ) : (
            <span />
          )}
          <span>{t("ordersMinimum.list.pagination.page", { page, totalPages })}</span>
          {page < totalPages ? (
            <Link href={pageHref(page + 1)}>{t("ordersMinimum.list.pagination.next")}</Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}
