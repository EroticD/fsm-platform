"use client";

import { useTranslations } from "next-intl";
import type { BulkRowResult } from "@/lib/bulk-operations";

/**
 * Tabell med resultat per rad for både forhåndsvisning og utførelse.
 * Alle tekster kommer fra i18n-katalogene.
 */
export default function BulkResultTable({
  rows,
  mode,
}: {
  rows: BulkRowResult[];
  mode: "preview" | "result";
}) {
  const t = useTranslations("common");
  const caption =
    mode === "preview" ? t("bulk.previewTitle") : t("bulk.resultTitle");

  return (
    <div
      className="overflow-x-auto rounded-xl border border-[var(--line,#dedcd1)]"
      role="region"
      aria-label={caption}
      tabIndex={0}
    >
      <table className="office-table w-full text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t("bulk.rowHeader")}</th>
            <th scope="col">{t("bulk.outcomeHeader")}</th>
            <th scope="col">{t("bulk.reasonHeader")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className="font-bold text-[var(--ink,#101310)]">
                {row.label}
              </th>
              <td>
                <span
                  className={`inline-flex rounded-full border px-2 py-0.5 font-bold ${
                    row.outcome === "rejected"
                      ? "border-[var(--risk,#f04427)] text-[var(--risk-text,#b42318)]"
                      : row.outcome === "unchanged"
                        ? "border-[var(--line,#dedcd1)] text-[var(--muted,#62685f)]"
                        : "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]"
                  }`}
                >
                  {t(
                    `bulk.${
                      mode === "preview" ? "outcomes" : "resultOutcomes"
                    }.${row.outcome}`,
                  )}
                </span>
              </td>
              <td className="text-[var(--muted,#62685f)]">
                {row.reason ? t(`bulk.reasons.${row.reason}`) : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
