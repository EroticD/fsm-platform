// i18n-ignore-file: interne API-feilkoder og meldingsnøkler, ikke UI-tekst.
import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { assertSameOrigin } from "@/lib/origin";
import { JSON_BODY_LIMIT, readJsonWithLimit } from "@/lib/request-body";
import { getCurrentUser } from "@/lib/session";
import type { ServiceActor, ServiceFailure } from "@/server/actor";

export async function requireApiUser(): Promise<
  { user: ServiceActor; response: null } | { user: null; response: NextResponse }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      response: internalApiError("not_authenticated", 401),
    };
  }
  if (!user.isActive) {
    return {
      user: null,
      response: internalApiError("user_not_found", 404),
    };
  }
  return { user: user as ServiceActor, response: null };
}

export function assertMutationOrigin(request: Request): NextResponse | null {
  if (!assertSameOrigin(request)) {
    return internalApiError("invalid_origin", 403);
  }
  return null;
}

export async function readMutationBody(
  request: Request,
): Promise<
  | { data: Record<string, unknown>; response: null }
  | { data: null; response: NextResponse }
> {
  const originError = assertMutationOrigin(request);
  if (originError) return { data: null, response: originError };

  const parsed = await readJsonWithLimit<Record<string, unknown>>(
    request,
    JSON_BODY_LIMIT,
  );
  if (!parsed.ok) {
    return {
      data: null,
      response:
        parsed.status === 413
          ? internalApiError("too_large", 413, {
              messageKey: "errors.api.tooLarge",
            })
          : internalApiError("invalid_json", 400, {
              messageKey: "errors.api.invalidJson",
            }),
    };
  }
  if (
    !parsed.data ||
    typeof parsed.data !== "object" ||
    Array.isArray(parsed.data)
  ) {
    return {
      data: null,
      response: internalApiError("invalid_data", 400, {
        messageKey: "errors.api.invalidData",
      }),
    };
  }
  return { data: parsed.data, response: null };
}

export function serviceErrorResponse(failure: ServiceFailure): NextResponse {
  switch (failure.reason) {
    case "forbidden":
      return internalApiError("forbidden", 403);
    case "not_found":
      return internalApiError("not_found", 404);
    case "invalid":
      return internalApiError("validation_error", 422, {
        messageKey: "errors.api.validation",
      });
    case "conflict":
      return internalApiError("conflict", 409, {
        details: failure.details,
      });
    default:
      return internalApiError("server_error", 500);
  }
}
