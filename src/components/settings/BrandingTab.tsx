// i18n-ignore-file: eksempelverdier i plassholdere er ikke UI-tekst.
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import BrandingLogoUpload from "@/components/BrandingLogoUpload";
import ValidatedForm from "@/components/forms/ValidatedForm";
import { controlClassName } from "@/components/ui/controlStyles";
import type { SettingsOverviewData } from "@/server/settings";

type BrandingTabProps = {
  branding: SettingsOverviewData["branding"];
  error?: string;
  saveBranding: (formData: FormData) => Promise<void>;
};

const FIELD = controlClassName("min-h-11 text-sm font-medium");
const LABEL =
  "mb-1 block text-xs font-bold uppercase tracking-[0.08em] text-[var(--muted,#62685f)]";
const SIGNAL_BUTTON =
  "signal-button text-xs shadow-[2px_2px_0_var(--ink,#101310)] hover:shadow-[1px_1px_0_var(--ink,#101310)]";

export default async function BrandingTab({
  branding,
  error,
  saveBranding,
}: BrandingTabProps) {
  const t = await getTranslations("common");

  return (
    <section className="office-card p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
        <Icon name="image" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
        <h2 className="text-base font-extrabold text-[var(--ink,#101310)]">
          {t("settings.branding.title")}
        </h2>
      </div>
      {error === "logo" && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--risk,#f04427)] bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm font-bold text-[var(--risk-text,#b42318)]">
          <Icon name="alert" className="h-4 w-4 shrink-0" />
          {t("settings.branding.logoError")}
        </div>
      )}
      {error === "branding" && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--risk,#f04427)] bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm font-bold text-[var(--risk-text,#b42318)]">
          <Icon name="alert" className="h-4 w-4 shrink-0" />
          {t("settings.branding.invalidError")}
        </div>
      )}
      <ValidatedForm action={saveBranding} className="max-w-2xl space-y-5">
        <div>
          <label htmlFor="branding-company-name" className={LABEL}>
            {t("settings.branding.companyName")}
          </label>
          <input
            id="branding-company-name"
            type="text"
            name="companyName"
            defaultValue={branding?.companyName || ""}
            placeholder={t("settings.branding.companyNamePlaceholder")}
            required
            className={FIELD}
          />
        </div>
        <div>
          <label htmlFor="primaryColor" className={LABEL}>
            {t("settings.branding.primaryColor")}
          </label>
          <div className="flex items-center gap-3">
            <input
              id="primaryColor"
              type="color"
              name="primaryColor"
              defaultValue={branding?.primaryColor || "#2563eb"}
              className="h-12 w-12 cursor-pointer rounded-lg border border-[var(--line,#dedcd1)] p-1"
            />
            <input
              id="primaryColorHex"
              type="text"
              aria-label={t("settings.branding.primaryColor")}
              defaultValue={branding?.primaryColor || "#2563eb"}
              className={controlClassName("min-h-11 flex-1 bg-[var(--paper,#f2efe6)] text-sm font-medium")}
              readOnly
            />
          </div>
        </div>
        <div>
          <p className={LABEL}>{t("settings.branding.logo")}</p>
          <BrandingLogoUpload initialUrl={branding?.logoUrl} />
          <p className="mt-1 text-xs text-[var(--muted,#62685f)]">
            {t("settings.branding.logoHelp")}
          </p>
        </div>

        <div className="border-t border-[var(--line,#dedcd1)] pt-5">
          <h3 className="mb-3 text-sm font-extrabold text-[var(--ink,#101310)]">
            {t("settings.branding.sellerTitle")}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="branding-org-number" className={LABEL}>
                {t("settings.branding.orgNumber")}
              </label>
              <input
                id="branding-org-number"
                type="text"
                name="orgNumber"
                defaultValue={branding?.orgNumber || ""}
                placeholder="123 456 789 MVA"
                maxLength={30}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-email" className={LABEL}>
                {t("settings.branding.email")}
              </label>
              <input
                id="branding-email"
                type="email"
                name="email"
                defaultValue={branding?.email || ""}
                maxLength={254}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-phone" className={LABEL}>
                {t("settings.branding.phone")}
              </label>
              <input
                id="branding-phone"
                type="tel"
                name="phone"
                defaultValue={branding?.phone || ""}
                maxLength={40}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-website" className={LABEL}>
                {t("settings.branding.website")}
              </label>
              <input
                id="branding-website"
                type="url"
                name="website"
                defaultValue={branding?.website || ""}
                placeholder="https://"
                maxLength={500}
                className={FIELD}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="branding-address" className={LABEL}>
                {t("settings.branding.address")}
              </label>
              <input
                id="branding-address"
                type="text"
                name="address"
                defaultValue={branding?.address || ""}
                maxLength={500}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-postal-code" className={LABEL}>
                {t("settings.branding.postalCode")}
              </label>
              <input
                id="branding-postal-code"
                type="text"
                name="postalCode"
                defaultValue={branding?.postalCode || ""}
                maxLength={20}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-city" className={LABEL}>
                {t("settings.branding.city")}
              </label>
              <input
                id="branding-city"
                type="text"
                name="city"
                defaultValue={branding?.city || ""}
                maxLength={120}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-country" className={LABEL}>
                {t("settings.branding.country")}
              </label>
              <input
                id="branding-country"
                type="text"
                name="country"
                defaultValue={branding?.country || "NO"}
                maxLength={2}
                className={FIELD}
              />
            </div>
            <div className="flex items-end">
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                <input type="hidden" name="vatRegistered" value="false" />
                <input
                  id="branding-vat-registered"
                  type="checkbox"
                  name="vatRegistered"
                  value="true"
                  defaultChecked={branding?.vatRegistered ?? true}
                  className="h-5 w-5"
                />
                {t("settings.branding.vatRegistered")}
              </label>
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--line,#dedcd1)] pt-5">
          <h3 className="mb-3 text-sm font-extrabold text-[var(--ink,#101310)]">
            {t("settings.branding.paymentTitle")}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="branding-bank-account" className={LABEL}>
                {t("settings.branding.bankAccount")}
              </label>
              <input
                id="branding-bank-account"
                type="text"
                name="bankAccount"
                defaultValue={branding?.bankAccount || ""}
                placeholder="1234.56.78903"
                maxLength={40}
                className={FIELD}
              />
            </div>
            <div>
              <label htmlFor="branding-bic" className={LABEL}>
                {t("settings.branding.bic")}
              </label>
              <input
                id="branding-bic"
                type="text"
                name="bic"
                defaultValue={branding?.bic || ""}
                maxLength={11}
                className={FIELD}
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="branding-iban" className={LABEL}>
                {t("settings.branding.iban")}
              </label>
              <input
                id="branding-iban"
                type="text"
                name="iban"
                defaultValue={branding?.iban || ""}
                placeholder="NO93 8601 1117 947"
                maxLength={40}
                className={FIELD}
              />
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--line,#dedcd1)] pt-5">
          <label htmlFor="branding-invoice-footer" className={LABEL}>
            {t("settings.branding.invoiceFooter")}
          </label>
          <textarea
            id="branding-invoice-footer"
            name="invoiceFooter"
            defaultValue={branding?.invoiceFooter || ""}
            rows={3}
            maxLength={2000}
            className={FIELD}
          />
          <p className="mt-1 text-xs text-[var(--muted,#62685f)]">
            {t("settings.branding.invoiceFooterHelp")}
          </p>
        </div>

        <button type="submit" className={SIGNAL_BUTTON}>
          {t("settings.branding.save")}
        </button>
      </ValidatedForm>
    </section>
  );
}
