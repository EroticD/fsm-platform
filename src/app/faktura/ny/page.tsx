import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import prisma from "@/lib/prisma";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import { buttonClassName } from "@/components/ui/Button";
import ErrorBanner from "@/components/ErrorBanner";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { getActiveDepartments } from "@/lib/departments";
import { addDaysUtc, todayUtc, toDateOnly } from "@/lib/dates";
import { getBillingSettings } from "@/server/invoices";
import { getInvoiceSuggestionsForWorkOrder } from "@/server/invoice-suggestions";
import { listCurrencies, listTaxRates } from "@/server/billing-config";
import InvoiceForm from "../invoice-form";
import { createInvoiceAction } from "../actions";
import { invoiceErrorKey } from "../feedback";

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; workOrderId?: string; reportId?: string }>;
}) {
  await requireModulePage("invoicing");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.manage")) redirect("/faktura");

  const t = await getTranslations("common");
  const params = await searchParams;
  const settings = await getBillingSettings();
  const scopedDepartmentId = user.role === "ADMIN" ? null : user.departmentId ?? "__none__";
  const departmentFilter = scopedDepartmentId ? { departmentId: scopedDepartmentId } : {};
  const [customers, workOrders, reports, quotes, salesOrders, departments, taxRates, currencies] =
    await Promise.all([
      prisma.customer.findMany({
        where: {
          deletedAt: null,
          ...(scopedDepartmentId
            ? { OR: [{ departmentId: scopedDepartmentId }, { departmentId: null }] }
            : {}),
        },
        orderBy: { name: "asc" },
        take: 500,
        select: { id: true, name: true, customerNumber: true },
      }),
      prisma.workOrder.findMany({
        where: {
          deletedAt: null,
          status: "COMPLETED",
          ...departmentFilter,
        },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { id: true, title: true, reference: true },
      }),
      prisma.report.findMany({
        where: {
          deletedAt: null,
          workOrder: { status: "COMPLETED", ...departmentFilter },
        },
        orderBy: { completedAt: "desc" },
        take: 200,
        select: {
          id: true,
          name: true,
          reportNumber: true,
          workOrderId: true,
          workOrder: { select: { title: true } },
        },
      }),
      prisma.quote.findMany({
        where: { status: "ACCEPTED", ...departmentFilter },
        orderBy: { acceptedAt: "desc" },
        take: 200,
        select: {
          id: true,
          title: true,
          quoteNumber: true,
          customerName: true,
          customer: { select: { name: true } },
        },
      }),
      prisma.salesOrder.findMany({
        where: { status: { not: "CANCELLED" }, ...departmentFilter },
        orderBy: { orderDate: "desc" },
        take: 200,
        select: {
          id: true,
          orderNumber: true,
          title: true,
          customer: { select: { name: true } },
        },
      }),
      user.role === "ADMIN" ? getActiveDepartments() : Promise.resolve([]),
      listTaxRates({ activeOnly: true }).catch(() => []),
      listCurrencies({ activeOnly: true }).catch(() => []),
    ]);

  const issueDate = toDateOnly(todayUtc());
  const dueDate = toDateOnly(addDaysUtc(todayUtc(), settings.invoiceDueDays));

  let suggestion: Awaited<ReturnType<typeof getInvoiceSuggestionsForWorkOrder>> | null = null;
  if (params.workOrderId) {
    suggestion = await getInvoiceSuggestionsForWorkOrder(
      user,
      params.workOrderId,
      params.reportId,
    );
  }
  const suggested = suggestion?.ok ? suggestion.data : null;
  const contacts = suggested?.customerId
    ? await prisma.contact.findMany({
        where: { customerId: suggested.customerId, customer: { deletedAt: null } },
        orderBy: { name: "asc" },
        take: 500,
        select: { id: true, name: true, role: true, customerId: true },
      })
    : [];

  return (
    <PageShell size="narrow">
      <PageHeader
        title={t("invoicing.new.title")}
        subtitle={t("invoicing.new.subtitle")}
        icon={<Icon name="plus" className="h-5 w-5" />}
        actions={
          <Link href="/faktura" className={buttonClassName({ variant: "secondary" })}>
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("invoicing.new.back")}
          </Link>
        }
      />
      {params.error ? (
        <ErrorBanner message={t(invoiceErrorKey(params.error) ?? "invoicing.errors.generic")} />
      ) : null}

      <section className="office-card p-4 sm:p-5">
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("invoicing.form.suggestionsTitle")}
        </h2>
        <p className="mt-2 text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("invoicing.form.suggestionsHint")}
        </p>
        <form method="get" className="mt-3 grid gap-2 sm:grid-cols-3 sm:items-end">
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-bold uppercase tracking-[0.12em]">
              {t("invoicing.form.workOrder")}
            </span>
            <select
              name="workOrderId"
              defaultValue={params.workOrderId ?? ""}
              className="min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
            >
              <option value="">{t("invoicing.form.noWorkOrder")}</option>
              {workOrders.map((workOrder) => (
                <option key={workOrder.id} value={workOrder.id}>
                  {workOrder.reference} · {workOrder.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-xs font-bold uppercase tracking-[0.12em]">
              {t("invoicing.print.report")}
            </span>
            <select
              name="reportId"
              defaultValue={params.reportId ?? ""}
              className="min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
            >
              <option value="">{t("invoicing.form.noReport")}</option>
              {reports.map((report) => (
                <option key={report.id} value={report.id}>
                  {report.reportNumber ?? report.name ?? report.id} · {report.workOrder.title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-[var(--ink,#101310)] px-4 py-2 text-xs font-bold"
          >
            {t("invoicing.form.loadSuggestions")}
          </button>
        </form>
        {suggested ? (
          <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
            {t("invoicing.form.suggestionsLoaded", {
              time: suggested.counts.timeHours,
              materials: suggested.counts.materials,
              expenses: suggested.counts.expenses,
              reports: suggested.counts.reportLines,
            })}
          </p>
        ) : params.workOrderId ? (
          <ErrorBanner message={t("invoicing.form.suggestionsEmpty")} />
        ) : null}
      </section>

      <InvoiceForm
        action={createInvoiceAction}
        submitLabel={t("invoicing.new.submit")}
        cancelHref="/faktura"
        defaults={{
          customerId: suggested?.customerId ?? "",
          contactId: suggested?.contactId ?? "",
          workOrderId: suggested?.workOrder.id ?? params.workOrderId ?? "",
          reportId: suggested?.reportId ?? params.reportId ?? "",
          quoteId: suggested?.quoteId ?? "",
          salesOrderId: suggested?.salesOrderId ?? "",
          departmentId: suggested?.departmentId ?? user.departmentId ?? "",
          issueDate,
          dueDate,
          vatRate: settings.vatRate.toFixed(2),
          currency: suggested?.currency ?? "NOK",
          exchangeRate: suggested?.exchangeRate ?? "1",
          discountPercent: "0",
          discountAmount: "",
          notes: "",
          lines:
            suggested?.lines.map((line) => ({
              description: line.description,
              quantity: line.quantity,
              unit: line.unit,
              unitPrice: line.unitPrice,
              vatRate: line.vatRate,
              discountPercent: "0",
              discountAmount: "",
              taxRateId: "",
            })) ?? [],
        }}
        options={{
          customers,
          contacts: contacts.map((contact) => ({
            id: contact.id,
            name: contact.name,
            role: contact.role,
            customerId: contact.customerId,
          })),
          workOrders,
          reports: reports.map((report) => ({
            id: report.id,
            name: report.name,
            reportNumber: report.reportNumber,
            workOrderTitle: report.workOrder.title,
          })),
          quotes: quotes.map((quote) => ({
            id: quote.id,
            title: quote.title,
            quoteNumber: quote.quoteNumber,
            customerName: quote.customer?.name ?? quote.customerName ?? "",
          })),
          salesOrders: salesOrders.map((order) => ({
            id: order.id,
            orderNumber: order.orderNumber,
            title: order.title,
            customerName: order.customer.name,
          })),
          departments,
          taxRates: taxRates.map((rate) => ({
            id: rate.id,
            code: rate.code,
            name: rate.name,
            rate: rate.rate.toString(),
          })),
          currencies: currencies.map((currency) => ({
            code: currency.code,
            name: currency.name,
            symbol: currency.symbol,
          })),
          isAdmin: user.role === "ADMIN",
        }}
      />
    </PageShell>
  );
}
