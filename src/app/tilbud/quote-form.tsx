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

export type QuoteFormDefaults = {
  id?: string;
  title: string;
  customerId: string;
  contactId: string;
  workOrderId: string;
  contractId: string;
  productId: string;
  departmentId: string;
  validUntil: string;
  vatRate: string;
  currency: string;
  exchangeRate: string;
  discountPercent: string;
  discountAmount: string;
  notes: string;
  lines: EditableLine[];
};

export type QuoteFormOptions = {
  customers: Array<{ id: string; name: string; customerNumber: string | null }>;
  contacts: Array<{ id: string; name: string; customerId: string; role?: string | null }>;
  workOrders: Array<{ id: string; title: string; reference: string }>;
  contracts: Array<{ id: string; title: string; customerId: string }>;
  products: Array<{ id: string; model: string; customerId: string }>;
  departments: Array<{ id: string; name: string }>;
  taxRates: Array<{ id: string; code: string; name: string; rate: string }>;
  currencies: Array<{
    code: string;
    name: string;
    symbol: string;
    decimals: number;
    exchangeRateToNok: string;
  }>;
  isAdmin: boolean;
};

export default async function QuoteForm({
  action,
  defaults,
  options,
  submitLabel,
  cancelHref,
}: {
  action: (formData: FormData) => Promise<void>;
  defaults: QuoteFormDefaults;
  options: QuoteFormOptions;
  submitLabel: string;
  cancelHref: string;
}) {
  const t = await getTranslations("common");

  return (
    <ValidatedForm action={action} className="space-y-4">
      {defaults.id ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("quotes.form.details")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label={t("quotes.form.title")} className="sm:col-span-2" required>
            <Input name="title" defaultValue={defaults.title} required maxLength={200} />
          </Field>
          <CustomerContactSelect
            customers={options.customers}
            defaultCustomerId={defaults.customerId}
            defaultContactId={defaults.contactId}
            initialContacts={options.contacts}
            labels={{
              customer: t("quotes.form.customer"),
              chooseCustomer: t("quotes.form.chooseCustomer"),
              contact: t("quotes.form.contact"),
              noContact: t("quotes.form.noContact"),
              loadingContacts: t("quotes.form.loadingContacts"),
              noContacts: t("quotes.form.noContacts"),
            }}
          />
          <Field label={t("quotes.form.workOrder")}>
            <Select name="workOrderId" defaultValue={defaults.workOrderId}>
              <option value="">{t("quotes.form.noWorkOrder")}</option>
              {options.workOrders.map((workOrder) => (
                <option key={workOrder.id} value={workOrder.id}>
                  {workOrder.reference} · {workOrder.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("quotes.form.contract")}>
            <Select name="contractId" defaultValue={defaults.contractId}>
              <option value="">{t("quotes.form.noContract")}</option>
              {options.contracts.map((contract) => (
                <option key={contract.id} value={contract.id}>
                  {contract.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("quotes.form.equipment")}>
            <Select name="productId" defaultValue={defaults.productId}>
              <option value="">{t("quotes.form.noEquipment")}</option>
              {options.products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.model}
                </option>
              ))}
            </Select>
          </Field>
          {options.isAdmin ? (
            <Field label={t("quotes.form.department")}>
              <Select name="departmentId" defaultValue={defaults.departmentId}>
                <option value="">{t("quotes.form.defaultDepartment")}</option>
                {options.departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label={t("quotes.form.validUntil")}>
            <Input type="date" name="validUntil" defaultValue={defaults.validUntil} />
          </Field>
          <Field label={t("quotes.form.vatRate")}>
            <Input
              type="number"
              name="vatRate"
              min="0"
              max="100"
              step="0.01"
              defaultValue={defaults.vatRate}
            />
          </Field>
          <Field label={t("quotes.form.currency")}>
            <Select name="currency" defaultValue={defaults.currency || "NOK"}>
              {options.currencies.length > 0 ? (
                options.currencies.map((currency) => (
                  <option key={currency.code} value={currency.code}>
                    {currency.code} – {currency.name}
                  </option>
                ))
              ) : (
                <option value="NOK">NOK – Norske kroner</option>
              )}
            </Select>
          </Field>
          <Field label={t("quotes.form.exchangeRate")} hint={t("quotes.form.exchangeRateHint")}>
            <Input
              type="number"
              name="exchangeRate"
              min="0"
              step="0.00000001"
              defaultValue={defaults.exchangeRate || "1"}
            />
          </Field>
          <Field label={t("quotes.form.discountPercent")}>
            <Input
              type="number"
              name="discountPercent"
              min="0"
              max="100"
              step="0.01"
              defaultValue={defaults.discountPercent || "0"}
            />
          </Field>
          <Field label={t("quotes.form.discountAmount")} hint={t("quotes.form.discountHint")}>
            <Input
              type="number"
              name="discountAmount"
              min="0"
              step="0.01"
              defaultValue={defaults.discountAmount || ""}
            />
          </Field>
          <Field label={t("quotes.form.notes")} className="sm:col-span-2">
            <Textarea name="notes" defaultValue={defaults.notes} rows={4} />
          </Field>
        </div>
      </Card>

      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("quotes.form.linesTitle")}
        </h2>
        <p className="mt-2 text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("quotes.form.linesHint")}
        </p>
        <div className="mt-3">
          <LineItemsEditor
            initialLines={defaults.lines}
            vatRate={defaults.vatRate}
            taxRates={options.taxRates}
            labels={{
              lineFormat: t("quotes.lines.line", { number: "§" }),
              description: t("quotes.lines.description"),
              quantity: t("quotes.lines.quantity"),
              unit: t("quotes.lines.unit"),
              unitPrice: t("quotes.lines.unitPrice"),
              vatRate: t("quotes.lines.vatRate"),
              discountPercent: t("quotes.lines.discountPercent"),
              discountAmount: t("quotes.lines.discountAmount"),
              add: t("quotes.lines.add"),
              remove: t("quotes.lines.remove"),
            }}
          />
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          className={buttonClassName({ variant: "primary" })}
          pendingLabel={t("quotes.form.saving")}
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
