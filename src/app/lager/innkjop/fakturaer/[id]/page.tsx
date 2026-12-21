import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized, formatDateTimeLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { formatQuantity } from "@/lib/inventory";
import { getSupplierInvoice } from "@/server/supplier-invoices";
import {
  matchInvoiceAction,
  transitionInvoiceAction,
  updateInvoiceAction,
} from "../actions";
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
  INVOICE_LINE_BADGE_STATUS,
  SUPPLIER_INVOICE_BADGE_STATUS,
  sectionTitle,
  successNotice,
} from "../../../_ui";
import SubmitButton from "@/components/SubmitButton";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function dateInput(value: Date | null): string {
  return value ? value.toISOString().slice(0, 10) : "";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const t = await getTranslations("common");
  const { id } = await params;
  return { title: `${t("purchasing.invoices.title")} ${id}` };
}

export default async function SupplierInvoicePage({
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
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);
  const result = await getSupplierInvoice(user, id);
  if (!result.ok) notFound();
  const { invoice, lines, match, availableTransitions, suppliers, orders } = result.data;
  const returnTo = `/lager/innkjop/fakturaer/${invoice.id}`;
  const poLineOptions = orders.flatMap((order) =>
    order.lines.map((line) => ({
      id: line.id,
      label: `${order.number} · ${line.sku} ${line.name}`,
    })),
  );

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("purchasing.invoices.detail.eyebrow")}
        title={invoice.invoiceNumber}
        subtitle={`${invoice.supplierName} · ${formatAmount(invoice.total)} ${invoice.currency}`}
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          <Link
            href="/lager/innkjop/fakturaer"
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("purchasing.invoices.title")}
          </Link>
        }
      />

      {meldt && (
        <p role="status" className={successNotice}>
          {t("purchasing.common.saved")}
        </p>
      )}
      <ErrorBanner message={feil ? t("purchasing.common.error") : undefined} />

      <Card as="section" className="grid gap-3 p-4 text-sm sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.supplier")}</p>
          <p className="font-bold">{invoice.supplierName}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.order")}</p>
          <p className="font-bold">
            {invoice.purchaseOrderId ? (
              <Link className="underline underline-offset-2" href={`/lager/innkjop/${invoice.purchaseOrderId}`}>
                {invoice.purchaseOrderNumber}
              </Link>
            ) : (
              "—"
            )}
          </p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.date")}</p>
          <p className="font-bold">{formatDateLocalized(invoice.invoiceDate, locale)}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.dueDate")}</p>
          <p className="font-bold">{formatDateLocalized(invoice.dueDate, locale, undefined, "—")}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.subtotal")}</p>
          <p className="font-bold tabular-nums">{formatAmount(invoice.subtotal)}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.vat")}</p>
          <p className="font-bold tabular-nums">{formatAmount(invoice.vatAmount)}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.total")}</p>
          <p className="font-bold tabular-nums">{formatAmount(invoice.total)} {invoice.currency}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.common.status")}</p>
          <div className="mt-1">
            <StatusBadge
              status={SUPPLIER_INVOICE_BADGE_STATUS[invoice.status] ?? invoice.status}
              label={t(`purchasing.status.${invoice.status.toLowerCase()}`)}
            />
          </div>
          <p className="mt-1 text-xs text-muted">{formatDateTimeLocalized(invoice.updatedAt, locale)}</p>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <p className="type-eyebrow text-muted">{t("purchasing.invoices.detail.notes")}</p>
          <p className="font-bold">{invoice.notes || t("purchasing.invoices.detail.noNotes")}</p>
        </div>
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className={sectionTitle}>{t("purchasing.invoices.detail.linesTitle")}</h2>
        <div className="mt-3 overflow-x-auto" role="region" aria-label={t("purchasing.invoices.detail.linesTitle")} tabIndex={0}>
          <table className="office-table min-w-[52rem]">
            <thead>
              <tr>
                <th scope="col">{t("purchasing.invoices.detail.lineDescription")}</th>
                <th scope="col" className="text-right">{t("purchasing.invoices.detail.quantity")}</th>
                <th scope="col" className="text-right">{t("purchasing.invoices.detail.unitPrice")}</th>
                <th scope="col" className="text-right">{t("purchasing.invoices.detail.vatRate")}</th>
                <th scope="col" className="text-right">{t("purchasing.invoices.detail.lineTotal")}</th>
                <th scope="col">{t("purchasing.invoices.detail.match")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    <span className="block font-bold">{line.description}</span>
                    {line.purchaseOrderItemSku && (
                      <span className="text-xs text-muted">
                        {line.purchaseOrderItemSku} · {line.purchaseOrderItemName}
                      </span>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{formatQuantity(line.quantity)}</td>
                  <td className="text-right tabular-nums">{formatAmount(line.unitPrice)}</td>
                  <td className="text-right tabular-nums">{formatQuantity(line.vatRate)} %</td>
                  <td className="text-right font-bold tabular-nums">{formatAmount(line.lineTotal)}</td>
                  <td>
                    <StatusBadge
                      status={INVOICE_LINE_BADGE_STATUS[line.matchStatus] ?? line.matchStatus}
                      label={t(`purchasing.invoices.detail.lineStatus.${line.matchStatus}`)}
                    />
                    {line.matchIssues.length > 0 && (
                      <span className="block text-xs text-muted">
                        {line.matchIssues
                          .map((issue) => t(`purchasing.invoices.detail.issue.${issue}`))
                          .join(", ")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className={sectionTitle}>{t("purchasing.invoices.detail.matchTitle")}</h2>
        <p className="mt-1 text-sm">
          {match.status === "MATCHED"
            ? t("purchasing.invoices.detail.matchOk")
            : match.issues.length > 0
              ? `${t("purchasing.invoices.detail.matchIssues")}: ${match.issues
                  .map((issue) => t(`purchasing.invoices.detail.issue.${issue}`))
                  .join(", ")}`
              : "—"}
        </p>
        {canManage && invoice.purchaseOrderId && ["OPEN", "MATCHED", "DISPUTED"].includes(invoice.status) && (
          <form action={matchInvoiceAction} className="mt-3">
            <input type="hidden" name="id" value={invoice.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })}>
              {t("purchasing.invoices.detail.matchButton")}
            </SubmitButton>
          </form>
        )}
      </Card>

      {canManage && availableTransitions.length > 0 && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={sectionTitle}>{t("purchasing.invoices.detail.actionsTitle")}</h2>
          <form action={transitionInvoiceAction} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={invoice.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <Field id="invoice-status" label={t("purchasing.invoices.detail.transition")}>
              <Select id="invoice-status" name="status" defaultValue={availableTransitions[0]}>
                {availableTransitions.map((status) => (
                  <option key={status} value={status}>
                    {t(`purchasing.status.${status.toLowerCase()}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <SubmitButton className={buttonClassName({ variant: "primary" })}>
              {t("purchasing.invoices.detail.transitionButton")}
            </SubmitButton>
          </form>
        </Card>
      )}

      {canManage && invoice.ediitable && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={sectionTitle}>{t("purchasing.invoices.detail.editTitle")}</h2>
          <form action={updateInvoiceAction} className="mt-3 grid gap-3">
            <input type="hidden" name="id" value={invoice.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field id="edit-supplier" label={t("purchasing.invoices.create.supplier")}>
                <Select id="edit-supplier" name="supplierId" defaultValue={invoice.supplierId}>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="edit-order" label={t("purchasing.invoices.create.order")}>
                <Select id="edit-order" name="purchaseOrderId" defaultValue={invoice.purchaseOrderId ?? ""}>
                  <option value="">{t("purchasing.invoices.create.noOrder")}</option>
                  {orders.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.number}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="edit-number" label={t("purchasing.invoices.create.invoiceNumber")}>
                <Input id="edit-number" name="invoiceNumber" defaultValue={invoice.invoiceNumber} />
              </Field>
              <Field id="edit-date" label={t("purchasing.invoices.create.invoiceDate")}>
                <Input id="edit-date" name="invoiceDate" type="date" defaultValue={dateInput(invoice.invoiceDate)} />
              </Field>
              <Field id="edit-due" label={t("purchasing.invoices.create.dueDate")}>
                <Input id="edit-due" name="dueDate" type="date" defaultValue={dateInput(invoice.dueDate)} />
              </Field>
              <Field id="edit-currency" label={t("purchasing.invoices.create.currency")}>
                <Input id="edit-currency" name="currency" defaultValue={invoice.currency} maxLength={3} />
              </Field>
              <Field id="edit-notes" label={t("purchasing.invoices.create.notes")} className="sm:col-span-2 lg:col-span-3">
                <Input id="edit-notes" name="notes" defaultValue={invoice.notes ?? ""} />
              </Field>
            </div>
            <fieldset className="rounded-xl border border-line p-3">
              <legend className={`${sectionTitle} px-1`}>
                {t("purchasing.invoices.detail.editLines")}
              </legend>
              <div className="mt-2">
                <InvoiceLinesEditor
                  poLineOptions={poLineOptions}
                  initialRows={lines.map((line) => ({
                    description: line.description,
                    quantity: String(line.quantity),
                    unitPrice: String(line.unitPrice),
                    vatRate: String(line.vatRate),
                    purchaseOrderLineId: line.purchaseOrderLineId ?? "",
                  }))}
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
              {t("purchasing.invoices.detail.editButton")}
            </SubmitButton>
          </form>
        </Card>
      )}
    </PageShell>
  );
}
