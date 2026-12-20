import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { assertSameOrigin } from "@/lib/origin";
import { getCurrentUser, isOffice } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { moduleApiGuard } from "@/lib/module-guards";
import { readJsonWithLimit } from "@/lib/request-body";
import type { ReportDefinition } from "@/lib/report-builder";
import type { ServiceActor, ServiceError } from "./actor";

/**
 * Delt HTTP-lag for rapportbygger-rutene (/api/rapportbygger/**).
 *
 * Tilgangskontrollen er den samme som lønnsomhetsruten: `bi`-modulen må være
 * på, og aktøren må være aktiv kontor-/adminbruker med `reports.view`.
 * `allowedRoles` på den enkelte definisjonen håndheves i tjenestelaget.
 */

export type AuthorizedReportBuilder =
  | { ok: true; actor: ServiceActor }
  | { ok: false; response: NextResponse };

export async function authorizeReportBuilderRequest(): Promise<AuthorizedReportBuilder> {
  const moduleGuard = await moduleApiGuard("bi");
  if (moduleGuard) return { ok: false, response: moduleGuard };

  const user = await getCurrentUser();
  if (
    !user?.isActive ||
    !isOffice(user.role) ||
    !hasPermission(user, "reports.view")
  ) {
    return { ok: false, response: internalApiError("forbidden", 403) };
  }
  return { ok: true, actor: user as ServiceActor };
}

/** Oversetter tjenestefeil til stabile HTTP-statuser. */
export function reportBuilderError(reason: ServiceError): NextResponse {
  switch (reason) {
    case "forbidden":
      return internalApiError("forbidden", 403);
    case "not_found":
      return internalApiError("not_found", 404);
    case "conflict":
      return internalApiError("conflict", 409);
    case "too_large":
      return internalApiError("export_too_large", 413);
    case "invalid":
    case "missing_fields":
      return internalApiError("invalid_data", 400);
    default:
      return internalApiError("server_error", 500);
  }
}

export function requireSameOrigin(request: Request): NextResponse | null {
  if (assertSameOrigin(request)) return null;
  return internalApiError("invalid_origin", 403);
}

export type JsonBodyResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: NextResponse };

export async function readJsonObject(
  request: Request,
): Promise<JsonBodyResult> {
  const parsed = await readJsonWithLimit<unknown>(request);
  if (!parsed.ok) {
    return {
      ok: false,
      response:
        parsed.status === 413
          ? internalApiError("too_large", 413)
          : internalApiError("invalid_json", 400),
    };
  }
  if (
    !parsed.data ||
    typeof parsed.data !== "object" ||
    Array.isArray(parsed.data)
  ) {
    return { ok: false, response: internalApiError("invalid_json", 400) };
  }
  return { ok: true, data: parsed.data as Record<string, unknown> };
}

export function serializeDefinition(definition: ReportDefinition) {
  return {
    id: definition.id,
    name: definition.name,
    description: definition.description,
    sections: definition.sections,
    filters: {
      from: definition.filters.from,
      to: definition.filters.to,
      departmentId: definition.filters.departmentId,
      customerId: definition.filters.customerId,
      technicianId: definition.filters.technicianId,
    },
    allowedRoles: definition.allowedRoles,
    createdById: definition.createdById,
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
  };
}
