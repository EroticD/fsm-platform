// i18n-ignore-file: ordreflatene er nye og tekstene legges i katalog av hovedagenten.
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireModulePage } from "@/lib/module-guards";
import {
  ORDERS_MODULE,
  nextSalesOrderStatuses,
  salesOrderStatusLabel,
} from "@/lib/sales-order";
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
import { orderErrorMessage } from "../feedback";

const STATUS_ACTION_LABELS: Record<string, string> = {
  SENT: "Send ordre",
  CONFIRMED: "Bekreft ordre",
  IN_PROGRESS: "Start arbeid",
  COMPLETED: "Fullfør ordre",
  CANCELLED: "Kanseller ordre",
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

  const errorMessage = orderErrorMessage(query.error);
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

  const successMessage = query.saved
    ? "Endringene er lagret."
    : query.status
      ? "Statusen er oppdatert."
      : query.linked
        ? "Oppdraget er koblet til ordren."
        : query.unlinked
          ? "Oppdraget er fjernet fra ordren."
          : query.workorder
            ? "Nytt oppdrag er opprettet og koblet til ordren."
            : null;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">
            Salgsordre · {order.orderNumber}
          </p>
          <h1 className="text-2xl font-black">{order.title}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-[var(--muted,#62685f)]">
            <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-0.5 text-xs font-bold text-[var(--ink,#101310)]">
              {salesOrderStatusLabel(order.status)}
            </span>
            <span>{order.customer.name}</span>
            <span>·</span>
            <span>{order.department.name}</span>
            {order.quote ? (
              <>
                <span>·</span>
                <Link href={`/tilbud/${order.quote.id}`} className="font-bold underline">
                  Tilbud {order.quote.quoteNumber ?? order.quote.title}
                </Link>
              </>
            ) : null}
            {order.externalOrder ? (
              <>
                <span>·</span>
                <span className="font-bold">
                  Kilde {order.externalOrder.source} · {order.externalOrder.externalId}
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
              Ny faktura fra ordre
            </Link>
          ) : null}
          <Link
            href="/ordre"
            className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold"
          >
            Til ordrelisten
          </Link>
        </div>
      </header>

      {errorMessage ? (
        <p
          role="alert"
          className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]"
        >
          {errorMessage}
        </p>
      ) : null}
      {successMessage ? (
        <p className="rounded-xl border border-[#b7d7a8] bg-[#eef7d6] px-4 py-3 text-sm font-bold text-[#283509]">
          {successMessage}
        </p>
      ) : null}

      {canManage && nextStatuses.length > 0 ? (
        <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3">
          <span className="text-xs font-black uppercase tracking-wide text-[var(--muted,#62685f)]">
            Status
          </span>
          {nextStatuses.map((next) => (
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
                {STATUS_ACTION_LABELS[next] ?? `Endre til ${salesOrderStatusLabel(next)}`}
              </button>
            </form>
          ))}
        </section>
      ) : null}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Kunde</p>
          <Link href={`/kunder/${order.customer.id}`} className="text-sm font-bold hover:underline">
            {order.customer.name}
          </Link>
          {order.contact ? (
            <p className="text-xs text-[var(--muted,#62685f)]">{order.contact.name}</p>
          ) : null}
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Ordredato</p>
          <p className="text-sm font-bold">{formatDateLocalized(order.orderDate, "nb")}</p>
          {order.deliveryDate ? (
            <p className="text-xs text-[var(--muted,#62685f)]">
              Levering {formatDateLocalized(order.deliveryDate, "nb")}
            </p>
          ) : null}
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Total</p>
          <p className="text-sm font-black">{formatAmount(order.total, order.currency)}</p>
          <p className="text-xs text-[var(--muted,#62685f)]">
            Valuta {order.currency} · kurs {order.exchangeRate.toString()}
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Koblinger</p>
          <p className="text-sm font-bold">
            {order.workOrders.length} oppdrag · {order.invoices.length} fakturaer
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
              <th className="p-3">Beskrivelse</th>
              <th className="p-3 text-right">Mengde</th>
              <th className="p-3">Enhet</th>
              <th className="p-3 text-right">Enhetspris</th>
              <th className="p-3 text-right">Rabatt</th>
              <th className="p-3 text-right">MVA %</th>
              <th className="p-3 text-right">Netto</th>
              <th className="p-3 text-right">MVA</th>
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
                Sum etter rabatt (før MVA)
              </td>
              <td colSpan={2} className="p-3 text-right font-bold">
                {formatAmount(order.subtotal, order.currency)}
              </td>
            </tr>
            <tr>
              <td colSpan={6} className="p-3 text-right">
                Rabatt totalt
              </td>
              <td colSpan={2} className="p-3 text-right">
                {formatAmount(order.discountTotal, order.currency)}
              </td>
            </tr>
            <tr>
              <td colSpan={6} className="p-3 text-right">
                MVA
              </td>
              <td colSpan={2} className="p-3 text-right">
                {formatAmount(order.vatTotal, order.currency)}
              </td>
            </tr>
            <tr>
              <td colSpan={6} className="p-3 text-right font-black">
                Totalt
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
            Notater
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-sm">{order.notes}</p>
        </section>
      ) : null}

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <h2 className="text-sm font-black uppercase tracking-wide">Arbeidsoppdrag</h2>
        {order.workOrders.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted,#62685f)]">
            Ingen arbeidsoppdrag er koblet til ordren ennå.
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
                      Fjern fra ordre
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
              <span className="mb-1 block">Koble eksisterende oppdrag</span>
              <select
                name="workOrderId"
                required
                className="min-h-10 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
              >
                <option value="">Velg oppdrag …</option>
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
              Koble til ordre
            </button>
          </form>
        ) : null}

        {canCreateWorkOrder && order.status !== "CANCELLED" && order.status !== "COMPLETED" ? (
          <form action={createWorkOrderAction} className="mt-4 space-y-2 rounded-xl border border-[var(--line,#dedcd1)] p-3">
            <input type="hidden" name="id" value={order.id} />
            <p className="text-xs font-black uppercase tracking-wide text-[var(--muted,#62685f)]">
              Opprett nytt oppdrag fra ordren
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="text-xs font-bold sm:col-span-2">
                <span className="mb-1 block">Tittel</span>
                <input
                  name="title"
                  defaultValue={order.title}
                  required
                  maxLength={200}
                  className="min-h-10 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-bold">
                <span className="mb-1 block">Planlagt dato</span>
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
              Opprett og koble oppdrag
            </button>
          </form>
        ) : null}
      </section>

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-black uppercase tracking-wide">Fakturaer</h2>
          {canManage ? (
            <Link
              href={`/faktura/ny?salesOrderId=${order.id}`}
              className="text-xs font-bold underline"
            >
              Ny faktura fra ordre
            </Link>
          ) : null}
        </div>
        {order.invoices.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted,#62685f)]">
            Ingen fakturaer er koblet til ordren ennå.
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
          <h2 className="text-sm font-black uppercase tracking-wide">Rediger ordre</h2>
          <SalesOrderForm
            action={updateSalesOrderAction}
            submitLabel="Lagre endringer"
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
