"use client";

import { useActionState, useEffect, useState } from "react";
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

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)] transition hover:opacity-85 disabled:cursor-wait disabled:opacity-60";
const SECONDARY =
  "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-[var(--line,#dedcd1)] bg-transparent px-3 py-2 text-xs font-bold text-[var(--ink,#101310)] transition hover:border-[var(--ink,#101310)] hover:bg-[var(--paper,#f2efe6)]";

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
        <table className="w-full min-w-[560px] border-collapse text-left text-xs">
          <thead>
            <tr>
              <th className="border-b border-[var(--line,#dedcd1)] px-2 py-2 font-bold uppercase tracking-[0.06em] text-[var(--muted,#62685f)]">
                {t("settings.fieldPolicy.field")}
              </th>
              {FIELD_ROLES.map((role) => (
                <th
                  key={role}
                  className="border-b border-[var(--line,#dedcd1)] px-2 py-2 text-center font-bold uppercase tracking-[0.06em] text-[var(--muted,#62685f)]"
                >
                  {role}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FIELD_GROUPS.map((group) => (
              <tr key={group}>
                <th className="border-b border-[var(--line,#dedcd1)] px-2 py-2 text-left font-bold text-[var(--ink,#101310)]">
                  {t(fieldLabelKey(group))}
                </th>
                {FIELD_ROLES.map((role) => {
                  const level = values[group][role];
                  const options = allowedLevels(group, role);
                  const locked = options.length <= 1;
                  return (
                    <td
                      key={role}
                      className="border-b border-[var(--line,#dedcd1)] px-2 py-2 text-center"
                    >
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
        <p>{t("settings.fieldPolicy.helpText")}</p>
        <p>{t("settings.fieldPolicy.lockedAdmin")}</p>
        <p>{t("settings.fieldPolicy.lockedRole")}</p>
      </div>

      {state.status === "saved" ? (
        <p
          role="status"
          className="rounded-xl border border-[#bcd39a] bg-[var(--success-surface,#eef7d6)] p-3 text-sm font-bold text-[var(--success-text,#283509)]"
        >
          {t("settings.fieldPolicy.saved")}
        </p>
      ) : null}
      {state.status === "error" ? (
        <p
          role="alert"
          className="rounded-xl border border-[#e7b5ae] bg-[#fdf4f2] p-3 text-sm font-bold text-[var(--risk-text,#b42318)]"
        >
          {t("settings.fieldPolicy.error")}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className={BUTTON}>
          {t("settings.fieldPolicy.save")}
        </button>
        <button
          type="button"
          onClick={() => setValues(DEFAULT_FIELD_POLICY_MATRIX)}
          className={SECONDARY}
        >
          {t("settings.fieldPolicy.reset")}
        </button>
      </div>
    </form>
  );
}
