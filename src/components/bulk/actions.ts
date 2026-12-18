"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/session";
import {
  executeBulkOperation,
  previewBulkOperation,
} from "@/server/bulk-operations";
import type { ServiceFailure } from "@/server/actor";
import type {
  BulkActionResponse,
  BulkExecutionResult,
  BulkPreview,
} from "@/lib/bulk-operations";

/**
 * Tynne server-action-wrappere rundt tjenestelaget. All autorisasjon,
 * validering, scope og revisjon ligger i `src/server/bulk-operations.ts`.
 */

// Samme kodeliste som tjenestelaget kan returnere i `details.code`. Listen
// sørger også for at i18n-sjekken ser at nøklene er i bruk.
const ERROR_KEYS = new Set([
  "bulk.errors.forbidden",
  "bulk.errors.generic",
  "bulk.errors.invalidRequest",
  "bulk.errors.unsupportedAction",
  "bulk.errors.tooManyRows",
  "bulk.errors.missingValue",
  "bulk.errors.invalidStatus",
  "bulk.errors.invalidPriority",
  "bulk.errors.missingTags",
  "bulk.errors.tooManyTags",
  "bulk.errors.invalidTechnician",
  "bulk.errors.unknownTag",
]);

function errorCode(failure: ServiceFailure): string {
  if (failure.reason === "forbidden") return "bulk.errors.forbidden";
  const details = failure.details;
  if (details && typeof details === "object") {
    const code = (details as { code?: unknown }).code;
    if (typeof code === "string" && ERROR_KEYS.has(code)) return code;
  }
  return "bulk.errors.invalidRequest";
}

export async function previewBulkOperationAction(
  input: unknown,
): Promise<BulkActionResponse<BulkPreview>> {
  const actor = await getCurrentUser();
  if (!actor) return { ok: false, code: "bulk.errors.forbidden" };

  const result = await previewBulkOperation(actor, input);
  if (!result.ok) return { ok: false, code: errorCode(result) };
  return { ok: true, data: result.data };
}

export async function executeBulkOperationAction(
  input: unknown,
): Promise<BulkActionResponse<BulkExecutionResult>> {
  const actor = await getCurrentUser();
  if (!actor) return { ok: false, code: "bulk.errors.forbidden" };

  const result = await executeBulkOperation(actor, input);
  if (!result.ok) return { ok: false, code: errorCode(result) };

  revalidatePath("/kunder");
  revalidatePath("/enheter");
  revalidatePath("/oppdrag");
  revalidatePath("/oppdrag/slettede");
  revalidatePath("/");
  return { ok: true, data: result.data };
}
