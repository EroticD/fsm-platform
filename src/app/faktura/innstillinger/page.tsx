import Link from "next/link";
// i18n-ignore-file: eksempelverdier i plassholdere er ikke UI-tekst.
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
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

const LABEL = "mb-1 block text-xs font-bold uppercase tracking-[0.12em]";
const INPUT = "min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm";
const CARD = "office-card space-y-4 p-4 sm:p-5";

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
    <div className="office-app office-page">
      <div className="mx-auto max-w-3xl space-y-4">
        <PageHeader
          title={t("invoicing.settings.title")}
          subtitle={t("invoicing.settings.subtitle")}
          icon={<Icon name="settings" className="h-5 w-5" />}
          actions={
            <Link href="/faktura" className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold">
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("invoicing.settings.back")}
            </Link>
          }
        />
        {params.saved ? (
          <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
            {t("invoicing.settings.saved")}
          </p>
        ) : null}
        {params.taxSaved ? (
          <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
            {t("invoicing.settings.taxRateSaved")}
          </p>
        ) : null}
        {params.currencySaved ? (
          <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
            {t("invoicing.settings.currencySaved")}
          </p>
        ) : null}
        {params.accountingSaved ? (
          <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
            {t("invoicing.settings.saved")}
          </p>
        ) : null}
        {params.error ? <ErrorBanner message={t("invoicing.errors.generic")} /> : null}

        <form action={updateBillingSettingsAction} className={CARD}>
          <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
            {t("invoicing.settings.title")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={LABEL}>{t("invoicing.settings.vatRate")}</span>
              <input name="vatRate" type="number" min="0" max="100" step="0.01" defaultValue={settings.vatRate.toFixed(2)} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.dueDays")}</span>
              <input name="invoiceDueDays" type="number" min="0" max="365" defaultValue={settings.invoiceDueDays} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.validityDays")}</span>
              <input name="quoteValidityDays" type="number" min="1" max="3650" defaultValue={settings.quoteValidityDays} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.tokenTtl")}</span>
              <input name="approvalTokenTtlHours" type="number" min="1" max="720" defaultValue={settings.approvalTokenTtlHours} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.invoicePrefix")}</span>
              <input name="invoicePrefix" maxLength={20} defaultValue={settings.invoicePrefix} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.creditPrefix")}</span>
              <input name="creditNotePrefix" maxLength={20} defaultValue={settings.creditNotePrefix} className={INPUT} />
            </label>
          </div>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">{t("invoicing.settings.hint")}</p>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
            {t("invoicing.settings.nextNumber", {
              invoice: settings.nextInvoiceNumber,
              credit: settings.nextCreditNoteNumber,
            })}
          </p>

          <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 pt-2 text-xs font-black uppercase tracking-[0.12em]">
            {t("invoicing.settings.dunningTitle")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={LABEL}>{t("invoicing.settings.dunningEnabled")}</span>
              <select name="dunningEnabled" defaultValue={settings.dunningEnabled ? "true" : "false"} className={INPUT}>
                <option value="true">{t("invoicing.settings.enabled")}</option>
                <option value="false">{t("invoicing.settings.disabled")}</option>
              </select>
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.firstReminderDays")}</span>
              <input name="firstReminderDays" type="number" min="0" max="365" defaultValue={settings.firstReminderDays} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.secondReminderDays")}</span>
              <input name="secondReminderDays" type="number" min="0" max="365" defaultValue={settings.secondReminderDays} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.collectionNoticeDays")}</span>
              <input name="collectionNoticeDays" type="number" min="14" max="365" defaultValue={settings.collectionNoticeDays} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.reminderFee")}</span>
              <input name="reminderFee" type="number" min="0" step="0.01" defaultValue={settings.reminderFee.toFixed(2)} className={INPUT} />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.lateInterestRate")}</span>
              <input name="lateInterestRate" type="number" min="0" max="100" step="0.01" defaultValue={settings.lateInterestRate.toFixed(2)} className={INPUT} />
            </label>
          </div>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">{t("invoicing.settings.dunningHint")}</p>

          <SubmitButton className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]" pendingLabel={t("invoicing.settings.saving")}>
            <Icon name="check" className="h-4 w-4" />
            {t("invoicing.settings.submit")}
          </SubmitButton>
        </form>

        <section id="tax-rates" className={CARD}>
          <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
            {t("invoicing.settings.taxRatesTitle")}
          </h2>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
            {t("invoicing.settings.taxRatesHint")}
          </p>
          <div className="space-y-3">
            {taxRates.map((rate) => (
              <form key={rate.id} action={saveTaxRateAction} className="grid gap-2 rounded-xl border border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
                <input type="hidden" name="id" value={rate.id} />
                <label>
                  <span className={LABEL}>{t("invoicing.settings.code")}</span>
                  <input name="code" defaultValue={rate.code} maxLength={20} className={INPUT} />
                </label>
                <label className="sm:col-span-2">
                  <span className={LABEL}>{t("invoicing.settings.name")}</span>
                  <input name="name" defaultValue={rate.name} maxLength={120} className={INPUT} />
                </label>
                <label>
                  <span className={LABEL}>{t("invoicing.settings.rate")}</span>
                  <input name="rate" type="number" min="0" max="100" step="0.01" defaultValue={rate.rate.toFixed(2)} className={INPUT} />
                </label>
                <label>
                  <span className={LABEL}>{t("invoicing.settings.vatCode")}</span>
                  <select name="vatCode" defaultValue={rate.vatCode} className={INPUT}>
                    {["S", "E", "Z", "AE", "G", "K"].map((code) => (
                      <option key={code} value={code}>{code}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className={LABEL}>{t("invoicing.settings.externalCode")}</span>
                  <input name="externalCode" defaultValue={rate.externalCode ?? ""} maxLength={40} className={INPUT} />
                </label>
                <input type="hidden" name="countryCode" value={rate.countryCode} />
                <input type="hidden" name="sortOrder" value={rate.sortOrder} />
                <label className="flex items-center gap-2 text-xs font-bold">
                  <input type="checkbox" name="isDefault" defaultChecked={rate.isDefault} className="h-4 w-4" />
                  {t("invoicing.settings.default")}
                </label>
                <label className="flex items-center gap-2 text-xs font-bold">
                  <input type="checkbox" name="active" defaultChecked={rate.active} className="h-4 w-4" />
                  {t("invoicing.settings.active")}
                </label>
                <div className="sm:col-span-4 sm:flex sm:justify-end">
                  <SubmitButton className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-1.5 text-xs font-bold" pendingLabel={t("invoicing.settings.saving")}>
                    {t("invoicing.settings.saveTaxRate")}
                  </SubmitButton>
                </div>
              </form>
            ))}
          </div>
          <form action={saveTaxRateAction} className="grid gap-2 rounded-xl border border-dashed border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
            <label>
              <span className={LABEL}>{t("invoicing.settings.code")}</span>
              <input name="code" placeholder="NO25" maxLength={20} className={INPUT} required />
            </label>
            <label className="sm:col-span-2">
              <span className={LABEL}>{t("invoicing.settings.name")}</span>
              <input name="name" maxLength={120} className={INPUT} required />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.rate")}</span>
              <input name="rate" type="number" min="0" max="100" step="0.01" className={INPUT} required />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.vatCode")}</span>
              <select name="vatCode" defaultValue="S" className={INPUT}>
                {["S", "E", "Z", "AE", "G", "K"].map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.externalCode")}</span>
              <input name="externalCode" maxLength={40} className={INPUT} />
            </label>
            <input type="hidden" name="countryCode" value="NO" />
            <input type="hidden" name="sortOrder" value="99" />
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" name="active" defaultChecked className="h-4 w-4" />
              {t("invoicing.settings.active")}
            </label>
            <div className="sm:col-span-4 sm:flex sm:justify-end">
              <SubmitButton className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-3 py-1.5 text-xs font-bold text-[var(--paper,#f2efe6)]" pendingLabel={t("invoicing.settings.saving")}>
                {t("invoicing.settings.addTaxRate")}
              </SubmitButton>
            </div>
          </form>
        </section>

        <section id="currencies" className={CARD}>
          <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
            {t("invoicing.settings.currenciesTitle")}
          </h2>
          <p className="text-xs leading-5 text-[var(--muted,#62685f)]">
            {t("invoicing.settings.currenciesHint")}
          </p>
          <div className="space-y-3">
            {currencies.map((currency) => (
              <form key={currency.code} action={saveCurrencyAction} className="grid gap-2 rounded-xl border border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
                <label>
                  <span className={LABEL}>{t("invoicing.settings.currencyCode")}</span>
                  <input name="code" defaultValue={currency.code} maxLength={3} className={INPUT} />
                </label>
                <label className="sm:col-span-2">
                  <span className={LABEL}>{t("invoicing.settings.name")}</span>
                  <input name="name" defaultValue={currency.name} maxLength={120} className={INPUT} />
                </label>
                <label>
                  <span className={LABEL}>{t("invoicing.settings.symbol")}</span>
                  <input name="symbol" defaultValue={currency.symbol} maxLength={10} className={INPUT} />
                </label>
                <label>
                  <span className={LABEL}>{t("invoicing.settings.exchangeRateToNok")}</span>
                  <input name="exchangeRateToNok" type="number" min="0.00000001" step="0.00000001" defaultValue={currency.exchangeRateToNok.toFixed(8)} className={INPUT} />
                </label>
                <label>
                  <span className={LABEL}>{t("invoicing.settings.decimals")}</span>
                  <input name="decimals" type="number" min="0" max="4" defaultValue={currency.decimals} className={INPUT} />
                </label>
                <input type="hidden" name="sortOrder" value={currency.sortOrder} />
                <label className="flex items-center gap-2 text-xs font-bold">
                  <input type="checkbox" name="active" defaultChecked={currency.active} className="h-4 w-4" />
                  {t("invoicing.settings.active")}
                </label>
                <div className="sm:col-span-5 sm:flex sm:justify-end">
                  <SubmitButton className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-1.5 text-xs font-bold" pendingLabel={t("invoicing.settings.saving")}>
                    {t("invoicing.settings.saveCurrency")}
                  </SubmitButton>
                </div>
              </form>
            ))}
          </div>
          <form action={saveCurrencyAction} className="grid gap-2 rounded-xl border border-dashed border-[var(--line,#dedcd1)] p-3 sm:grid-cols-6 sm:items-end">
            <label>
              <span className={LABEL}>{t("invoicing.settings.currencyCode")}</span>
              <input name="code" placeholder="EUR" maxLength={3} className={INPUT} required />
            </label>
            <label className="sm:col-span-2">
              <span className={LABEL}>{t("invoicing.settings.name")}</span>
              <input name="name" maxLength={120} className={INPUT} required />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.symbol")}</span>
              <input name="symbol" maxLength={10} className={INPUT} required />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.exchangeRateToNok")}</span>
              <input name="exchangeRateToNok" type="number" min="0.00000001" step="0.00000001" className={INPUT} required />
            </label>
            <label>
              <span className={LABEL}>{t("invoicing.settings.decimals")}</span>
              <input name="decimals" type="number" min="0" max="4" defaultValue={2} className={INPUT} />
            </label>
            <input type="hidden" name="sortOrder" value="99" />
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" name="active" defaultChecked className="h-4 w-4" />
              {t("invoicing.settings.active")}
            </label>
            <div className="sm:col-span-5 sm:flex sm:justify-end">
              <SubmitButton className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-3 py-1.5 text-xs font-bold text-[var(--paper,#f2efe6)]" pendingLabel={t("invoicing.settings.saving")}>
                {t("invoicing.settings.addCurrency")}
              </SubmitButton>
            </div>
          </form>
        </section>

        <AccountingSettings />
      </div>
    </div>
  );
}
