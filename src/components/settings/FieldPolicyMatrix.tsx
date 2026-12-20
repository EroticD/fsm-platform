import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import { loadFieldPolicyMatrix } from "@/server/field-policy";
import { saveFieldPolicyAction } from "@/app/innstillinger/field-policy-actions";
import FieldPolicyMatrixEditor from "./FieldPolicyMatrixEditor";

/**
 * Redigerbar policy-matrise for feltnivå-RBAC. Hovedagenten monterer den i
 * innstillingene for administratorer. Serverkomponenten laster den lagrede
 * matrisen og sender den til klienteditoren; serveren normaliserer og håndhever
 * de samme guardrails ved lagring.
 */
export default async function FieldPolicyMatrix() {
  const t = await getTranslations("common");
  const matrix = await loadFieldPolicyMatrix();

  return (
    <section data-field-policy className="office-card p-5 sm:p-6">
      <div className="mb-4 border-b border-[var(--line,#dedcd1)] pb-3">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-[var(--ink,#101310)]">
          <Icon name="shield" className="h-4 w-4 shrink-0" />
          {t("settings.fieldPolicy.title")}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-[var(--muted,#62685f)]">
          {t("settings.fieldPolicy.description")}
        </p>
      </div>

      <FieldPolicyMatrixEditor matrix={matrix} action={saveFieldPolicyAction} />

      <p className="mt-3 text-xs leading-5 text-[var(--muted,#62685f)]">
        {t("settings.fieldPolicy.note")}
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--muted,#62685f)]">
        {t("settings.fieldPolicy.overrideNote")}
      </p>
    </section>
  );
}
