"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import Button, { buttonClassName } from "@/components/ui/Button";
import EmptyState from "@/components/EmptyState";
import SubmitButton from "@/components/SubmitButton";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import { STATUS_DEFAULT_COMMENT_OPTIONS, STATUS_DEFAULT_OPTIONS } from "@/lib/report-answers";

export type FieldType =
  | "TEXT"
  | "TEXTAREA"
  | "CHECKBOX"
  | "SELECT"
  | "STATUS"
  | "NUMBER"
  | "SIGNATURE"
  | "IMAGE"
  | "DATE";

export interface FormField {
  id: string;
  type: FieldType;
  label: string;
  required: boolean;
  options?: string[]; // For SELECT og STATUS
  /** For STATUS: valgene som krever at montøren skriver en kommentar. */
  commentOptions?: string[];
  /**
   * NUMBER-felt som skal skrives til enhetenes målerhistorikk når rapporten
   * sendes inn (timeteller, sykluser, kilometer). Én måling per enhet.
   */
  meterReading?: boolean;
  // IFTTT (Conditional Logic)
  conditionalFieldId?: string; // Hvilket felt må trigge dette?
  conditionalValue?: string;   // Hvilken verdi må det feltet ha for at dette skal vises?
}

const FIELD_TYPES: FieldType[] = [
  "CHECKBOX",
  "TEXT",
  "TEXTAREA",
  "SELECT",
  "STATUS",
  "NUMBER",
  "IMAGE",
  "DATE",
  "SIGNATURE",
];

/** Lager en kort, tilfeldig id for et nytt skjemafelt. */
function createFieldId(): string {
  return Math.random().toString(36).substring(2, 9);
}

