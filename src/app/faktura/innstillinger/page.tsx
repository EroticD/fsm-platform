import Link from "next/link";
// i18n-ignore-file: eksempelverdier i plassholdere er ikke UI-tekst.
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { getBillingSettings } from "@/server/invoices";
import {
  ensureBillingDefaults,
  listCurrencies,
  listTaxRates,
} from "@/server/billing-config";
import {
  saveCurrencyAction,
  saveTaxRateAction,
  updateBillingSettingsAction,
} from "../actions";
import AccountingSettings from "@/components/accounting/AccountingSettings";

const NOTICE =
  "rounded-2xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-5 py-4 text-sm font-bold text-[var(--success-text,#283509)]";

export default async function BillingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{
    saved?: string;
    error?: string;
    taxSaved?: string;
    currencySaved?: string;
    accountingSaved?: string;
  }>;
}) {
  await requireModulePage("invoicing");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (user.role !== "ADMIN" || !hasPermission(user, "settings.manage")) redirect("/faktura");
  const t = await getTranslations("common");
  const params = await searchParams;
  await ensureBillingDefaults().catch(() => undefined);
  const [settings, taxRates, currencies] = await Promise.all([
    getBillingSettings(),
    listTaxRates().catch(() => []),
    listCurrencies().catch(() => []),
  ]);

  return (
    <PageShell size="narrow">
      <PageHeader
        title={t("invoicing.settings.title")}
        subtitle={t("invoicing.settings.subtitle")}
        icon={<Icon name="settings" className="h-5 w-5" />}
        actions={
          <Link
            href="/faktura"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("invoicing.settings.back")}
          </Link>
        }
      />
      {params.saved ? (
        <p role="status" className={NOTICE}>
          {t("invoicing.settings.saved")}
        </p>
      ) : null}
      {params.taxSaved ? (
        <p role="status" className={NOTICE}>
          {t("invoicing.settings.taxRateSaved")}
        </p>
      ) : null}
      {params.currencySaved ? (
        <p role="status" className={NOTICE}>
          {t("invoicing.settings.currencySaved")}
        </p>
      ) : null}
      {params.accountingSaved ? (
        <p role="status" className={NOTICE}>
          {t("invoicing.settings.saved")}
        </p>
      ) : null}
      {params.error ? <ErrorBanner message={t("invoicing.errors.generic")} /> : null}

      <Card as="section" className="p-4 sm:p-5">
        <form action={updateBillingSettingsAction} className="space-y-4">
          <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
            {t("invoicing.settings.title")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("invoicing.settings.vatRate")}>
              <Input name="vatRate" type="number" min="0" max="100" step="0.01" defaultValue={settings.vatRate.toFixed(2)} />
            </Field>
            <Field label={t("invoicing.settings.dueDays")}>
              <Input name="invoiceDueDays" type="number" min="0" max="365" defaultValue={settings.invoiceDueDays} />
            </Field>
            <Field label={t("invoicing.settings.validityDays")}>
              <Input name="quoteValidityDays" type="number" min="1" max="3650" defaultValue={settings.quoteValidityDays} />
            </Field>
            <Field label={t("invoicing.settings.tokenTtl")}>
              <Input name="approvalTokenTtlHours" type="number" min="1" max="720" defaultValue={settings.approvalTokenTtlHours} />
            </Field>
            <Field label={t("invoicing.settings.invoicePrefix")}>
              <Input name="invoicePrefix" maxLength={20} defaultValue={settings.invoicePrefix} />
            </Field>
            <Field label={t("invoicing.settings.creditPrefix")}>
              <Input name="creditNotePrefix" maxLength={20} defaultValue={settings.creditNotePrefix} />
            </Field>
          </div>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">{t("invoicing.settings.hint")}</p>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
            {t("invoicing.settings.nextNumber", {
              invoice: settings.nextInvoiceNumber,
              credit: settings.nextCreditNoteNumber,
            })}
          </p>

          <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 pt-2 text-[var(--ink,#101310)]">
            {t("invoicing.settings.dunningTitle")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("invoicing.settings.dunningEnabled")}>
              <Select name="dunningEnabled" defaultValue={settings.dunningEnabled ? "true" : "false"}>
                <option value="true">{t("invoicing.settings.enabled")}</option>
                <option value="false">{t("invoicing.settings.disabled")}</option>
              </Select>
            </Field>
            <Field label={t("invoicing.settings.firstReminderDays")}>
              <Input name="firstReminderDays" type="number" min="0" max="365" defaultValue={settings.firstReminderDays} />
            </Field>
            <Field label={t("invoicing.settings.secondReminderDays")}>
              <Input name="secondReminderDays" type="number" min="0" max="365" defaultValue={settings.secondReminderDays} />
            </Field>
            <Field label={t("invoicing.settings.collectionNoticeDays")}>
              <Input name="collectionNoticeDays" type="number" min="14" max="365" defaultValue={settings.collectionNoticeDays} />
            </Field>
            <Field label={t("invoicing.settings.reminderFee")}>
              <Input name="reminderFee" type="number" min="0" step="0.01" defaultValue={settings.reminderFee.toFixed(2)} />
            </Field>
            <Field label={t("invoicing.settings.lateInterestRate")}>
              <Input name="lateInterestRate" type="number" min="0" max="100" step="0.01" defaultValue={settings.lateInterestRate.toFixed(2)} />
            </Field>
          </div>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">{t("invoicing.settings.dunningHint")}</p>

          <SubmitButton className={buttonClassName({ variant: "primary" })} pendingLabel={t("invoicing.settings.saving")}>
            <Icon name="check" className="h-4 w-4" />
            {t("invoicing.settings.submit")}
          </SubmitButton>
        </form>
      </Card>

      <Card as="section" id="tax-rates" className="space-y-4 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("invoicing.settings.taxRatesTitle")}
        </h2>
        <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("invoicing.settings.taxRatesHint")}
        </p>
        <div className="space-y-3">
          {taxRates.map((rate) => (
            <form key={rate.id} action={saveTaxRateAction} className="grid gap-2 rounded-xl border border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
              <input type="hidden" name="id" value={rate.id} />
              <Field label={t("invoicing.settings.code")}>
                <Input name="code" defaultValue={rate.code} maxLength={20} />
              </Field>
              <Field label={t("invoicing.settings.name")} className="sm:col-span-2">
                <Input name="name" defaultValue={rate.name} maxLength={120} />
              </Field>
              <Field label={t("invoicing.settings.rate")}>
                <Input name="rate" type="number" min="0" max="100" step="0.01" defaultValue={rate.rate.toFixed(2)} />
              </Field>
              <Field label={t("invoicing.settings.vatCode")}>
                <Select name="vatCode" defaultValue={rate.vatCode}>
                  {["S", "E", "Z", "AE", "G", "K"].map((code) => (
                    <option key={code} value={code}>{code}</option>
                  ))}
                </Select>
              </Field>
              <Field label={t("invoicing.settings.externalCode")}>
                <Input name="externalCode" defaultValue={rate.externalCode ?? ""} maxLength={40} />
              </Field>
              <input type="hidden" name="countryCode" value={rate.countryCode} />
              <input type="hidden" name="sortOrder" value={rate.sortOrder} />
              <label className="type-ui flex items-center gap-2">
                <input type="checkbox" name="isDefault" defaultChecked={rate.isDefault} className="h-4 w-4" />
                {t("invoicing.settings.default")}
              </label>
              <label className="type-ui flex items-center gap-2">
                <input type="checkbox" name="active" defaultChecked={rate.active} className="h-4 w-4" />
                {t("invoicing.settings.active")}
              </label>
              <div className="sm:col-span-4 sm:flex sm:justify-end">
                <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })} pendingLabel={t("invoicing.settings.saving")}>
                  {t("invoicing.settings.saveTaxRate")}
                </SubmitButton>
              </div>
            </form>
          ))}
        </div>
        <form action={saveTaxRateAction} className="grid gap-2 rounded-xl border border-dashed border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
          <Field label={t("invoicing.settings.code")}>
            <Input name="code" placeholder="NO25" maxLength={20} required />
          </Field>
          <Field label={t("invoicing.settings.name")} className="sm:col-span-2">
            <Input name="name" maxLength={120} required />
          </Field>
          <Field label={t("invoicing.settings.rate")}>
            <Input name="rate" type="number" min="0" max="100" step="0.01" required />
          </Field>
          <Field label={t("invoicing.settings.vatCode")}>
            <Select name="vatCode" defaultValue="S">
              {["S", "E", "Z", "AE", "G", "K"].map((code) => (
                <option key={code} value={code}>{code}</option>
              ))}
            </Select>
          </Field>
          <Field label={t("invoicing.settings.externalCode")}>
            <Input name="externalCode" maxLength={40} />
          </Field>
          <input type="hidden" name="countryCode" value="NO" />
          <input type="hidden" name="sortOrder" value="99" />
          <label className="type-ui flex items-center gap-2">
            <input type="checkbox" name="active" defaultChecked className="h-4 w-4" />
            {t("invoicing.settings.active")}
          </label>
          <div className="sm:col-span-4 sm:flex sm:justify-end">
            <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })} pendingLabel={t("invoicing.settings.saving")}>
              {t("invoicing.settings.addTaxRate")}
            </SubmitButton>
          </div>
        </form>
      </Card>

      <Card as="section" id="currencies" className="space-y-4 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("invoicing.settings.currenciesTitle")}
        </h2>
        <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
          {t("invoicing.settings.currenciesHint")}
        </p>
        <div className="space-y-3">
          {currencies.map((currency) => (
            <form key={currency.code} action={saveCurrencyAction} className="grid gap-2 rounded-xl border border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
              <Field label={t("invoicing.settings.currencyCode")}>
                <Input name="code" defaultValue={currency.code} maxLength={3} />
              </Field>
              <Field label={t("invoicing.settings.name")} className="sm:col-span-2">
                <Input name="name" defaultValue={currency.name} maxLength={120} />
              </Field>
              <Field label={t("invoicing.settings.symbol")}>
                <Input name="symbol" defaultValue={currency.symbol} maxLength={10} />
              </Field>
              <Field label={t("invoicing.settings.exchangeRateToNok")}>
                <Input name="exchangeRateToNok" type="number" min="0.00000001" step="0.00000001" defaultValue={currency.exchangeRateToNok.toFixed(8)} />
              </Field>
              <Field label={t("invoicing.settings.decimals")}>
                <Input name="decimals" type="number" min="0" max="4" defaultValue={currency.decimals} />
              </Field>
              <input type="hidden" name="sortOrder" value={currency.sortOrder} />
              <label className="type-ui flex items-center gap-2">
                <input type="checkbox" name="active" defaultChecked={currency.active} className="h-4 w-4" />
                {t("invoicing.settings.active")}
              </label>
              <div className="sm:col-span-5 sm:flex sm:justify-end">
                <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })} pendingLabel={t("invoicing.settings.saving")}>
                  {t("invoicing.settings.saveCurrency")}
                </SubmitButton>
              </div>
            </form>
          ))}
        </div>
        <form action={saveCurrencyAction} className="grid gap-2 rounded-xl border border-dashed border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
          <Field label={t("invoicing.settings.currencyCode")}>
            <Input name="code" placeholder="EUR" maxLength={3} required />
          </Field>
          <Field label={t("invoicing.settings.name")} className="sm:col-span-2">
            <Input name="name" maxLength={120} required />
          </Field>
          <Field label={t("invoicing.settings.symbol")}>
            <Input name="symbol" maxLength={10} required />
          </Field>
          <Field label={t("invoicing.settings.exchangeRateToNok")}>
            <Input name="exchangeRateToNok" type="number" min="0.00000001" step="0.00000001" required />
          </Field>
          <Field label={t("invoicing.settings.decimals")}>
            <Input name="decimals" type="number" min="0" max="4" defaultValue={2} />
          </Field>
          <input type="hidden" name="sortOrder" value="99" />
          <label className="type-ui flex items-center gap-2">
            <input type="checkbox" name="active" defaultChecked className="h-4 w-4" />
            {t("invoicing.settings.active")}
          </label>
          <div className="sm:col-span-5 sm:flex sm:justify-end">
            <SubmitButton className={buttonClassName({ variant: "secondary", size: "sm" })} pendingLabel={t("invoicing.settings.saving")}>
              {t("invoicing.settings.addCurrency")}
            </SubmitButton>
          </div>
        </form>
      </Card>

      <AccountingSettings />
    </PageShell>
  );
}
