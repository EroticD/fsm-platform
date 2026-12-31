"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import ImageUploadField from "@/components/ImageUploadField";
import MarkdownEditor from "@/components/MarkdownEditor";
import Icon from "@/components/icons";
import { Field, Input, Select } from "@/components/ui";
import {
  commentTriggerOptions,
  fieldOptions,
  parseImageUrls,
} from "@/lib/report-answers";

export type TemplateField = {
  id: string;
  type: string;
  label: string;
  required?: boolean;
  options?: string[];
  /** For tilstandsfelt: valgene som krever kommentar. */
  commentOptions?: string[];
  /** Vis feltet bare når et annet felt i samme enhet har denne verdien. */
  conditionalFieldId?: string;
  conditionalValue?: string;
};

/** Gjør en lagret svarverdi om til tekst, slik at den kan vises i et felt. */
function asText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

/**
 * Tilstandsfelt: flere valg (OK / Avvik / Utbedres / …). Velger man et valg som
 * krever oppfølging, dukker det opp et kommentarfelt for den samme linjen, og
 * feltet er påkrevd før skjemaet kan lagres.
 */
function StatusInput({
  field,
  name,
  commentName,
  defaultValue,
  defaultComment,
  onNeedsComment,
  onValueChange,
  onCommentChange,
}: {
  field: TemplateField;
  name: string;
  commentName: string;
  defaultValue?: unknown;
  defaultComment?: string;
  /** Sier fra til skjemaet når denne linjen krever en kommentar (brukes til advarsler). */
  onNeedsComment?: (needs: boolean) => void;
  onValueChange?: (value: string) => void;
  /** Varsler skjemaet om kommentarteksten, så den ikke bare finnes i DOM-en. */
  onCommentChange?: (comment: string) => void;
}) {
  const options = fieldOptions(field);
  const triggers = commentTriggerOptions(field);
  const t = useTranslations("common");
  const [value, setValue] = useState(asText(defaultValue));
  const mustComment = triggers.includes(value);
  // Kommentaren holdes i state, ikke bare i det betingede feltet: bytter
  // montøren til et annet svar og tilbake, skal teksten han skrev stå der
  // fortsatt – og den skal ikke forsvinne ut av skjemaet når feltet skjules.
  const [comment, setComment] = useState(defaultComment ?? "");

  // Rapporterer tilstanden både ved første visning (f.eks. en opplåst rapport)
  // og hver gang montøren endrer valget.
  useEffect(() => {
    onNeedsComment?.(triggers.includes(value));
  }, [value, triggers, onNeedsComment]);

  return (
    <fieldset className="space-y-3 rounded-xl border-2 border-line bg-surface/50 p-4">
      <legend className="flex items-center gap-2 type-eyebrow text-ink">
        <Icon name="flag" className="h-4 w-4 shrink-0" />
        {field.label}
        {field.required && (
          <span aria-hidden="true" className="text-risk">
            *
          </span>
        )}
      </legend>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((option, index) => {
          const selected = value === option;
          const negative = triggers.includes(option);
          const box = selected
            ? negative
              ? "border-alarm bg-risk-surface"
              : "border-success-text bg-success-surface"
            : "border-line bg-surface hover:border-ink/40";
          return (
            <label
              key={option}
              className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-3 transition ${box}`}
            >
              <input
                type="radio"
                name={name}
                value={option}
                checked={selected}
                // Påkrevd gruppe: én av radioene i gruppen må velges.
                required={field.required && index === 0}
                onChange={() => {
                  setValue(option);
                  onValueChange?.(option);
                }}
                className={`h-5 w-5 ${
                  negative
                    ? "accent-[var(--alarm)]"
                    : "accent-[var(--success-text)]"
                }`}
              />
              <span className="text-sm font-bold text-ink">{option}</span>
            </label>
          );
        })}
      </div>

      {mustComment ? (
        <div className="rounded-xl border-2 border-warning-border bg-warning-surface p-3">
          <label
            htmlFor={`${commentName}-comment`}
            className="mb-2 block type-eyebrow text-warning-text"
          >
            {t("orders.fieldInput.commentRequired", { value })}
          </label>
          <MarkdownEditor
            id={`${commentName}-comment`}
            name={commentName}
            required
            rows={3}
            defaultValue={comment}
            placeholder={t("orders.fieldInput.commentPlaceholder")}
            onChange={(next) => {
              setComment(next);
              onCommentChange?.(next);
            }}
          />
        </div>
      ) : (
        // Kommentaren blir liggende i komponentens state, men sendes ikke med
        // når linjen ikke krever den: en usynlig kommentar skal ikke havne i en
        // signert rapport. Bytter montøren svaret tilbake, står teksten der.
        <input type="hidden" name={commentName} value="" />
      )}
    </fieldset>
  );
}

/**
 * Tegner ett sjekkpunkt fra malen. `name` er navnet feltet får i skjemaet, og
 * inneholder både enheten og felt-id-en (f.eks. `answer__unit-0__c06lcxq`).
 * `defaultValue` brukes når en opplåst rapport redigeres på nytt.
 */
export default function FieldInput({
  field,
  name,
  commentName,
  defaultValue,
  defaultComment,
  onNeedsComment,
  onValueChange,
  onCommentChange,
  onImageCountChange,
  onPendingPhotosChange,
  workOrderId,
  anchorId,
}: {
  field: TemplateField;
  name: string;
  /** Navnet kommentaren på linjen får (bare for tilstandsfelt). */
  commentName?: string;
  defaultValue?: unknown;
  defaultComment?: string;
  /** Varsler skjemaet når linjen krever kommentar (bare for tilstandsfelt). */
  onNeedsComment?: (needs: boolean) => void;
  /** Varsler skjemaet om svaret, slik at betingede felt kan vises/skjules. */
  onValueChange?: (value: string) => void;
  /** Varsler skjemaet om kommentarteksten på linjen (bare for tilstandsfelt). */
  onCommentChange?: (comment: string) => void;
  /** Antall ferdig opplastede bilder, til den levende stegstripen. */
  onImageCountChange?: (count: number) => void;
  /** Antall bilder som venter på opplasting (minne eller lokal kø). */
  onPendingPhotosChange?: (count: number) => void;
  /** Knytter opplastede bilder til oppdraget, slik at tilgangen kan styres. */
  workOrderId?: string;
  /** Valgfri anker-id, slik at stegstripen kan hoppe direkte til bildene. */
  anchorId?: string;
}) {
  const t = useTranslations("common");
  const fieldId = useId();
  const labelWithIcon = (icon: "list" | "clock" | "pen") => (
    <span className="inline-flex items-center gap-2">
      <Icon name={icon} className="h-4 w-4 shrink-0" />
      {field.label}
    </span>
  );

  switch (field.type) {
    case "CHECKBOX":
      return (
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border-2 border-line bg-surface/50 p-4 transition hover:bg-surface">
          <input
            type="checkbox"
            name={name}
            value="on"
            defaultChecked={
              defaultValue === true ||
              defaultValue === "true" ||
              // Skjemaets FormData lagrer avkrysning som «on». Kladder kan
              // derfor inneholde denne verdien i tillegg til React-state.
              defaultValue === "on"
            }
            required={field.required}
            onChange={(event) =>
              onValueChange?.(event.target.checked ? "true" : "false")
            }
            className="h-6 w-6 rounded border-line accent-ink"
          />
          <span className="font-bold text-ink">
            {field.label}
            {field.required && (
              <span aria-hidden="true" className="ml-0.5 text-risk">
                *
              </span>
            )}
          </span>
        </label>
      );

    case "STATUS":
      return (
        <StatusInput
          field={field}
          name={name}
          commentName={commentName ?? `${name}__kommentar`}
          defaultValue={defaultValue}
          defaultComment={defaultComment}
          onNeedsComment={onNeedsComment}
          onValueChange={onValueChange}
          onCommentChange={onCommentChange}
        />
      );

    case "TEXTAREA":
      return (
        <Field
          id={`${fieldId}-textarea`}
          label={field.label}
          required={field.required}
        >
          <MarkdownEditor
            id={`${fieldId}-textarea`}
            name={name}
            rows={3}
            required={field.required}
            defaultValue={asText(defaultValue)}
            placeholder={t("orders.fieldInput.textareaPlaceholder")}
            onChange={onValueChange}
          />
        </Field>
      );

    case "NUMBER":
      return (
        <Field
          id={`${fieldId}-number`}
          label={labelWithIcon("list")}
          required={field.required}
        >
          <Input
            id={`${fieldId}-number`}
            type="number"
            step="any"
            name={name}
            required={field.required}
            defaultValue={asText(defaultValue)}
            placeholder={t("orders.fieldInput.numberPlaceholder")}
            onChange={(event) => onValueChange?.(event.target.value)}
          />
        </Field>
      );

    case "DATE":
      return (
        <Field
          id={`${fieldId}-date`}
          label={labelWithIcon("clock")}
          required={field.required}
        >
          <Input
            id={`${fieldId}-date`}
            type="date"
            name={name}
            required={field.required}
            defaultValue={asText(defaultValue)}
            onChange={(event) => onValueChange?.(event.target.value)}
          />
        </Field>
      );

    case "SELECT":
      return (
        <Field
          id={`${fieldId}-select`}
          label={labelWithIcon("list")}
          required={field.required}
        >
          <Select
            id={`${fieldId}-select`}
            name={name}
            required={field.required}
            defaultValue={asText(defaultValue)}
            onChange={(event) => onValueChange?.(event.target.value)}
          >
            <option value="" disabled>
              {t("orders.fieldInput.selectPlaceholder")}
            </option>
            {field.options?.map((opt, i) => (
              <option key={i} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
        </Field>
      );

    case "IMAGE":
      return (
        <div id={anchorId} className={anchorId ? "scroll-mt-48" : undefined}>
          <ImageUploadField
            name={name}
            label={field.label}
            required={field.required}
            initialUrls={parseImageUrls(defaultValue)}
            workOrderId={workOrderId}
            onCountChange={onImageCountChange}
            onPendingChange={onPendingPhotosChange}
          />
        </div>
      );

    case "SIGNATURE":
      return (
        <Field
          id={`${fieldId}-signature`}
          label={labelWithIcon("pen")}
          required={field.required}
        >
          <Input
            id={`${fieldId}-signature`}
            type="text"
            name={name}
            required={field.required}
            defaultValue={asText(defaultValue)}
            placeholder={t("orders.fieldInput.signaturePlaceholder")}
            onChange={(event) => onValueChange?.(event.target.value)}
            className="border-dashed"
          />
        </Field>
      );

    default:
      return (
        <Field
          id={`${fieldId}-text`}
          label={field.label}
          required={field.required}
        >
          <Input
            id={`${fieldId}-text`}
            type="text"
            name={name}
            required={field.required}
            defaultValue={asText(defaultValue)}
            placeholder={t("orders.fieldInput.textPlaceholder")}
            onChange={(event) => onValueChange?.(event.target.value)}
          />
        </Field>
      );
  }
}