export default function TemplateBuilder({ 
  initialTitle, 
  initialReportName = "",
  initialDescription = "",
  initialCategory = "SERVICE",
  initialHmsType = "",
  initialRequiresUnits = true,
  hmsTypes = [],
  initialFieldsJson, 
  saveAction,
  templateId,
}: { 
  initialTitle: string; 
  initialReportName?: string;
  initialDescription?: string;
  initialCategory?: "SERVICE" | "HMS";
  initialHmsType?: string;
  initialRequiresUnits?: boolean;
  hmsTypes?: Array<{ value: string; label: string }>;
  initialFieldsJson: string; 
  saveAction: (formData: FormData) => Promise<void> | void;
  templateId: string;
}) {
  const t = useTranslations("common");
  const idPrefix = useId();
  const [title, setTitle] = useState(initialTitle);
  const [reportName, setReportName] = useState(initialReportName);
  const [description, setDescription] = useState(initialDescription);
  const [category, setCategory] = useState<"SERVICE" | "HMS">(initialCategory);
  const [hmsType, setHmsType] = useState(initialHmsType);
  const [requiresUnits, setRequiresUnits] = useState(initialRequiresUnits);
  
  const [fields, setFields] = useState<FormField[]>(() => {
    try {
      const parsed = JSON.parse(initialFieldsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const addField = (type: FieldType) => {
    const newField: FormField = {
      id: createFieldId(),
      type,
      label: "",
      required: false,
      options:
        type === "SELECT"
          ? [t("settings.templateBuilder.options.one"), t("settings.templateBuilder.options.two")]
          : type === "STATUS"
            ? [...STATUS_DEFAULT_OPTIONS]
            : undefined,
      commentOptions: type === "STATUS" ? [...STATUS_DEFAULT_COMMENT_OPTIONS] : undefined,
    };
    setFields([...fields, newField]);
  };

  const updateField = (id: string, updates: Partial<FormField>) => {
    setFields(fields.map(f => f.id === id ? { ...f, ...updates } : f));
  };

  const removeField = (id: string) => {
    setFields(fields.filter(f => f.id !== id));
  };

  const moveField = (index: number, direction: "UP" | "DOWN") => {
    if (direction === "UP" && index > 0) {
      const newFields = [...fields];
      [newFields[index - 1], newFields[index]] = [newFields[index], newFields[index - 1]];
      setFields(newFields);
    } else if (direction === "DOWN" && index < fields.length - 1) {
      const newFields = [...fields];
      [newFields[index + 1], newFields[index]] = [newFields[index], newFields[index + 1]];
      setFields(newFields);
    }
  };

  const updateOptions = (id: string, optionsString: string) => {
    const options = optionsString.split(",").map(o => o.trim()).filter(Boolean);
    updateField(id, { options });
  };

  return (
    <form action={saveAction} className="office-card space-y-8 p-5 sm:p-6">
      
      <input type="hidden" name="fieldsJson" value={JSON.stringify(fields)} />
      <input type="hidden" name="id" value={templateId} />
      <input type="hidden" name="requiresUnits" value={requiresUnits ? "true" : "false"} />
      
      <Field id="template-builder-name" label={t("settings.templateBuilder.name")} required>
        <Input
          id="template-builder-name"
          type="text"
          name="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
      </Field>

      <Field
        id="template-builder-description"
        label={t("settings.templateBuilder.description")}
        hint={t("settings.templateBuilder.descriptionHint")}
      >
        <Textarea
          id="template-builder-description"
          name="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          placeholder={t("settings.templates.descriptionPlaceholder")}
        />
      </Field>

      <div className="grid gap-5 md:grid-cols-2">
        <Field id="template-builder-category" label={t("settings.templateBuilder.category")}>
          <Select
            id="template-builder-category"
            name="category"
            value={category}
            onChange={(e) => {
              const next = e.target.value as "SERVICE" | "HMS";
              setCategory(next);
              if (next === "SERVICE") setHmsType("");
            }}
          >
            <option value="SERVICE">{t("settings.templates.categories.SERVICE")}</option>
            <option value="HMS">{t("settings.templates.categories.HMS")}</option>
          </Select>
        </Field>

        {category === "HMS" && (
          <Field
            id="template-builder-hms-type"
            label={t("settings.templateBuilder.hmsType")}
            hint={t("settings.templateBuilder.hmsTypeHint")}
            required
          >
            <Select
              id="template-builder-hms-type"
              name="hmsType"
              value={hmsType}
              onChange={(e) => setHmsType(e.target.value)}
              required
            >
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

      <div className="grid gap-5 md:grid-cols-2">
        <Field
          id="template-builder-report-name"
          label={t("settings.templateBuilder.reportName")}
          hint={t("settings.templateBuilder.reportNameHint")}
        >
          <Input
            id="template-builder-report-name"
            type="text"
            name="reportName"
            value={reportName}
            onChange={(e) => setReportName(e.target.value)}
            placeholder={t("settings.templates.reportNamePlaceholder")}
          />
        </Field>

        <div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-[var(--ink,#101310)]">
            <input
              type="checkbox"
              checked={requiresUnits}
              onChange={(e) => setRequiresUnits(e.target.checked)}
              aria-describedby="template-builder-requires-units-hint"
              className="h-4 w-4 cursor-pointer rounded accent-[var(--ink,#101310)]"
            />
            {t("settings.templateBuilder.requiresUnits")}
          </label>
          <p id="template-builder-requires-units-hint" className="mt-1 text-xs text-[var(--muted,#62685f)]">{t("settings.templateBuilder.requiresUnitsHint")}</p>
        </div>
      </div>

      <div className="border-t border-[var(--line,#dedcd1)] pt-6">
        <h2 className="mb-4 text-base font-extrabold text-[var(--ink,#101310)]">{t("settings.templateBuilder.sectionTitle")}</h2>
        
        {fields.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("settings.templateBuilder.emptyTitle")}
            description={t("settings.templateBuilder.emptyDesc")}
          />
        ) : (
          <div className="space-y-6">
            {fields.map((field, index) => (
              <div key={field.id} className="group space-y-4 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-4 sm:p-5">
                
                <div className="flex gap-4 items-start">
                  {/* Pil opp/ned */}
                  <div className="flex flex-col gap-1 mt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => moveField(index, "UP")}
                      disabled={index === 0}
                      aria-label={t("settings.templateBuilder.moveUp")}
                      className="min-w-11 p-1"
                      title={t("settings.templateBuilder.moveUp")}
                    >
                      <Icon name="chevronDown" className="h-4 w-4 rotate-180" />
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => moveField(index, "DOWN")}
                      disabled={index === fields.length - 1}
                      aria-label={t("settings.templateBuilder.moveDown")}
                      className="min-w-11 p-1"
                      title={t("settings.templateBuilder.moveDown")}
                    >
                      <Icon name="chevronDown" className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="flex-1 space-y-3">
                    <div className="flex justify-between items-center flex-wrap gap-2">
                      <span className="inline-flex items-center rounded-md border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2.5 py-1 text-xs font-bold uppercase tracking-[0.08em] text-[var(--ink,#101310)]">
                        {t(`settings.templateBuilder.types.${field.type}`)}
                      </span>
                      
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm font-bold text-[var(--ink,#101310)] transition hover:bg-[var(--surface,#fffdf8)]">
                        <input 
                          type="checkbox" 
                          checked={field.required} 
                          onChange={(e) => updateField(field.id, { required: e.target.checked })} 
                          className="h-4 w-4 cursor-pointer rounded accent-[var(--ink,#101310)]"
                        />
                        {t("settings.templateBuilder.required")}
                      </label>
                    </div>

                    {field.type === "NUMBER" && (
                      <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm font-medium text-[var(--ink,#101310)] transition hover:bg-[var(--surface,#fffdf8)]">
                        <input
                          type="checkbox"
                          checked={field.meterReading === true}
                          onChange={(e) =>
                            updateField(field.id, {
                              meterReading: e.target.checked,
                            })
                          }
                          className="h-4 w-4 cursor-pointer rounded accent-[var(--ink,#101310)]"
                        />
                        {t("settings.templateBuilder.meterReading")}
                      </label>
                    )}

                    <Field label={t("settings.templateBuilder.fieldPlaceholder")}>
                      <Input
                        type="text"
                        value={field.label}
                        onChange={(e) => updateField(field.id, { label: e.target.value })}
                        placeholder={t("settings.templateBuilder.fieldPlaceholder")}
                      />
                    </Field>

                    {(field.type === "SELECT" || field.type === "STATUS") && (
                      <Field label={t("settings.templateBuilder.optionsLabel")}>
                        <Input
                          id={`${idPrefix}-${field.id}-options`}
                          type="text"
                          value={field.options?.join(", ") || ""}
                          onChange={(e) => updateOptions(field.id, e.target.value)}
                          placeholder={field.type === "STATUS" ? t("settings.templateBuilder.optionsStatusPlaceholder") : t("settings.templateBuilder.optionsPlaceholder")}
                        />
                      </Field>
                    )}

                    {field.type === "STATUS" && (
                      <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--warning-surface,#fdf5e4)] p-3">
                        <Field
                          label={t("settings.templateBuilder.commentOptionsLabel")}
                          hint={
                            <span className="text-[var(--warning-text,#7a4f0c)]">
                              {t("settings.templateBuilder.commentOptionsHelp")}
                            </span>
                          }
                        >
                          <Input
                            id={`${idPrefix}-${field.id}-comment-options`}
                            type="text"
                            value={(field.commentOptions ?? []).join(", ")}
                            onChange={(e) =>
                              updateField(field.id, {
                                commentOptions: e.target.value
                                  .split(",")
                                  .map((o) => o.trim())
                                  .filter(Boolean),
                              })
                            }
                            placeholder={t("settings.templateBuilder.commentOptionsPlaceholder")}
                          />
                        </Field>
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="danger-outline"
                    onClick={() => removeField(field.id)}
                    className="mt-1"
                    title={t("settings.templateBuilder.deleteField")}
                  >
                    <Icon name="trash" className="h-4 w-4" />
                    {t("settings.templateBuilder.delete")}
                  </Button>
                </div>

                {/* IFTTT (Conditional Logic) Inndeling */}
                <div className="flex flex-col items-center gap-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3 text-xs md:flex-row">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-bold text-[var(--ink,#101310)]">
                    <Icon name="route" className="h-3.5 w-3.5" />
                    {t("settings.templateBuilder.condition")}
                  </span>
                  
                  <select
                    aria-label={t("settings.templateBuilder.condition")}
                    value={field.conditionalFieldId || ""}
                    onChange={(e) => updateField(field.id, { conditionalFieldId: e.target.value || undefined })}
                    className="min-h-11 flex-1 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-xs text-[var(--ink,#101310)]"
                  >
                    <option value="">{t("settings.templateBuilder.alwaysVisible")}</option>
                    {fields.filter(f => f.id !== field.id).map(f => (
                      <option key={f.id} value={f.id}>
                        {t("settings.templateBuilder.showOnlyIf", {
                          label: f.label || t("settings.templateBuilder.unnamed"),
                        })}
                      </option>
                    ))}
                  </select>

                  {field.conditionalFieldId && (
                    <input
                      type="text"
                      aria-label={t("settings.templateBuilder.conditionPlaceholder")}
                      value={field.conditionalValue || ""}
                      onChange={(e) => updateField(field.id, { conditionalValue: e.target.value })}
                      placeholder={t("settings.templateBuilder.conditionPlaceholder")}
                      className="min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-xs text-[var(--ink,#101310)] md:w-48"
                    />
                  )}
                </div>

              </div>
            ))}
          </div>
        )}
      </div>

      {/* Velg felttype */}
      <div className="space-y-2 pt-2">
        <p className="type-eyebrow text-[var(--muted,#62685f)]">{t("settings.templateBuilder.addField")}</p>
        <div className="flex flex-wrap gap-2">
          {FIELD_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => addField(type)}
              className={buttonClassName({ variant: "secondary" })}
            >
              {t(`settings.templateBuilder.add.${type}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-[var(--line,#dedcd1)] pt-6">
        <SubmitButton
          pendingLabel={t("settings.templateBuilder.save")}
          className={`${buttonClassName({ variant: "primary" })} w-full`}
        >
          {t("settings.templateBuilder.save")}
        </SubmitButton>
      </div>
    </form>
  );
}
