"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import {
  FIELD_GROUPS,
  FIELD_ROLES,
  type FieldAccessLevel,
  type FieldGroup,
  type FieldPolicyMatrix,
  type FieldRole,
} from "@/lib/field-rbac";
import {
  DEFAULT_FIELD_POLICY_MATRIX,
  normalizeFieldPolicyMatrix,
} from "@/lib/field-policy";
import Button, { buttonClassName } from "@/components/ui/Button";
import ErrorBanner from "@/components/ErrorBanner";
import type { FieldPolicyActionState } from "@/app/innstillinger/field-policy-actions";

const ACCESS_LEVELS: readonly FieldAccessLevel[] = ["full", "own", "none"];

const ACCESS_KEY: Record<FieldAccessLevel, string> = {
  full: "settings.fieldPolicy.full",
  own: "settings.fieldPolicy.own",
  none: "settings.fieldPolicy.none",
};

const ACCESS_CLASS: Record<FieldAccessLevel, string> = {
  full: "border-[#b9c99a] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]",
  own: "border-[#e2cf9b] bg-[var(--warning-surface,#fdf5e4)] text-[var(--warning-text,#7a4f0c)]",
  none: "border-[#e7b7a4] bg-[var(--risk-surface,#fdf4f2)] text-[var(--risk-text,#b42318)]",
};

const INITIAL_STATE: FieldPolicyActionState = { status: "idle" };

function fieldLabelKey(group: FieldGroup): string {
  return `settings.fieldPolicy.fields.${group}`;
}

/**
 * Verdiene normaliseringen faktisk godtar for en celle. ADMIN er alltid låst
 * til «full», og CUSTOMER/USER kan aldri heves over taket sitt (standardnivået
 * når det ligger over «own», ellers «own»).
 */
function allowedLevels(
  group: FieldGroup,
  role: FieldRole,
): FieldAccessLevel[] {
  return ACCESS_LEVELS.filter((level) => {
    const normalized = normalizeFieldPolicyMatrix({
      [group]: { [role]: level },
    });
    return normalized[group][role] === level;
  });
}

type Props = {
  matrix: FieldPolicyMatrix;
  action: (
    state: FieldPolicyActionState,
    formData: FormData,
  ) => Promise<FieldPolicyActionState>;
};

/**
 * Redigerbar policy-matrise for feltnivå-RBAC. Hver celle er en nedtrekksliste
 * med samme fargebadger som den lesbare visningen. Celler normaliseringen ikke
 * tillater å endre er låst eller mangler ulovlige nivåer, og serveren håndhever
 * de samme guardrails uansett.
 */
export default function FieldPolicyMatrixEditor({ matrix, action }: Props) {
  const t = useTranslations("common");
  const [state, formAction, pending] = useActionState(action, INITIAL_STATE);
  const [values, setValues] = useState<FieldPolicyMatrix>(matrix);

  function setLevel(group: FieldGroup, role: FieldRole, level: FieldAccessLevel) {
    setValues((current) => ({
      ...current,
      [group]: { ...current[group], [role]: level },
    }));
  }

  return (
    <form action={formAction} className="space-y-4">
      <div
        className="overflow-x-auto"
        role="region"
        aria-label={t("settings.fieldPolicy.title")}
        tabIndex={0}
      >
        <table className="office-table min-w-[560px]">
          <thead>
            <tr>
              <th scope="col">{t("settings.fieldPolicy.field")}</th>
              {FIELD_ROLES.map((role) => (
                <th key={role} scope="col" className="text-center">
                  {role}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FIELD_GROUPS.map((group) => (
              <tr key={group}>
                <th scope="row" className="text-left text-[var(--ink,#101310)]">
                  {t(fieldLabelKey(group))}
                </th>
                {FIELD_ROLES.map((role) => {
                  const level = values[group][role];
                  const options = allowedLevels(group, role);
                  const locked = options.length <= 1;
                  return (
                    <td key={role} className="text-center">
                      <input
                        type="hidden"
                        name={`level.${group}.${role}`}
                        value={level}
                      />
                      <select
                        value={level}
                        disabled={locked}
                        onChange={(event) =>
                          setLevel(
                            group,
                            role,
                            event.target.value as FieldAccessLevel,
                          )
                        }
                        aria-label={`${t(fieldLabelKey(group))} – ${role}`}
                        title={
                          locked
                            ? t("settings.fieldPolicy.lockedAdmin")
                            : undefined
                        }
                        className={`inline-flex min-h-8 rounded-full border px-2 py-0.5 text-xs font-bold ${
                          ACCESS_CLASS[level]
                        } ${locked ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}
                      >
                        {options.map((option) => (
                          <option key={option} value={option}>
                            {t(ACCESS_KEY[option])}
                          </option>
                        ))}
                      </select>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-1 text-xs leading-5 text-[var(--muted,#62685f)]">
        <p className="type-meta">{t("settings.fieldPolicy.helpText")}</p>
        <p className="type-meta">{t("settings.fieldPolicy.lockedAdmin")}</p>
        <p className="type-meta">{t("settings.fieldPolicy.lockedRole")}</p>
      </div>

      {state.status === "saved" ? (
        <p
          role="status"
          className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]"
        >
          {t("settings.fieldPolicy.saved")}
        </p>
      ) : null}
      {state.status === "error" ? (
        <ErrorBanner message={t("settings.fieldPolicy.error")} autoFocus={false} />
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" pending={pending}>
          {t("settings.fieldPolicy.save")}
        </Button>
        <button
          type="button"
          onClick={() => setValues(DEFAULT_FIELD_POLICY_MATRIX)}
          className={buttonClassName({ variant: "secondary" })}
        >
          {t("settings.fieldPolicy.reset")}
        </button>
      </div>
    </form>
  );
}
