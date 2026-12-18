"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import type {
  BulkAction,
  BulkActionOptions,
  BulkEntity,
  BulkExecutionResult,
  BulkPreview,
} from "@/lib/bulk-operations";

/**
 * Valg av rader og delt tilstand for masseoperasjonspanelet.
 *
 * Sidene (serverkomponenter) legger `BulkSelectionProvider` rundt listen og
 * bruker `BulkRowCheckbox`/`BulkSelectAll` i radene. Alle klientkomponentene
 * under leverandøren deler samme utvalg uten at sidene blir klientkomponenter.
 */

type BulkSelectionContextValue = {
  entity: BulkEntity;
  actions: readonly BulkAction[];
  assignees: BulkActionOptions["assignees"];
  tags: BulkActionOptions["tags"];
  selectedIds: Set<string>;
  preview: BulkPreview | null;
  result: BulkExecutionResult | null;
  busy: boolean;
  errorCode: string | null;
  toggleRow(id: string): void;
  setRowsSelected(ids: string[], selected: boolean): void;
  clearSelection(): void;
  setSelection(ids: string[]): void;
  setPreview(value: BulkPreview | null): void;
  setResult(value: BulkExecutionResult | null): void;
  setBusy(value: boolean): void;
  setErrorCode(value: string | null): void;
};

const BulkSelectionContext = createContext<BulkSelectionContextValue | null>(
  null,
);

export function useBulkSelection(): BulkSelectionContextValue {
  const context = useContext(BulkSelectionContext);
  if (!context) {
    throw new Error("BulkSelectionProvider mangler over komponenten");
  }
  return context;
}

const EMPTY_ASSIGNEES: BulkActionOptions["assignees"] = [];
const EMPTY_TAGS: BulkActionOptions["tags"] = [];

export function BulkSelectionProvider({
  entity,
  actions,
  assignees = EMPTY_ASSIGNEES,
  tags = EMPTY_TAGS,
  children,
}: {
  entity: BulkEntity;
  actions: readonly BulkAction[];
  assignees?: BulkActionOptions["assignees"];
  tags?: BulkActionOptions["tags"];
  children: ReactNode;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set<string>(),
  );
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [result, setResult] = useState<BulkExecutionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const resetFeedback = useCallback(() => {
    setPreview(null);
    setResult(null);
    setErrorCode(null);
  }, []);

  const toggleRow = useCallback(
    (id: string) => {
      setSelectedIds((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      resetFeedback();
    },
    [resetFeedback],
  );

  const setRowsSelected = useCallback(
    (ids: string[], selected: boolean) => {
      setSelectedIds((previous) => {
        const next = new Set(previous);
        for (const id of ids) {
          if (selected) next.add(id);
          else next.delete(id);
        }
        return next;
      });
      resetFeedback();
    },
    [resetFeedback],
  );

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set<string>());
    resetFeedback();
  }, [resetFeedback]);

  // Beholder resultatet når bare utvalget ryddes etter en utført handling,
  // slik at resultattabellen kan leses selv om radene er tømt.
  const setSelection = useCallback((ids: string[]) => {
    setSelectedIds(new Set(ids));
    setPreview(null);
    setErrorCode(null);
  }, []);

  const value: BulkSelectionContextValue = {
    entity,
    actions,
    assignees,
    tags,
    selectedIds,
    preview,
    result,
    busy,
    errorCode,
    toggleRow,
    setRowsSelected,
    clearSelection,
    setSelection,
    setPreview,
    setResult,
    setBusy,
    setErrorCode,
  };

  return (
    <BulkSelectionContext.Provider value={value}>
      {children}
    </BulkSelectionContext.Provider>
  );
}

/** Avkrysningsboks for én rad i listen. */
export function BulkRowCheckbox({
  id,
  label,
  className = "",
}: {
  id: string;
  label: string;
  className?: string;
}) {
  const { selectedIds, toggleRow } = useBulkSelection();
  const t = useTranslations("common");
  return (
    <input
      type="checkbox"
      checked={selectedIds.has(id)}
      onChange={() => toggleRow(id)}
      aria-label={t("bulk.selectRow", { label })}
      className={`h-4 w-4 shrink-0 cursor-pointer rounded border border-[var(--line,#dedcd1)] accent-[var(--ink,#101310)] ${className}`}
    />
  );
}

/** Velg/fjern alle synlige rader (for tabellhoder og lister). */
export function BulkSelectAll({
  items,
  showLabel = false,
}: {
  items: Array<{ id: string; label: string }>;
  showLabel?: boolean;
}) {
  const { selectedIds, setRowsSelected } = useBulkSelection();
  const t = useTranslations("common");
  if (items.length === 0) return null;
  const allSelected = items.every((item) => selectedIds.has(item.id));
  return (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs font-bold text-[var(--ink,#101310)]">
      <input
        type="checkbox"
        checked={allSelected}
        onChange={() =>
          setRowsSelected(
            items.map((item) => item.id),
            !allSelected,
          )
        }
        aria-label={t("bulk.selectAll")}
        className="h-4 w-4 cursor-pointer rounded border border-[var(--line,#dedcd1)] accent-[var(--ink,#101310)]"
      />
      {showLabel && <span>{t("bulk.selectAll")}</span>}
    </label>
  );
}
