"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Card from "@/components/ui/Card";
import Button, { buttonClassName } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui";
import ConfirmDialog from "@/components/ConfirmDialog";
import { WORK_ORDER_STATUS_LABEL_KEYS } from "@/lib/work-order-status-colors";
import {
  BULK_MAX_ROWS,
  BULK_MAX_TAGS,
  BULK_PRIORITY_VALUES,
  EQUIPMENT_STATUS_VALUES,
  WORK_STATUS_VALUES,
  type BulkAction,
  type BulkRequest,
} from "@/lib/bulk-operations";
import {
  executeBulkOperationAction,
  previewBulkOperationAction,
} from "./actions";
import { useBulkSelection } from "./BulkSelection";
import BulkResultTable from "./BulkResultTable";

/**
 * Handlingsvalg, forhåndsvisning, bekreftelse og resultat for masseoperasjoner.
 *
 * Panelet vises først når minst én rad er valgt (eller et resultat skal vises),
 * og henter utvalget fra `BulkSelectionProvider`. Forhåndsvisningen kaller
 * serveren uten å skrive, og bekreftelsen utfører samme forespørsel rad for rad.
 */
export default function BulkOperationsPanel() {
  const {
    entity,
    actions,
    assignees,
    tags,
    selectedIds,
    preview,
    result,
    busy,
    errorCode,
    clearSelection,
    setSelection,
    setPreview,
    setResult,
    setBusy,
    setErrorCode,
  } = useBulkSelection();
  const t = useTranslations("common");
  const router = useRouter();

  const [actionChoice, setActionChoice] = useState<BulkAction | "">(
    () => actions[0] ?? "",
  );
  const [value, setValue] = useState("");
  const [selectedTags, setSelectedTags] = useState<Set<string>>(
    () => new Set<string>(),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formErrorKey, setFormErrorKey] = useState<string | null>(null);

  if (actions.length === 0) return null;

  const activeAction: BulkAction | "" =
    actionChoice && actions.includes(actionChoice) ? actionChoice : actions[0];
  const hasResultOrPreview = Boolean(preview || result || errorCode || formErrorKey);
  if (selectedIds.size === 0 && !hasResultOrPreview) return null;

  function resetTransient() {
    setPreview(null);
    setResult(null);
    setErrorCode(null);
    setFormErrorKey(null);
  }

  function handleActionChange(next: BulkAction | "") {
    setActionChoice(next);
    setValue("");
    setSelectedTags(new Set<string>());
    resetTransient();
  }

  function handleValueChange(next: string) {
    setValue(next);
    resetTransient();
  }

  function toggleTag(name: string) {
    setSelectedTags((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
    resetTransient();
  }

  function buildRequest(): BulkRequest | null {
    if (!activeAction || selectedIds.size === 0) return null;
    const ids = [...selectedIds];
    if (
      activeAction === "assign" ||
      activeAction === "status" ||
      activeAction === "priority"
    ) {
      if (!value) return null;
      return { entity, action: activeAction, ids, value, tags: [] };
    }
    if (activeAction === "addTags" || activeAction === "removeTags") {
      if (selectedTags.size === 0) return null;
      return {
        entity,
        action: activeAction,
        ids,
        value: null,
        tags: [...selectedTags],
      };
    }
    return { entity, action: activeAction, ids, value: null, tags: [] };
  }

  async function handlePreview() {
    if (!activeAction) {
      setFormErrorKey("bulk.noAction");
      return;
    }
    if (selectedIds.size === 0) {
      setFormErrorKey("bulk.noSelection");
      return;
    }
    if (
      (activeAction === "assign" ||
        activeAction === "status" ||
        activeAction === "priority") &&
      !value
    ) {
      setFormErrorKey("bulk.noValue");
      return;
    }
    if (
      (activeAction === "addTags" || activeAction === "removeTags") &&
      selectedTags.size === 0
    ) {
      setFormErrorKey("bulk.noTags");
      return;
    }
    const request = buildRequest();
    if (!request) return;

    setFormErrorKey(null);
    setErrorCode(null);
    setResult(null);
    setPreview(null);
    setBusy(true);
    try {
      const response = await previewBulkOperationAction(request);
      if (!response.ok) {
        setErrorCode(response.code);
        return;
      }
      setPreview(response.data);
    } catch {
      setErrorCode("bulk.errors.generic");
    } finally {
      setBusy(false);
    }
  }

  async function handleExecute() {
    setConfirmOpen(false);
    const request = buildRequest();
    if (!request) return;

    setErrorCode(null);
    setBusy(true);
    try {
      const response = await executeBulkOperationAction(request);
      if (!response.ok) {
        setErrorCode(response.code);
        return;
      }
      setPreview(null);
      setResult(response.data);
      // Behold bare avviste rader valgt, slik at brukeren kan prøve dem på nytt.
      setSelection(
        response.data.rows
          .filter((row) => row.outcome === "rejected")
          .map((row) => row.id),
      );
      router.refresh();
    } catch {
      setErrorCode("bulk.errors.generic");
    } finally {
      setBusy(false);
    }
  }

  const needsTags =
    activeAction === "addTags" || activeAction === "removeTags";
  const errorValues = {
    max: errorCode === "bulk.errors.tooManyTags" ? BULK_MAX_TAGS : BULK_MAX_ROWS,
  };

  return (
    <Card
      as="section"
      className="space-y-3 p-3 sm:p-4"
      aria-label={t("bulk.title")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="type-eyebrow text-[var(--muted,#62685f)]">
          {t("bulk.title")} · {t(`bulk.entities.${entity}`)}
        </h2>
        <span className="type-meta ml-auto text-[var(--ink,#101310)]">
          {t("bulk.selected", { count: selectedIds.size })}
        </span>
        {selectedIds.size > 0 && (
          <button
            type="button"
            onClick={clearSelection}
            className={buttonClassName({ variant: "ghost", size: "sm" })}
          >
            {t("bulk.clearSelection")}
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field id="bulk-action" label={t("bulk.action")}>
          <Select
            id="bulk-action"
            value={activeAction}
            onChange={(event) =>
              handleActionChange(event.target.value as BulkAction | "")
            }
          >
            {actions.map((action) => (
              <option key={action} value={action}>
                {t(`bulk.actions.${action}`)}
              </option>
            ))}
          </Select>
        </Field>

        {activeAction === "assign" && (
          <Field
            id="bulk-assignee"
            label={
              entity === "workOrder"
                ? t("bulk.chooseTechnician")
                : t("bulk.chooseAssignee")
            }
          >
            <Select
              id="bulk-assignee"
              value={value}
              onChange={(event) => handleValueChange(event.target.value)}
            >
              <option value="">
                {entity === "workOrder"
                  ? t("bulk.chooseTechnician")
                  : t("bulk.chooseAssignee")}
              </option>
              {assignees.map((assignee) => (
                <option key={assignee.id} value={assignee.id}>
                  {assignee.name || assignee.id}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {activeAction === "status" && (
          <Field id="bulk-status" label={t("bulk.chooseStatus")}>
            <Select
              id="bulk-status"
              value={value}
              onChange={(event) => handleValueChange(event.target.value)}
            >
              <option value="">{t("bulk.chooseStatus")}</option>
              {(entity === "equipment"
                ? EQUIPMENT_STATUS_VALUES
                : WORK_STATUS_VALUES
              ).map((status) => (
                <option key={status} value={status}>
                  {entity === "equipment"
                    ? t(`assets.status.${status}`)
                    : t(
                        WORK_ORDER_STATUS_LABEL_KEYS[
                          status as keyof typeof WORK_ORDER_STATUS_LABEL_KEYS
                        ],
                      )}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {activeAction === "priority" && (
          <Field id="bulk-priority" label={t("bulk.choosePriority")}>
            <Select
              id="bulk-priority"
              value={value}
              onChange={(event) => handleValueChange(event.target.value)}
            >
              <option value="">{t("bulk.choosePriority")}</option>
              {BULK_PRIORITY_VALUES.map((priority) => (
                <option key={priority} value={String(priority)}>
                  {t(`assets.criticality.${priority}`)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>

      {needsTags && (
        <div className="space-y-1.5">
          <p className="type-eyebrow text-[var(--muted,#62685f)]">
            {t("bulk.tags")}
          </p>
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("bulk.chooseTags")}
          </p>
          <div className="flex flex-wrap gap-2">
            {tags.map((tag) => {
              const active = selectedTags.has(tag.name);
              return (
                <label
                  key={tag.id}
                  className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                    active
                      ? "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]"
                      : "border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] text-[var(--ink,#101310)]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleTag(tag.name)}
                    className="h-3.5 w-3.5 cursor-pointer accent-[var(--ink,#101310)]"
                  />
                  {tag.name}
                </label>
              );
            })}
          </div>
        </div>
      )}

      {formErrorKey && (
        <p
          role="alert"
          className="text-xs font-bold text-[var(--risk-text,#b42318)]"
        >
          {t(formErrorKey)}
        </p>
      )}
      {errorCode && (
        <p
          role="alert"
          className="text-xs font-bold text-[var(--risk-text,#b42318)]"
        >
          {t(errorCode, errorValues)}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          pending={busy}
          onClick={handlePreview}
        >
          {t("bulk.preview")}
        </Button>
        {preview && preview.affected > 0 && (
          <Button
            variant="primary"
            size="sm"
            disabled={busy}
            onClick={() => setConfirmOpen(true)}
          >
            {t("bulk.execute")}
          </Button>
        )}
        {busy && (
          <span className="type-meta text-[var(--muted,#62685f)]">
            {t("bulk.busy")}
          </span>
        )}
      </div>

      {preview && (
        <div className="space-y-2">
          <h3 className="text-sm font-black text-[var(--ink,#101310)]">
            {t("bulk.previewTitle")}
          </h3>
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("bulk.previewSummary", {
              affected: preview.affected,
              unchanged: preview.unchanged,
              rejected: preview.rejected,
            })}
          </p>
          {preview.affected === 0 && (
            <p className="type-meta text-[var(--muted,#62685f)]">
              {t("bulk.nothingAffected")}
            </p>
          )}
          <BulkResultTable rows={preview.rows} mode="preview" />
        </div>
      )}

      {result && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-black text-[var(--ink,#101310)]">
              {t("bulk.resultTitle")}
            </h3>
            <button
              type="button"
              onClick={() => setResult(null)}
              className={buttonClassName({ variant: "ghost", size: "sm" })}
            >
              {t("bulk.dismiss")}
            </button>
          </div>
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("bulk.resultSummary", {
              ok: result.succeeded,
              unchanged: result.unchanged,
              rejected: result.rejected,
            })}
          </p>
          <BulkResultTable rows={result.rows} mode="result" />
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={t("bulk.confirmTitle")}
        description={t("bulk.confirmDescription", {
          count: preview?.affected ?? 0,
        })}
        confirmLabel={t("bulk.confirmExecute")}
        cancelLabel={t("bulk.cancel")}
        danger={activeAction === "archive"}
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleExecute}
      />
    </Card>
  );
}
