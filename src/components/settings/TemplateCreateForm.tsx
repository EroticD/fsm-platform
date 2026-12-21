"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import SubmitButton from "@/components/SubmitButton";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { buttonClassName } from "@/components/ui/Button";
import { TEMPLATE_CATEGORIES } from "@/lib/template-category";

export type HmsTypeOption = {
  value: string;
  label: string;
};

export default function TemplateCreateForm({
  createTemplate,
  hmsTypes,
}: {
  createTemplate: (formData: FormData) => Promise<void>;
  hmsTypes: HmsTypeOption[];
}) {
  const t = useTranslations("common");
  const [category, setCategory] = useState<(typeof TEMPLATE_CATEGORIES)[number]>(
    "SERVICE",
  );

  return (
    <form action={createTemplate} className="max-w-lg space-y-3">
      <Field label={t("settings.templates.titlePlaceholder")} required>
        <Input
          type="text"
          name="title"
          placeholder={t("settings.templates.titlePlaceholder")}
          required
        />
      </Field>
      <Field label={t("settings.templates.reportNamePlaceholder")}>
        <Input
          type="text"
          name="reportName"
          placeholder={t("settings.templates.reportNamePlaceholder")}
        />
      </Field>
      <Field label={t("settings.templates.descriptionPlaceholder")}>
        <Textarea
          name="description"
          rows={2}
          placeholder={t("settings.templates.descriptionPlaceholder")}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("settings.templates.category")}>
          <Select
            name="category"
            value={category}
            onChange={(event) =>
              setCategory(
                event.target.value as (typeof TEMPLATE_CATEGORIES)[number],
              )
            }
          >
            {TEMPLATE_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {t(`settings.templates.categories.${value}`)}
              </option>
            ))}
          </Select>
        </Field>

        {category === "HMS" && (
          <Field label={t("settings.templates.hmsType")} required>
            <Select name="hmsType" required defaultValue="">
              <option value="" disabled>
                {t("settings.templates.hmsTypePlaceholder")}
              </option>
              {hmsTypes.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--ink,#101310)]">
        <input type="hidden" name="requiresUnits" value="false" />
        <input
          type="checkbox"
          name="requiresUnits"
          value="true"
          defaultChecked
          className="h-4 w-4 rounded accent-[var(--ink,#101310)]"
        />
        {t("settings.templates.createRequiresUnits")}
      </label>
      <SubmitButton
        pendingLabel={t("settings.templates.createButton")}
        className={buttonClassName({ variant: "primary" })}
      >
        {t("settings.templates.createButton")}
      </SubmitButton>
    </form>
  );
}
