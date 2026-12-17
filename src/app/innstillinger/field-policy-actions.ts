"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import { FIELD_GROUPS, FIELD_ROLES } from "@/lib/field-rbac";
import { saveFieldPolicyMatrix } from "@/server/field-policy";

export type FieldPolicyActionState =
  | { status: "idle" }
  | { status: "saved" }
  | { status: "error"; reason: string };

/**
 * Leser celleverdiene fra skjemaet. Ukjente grupper, roller og verdier
 * filtreres bort i normaliseringen i `saveFieldPolicyMatrix`, slik at
 * guardrails alltid gjelder uavhengig av hva klienten sender.
 */
function parseMatrix(formData: FormData) {
  const matrix: Record<string, Record<string, string>> = {};
  for (const group of FIELD_GROUPS) {
    const row: Record<string, string> = {};
    for (const role of FIELD_ROLES) {
      const value = formData.get(`level.${group}.${role}`);
      if (typeof value === "string") row[role] = value;
    }
    matrix[group] = row;
  }
  return matrix;
}

/**
 * Lagrer feltpolicyen for den innloggede aktøren. Tjenesten gjør den
 * faktiske autorisasjonen (administrator eller `settings.manage`) og logger
 * revisjon; handlingen videresender bare den normaliserte matrisen.
 */
export async function saveFieldPolicyAction(
  _previous: FieldPolicyActionState,
  formData: FormData,
): Promise<FieldPolicyActionState> {
  const actor = await getCurrentUser();
  if (!actor) return { status: "error", reason: "forbidden" };

  const result = await saveFieldPolicyMatrix(actor, parseMatrix(formData));
  if (!result.ok) return { status: "error", reason: result.reason };

  revalidatePath("/innstillinger");
  return { status: "saved" };
}
