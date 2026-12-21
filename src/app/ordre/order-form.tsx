import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import SubmitButton from "@/components/SubmitButton";
import LineItemsEditor, { type EditableLine, type TaxRateOption } from "@/components/billing/LineItemsEditor";
import CustomerContactSelect from "@/components/billing/CustomerContactSelect";

const LABEL =
  "mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-[var(--ink,#101310)]";
const INPUT =
  "min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm";
const CARD = "office-card min-w-0 p-4 sm:p-5";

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
      <section className={CARD}>
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("ordersMinimum.form.detailsTitle")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className={LABEL}>{t("ordersMinimum.form.title")}</span>
            <input name="title" defaultValue={defaults.title} required maxLength={200} className={INPUT} />
          </label>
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
            <label>
              <span className={LABEL}>{t("ordersMinimum.form.department")}</span>
              <select name="departmentId" defaultValue={defaults.departmentId} className={INPUT}>
                <option value="">{t("ordersMinimum.form.defaultDepartment")}</option>
                {options.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.orderDate")}</span>
            <input type="date" name="orderDate" defaultValue={defaults.orderDate} className={INPUT} />
          </label>
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.deliveryDate")}</span>
            <input type="date" name="deliveryDate" defaultValue={defaults.deliveryDate} className={INPUT} />
          </label>
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.currency")}</span>
            <select name="currency" defaultValue={defaults.currency} className={INPUT}>
              {options.currencies.map((currency) => (
                <option key={currency.code} value={currency.code}>
                  {currency.code} – {currency.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.exchangeRate")}</span>
            <input
              name="exchangeRate"
              defaultValue={defaults.exchangeRate}
              inputMode="decimal"
              className={INPUT}
            />
          </label>
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.discountPercent")}</span>
            <input
              name="discountPercent"
              defaultValue={defaults.discountPercent}
              type="number"
              min="0"
              max="100"
              step="0.01"
              className={INPUT}
            />
          </label>
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.discountAmount")}</span>
            <input
              name="discountAmount"
              defaultValue={defaults.discountAmount}
              type="number"
              min="0"
              step="0.01"
              className={INPUT}
            />
          </label>
          <label>
            <span className={LABEL}>{t("ordersMinimum.form.vatRate")}</span>
            <input
              name="vatRate"
              defaultValue={defaults.vatRate}
              type="number"
              min="0"
              max="100"
              step="0.01"
              className={INPUT}
            />
          </label>
          <label className="sm:col-span-2">
            <span className={LABEL}>{t("ordersMinimum.form.notes")}</span>
            <textarea name="notes" defaultValue={defaults.notes} rows={4} className={INPUT} />
          </label>
        </div>
      </section>

      <section className={CARD}>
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
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
          pendingLabel={t("ordersMinimum.form.saving")}
        >
          <Icon name="check" className="h-4 w-4" />
          {submitLabel}
        </SubmitButton>
        <Link
          href={cancelHref}
          className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-[var(--line,#dedcd1)] px-4 py-2 text-xs font-bold"
        >
          {t("cancel")}
        </Link>
      </div>
    </form>
  );
}
