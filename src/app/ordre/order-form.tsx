import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { buttonClassName } from "@/components/ui/Button";
import LineItemsEditor, { type EditableLine, type TaxRateOption } from "@/components/billing/LineItemsEditor";
import CustomerContactSelect from "@/components/billing/CustomerContactSelect";

export type SalesOrderFormDefaults = {
  id?: string;
  title: string;
  customerId: string;
  contactId: string;
  departmentId: string;
  orderDate: string;
  deliveryDate: string;
  currency: string;
  exchangeRate: string;
  discountPercent: string;
  discountAmount: string;
  vatRate: string;
  notes: string;
  lines: EditableLine[];
};

export type SalesOrderFormOptions = {
  customers: Array<{ id: string; name: string; customerNumber: string | null }>;
  contacts: Array<{ id: string; name: string; customerId: string; role?: string | null }>;
  departments: Array<{ id: string; name: string }>;
  currencies: Array<{ code: string; name: string; symbol: string }>;
  taxRates: TaxRateOption[];
  isAdmin: boolean;
};

export default async function SalesOrderForm({
  action,
  defaults,
  options,
  submitLabel,
  cancelHref,
}: {
  action: (formData: FormData) => Promise<void>;
  defaults: SalesOrderFormDefaults;
  options: SalesOrderFormOptions;
  submitLabel: string;
  cancelHref: string;
}) {
  const t = await getTranslations("common");

  return (
    <form action={action} className="space-y-4">
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("ordersMinimum.form.detailsTitle")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field
            label={t("ordersMinimum.form.title")}
            required
            className="sm:col-span-2"
          >
            <Input
              name="title"
              defaultValue={defaults.title}
              required
              maxLength={200}
            />
          </Field>
          <CustomerContactSelect
            customers={options.customers}
            defaultCustomerId={defaults.customerId}
            defaultContactId={defaults.contactId}
            initialContacts={options.contacts}
            labels={{
              customer: t("ordersMinimum.form.customer"),
              chooseCustomer: t("ordersMinimum.form.chooseCustomer"),
              contact: t("ordersMinimum.form.contact"),
              noContact: t("ordersMinimum.form.noContact"),
              loadingContacts: t("ordersMinimum.form.loadingContacts"),
              noContacts: t("ordersMinimum.form.noContacts"),
            }}
          />
          {options.isAdmin ? (
            <Field label={t("ordersMinimum.form.department")}>
              <Select name="departmentId" defaultValue={defaults.departmentId}>
                <option value="">{t("ordersMinimum.form.defaultDepartment")}</option>
                {options.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label={t("ordersMinimum.form.orderDate")}>
            <Input
              type="date"
              name="orderDate"
              defaultValue={defaults.orderDate}
            />
          </Field>
          <Field label={t("ordersMinimum.form.deliveryDate")}>
            <Input
              type="date"
              name="deliveryDate"
              defaultValue={defaults.deliveryDate}
            />
          </Field>
          <Field label={t("ordersMinimum.form.currency")}>
            <Select name="currency" defaultValue={defaults.currency}>
              {options.currencies.map((currency) => (
                <option key={currency.code} value={currency.code}>
                  {currency.code} – {currency.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("ordersMinimum.form.exchangeRate")}>
            <Input
              name="exchangeRate"
              defaultValue={defaults.exchangeRate}
              inputMode="decimal"
            />
          </Field>
          <Field label={t("ordersMinimum.form.discountPercent")}>
            <Input
              name="discountPercent"
              defaultValue={defaults.discountPercent}
              type="number"
              min="0"
              max="100"
              step="0.01"
            />
          </Field>
          <Field label={t("ordersMinimum.form.discountAmount")}>
            <Input
              name="discountAmount"
              defaultValue={defaults.discountAmount}
              type="number"
              min="0"
              step="0.01"
            />
          </Field>
          <Field label={t("ordersMinimum.form.vatRate")}>
            <Input
              name="vatRate"
              defaultValue={defaults.vatRate}
              type="number"
              min="0"
              max="100"
              step="0.01"
            />
          </Field>
          <Field label={t("ordersMinimum.form.notes")} className="sm:col-span-2">
            <Textarea name="notes" defaultValue={defaults.notes} rows={4} />
          </Field>
        </div>
      </Card>

      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("ordersMinimum.form.linesTitle")}
        </h2>
        <p className="mt-2 text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("ordersMinimum.form.linesHelp")}
        </p>
        <div className="mt-3">
          <LineItemsEditor
            initialLines={defaults.lines}
            vatRate={defaults.vatRate}
            taxRates={options.taxRates}
            labels={{
              lineFormat: t("ordersMinimum.form.lineFormat"),
              description: t("ordersMinimum.form.description"),
              quantity: t("ordersMinimum.form.quantity"),
              unit: t("ordersMinimum.form.unit"),
              unitPrice: t("ordersMinimum.form.unitPrice"),
              vatRate: t("ordersMinimum.form.lineVatRate"),
              add: t("ordersMinimum.form.addLine"),
              remove: t("ordersMinimum.form.remove"),
              discountPercent: t("ordersMinimum.form.lineDiscountPercent"),
              discountAmount: t("ordersMinimum.form.lineDiscountAmount"),
            }}
          />
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          className={buttonClassName({ variant: "primary" })}
          pendingLabel={t("ordersMinimum.form.saving")}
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
    </form>
  );
}
