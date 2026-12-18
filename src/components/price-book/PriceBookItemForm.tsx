import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import SubmitButton from "@/components/SubmitButton";
import { PRICE_BOOK_TIERS } from "@/lib/schemas/price-book";

const LABEL =
  "mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-[var(--ink,#101310)]";
const INPUT =
  "min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm";

export type PriceBookItemDefaults = {
  id?: string;
  tier: string;
  label: string;
  description: string;
  inventoryItemId: string;
  unit: string;
  costPrice: string;
  salesPrice: string;
  quantity: string;
  included: boolean;
  sortOrder: string;
};

export type InventoryOption = {
  id: string;
  sku: string;
  name: string;
  unit: string;
};

export default async function PriceBookItemForm({
  action,
  priceBookId,
  defaults,
  inventoryItems,
  submitLabel,
  canSeeCost = true,
}: {
  action: (formData: FormData) => Promise<void>;
  priceBookId: string;
  defaults: PriceBookItemDefaults;
  inventoryItems: InventoryOption[];
  submitLabel: string;
  canSeeCost?: boolean;
}) {
  const t = await getTranslations("common");

  return (
    <ValidatedForm action={action} className="space-y-3">
      <input type="hidden" name="priceBookId" value={priceBookId} />
      {defaults.id ? (
        <input type="hidden" name="id" value={defaults.id} />
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="sm:col-span-2">
          <span className={LABEL}>{t("priceBook.detail.itemLabel")}</span>
          <input
            name="label"
            defaultValue={defaults.label}
            required
            maxLength={200}
            className={INPUT}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={LABEL}>{t("priceBook.detail.itemDescription")}</span>
          <textarea
            name="description"
            defaultValue={defaults.description}
            rows={2}
            maxLength={2000}
            className={INPUT}
          />
        </label>
        <label>
          <span className={LABEL}>{t("priceBook.detail.tier")}</span>
          <select name="tier" defaultValue={defaults.tier} className={INPUT}>
            {PRICE_BOOK_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {t(`priceBook.tiers.${tier}`)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={LABEL}>{t("priceBook.detail.unit")}</span>
          <input
            name="unit"
            defaultValue={defaults.unit}
            maxLength={120}
            className={INPUT}
          />
        </label>
        {canSeeCost ? (
          <label>
            <span className={LABEL}>{t("priceBook.detail.costPrice")}</span>
            <input
              type="number"
              inputMode="decimal"
              name="costPrice"
              min="0"
              step="0.01"
              defaultValue={defaults.costPrice}
              className={INPUT}
            />
          </label>
        ) : null}
        <label>
          <span className={LABEL}>{t("priceBook.detail.salesPrice")}</span>
          <input
            type="number"
            inputMode="decimal"
            name="salesPrice"
            min="0"
            step="0.01"
            required
            defaultValue={defaults.salesPrice}
            className={INPUT}
          />
        </label>
        <label>
          <span className={LABEL}>{t("priceBook.detail.quantity")}</span>
          <input
            type="number"
            inputMode="decimal"
            name="quantity"
            min="0"
            step="0.001"
            required
            defaultValue={defaults.quantity}
            className={INPUT}
          />
        </label>
        <label>
          <span className={LABEL}>{t("priceBook.detail.sortOrder")}</span>
          <input
            type="number"
            name="sortOrder"
            min="0"
            step="1"
            defaultValue={defaults.sortOrder}
            className={INPUT}
          />
        </label>
        <label className="sm:col-span-2">
          <span className={LABEL}>
            {t("priceBook.detail.inventoryItem")}
          </span>
          <select
            name="inventoryItemId"
            defaultValue={defaults.inventoryItemId}
            className={INPUT}
          >
            <option value="">{t("priceBook.detail.noInventoryItem")}</option>
            {inventoryItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} · {item.name} ({item.unit})
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 sm:col-span-2">
          <input
            type="checkbox"
            name="included"
            value="true"
            defaultChecked={defaults.included}
            className="h-5 w-5"
          />
          <span className="text-sm font-bold">
            {t("priceBook.detail.included")}
          </span>
        </label>
      </div>
      <SubmitButton
        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
        pendingLabel={t("priceBook.form.saving")}
      >
        <Icon name="plus" className="h-4 w-4" />
        {submitLabel}
      </SubmitButton>
    </ValidatedForm>
  );
}
