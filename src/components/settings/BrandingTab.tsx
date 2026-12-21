// i18n-ignore-file: eksempelverdier i plassholdere er ikke UI-tekst.
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import BrandingLogoUpload from "@/components/BrandingLogoUpload";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { buttonClassName } from "@/components/ui/Button";
import type { SettingsOverviewData } from "@/server/settings";

type BrandingTabProps = {
  branding: SettingsOverviewData["branding"];
  error?: string;
  saveBranding: (formData: FormData) => Promise<void>;
};

export default async function BrandingTab({
  branding,
  error,
  saveBranding,
}: BrandingTabProps) {
  const t = await getTranslations("common");

  return (
    <Card as="section" className="p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
        <Icon name="image" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
        <h2 className="type-title-3 text-[var(--ink,#101310)]">
          {t("settings.branding.title")}
        </h2>
      </div>
      {error === "logo" && (
        <ErrorBanner
          className="mb-4"
          message={t("settings.branding.logoError")}
        />
      )}
      {error === "branding" && (
        <ErrorBanner
          className="mb-4"
          message={t("settings.branding.invalidError")}
        />
      )}
      <ValidatedForm action={saveBranding} className="max-w-2xl space-y-5">
        <Field
          id="branding-company-name"
          label={t("settings.branding.companyName")}
          required
        >
          <Input
            id="branding-company-name"
            type="text"
            name="companyName"
            defaultValue={branding?.companyName || ""}
            placeholder={t("settings.branding.companyNamePlaceholder")}
            required
          />
        </Field>
        <Field id="primaryColor" label={t("settings.branding.primaryColor")}>
          <div className="flex items-center gap-3">
            <input
              id="primaryColor"
              type="color"
              name="primaryColor"
              defaultValue={branding?.primaryColor || "#2563eb"}
              className="h-12 w-12 cursor-pointer rounded-lg border border-[var(--line,#dedcd1)] p-1"
            />
            <Input
              id="primaryColorHex"
              type="text"
              aria-label={t("settings.branding.primaryColor")}
              defaultValue={branding?.primaryColor || "#2563eb"}
              className="flex-1 bg-[var(--paper,#f2efe6)]"
              readOnly
            />
          </div>
        </Field>
        <div>
          <p className="type-eyebrow mb-1.5 text-[var(--ink,#101310)]">
            {t("settings.branding.logo")}
          </p>
          <BrandingLogoUpload initialUrl={branding?.logoUrl} />
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("settings.branding.logoHelp")}
          </p>
        </div>

        <div className="border-t border-[var(--line,#dedcd1)] pt-5">
          <h3 className="type-ui mb-3 text-[var(--ink,#101310)]">
            {t("settings.branding.sellerTitle")}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="branding-org-number" label={t("settings.branding.orgNumber")}>
              <Input
                id="branding-org-number"
                type="text"
                name="orgNumber"
                defaultValue={branding?.orgNumber || ""}
                placeholder="123 456 789 MVA"
                maxLength={30}
              />
            </Field>
            <Field id="branding-email" label={t("settings.branding.email")}>
              <Input
                id="branding-email"
                type="email"
                name="email"
                defaultValue={branding?.email || ""}
                maxLength={254}
              />
            </Field>
            <Field id="branding-phone" label={t("settings.branding.phone")}>
              <Input
                id="branding-phone"
                type="tel"
                name="phone"
                defaultValue={branding?.phone || ""}
                maxLength={40}
              />
            </Field>
            <Field id="branding-website" label={t("settings.branding.website")}>
              <Input
                id="branding-website"
                type="url"
                name="website"
                defaultValue={branding?.website || ""}
                placeholder="https://"
                maxLength={500}
              />
            </Field>
            <Field
              id="branding-address"
              label={t("settings.branding.address")}
              className="sm:col-span-2"
            >
              <Input
                id="branding-address"
                type="text"
                name="address"
                defaultValue={branding?.address || ""}
                maxLength={500}
              />
            </Field>
            <Field id="branding-postal-code" label={t("settings.branding.postalCode")}>
              <Input
                id="branding-postal-code"
                type="text"
                name="postalCode"
                defaultValue={branding?.postalCode || ""}
                maxLength={20}
              />
            </Field>
            <Field id="branding-city" label={t("settings.branding.city")}>
              <Input
                id="branding-city"
                type="text"
                name="city"
                defaultValue={branding?.city || ""}
                maxLength={120}
              />
            </Field>
            <Field id="branding-country" label={t("settings.branding.country")}>
              <Input
                id="branding-country"
                type="text"
                name="country"
                defaultValue={branding?.country || "NO"}
                maxLength={2}
              />
            </Field>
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
          <h3 className="type-ui mb-3 text-[var(--ink,#101310)]">
            {t("settings.branding.paymentTitle")}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="branding-bank-account" label={t("settings.branding.bankAccount")}>
              <Input
                id="branding-bank-account"
                type="text"
                name="bankAccount"
                defaultValue={branding?.bankAccount || ""}
                placeholder="1234.56.78903"
                maxLength={40}
              />
            </Field>
            <Field id="branding-bic" label={t("settings.branding.bic")}>
              <Input
                id="branding-bic"
                type="text"
                name="bic"
                defaultValue={branding?.bic || ""}
                maxLength={11}
              />
            </Field>
            <Field
              id="branding-iban"
              label={t("settings.branding.iban")}
              className="sm:col-span-2"
            >
              <Input
                id="branding-iban"
                type="text"
                name="iban"
                defaultValue={branding?.iban || ""}
                placeholder="NO93 8601 1117 947"
                maxLength={40}
              />
            </Field>
          </div>
        </div>

        <div className="border-t border-[var(--line,#dedcd1)] pt-5">
          <Field
            id="branding-invoice-footer"
            label={t("settings.branding.invoiceFooter")}
            hint={t("settings.branding.invoiceFooterHelp")}
          >
            <Textarea
              id="branding-invoice-footer"
              name="invoiceFooter"
              defaultValue={branding?.invoiceFooter || ""}
              rows={3}
              maxLength={2000}
            />
          </Field>
        </div>

        <SubmitButton
          pendingLabel={t("settings.branding.save")}
          className={buttonClassName({ variant: "primary" })}
        >
          {t("settings.branding.save")}
        </SubmitButton>
      </ValidatedForm>
    </Card>
  );
}
