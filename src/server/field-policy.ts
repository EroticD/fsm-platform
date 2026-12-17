// i18n-ignore-file: revisjonshandlingen lagrer en stabil norsk tekst og kode.
/**
 * Serverlag for den redigerbare feltpolicyen (RBAC-01).
 *
 * Lesing bruker en kort prosesscache fordi policyen sjekkes på hver
 * lesetjeneste. Lagring normaliserer matrisen med guardrails, skriver
 * singleton-raden og logger endringen med revisjonsloggen.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { auditStandalone } from "@/lib/audit";
import {
  DEFAULT_FIELD_POLICY_MATRIX,
  normalizeFieldPolicyMatrix,
} from "@/lib/field-policy";
import {
  FIELD_GROUPS,
  FIELD_ROLES,
  type FieldAccessLevel,
  type FieldGroup,
  type FieldPolicyMatrix,
  type FieldRole,
} from "@/lib/field-rbac";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

const CACHE_TTL_MS = 30_000;

let cache: { expiresAt: number; matrix: FieldPolicyMatrix } | null = null;

/** Tømmer prosesscachen. Brukes etter lagring og av tester. */
export function invalidateFieldPolicyCache(): void {
  cache = null;
}

type MatrixRow = Record<FieldRole, FieldAccessLevel>;

function sameGroup(
  left: MatrixRow,
  right: MatrixRow,
): boolean {
  return FIELD_ROLES.every((role) => left[role] === right[role]);
}

/**
 * Leser den lagrede feltpolicyen, normalisert. Mangler raden eller feiler
 * databasen, faller den tilbake til standardmatrisen uten å skrive cache for
 * feiltilfellet. Resultatet er alltid en kopi.
 */
export async function loadFieldPolicyMatrix(): Promise<FieldPolicyMatrix> {
  if (cache && cache.expiresAt > Date.now()) {
    return normalizeFieldPolicyMatrix(cache.matrix);
  }

  try {
    const row = await prisma.fieldPolicySetting.findUnique({
      where: { id: "default" },
    });
    const matrix = normalizeFieldPolicyMatrix(row?.matrix ?? null);
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, matrix };
    return normalizeFieldPolicyMatrix(matrix);
  } catch {
    return normalizeFieldPolicyMatrix(null);
  }
}

/**
 * Lagrer feltpolicyen for administrator eller en aktiv bruker med
 * `settings.manage`. Guardrails håndheves av normaliseringen (ADMIN låses til
 * «full» og CUSTOMER/USER begrenses), slik at en ugyldig verdi justeres i
 * stedet for å avvise hele lagringen.
 *
 * Revisjonsloggen lagrer bare gruppene som faktisk endret seg.
 */
export async function saveFieldPolicyMatrix(
  actor: ServiceActor | null | undefined,
  input: unknown,
): Promise<ServiceResult> {
  if (!actor || !actor.isActive) return fail("forbidden");
  if (!isAdminActor(actor) && !can(actor, "settings.manage")) {
    return fail("forbidden");
  }

  const next = normalizeFieldPolicyMatrix(input);

  let current: FieldPolicyMatrix = normalizeFieldPolicyMatrix(null);
  try {
    const row = await prisma.fieldPolicySetting.findUnique({
      where: { id: "default" },
    });
    if (row?.matrix !== undefined && row?.matrix !== null) {
      current = normalizeFieldPolicyMatrix(row.matrix);
    }
  } catch {
    current = DEFAULT_FIELD_POLICY_MATRIX;
  }

  const before: Partial<Record<FieldGroup, MatrixRow>> = {};
  const after: Partial<Record<FieldGroup, MatrixRow>> = {};
  for (const group of FIELD_GROUPS) {
    if (!sameGroup(current[group], next[group])) {
      before[group] = { ...current[group] };
      after[group] = { ...next[group] };
    }
  }

  await prisma.fieldPolicySetting.upsert({
    where: { id: "default" },
    create: {
      id: "default",
      matrix: next as unknown as Prisma.InputJsonValue,
      updatedById: actor.id,
    },
    update: {
      matrix: next as unknown as Prisma.InputJsonValue,
      updatedById: actor.id,
    },
  });

  invalidateFieldPolicyCache();

  await auditStandalone({
    entityType: "FieldPolicySetting",
    entityId: "default",
    action: "Oppdaterte feltpolicy for feltnivå",
    actionCode: "settings.fieldPolicy.updated",
    actor: toAuditActor(actor),
    metadata: { before, after } as unknown as Prisma.InputJsonValue,
  });

  return ok(undefined);
}
