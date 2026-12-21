import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { listInventory } from "@/server/inventory";
import {
  listPurchaseOrders,
  listSuppliers,
} from "@/server/purchasing";
import { listSupplierInvoices } from "@/server/supplier-invoices";
import { listSupplierReturns } from "@/server/supplier-returns";
import { createReturnAction } from "./actions";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";
import ReturnLinesEditor from "@/components/purchasing/ReturnLinesEditor";
import {
  SUPPLIER_RETURN_BADGE_STATUS,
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
  return { title: t("purchasing.returns.title") };
}

export default async function SupplierReturnsPage({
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
  const query = param(resolved.q);
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);

  const [returnsResult, suppliersResult, ordersResult, invoicesResult, inventoryResult] =
    await Promise.all([
      listSupplierReturns(user, { q: query }),
      listSuppliers(user),
      listPurchaseOrders(user),
      listSupplierInvoices(user),
      listInventory(user),
    ]);
  if (
    !returnsResult.ok ||
    !suppliersResult.ok ||
    !ordersResult.ok ||
    !invoicesResult.ok ||
    !inventoryResult.ok
  ) {
    redirect("/");
  }
  const { returns } = returnsResult.data;
  const { suppliers } = suppliersResult.data;
  const { orders } = ordersResult.data;
  const { invoices } = invoicesResult.data;
  const { items, locations } = inventoryResult.data;

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("purchasing.returns.eyebrow")}
        title={t("purchasing.returns.title")}
        subtitle={t("purchasing.returns.description")}
        icon={<Icon name="arrowRight" className="h-5 w-5 rotate-180" />}
        actions={
          <Link href="/lager/innkjop" className={buttonClassName({ variant: "secondary", size: "sm" })}>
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
          <h2 className={sectionTitle}>{t("purchasing.returns.create.title")}</h2>
          <p className="mt-1 text-sm text-muted">{t("purchasing.returns.create.description")}</p>
          {suppliers.length === 0 || items.length === 0 ? (
            <EmptyState
              variant="plain"
              icon={<Icon name="alert" className="h-6 w-6" />}
              title={t("purchasing.returns.empty")}
            />
          ) : (
            <form action={createReturnAction} className="mt-4 grid gap-3">
              <input type="hidden" name="returnTo" value="/lager/innkjop/returer" />
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field id="return-supplier" label={t("purchasing.returns.create.supplier")} required>
                  <Select id="return-supplier" name="supplierId" required>
                    <option value="">{t("purchasing.returns.create.chooseSupplier")}</option>
                    {suppliers
                      .filter((supplier) => supplier.active)
                      .map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>
                          {supplier.name}
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field id="return-order" label={t("purchasing.returns.create.order")}>
                  <Select id="return-order" name="purchaseOrderId">
                    <option value="">{t("purchasing.returns.create.noOrder")}</option>
                    {orders.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.number}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="return-invoice" label={t("purchasing.returns.create.invoice")}>
                  <Select id="return-invoice" name="supplierInvoiceId">
                    <option value="">{t("purchasing.returns.create.noInvoice")}</option>
                    {invoices.map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.invoiceNumber} · {invoice.supplierName}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="return-reason" label={t("purchasing.returns.create.reason")}>
                  <Input id="return-reason" name="reason" />
                </Field>
              </div>
              <fieldset className="rounded-xl border border-line p-3">
                <legend className={`${sectionTitle} px-1`}>
                  {t("purchasing.returns.create.lines")}
                </legend>
                <div className="mt-2">
                  <ReturnLinesEditor
                    items={items.map((item) => ({ id: item.id, sku: item.sku, name: item.name }))}
                    locations={locations.map((location) => ({ id: location.id, name: location.name }))}
                    labels={{
                      item: t("purchasing.returns.create.item"),
                      chooseItem: t("purchasing.returns.create.chooseItem"),
                      location: t("purchasing.returns.create.location"),
                      chooseLocation: t("purchasing.returns.create.chooseLocation"),
                      quantity: t("purchasing.returns.create.quantity"),
                      unitCost: t("purchasing.returns.create.unitCost"),
                      addLine: t("purchasing.returns.create.addLine"),
                      removeLine: t("purchasing.returns.create.removeLine"),
                    }}
                  />
                </div>
              </fieldset>
              <SubmitButton className={`${buttonClassName({ variant: "primary" })} justify-self-start`}>
                {t("purchasing.returns.create.createButton")}
              </SubmitButton>
            </form>
          )}
        </Card>
      )}

      <Card as="section" className="p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className={sectionTitle}>{t("purchasing.returns.listTitle")}</h2>
          <form className="flex gap-2" action="/lager/innkjop/returer">
            <Input
              name="q"
              defaultValue={query}
              placeholder={t("inventory.searchPlaceholder")}
              aria-label={t("inventory.searchPlaceholder")}
              className="w-auto min-w-40"
            />
            <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })}>
              {t("purchasing.common.search")}
            </SubmitButton>
          </form>
        </div>
        {returns.length === 0 ? (
          <EmptyState variant="plain" icon={<Icon name="list" className="h-6 w-6" />} title={t("purchasing.returns.empty")} />
        ) : (
          <div className="mt-3 overflow-x-auto" role="region" aria-label={t("purchasing.returns.listTitle")} tabIndex={0}>
            <table className="office-table min-w-[48rem]">
              <thead>
                <tr>
                  <th scope="col">{t("purchasing.returns.table.number")}</th>
                  <th scope="col">{t("purchasing.returns.table.supplier")}</th>
                  <th scope="col">{t("purchasing.returns.table.order")}</th>
                  <th scope="col">{t("purchasing.returns.table.invoice")}</th>
                  <th scope="col">{t("purchasing.returns.table.status")}</th>
                  <th scope="col" className="text-right">{t("purchasing.returns.table.lines")}</th>
                  <th scope="col" className="text-right">{t("purchasing.returns.table.total")}</th>
                  <th scope="col">{t("purchasing.returns.table.created")}</th>
                </tr>
              </thead>
              <tbody>
                {returns.map((item) => (
                  <tr key={item.id}>
                    <td className="font-mono text-xs font-bold">
                      <Link className="underline underline-offset-4" href={`/lager/innkjop/returer/${item.id}`}>
                        {item.number}
                      </Link>
                    </td>
                    <td>{item.supplierName}</td>
                    <td>{item.purchaseOrderNumber ?? "—"}</td>
                    <td>{item.supplierInvoiceNumber ?? "—"}</td>
                    <td>
                      <StatusBadge
                        status={SUPPLIER_RETURN_BADGE_STATUS[item.status] ?? item.status}
                        label={t(`purchasing.status.${item.status.toLowerCase()}`)}
                      />
                    </td>
                    <td className="text-right tabular-nums">{item.lineCount}</td>
                    <td className="text-right tabular-nums">{formatAmount(item.total)}</td>
                    <td className="text-xs">{formatDateLocalized(item.createdAt, locale)}</td>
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
