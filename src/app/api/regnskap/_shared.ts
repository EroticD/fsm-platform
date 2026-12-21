import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { moduleApiGuard } from "@/lib/module-guards";
import { internalApiError } from "@/lib/api-errors";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import type { ServiceError } from "@/server/actor";

/** Felles session- og modulvakt for /api/regnskap/**. */
export async function requireAccountingApi(): Promise<
  | { ok: true; user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>> }
  | { ok: false; response: NextResponse }
> {
  const guard = await moduleApiGuard(ACCOUNTING_MODULE);
  if (guard) return { ok: false, response: guard };
  const user = await getCurrentUser();
  if (!user?.isActive) {
    return { ok: false, response: internalApiError("forbidden", 403) };
  }
  return { ok: true, user };
}

export function errorStatus(reason: ServiceError): number {
  switch (reason) {
    case "forbidden":
      return 403;
    case "not_found":
      return 404;
    case "conflict":
    case "in_use":
      return 409;
    case "invalid":
    case "missing_fields":
    case "too_large":
      return 400;
    case "rate_limited":
      return 429;
    default:
      return 500;
  }
}

export function failureResponse(result: { reason: ServiceError; details?: unknown }): NextResponse {
  return NextResponse.json(
    { error: result.reason, details: result.details ?? null },
    { status: errorStatus(result.reason), headers: { "Cache-Control": "no-store" } },
  );
}

export function jsonResponse(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
  } catch {
    // Tom eller ugyldig JSON behandles som tomt objekt.
  }
  return {};
}
