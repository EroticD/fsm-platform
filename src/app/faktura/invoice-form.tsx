import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import SubmitButton from "@/components/SubmitButton";
import LineItemsEditor, { type EditableLine } from "@/components/billing/LineItemsEditor";
import CustomerContactSelect from "@/components/billing/CustomerContactSelect";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";

export type InvoiceFormDefaults = {
  id?: string;
  customerId: string;
  contactId: string;
  workOrderId: string;
  reportId: string;
  quoteId: string;
  salesOrderId: string;
  departmentId: string;
  issueDate: string;
  dueDate: string;
  vatRate: string;
  currency: string;
  exchangeRate: string;
  discountPercent: string;
  discountAmount: string;
  notes: string;
  lines: EditableLine[];
};

export type InvoiceFormOptions = {
  customers: Array<{ id: string; name: string; customerNumber: string | null }>;
  contacts: Array<{ id: string; name: string; customerId: string; role?: string | null }>;
  workOrders: Array<{ id: string; title: string; reference: string }>;
  reports: Array<{ id: string; name: string | null; reportNumber: string | null; workOrderTitle: string }>;
  quotes: Array<{ id: string; title: string; quoteNumber: string | null; customerName: string }>;
  salesOrders: Array<{ id: string; orderNumber: string; title: string; customerName: string }>;
  departments: Array<{ id: string; name: string }>;
  taxRates: Array<{ id: string; code: string | null; name: string; rate: string | number }>;
  currencies: Array<{ code: string; name: string; symbol: string }>;
  isAdmin: boolean;
};

export default async function InvoiceForm({
  action,
  defaults,
  options,
  submitLabel,
  cancelHref,
}: {
  action: (formData: FormData) => Promise<void>;
  defaults: InvoiceFormDefaults;
  options: InvoiceFormOptions;
  submitLabel: string;
  cancelHref: string;
}) {
  const t = await getTranslations("common");

  return (
    <ValidatedForm action={action} className="space-y-4">
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("invoicing.form.details")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <CustomerContactSelect
            customers={options.customers}
            defaultCustomerId={defaults.customerId}
            defaultContactId={defaults.contactId}
            initialContacts={options.contacts}
            labels={{
              customer: t("invoicing.form.customer"),
              chooseCustomer: t("invoicing.form.chooseCustomer"),
              contact: t("invoicing.form.contact"),
              noContact: t("invoicing.form.noContact"),
              loadingContacts: t("invoicing.form.loadingContacts"),
              noContacts: t("invoicing.form.noContacts"),
            }}
          />
          <Field label={t("invoicing.form.workOrder")} hint={t("invoicing.form.workOrderHint")}>
            <Select name="workOrderId" defaultValue={defaults.workOrderId}>
              <option value="">{t("invoicing.form.noWorkOrder")}</option>
              {options.workOrders.map((workOrder) => (
                <option key={workOrder.id} value={workOrder.id}>
                  {workOrder.reference} · {workOrder.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("invoicing.form.report")}>
            <Select name="reportId" defaultValue={defaults.reportId}>
              <option value="">{t("invoicing.form.noReport")}</option>
              {options.reports.map((report) => (
                <option key={report.id} value={report.id}>
                  {report.reportNumber ?? report.name ?? report.id} · {report.workOrderTitle}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("invoicing.form.quote")}>
            <Select name="quoteId" defaultValue={defaults.quoteId}>
              <option value="">{t("invoicing.form.noQuote")}</option>
              {options.quotes.map((quote) => (
                <option key={quote.id} value={quote.id}>
                  {quote.quoteNumber ?? quote.title} · {quote.customerName}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("invoicing.form.salesOrder")}>
            <Select name="salesOrderId" defaultValue={defaults.salesOrderId}>
              <option value="">{t("invoicing.form.noSalesOrder")}</option>
              {options.salesOrders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.orderNumber} · {order.title} · {order.customerName}
                </option>
              ))}
            </Select>
          </Field>
          {options.isAdmin ? (
            <Field label={t("invoicing.form.department")}>
              <Select name="departmentId" defaultValue={defaults.departmentId}>
                <option value="">{t("invoicing.form.defaultDepartment")}</option>
                {options.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label={t("invoicing.form.issueDate")}>
            <Input type="date" name="issueDate" defaultValue={defaults.issueDate} />
          </Field>
          <Field label={t("invoicing.form.dueDate")}>
            <Input type="date" name="dueDate" defaultValue={defaults.dueDate} />
          </Field>
          <Field label={t("invoicing.form.vatRate")}>
            <Input type="number" name="vatRate" min="0" max="100" step="0.01" defaultValue={defaults.vatRate} />
          </Field>
          <Field label={t("invoicing.form.currency")}>
            <Select name="currency" defaultValue={defaults.currency || "NOK"}>
              {options.currencies.length === 0 ? (
                <option value="NOK">NOK</option>
              ) : (
                options.currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.code} · {currency.name}
                  </option>
                ))
              )}
            </Select>
          </Field>
          <Field label={t("invoicing.form.exchangeRate")}>
            <Input
              type="number"
              name="exchangeRate"
              min="0"
              step="0.00000001"
              defaultValue={defaults.exchangeRate || "1"}
            />
          </Field>
          <Field label={t("invoicing.form.documentDiscountPercent")}>
            <Input
              type="number"
              name="discountPercent"
              min="0"
              max="100"
              step="0.01"
              defaultValue={defaults.discountPercent || "0"}
            />
          </Field>
          <Field label={t("invoicing.form.documentDiscountAmount")}>
            <Input
              type="number"
              name="discountAmount"
              min="0"
              step="0.01"
              defaultValue={defaults.discountAmount || ""}
            />
          </Field>
          <Field label={t("invoicing.form.notes")} className="sm:col-span-2">
            <Textarea name="notes" defaultValue={defaults.notes} rows={3} />
          </Field>
        </div>
      </Card>

      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("invoicing.form.linesTitle")}
        </h2>
        <p className="mt-2 text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("invoicing.form.linesHint")}
        </p>
        <div className="mt-3">
          <LineItemsEditor
            initialLines={defaults.lines}
            vatRate={defaults.vatRate}
            taxRates={options.taxRates}
            labels={{
              lineFormat: t("invoicing.lines.line", { number: "§" }),
              description: t("invoicing.lines.description"),
              quantity: t("invoicing.lines.quantity"),
              unit: t("invoicing.lines.unit"),
              unitPrice: t("invoicing.lines.unitPrice"),
              vatRate: t("invoicing.lines.vatRate"),
              add: t("invoicing.lines.add"),
              remove: t("invoicing.lines.remove"),
              discountPercent: t("invoicing.lines.discountPercent"),
              discountAmount: t("invoicing.lines.discountAmount"),
            }}
          />
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          className={buttonClassName({ variant: "primary" })}
          pendingLabel={t("invoicing.form.saving")}
        >
          <Icon name="check" className="h-4 w-4" />
          {submitLabel}
        </SubmitButton>
        <Link
          href={cancelHref}
          className={buttonClassName({ variant: "secondary" })}
        >
          {t("cancel")}
        </Link>
      </div>
    </ValidatedForm>
  );
}
