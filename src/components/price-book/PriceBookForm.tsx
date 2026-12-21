import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";

export type PriceBookFormDefaults = {
  id?: string;
  name: string;
  description: string;
  currency: string;
  isActive: boolean;
  validFrom: string;
  validTo: string;
};

export default async function PriceBookForm({
  action,
  defaults,
  submitLabel,
  cancelHref,
}: {
  action: (formData: FormData) => Promise<void>;
  defaults: PriceBookFormDefaults;
  submitLabel: string;
  cancelHref?: string;
}) {
  const t = await getTranslations("common");

  return (
    <ValidatedForm action={action} className="space-y-4">
      {defaults.id ? (
        <input type="hidden" name="id" value={defaults.id} />
      ) : null}
      <Card as="section" className="min-w-0 p-4 sm:p-5">
        <h2 className="type-eyebrow border-b border-[var(--line,#dedcd1)] pb-2 text-[var(--ink,#101310)]">
          {t("priceBook.form.details")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label={t("priceBook.form.name")} className="sm:col-span-2" required>
            <Input
              name="name"
              defaultValue={defaults.name}
              required
              maxLength={200}
            />
          </Field>
          <Field label={t("priceBook.form.description")} className="sm:col-span-2">
            <Textarea
              name="description"
              defaultValue={defaults.description}
              rows={3}
              maxLength={2000}
            />
          </Field>
          <Field label={t("priceBook.form.currency")} required>
            <Input
              name="currency"
              defaultValue={defaults.currency}
              required
              maxLength={3}
              pattern="[A-Za-z]{3}"
            />
          </Field>
          <Field label={t("priceBook.form.status")}>
            <Select
              name="isActive"
              defaultValue={defaults.isActive ? "true" : "false"}
            >
              <option value="true">{t("priceBook.form.activeOption")}</option>
              <option value="false">{t("priceBook.form.inactiveOption")}</option>
            </Select>
          </Field>
          <Field label={t("priceBook.form.validFrom")}>
            <Input
              type="date"
              name="validFrom"
              defaultValue={defaults.validFrom}
            />
          </Field>
          <Field label={t("priceBook.form.validTo")}>
            <Input
              type="date"
              name="validTo"
              defaultValue={defaults.validTo}
            />
          </Field>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          className={buttonClassName({ variant: "primary" })}
          pendingLabel={t("priceBook.form.saving")}
        >
          <Icon name="check" className="h-4 w-4" />
          {submitLabel}
        </SubmitButton>
        {cancelHref ? (
          <Link
            href={cancelHref}
            className={buttonClassName({ variant: "secondary" })}
          >
            {t("priceBook.form.cancel")}
          </Link>
        ) : null}
      </div>
    </ValidatedForm>
  );
}
