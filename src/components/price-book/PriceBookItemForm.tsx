import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import SubmitButton from "@/components/SubmitButton";
import { buttonClassName } from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { PRICE_BOOK_TIERS } from "@/lib/schemas/price-book";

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
        <Field label={t("priceBook.detail.itemLabel")} className="sm:col-span-2" required>
          <Input
            name="label"
            defaultValue={defaults.label}
            required
            maxLength={200}
          />
        </Field>
        <Field label={t("priceBook.detail.itemDescription")} className="sm:col-span-2">
          <Textarea
            name="description"
            defaultValue={defaults.description}
            rows={2}
            maxLength={2000}
          />
        </Field>
        <Field label={t("priceBook.detail.tier")}>
          <Select name="tier" defaultValue={defaults.tier}>
            {PRICE_BOOK_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {t(`priceBook.tiers.${tier}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("priceBook.detail.unit")}>
          <Input
            name="unit"
            defaultValue={defaults.unit}
            maxLength={120}
          />
        </Field>
        {canSeeCost ? (
          <Field label={t("priceBook.detail.costPrice")}>
            <Input
              type="number"
              inputMode="decimal"
              name="costPrice"
              min="0"
              step="0.01"
              defaultValue={defaults.costPrice}
            />
          </Field>
        ) : null}
        <Field label={t("priceBook.detail.salesPrice")} required>
          <Input
            type="number"
            inputMode="decimal"
            name="salesPrice"
            min="0"
            step="0.01"
            required
            defaultValue={defaults.salesPrice}
          />
        </Field>
        <Field label={t("priceBook.detail.quantity")} required>
          <Input
            type="number"
            inputMode="decimal"
            name="quantity"
            min="0"
            step="0.001"
            required
            defaultValue={defaults.quantity}
          />
        </Field>
        <Field label={t("priceBook.detail.sortOrder")}>
          <Input
            type="number"
            name="sortOrder"
            min="0"
            step="1"
            defaultValue={defaults.sortOrder}
          />
        </Field>
        <Field label={t("priceBook.detail.inventoryItem")} className="sm:col-span-2">
          <Select
            name="inventoryItemId"
            defaultValue={defaults.inventoryItemId}
          >
            <option value="">{t("priceBook.detail.noInventoryItem")}</option>
            {inventoryItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.sku} · {item.name} ({item.unit})
              </option>
            ))}
          </Select>
        </Field>
        <label className="type-ui flex items-center gap-2 sm:col-span-2">
          <input
            type="checkbox"
            name="included"
            value="true"
            defaultChecked={defaults.included}
            className="h-5 w-5"
          />
          <span>{t("priceBook.detail.included")}</span>
        </label>
      </div>
      <SubmitButton
        className={buttonClassName({ variant: "primary" })}
        pendingLabel={t("priceBook.form.saving")}
      >
        <Icon name="plus" className="h-4 w-4" />
        {submitLabel}
      </SubmitButton>
    </ValidatedForm>
  );
}
