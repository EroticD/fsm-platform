// i18n-ignore-file: policyverdiene er stabile interne verdier.
/**
 * Ren normalisering og guardrails for den redigerbare feltpolicyen (RBAC-01).
 *
 * Modulen er DB-fri og brukes både av serverlaget som lagrer matrisen og av
 * tester. Standardmatrisen er den samme som `FIELD_POLICY_MATRIX` i
 * `field-rbac.ts`, slik at en tom eller ugyldig policy aldri endrer dagens
 * tilgang.
 *
 * Guardrails:
 * - Ukjente grupper, roller og verdier ignoreres; cellen faller tilbake til
 *   standardverdien for den gruppen og rollen.
 * - ADMIN er alltid låst til «full» for alle grupper.
 * - CUSTOMER og USER kan aldri settes høyere enn «own». Unntaket er grupper
 *   der standarden selv er «full», som `customerContact`: den gruppen er ikke
 *   feltmaskert i v1 (tilgangen styres av kundescopingen i spørringene), og
 *   standarden skal bevares uendret. Taket er derfor «own», eller standardnivået
 *   når det ligger over «own».
 */
import {
  FIELD_GROUPS,
  FIELD_POLICY_MATRIX,
  FIELD_ROLES,
  type FieldAccessLevel,
  type FieldGroup,
  type FieldPolicyMatrix,
  type FieldRole,
} from "./field-rbac";

const ACCESS_LEVELS: readonly FieldAccessLevel[] = ["full", "own", "none"];

const ACCESS_RANK: Record<FieldAccessLevel, number> = {
  none: 0,
  own: 1,
  full: 2,
};

function cloneMatrix(matrix: FieldPolicyMatrix): FieldPolicyMatrix {
  const result = {} as FieldPolicyMatrix;
  for (const group of FIELD_GROUPS) {
    result[group] = { ...matrix[group] };
  }
  return result;
}

/** Standardmatrisen som eget objekt, slik at kallere ikke kan mutere kilden. */
export const DEFAULT_FIELD_POLICY_MATRIX: FieldPolicyMatrix =
  cloneMatrix(FIELD_POLICY_MATRIX);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAccessLevel(value: unknown): value is FieldAccessLevel {
  return (
    typeof value === "string" &&
    (ACCESS_LEVELS as readonly string[]).includes(value)
  );
}

function ceilingFor(group: FieldGroup, role: FieldRole): FieldAccessLevel {
  if (role === "ADMIN") return "full";
  if (role === "CUSTOMER" || role === "USER") {
    const defaultLevel = DEFAULT_FIELD_POLICY_MATRIX[group][role];
    // `customerContact` har «full» som standard for alle roller i v1 fordi
    // gruppen ikke feltmaskeres. For øvrige grupper er taket «own».
    return ACCESS_RANK[defaultLevel] > ACCESS_RANK.own ? defaultLevel : "own";
  }
  return "full";
}

function applyGuardrail(
  group: FieldGroup,
  role: FieldRole,
  level: FieldAccessLevel,
): FieldAccessLevel {
  // ADMIN er alltid låst til «full» – også om input eller en lagret rad
  // forsøker å senke nivået.
  if (role === "ADMIN") return "full";
  const ceiling = ceilingFor(group, role);
  return ACCESS_RANK[level] > ACCESS_RANK[ceiling] ? ceiling : level;
}

/**
 * Normaliserer innsendt eller lagret policy til en komplett matrise.
 *
 * Ugyldig input gir standardverdien for den aktuelle cellen (eller hele
 * standardmatrisen når input ikke er et objekt). Returnerer alltid en ny
 * matrise uten delte referanser.
 */
export function normalizeFieldPolicyMatrix(input: unknown): FieldPolicyMatrix {
  const source = isRecord(input) ? input : {};
  const result = {} as FieldPolicyMatrix;

  for (const group of FIELD_GROUPS) {
    const groupSource = isRecord(source[group]) ? source[group] : {};
    const row = {} as Record<FieldRole, FieldAccessLevel>;
    for (const role of FIELD_ROLES) {
      const raw = groupSource[role];
      const fallback = DEFAULT_FIELD_POLICY_MATRIX[group][role];
      const level = isAccessLevel(raw) ? raw : fallback;
      row[role] = applyGuardrail(group, role, level);
    }
    result[group] = row;
  }

  return result;
}

/**
 * True når den normaliserte matrisen avviker fra standarden på minst én celle.
 * Ugyldige verdier som faller tilbake til standard regnes ikke som avvik.
 */
export function hasFieldPolicyOverride(input: unknown): boolean {
  const matrix = normalizeFieldPolicyMatrix(input);
  for (const group of FIELD_GROUPS) {
    for (const role of FIELD_ROLES) {
      if (matrix[group][role] !== DEFAULT_FIELD_POLICY_MATRIX[group][role]) {
        return true;
      }
    }
  }
  return false;
}
