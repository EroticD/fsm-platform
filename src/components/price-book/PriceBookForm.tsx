import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import SubmitButton from "@/components/SubmitButton";

const LABEL =
  "mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-[var(--ink,#101310)]";
const INPUT =
  "min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm";
const CARD = "office-card min-w-0 p-4 sm:p-5";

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
      <section className={CARD}>
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("priceBook.form.details")}
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className={LABEL}>{t("priceBook.form.name")}</span>
            <input
              name="name"
              defaultValue={defaults.name}
              required
              maxLength={200}
              className={INPUT}
            />
          </label>
          <label className="sm:col-span-2">
            <span className={LABEL}>{t("priceBook.form.description")}</span>
            <textarea
              name="description"
              defaultValue={defaults.description}
              rows={3}
              maxLength={2000}
              className={INPUT}
            />
          </label>
          <label>
            <span className={LABEL}>{t("priceBook.form.currency")}</span>
            <input
              name="currency"
              defaultValue={defaults.currency}
              required
              maxLength={3}
              pattern="[A-Za-z]{3}"
              className={INPUT}
            />
          </label>
          <label>
            <span className={LABEL}>{t("priceBook.form.status")}</span>
            <select
              name="isActive"
              defaultValue={defaults.isActive ? "true" : "false"}
              className={INPUT}
            >
              <option value="true">{t("priceBook.form.activeOption")}</option>
              <option value="false">{t("priceBook.form.inactiveOption")}</option>
            </select>
          </label>
          <label>
            <span className={LABEL}>{t("priceBook.form.validFrom")}</span>
            <input
              type="date"
              name="validFrom"
              defaultValue={defaults.validFrom}
              className={INPUT}
            />
          </label>
          <label>
            <span className={LABEL}>{t("priceBook.form.validTo")}</span>
            <input
              type="date"
              name="validTo"
              defaultValue={defaults.validTo}
              className={INPUT}
            />
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
          pendingLabel={t("priceBook.form.saving")}
        >
          <Icon name="check" className="h-4 w-4" />
          {submitLabel}
        </SubmitButton>
        {cancelHref ? (
          <Link
            href={cancelHref}
            className="inline-flex min-h-11 items-center justify-center rounded-[10px] border border-[var(--line,#dedcd1)] px-4 py-2 text-xs font-bold"
          >
            {t("priceBook.form.cancel")}
          </Link>
        ) : null}
      </div>
    </ValidatedForm>
  );
}
