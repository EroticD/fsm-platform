import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import {
  listInvoiceFormOptions,
  listSupplierInvoices,
} from "@/server/supplier-invoices";
import { createInvoiceAction } from "./actions";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";
import InvoiceLinesEditor from "@/components/purchasing/InvoiceLinesEditor";
import {
  SUPPLIER_INVOICE_BADGE_STATUS,
  sectionTitle,
  successNotice,
} from "../../_ui";
import SubmitButton from "@/components/SubmitButton";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("purchasing.invoices.title") };
}

export default async function SupplierInvoicesPage({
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
  const status = param(resolved.status);
  const query = param(resolved.q);
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);

  const [invoicesResult, optionsResult] = await Promise.all([
    listSupplierInvoices(user, { status, q: query }),
    listInvoiceFormOptions(user),
  ]);
  if (!invoicesResult.ok || !optionsResult.ok) redirect("/");
  const { invoices } = invoicesResult.data;
  const { suppliers, orders } = optionsResult.data;
  const poLineOptions = orders.flatMap((order) =>
    order.lines.map((line) => ({
      id: line.id,
      label: `${order.number} · ${line.sku} ${line.name}`,
    })),
  );

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("purchasing.invoices.eyebrow")}
        title={t("purchasing.invoices.title")}
        subtitle={t("purchasing.invoices.description")}
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          <Link
            href="/lager/innkjop"
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("purchasing.common.back")}
          </Link>
        }
      />

      {meldt && (
        <p role="status" className={successNotice}>
          {t("purchasing.common.saved")}
        </p>
      )}
      <ErrorBanner message={feil ? t("purchasing.common.error") : undefined} />

      {canManage && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={sectionTitle}>
            {t("purchasing.invoices.create.title")}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {t("purchasing.invoices.create.description")}
          </p>
          {suppliers.length === 0 ? (
            <EmptyState
              variant="plain"
              icon={<Icon name="building" className="h-6 w-6" />}
              title={t("inventory.purchasing.create.noSuppliers")}
            />
          ) : (
            <form action={createInvoiceAction} className="mt-4 grid gap-3">
              <input type="hidden" name="returnTo" value="/lager/innkjop/fakturaer" />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field id="invoice-supplier" label={t("purchasing.invoices.create.supplier")} required>
                  <Select id="invoice-supplier" name="supplierId" required>
                    <option value="">{t("purchasing.invoices.create.chooseSupplier")}</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="invoice-order" label={t("purchasing.invoices.create.order")}>
                  <Select id="invoice-order" name="purchaseOrderId">
                    <option value="">{t("purchasing.invoices.create.noOrder")}</option>
                    {orders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.number}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="invoice-number" label={t("purchasing.invoices.create.invoiceNumber")} required>
                  <Input id="invoice-number" name="invoiceNumber" required />
                </Field>
                <Field id="invoice-date" label={t("purchasing.invoices.create.invoiceDate")} required>
                  <Input id="invoice-date" name="invoiceDate" type="date" required />
                </Field>
                <Field id="invoice-due" label={t("purchasing.invoices.create.dueDate")}>
                  <Input id="invoice-due" name="dueDate" type="date" />
                </Field>
                <Field id="invoice-currency" label={t("purchasing.invoices.create.currency")}>
                  <Input id="invoice-currency" name="currency" defaultValue="NOK" maxLength={3} />
                </Field>
                <Field id="invoice-notes" label={t("purchasing.invoices.create.notes")} className="sm:col-span-2 lg:col-span-3">
                  <Input id="invoice-notes" name="notes" />
                </Field>
              </div>
              <fieldset className="rounded-xl border border-line p-3">
                <legend className={`${sectionTitle} px-1`}>
                  {t("purchasing.invoices.create.lines")}
                </legend>
                <div className="mt-2">
                  <InvoiceLinesEditor
                    poLineOptions={poLineOptions}
                    labels={{
                      description: t("purchasing.invoices.create.description"),
                      quantity: t("purchasing.invoices.create.quantity"),
                      unitPrice: t("purchasing.invoices.create.unitPrice"),
                      vatRate: t("purchasing.invoices.create.vatRate"),
                      poLine: t("purchasing.invoices.create.poLine"),
                      choosePoLine: t("purchasing.invoices.create.choosePoLine"),
                      addLine: t("purchasing.invoices.create.addLine"),
                      removeLine: t("purchasing.invoices.create.removeLine"),
                    }}
                  />
                </div>
              </fieldset>
              <SubmitButton className={`${buttonClassName({ variant: "primary" })} justify-self-start`}>
                {t("purchasing.invoices.create.createButton")}
              </SubmitButton>
            </form>
          )}
        </Card>
      )}

      <Card as="section" className="p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className={sectionTitle}>
            {t("purchasing.invoices.listTitle")}
          </h2>
          <form className="flex flex-wrap items-end gap-2" action="/lager/innkjop/fakturaer">
            <Input
              name="q"
              defaultValue={query}
              placeholder={t("inventory.searchPlaceholder")}
              aria-label={t("inventory.searchPlaceholder")}
              className="w-auto min-w-40"
            />
            <Select
              name="status"
              defaultValue={status}
              aria-label={t("purchasing.common.status")}
              className="w-auto"
            >
              <option value="">{t("inventory.purchasing.filter.all")}</option>
              {["OPEN", "MATCHED", "APPROVED", "PAID", "DISPUTED", "CREDITED"].map((value) => (
                <option key={value} value={value}>
                  {t(`purchasing.status.${value.toLowerCase()}`)}
                </option>
              ))}
            </Select>
            <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })}>
              {t("purchasing.common.search")}
            </SubmitButton>
          </form>
        </div>
        {invoices.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="file" className="h-6 w-6" />}
            title={t("purchasing.invoices.empty")}
          />
        ) : (
          <div className="mt-3 overflow-x-auto" role="region" aria-label={t("purchasing.invoices.listTitle")} tabIndex={0}>
            <table className="office-table min-w-[44rem]">
              <thead>
                <tr>
                  <th scope="col">{t("purchasing.invoices.table.number")}</th>
                  <th scope="col">{t("purchasing.invoices.table.supplier")}</th>
                  <th scope="col">{t("purchasing.invoices.table.order")}</th>
                  <th scope="col">{t("purchasing.invoices.table.date")}</th>
                  <th scope="col">{t("purchasing.invoices.table.status")}</th>
                  <th scope="col" className="text-right">{t("purchasing.invoices.table.total")}</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id}>
                    <td className="font-mono text-xs font-bold">
                      <Link className="underline underline-offset-4" href={`/lager/innkjop/fakturaer/${invoice.id}`}>
                        {invoice.invoiceNumber}
                      </Link>
                    </td>
                    <td>{invoice.supplierName}</td>
                    <td>
                      {invoice.purchaseOrderId ? (
                        <Link className="underline underline-offset-2" href={`/lager/innkjop/${invoice.purchaseOrderId}`}>
                          {invoice.purchaseOrderNumber}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="text-xs">
                      {formatDateLocalized(invoice.invoiceDate, locale, undefined, "—")}
                    </td>
                    <td>
                      <StatusBadge
                        status={SUPPLIER_INVOICE_BADGE_STATUS[invoice.status] ?? invoice.status}
                        label={t(`purchasing.status.${invoice.status.toLowerCase()}`)}
                      />
                    </td>
                    <td className="text-right tabular-nums">
                      {formatAmount(invoice.total)} {invoice.currency}
                    </td>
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
