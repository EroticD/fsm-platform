import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE, nextSalesOrderStatuses } from "@/lib/sales-order";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { getActiveDepartments } from "@/lib/departments";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import prisma from "@/lib/prisma";
import { listCurrencies, listTaxRates } from "@/server/billing-config";
import { getSalesOrder } from "@/server/sales-orders";
import SalesOrderForm, { type SalesOrderFormDefaults } from "../order-form";
import {
  changeSalesOrderStatusAction,
  createWorkOrderAction,
  linkWorkOrderAction,
  unlinkWorkOrderAction,
  updateSalesOrderAction,
} from "../actions";
import {
  orderErrorMessageKey,
  orderStatusKey,
  orderSuccessMessageKey,
} from "../feedback";

const STATUS_ACTION_KEYS: Record<string, string> = {
  SENT: "ordersMinimum.detail.statusActions.SENT",
  CONFIRMED: "ordersMinimum.detail.statusActions.CONFIRMED",
  IN_PROGRESS: "ordersMinimum.detail.statusActions.IN_PROGRESS",
  COMPLETED: "ordersMinimum.detail.statusActions.COMPLETED",
  CANCELLED: "ordersMinimum.detail.statusActions.CANCELLED",
};

export default async function SalesOrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    error?: string;
    saved?: string;
    status?: string;
    linked?: string;
    unlinked?: string;
    workorder?: string;
  }>;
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
  const { id } = await params;
  const query = await searchParams;
  const result = await getSalesOrder(user, id);
  if (!result.ok) notFound();
  const order = result.data;
  const canManage = hasPermission(user, "customers.manage");
  const editable = canManage && order.status === "DRAFT";
  const canLinkWorkOrders =
    canManage &&
    (user.role === "ADMIN" || hasPermission(user, "workorders.update"));
  const canCreateWorkOrder =
    canManage &&
    (user.role === "ADMIN" || hasPermission(user, "workorders.create"));

  const [customers, departments, currencies, taxRates, linkableWorkOrders] =
    await Promise.all([
      editable
        ? prisma.customer.findMany({
            where: { deletedAt: null },
            orderBy: { name: "asc" },
            take: 500,
            select: { id: true, name: true, customerNumber: true },
          })
        : Promise.resolve([]),
      editable && user.role === "ADMIN"
        ? getActiveDepartments()
        : Promise.resolve([]),
      editable ? listCurrencies({ activeOnly: true }) : Promise.resolve([]),
      editable ? listTaxRates({ activeOnly: true }) : Promise.resolve([]),
      canLinkWorkOrders && order.status !== "CANCELLED"
        ? prisma.workOrder.findMany({
            where: {
              deletedAt: null,
              departmentId: order.departmentId,
              salesOrderId: null,
            },
            orderBy: { createdAt: "desc" },
            take: 100,
            select: { id: true, reference: true, title: true, status: true },
          })
        : Promise.resolve([]),
    ]);

  const statusLabel = (value: string) => {
    const key = orderStatusKey(value);
    return key ? t(key) : value;
  };
  const errorKey = orderErrorMessageKey(query.error);
  const successKey = orderSuccessMessageKey(query);
  const nextStatuses = nextSalesOrderStatuses(order.status);
  const defaults: SalesOrderFormDefaults = {
    id: order.id,
    title: order.title,
    customerId: order.customerId,
    contactId: order.contactId ?? "",
    departmentId: order.departmentId,
    orderDate: order.orderDate.toISOString().slice(0, 10),
    deliveryDate: order.deliveryDate
      ? order.deliveryDate.toISOString().slice(0, 10)
      : "",
    currency: order.currency,
    exchangeRate: order.exchangeRate.toString(),
    discountPercent: order.discountPercent.toString(),
    discountAmount: order.discountAmount.toString(),
    vatRate: order.vatRate.toString(),
    notes: order.notes ?? "",
    lines: order.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity.toString(),
      unit: line.unit,
      unitPrice: line.unitPrice.toString(),
      vatRate: line.vatRate.toString(),
      discountPercent: line.discountPercent.toString(),
      discountAmount: line.discountAmount.toString(),
      taxRateId: line.taxRateId ?? "",
    })),
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.eyebrow", { orderNumber: order.orderNumber })}
          </p>
          <h1 className="text-2xl font-black">{order.title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted,#62685f)]">
            <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-0.5 text-xs font-bold text-[var(--ink,#101310)]">
              {statusLabel(order.status)}
            </span>
            <span>{order.customer.name}</span>
            <span>·</span>
            <span>{order.department.name}</span>
            {order.quote ? (
              <>
                <span>·</span>
                <Link href={`/tilbud/${order.quote.id}`} className="font-bold underline">
                  {t("ordersMinimum.detail.quoteLink", {
                    number: order.quote.quoteNumber ?? order.quote.title,
                  })}
                </Link>
              </>
            ) : null}
            {order.externalOrder ? (
              <>
                <span>·</span>
                <span className="font-bold">
                  {t("ordersMinimum.detail.source", {
                    source: order.externalOrder.source,
                    externalId: order.externalOrder.externalId,
                  })}
                </span>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage ? (
            <Link
              href={`/faktura/ny?salesOrderId=${order.id}`}
              className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold"
            >
              {t("ordersMinimum.detail.newInvoice")}
            </Link>
          ) : null}
          <Link
            href="/ordre"
            className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold"
          >
            {t("ordersMinimum.backToList")}
          </Link>
        </div>
      </header>

      {errorKey ? (
        <p
          role="alert"
          className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]"
        >
          {t(errorKey)}
        </p>
      ) : null}
      {successKey ? (
        <p className="rounded-xl border border-[#b7d7a8] bg-[#eef7d6] px-4 py-3 text-sm font-bold text-[#283509]">
          {t(successKey)}
        </p>
      ) : null}

      {canManage && nextStatuses.length > 0 ? (
        <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3">
          <span className="text-xs font-black uppercase tracking-wide text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.status")}
          </span>
          {nextStatuses.map((next) => {
            const actionKey = STATUS_ACTION_KEYS[next];
            return (
              <form key={next} action={changeSalesOrderStatusAction}>
                <input type="hidden" name="id" value={order.id} />
                <input type="hidden" name="status" value={next} />
                <button
                  type="submit"
                  className={
                    next === "CANCELLED"
                      ? "rounded-[10px] border border-[var(--risk-text,#b42318)] px-3 py-2 text-xs font-bold text-[var(--risk-text,#b42318)]"
                      : "rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
                  }
                >
                  {actionKey
                    ? t(actionKey)
                    : t("ordersMinimum.detail.changeStatus", { status: statusLabel(next) })}
                </button>
              </form>
            );
          })}
        </section>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.customer")}
          </p>
          <Link href={`/kunder/${order.customer.id}`} className="text-sm font-bold hover:underline">
            {order.customer.name}
          </Link>
          {order.contact ? (
            <p className="text-xs text-[var(--muted,#62685f)]">{order.contact.name}</p>
          ) : null}
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.orderDate")}
          </p>
          <p className="text-sm font-bold">{formatDateLocalized(order.orderDate, locale)}</p>
          {order.deliveryDate ? (
            <p className="text-xs text-[var(--muted,#62685f)]">
              {t("ordersMinimum.detail.delivery", {
                date: formatDateLocalized(order.deliveryDate, locale),
              })}
            </p>
          ) : null}
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.total")}
          </p>
          <p className="text-sm font-black">{formatAmount(order.total, order.currency)}</p>
          <p className="text-xs text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.currencyRate", {
              currency: order.currency,
              rate: order.exchangeRate.toString(),
            })}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.links")}
          </p>
          <p className="text-sm font-bold">
            {t("ordersMinimum.detail.linksSummary", {
              workOrders: order.workOrders.length,
              invoices: order.invoices.length,
            })}
          </p>
          {order.externalOrder ? (
            <p className="text-xs text-[var(--muted,#62685f)]">
              {order.externalOrder.source}/{order.externalOrder.externalId}
            </p>
          ) : null}
        </div>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="p-3">{t("ordersMinimum.detail.lineColumns.description")}</th>
              <th className="p-3 text-right">{t("ordersMinimum.detail.lineColumns.quantity")}</th>
              <th className="p-3">{t("ordersMinimum.detail.lineColumns.unit")}</th>
              <th className="p-3 text-right">{t("ordersMinimum.detail.lineColumns.unitPrice")}</th>
              <th className="p-3 text-right">{t("ordersMinimum.detail.lineColumns.discount")}</th>
              <th className="p-3 text-right">{t("ordersMinimum.detail.lineColumns.vatRate")}</th>
              <th className="p-3 text-right">{t("ordersMinimum.detail.lineColumns.net")}</th>
              <th className="p-3 text-right">{t("ordersMinimum.detail.lineColumns.vat")}</th>
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => (
              <tr key={line.id} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                <td className="p-3">{line.description}</td>
                <td className="p-3 text-right">{line.quantity.toString()}</td>
                <td className="p-3">{line.unit}</td>
                <td className="p-3 text-right">{line.unitPrice.toString()}</td>
                <td className="p-3 text-right">
                  {line.discountPercent.toString()} % / {line.discountAmount.toString()}
                </td>
                <td className="p-3 text-right">{line.vatRate.toString()}</td>
                <td className="p-3 text-right font-bold">{line.lineTotal.toString()}</td>
                <td className="p-3 text-right">{line.lineVat.toString()}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-[var(--line,#dedcd1)] text-sm">
              <td colSpan={6} className="p-3 text-right font-bold">
                {t("ordersMinimum.detail.totals.subtotal")}
              </td>
              <td colSpan={2} className="p-3 text-right font-bold">
                {formatAmount(order.subtotal, order.currency)}
              </td>
            </tr>
            <tr>
              <td colSpan={6} className="p-3 text-right">
                {t("ordersMinimum.detail.totals.discount")}
              </td>
              <td colSpan={2} className="p-3 text-right">
                {formatAmount(order.discountTotal, order.currency)}
              </td>
            </tr>
            <tr>
              <td colSpan={6} className="p-3 text-right">
                {t("ordersMinimum.detail.totals.vat")}
              </td>
              <td colSpan={2} className="p-3 text-right">
                {formatAmount(order.vatTotal, order.currency)}
              </td>
            </tr>
            <tr>
              <td colSpan={6} className="p-3 text-right font-black">
                {t("ordersMinimum.detail.totals.total")}
              </td>
              <td colSpan={2} className="p-3 text-right font-black">
                {formatAmount(order.total, order.currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      {order.notes ? (
        <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="text-xs font-black uppercase tracking-wide text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.notes")}
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{order.notes}</p>
        </section>
      ) : null}

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <h2 className="text-sm font-black uppercase tracking-wide">
          {t("ordersMinimum.detail.workOrders.title")}
        </h2>
        {order.workOrders.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.workOrders.empty")}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {order.workOrders.map((workOrder) => (
              <li
                key={workOrder.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line,#dedcd1)] px-3 py-2 text-sm"
              >
                <span>
                  <Link href={`/oppdrag/${workOrder.id}`} className="font-bold hover:underline">
                    {workOrder.reference}
                  </Link>{" "}
                  · {workOrder.title} · {workOrder.status}
                </span>
                {canLinkWorkOrders && order.status !== "CANCELLED" ? (
                  <form action={unlinkWorkOrderAction}>
                    <input type="hidden" name="id" value={order.id} />
                    <input type="hidden" name="workOrderId" value={workOrder.id} />
                    <button
                      type="submit"
                      className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-1.5 text-xs font-bold"
                    >
                      {t("ordersMinimum.detail.workOrders.remove")}
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canLinkWorkOrders && order.status !== "CANCELLED" && linkableWorkOrders.length > 0 ? (
          <form action={linkWorkOrderAction} className="mt-4 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={order.id} />
            <label className="min-w-64 flex-1 text-xs font-bold">
              <span className="mb-1 block">
                {t("ordersMinimum.detail.workOrders.linkExisting")}
              </span>
              <select
                name="workOrderId"
                required
                className="min-h-10 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
              >
                <option value="">{t("ordersMinimum.detail.workOrders.choose")}</option>
                {linkableWorkOrders.map((workOrder) => (
                  <option key={workOrder.id} value={workOrder.id}>
                    {workOrder.reference} · {workOrder.title}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold"
            >
              {t("ordersMinimum.detail.workOrders.link")}
            </button>
          </form>
        ) : null}

        {canCreateWorkOrder && order.status !== "CANCELLED" && order.status !== "COMPLETED" ? (
          <form action={createWorkOrderAction} className="mt-4 space-y-2 rounded-xl border border-[var(--line,#dedcd1)] p-3">
            <input type="hidden" name="id" value={order.id} />
            <p className="text-xs font-black uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("ordersMinimum.detail.workOrders.createTitle")}
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-xs font-bold sm:col-span-2">
                <span className="mb-1 block">{t("ordersMinimum.detail.workOrders.titleLabel")}</span>
                <input
                  name="title"
                  defaultValue={order.title}
                  required
                  maxLength={200}
                  className="min-h-10 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-bold">
                <span className="mb-1 block">{t("ordersMinimum.detail.workOrders.scheduledFor")}</span>
                <input
                  type="date"
                  name="scheduledFor"
                  defaultValue={(order.deliveryDate ?? order.orderDate).toISOString().slice(0, 10)}
                  className="min-h-10 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <button
              type="submit"
              className="min-h-10 rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
            >
              {t("ordersMinimum.detail.workOrders.create")}
            </button>
          </form>
        ) : null}
      </section>

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-black uppercase tracking-wide">
            {t("ordersMinimum.detail.invoices.title")}
          </h2>
          {canManage ? (
            <Link
              href={`/faktura/ny?salesOrderId=${order.id}`}
              className="text-xs font-bold underline"
            >
              {t("ordersMinimum.detail.newInvoice")}
            </Link>
          ) : null}
        </div>
        {order.invoices.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted,#62685f)]">
            {t("ordersMinimum.detail.invoices.empty")}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {order.invoices.map((invoice) => (
              <li
                key={invoice.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line,#dedcd1)] px-3 py-2 text-sm"
              >
                <Link href={`/faktura/${invoice.id}`} className="font-bold hover:underline">
                  {invoice.invoiceNumber ?? invoice.id.slice(-8)}
                </Link>
                <span>
                  {invoice.status} · {formatAmount(invoice.total, invoice.currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editable ? (
        <section className="space-y-2">
          <h2 className="text-sm font-black uppercase tracking-wide">
            {t("ordersMinimum.detail.edit")}
          </h2>
          <SalesOrderForm
            action={updateSalesOrderAction}
            submitLabel={t("ordersMinimum.detail.save")}
            cancelHref={`/ordre/${order.id}`}
            defaults={defaults}
            options={{
              customers,
              contacts: order.contact
                ? [
                    {
                      id: order.contact.id,
                      name: order.contact.name,
                      customerId: order.customerId,
                    },
                  ]
                : [],
              departments: departments.map((department) => ({
                id: department.id,
                name: department.name,
              })),
              currencies: currencies.map((currency) => ({
                code: currency.code,
                name: currency.name,
                symbol: currency.symbol,
              })),
              taxRates: taxRates.map((rate) => ({
                id: rate.id,
                code: rate.code,
                name: rate.name,
                rate: rate.rate.toString(),
              })),
              isAdmin: user.role === "ADMIN",
            }}
          />
        </section>
      ) : null}
    </div>
  );
}
