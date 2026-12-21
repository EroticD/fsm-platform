import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import Field from "@/components/ui/Field";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import type { EvidenceCandidate } from "@/server/evidence-export";

type EvidenceExportTabProps = {
  candidates: EvidenceCandidate[];
};

/**
 * Administratorens bevis-eksport. Skjemaet er en vanlig GET til API-ruten, slik
 * at nettleseren laster ned ZIP-en uten å holde den i React-treet. Ruten
 * reautoriserer administrator, så skjulte knapper er ikke tilgangskontroll.
 */
export default async function EvidenceExportTab({
  candidates,
}: EvidenceExportTabProps) {
  const t = await getTranslations("common");

  return (
    <Card as="section" className="space-y-4 p-5 sm:p-6">
      <div className="flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
        <Icon name="folder" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
        <h2 className="type-title-3 text-[var(--ink,#101310)]">
          {t("settings.evidence.title")}
        </h2>
      </div>
      <p className="type-body text-[var(--muted,#62685f)]">
        {t("settings.evidence.desc")}
      </p>

      {candidates.length === 0 ? (
        <EmptyState
          variant="plain"
          title={t("settings.evidence.empty")}
          icon={<Icon name="folder" className="h-6 w-6" />}
        />
      ) : (
        <form
          method="GET"
          action="/api/innstillinger/bevis/export"
          className="flex flex-col gap-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 sm:flex-row sm:items-end sm:p-4"
        >
          <Field
            label={t("settings.evidence.selectWorkOrder")}
            className="flex-1"
          >
            <Select name="oppdrag" required defaultValue="">
              <option value="" disabled>
                {t("settings.evidence.selectPlaceholder")}
              </option>
              {candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.reference} – {candidate.title}
                  {candidate.customerName ? ` (${candidate.customerName})` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <button
            type="submit"
            className={buttonClassName({ variant: "primary" })}
          >
            {t("settings.evidence.exportButton")}
          </button>
        </form>
      )}

      <div className="rounded-xl border border-[var(--line,#dedcd1)] p-3 text-xs text-[var(--muted,#62685f)] sm:p-4">
        <p className="type-ui text-[var(--ink,#101310)]">
          {t("settings.evidence.contentsTitle")}
        </p>
        <p className="type-meta mt-1">{t("settings.evidence.contents")}</p>
        <p className="type-meta mt-2">{t("settings.evidence.verifyHint")}</p>
      </div>
    </Card>
  );
}
