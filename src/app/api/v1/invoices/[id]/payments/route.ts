import { authenticateApiRequest } from "@/lib/api-auth";
import { apiError, apiJson } from "@/lib/api-response";
import { JSON_BODY_LIMIT, readJsonWithLimit } from "@/lib/request-body";
import { moduleEnabled } from "@/server/modules";
import { registerPayment } from "@/server/invoices";
import {
  canManageInvoices,
  invoiceError,
} from "../../_shared";

export const runtime = "nodejs";

const PAYMENT_FIELDS = new Set([
  "amount",
  "paidAt",
  "method",
  "reference",
  "note",
  "idempotencyKey",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Registrerer en betaling på fakturaen. `idempotencyKey` kan sendes i body
 * eller som `Idempotency-Key`-header; samme nøkkel på samme faktura returnerer
 * samme betalingsrad (`200` med `Idempotent-Replay: true`) og aldri et
 * dobbeltbeløp.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;

  if (!(await moduleEnabled("invoicing"))) {
    return apiError("not_found", 404, {
      messageKey: "errors.api.notFound",
    });
  }
  if (!canManageInvoices(auth.actor)) {
    return apiError("forbidden", 403, {
      messageKey: "errors.api.forbidden",
    });
  }

  const parsed = await readJsonWithLimit<unknown>(request, JSON_BODY_LIMIT);
  if (!parsed.ok) {
    return parsed.status === 413
      ? apiError("validation_error", 413, { messageKey: "errors.api.tooLarge" })
      : apiError("validation_error", 400, {
          messageKey: "errors.api.invalidJson",
        });
  }
  if (!isRecord(parsed.data)) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.bodyObject",
    });
  }

  const body = parsed.data;
  const unknownField = Object.keys(body).find((key) => !PAYMENT_FIELDS.has(key));
  if (unknownField) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.validation",
      details: { field: unknownField },
    });
  }

  const bodyKey = text(body.idempotencyKey);
  const headerKey = (request.headers.get("idempotency-key") ?? "").trim();
  if (bodyKey && headerKey && bodyKey !== headerKey) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.validation",
      details: { field: "idempotencyKey" },
    });
  }
  const idempotencyKey = bodyKey || headerKey;
  if (!idempotencyKey) {
    return apiError("validation_error", 422, {
      messageKey: "errors.api.validation",
      details: { field: "idempotencyKey" },
    });
  }
  if (idempotencyKey.length > 100) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.validation",
      details: { field: "idempotencyKey" },
    });
  }
  if (body.amount === undefined || body.amount === null || body.amount === "") {
    return apiError("validation_error", 422, {
      messageKey: "errors.api.validation",
      details: { field: "amount" },
    });
  }

  const { id } = await params;
  const result = await registerPayment(auth.actor, id, {
    amount: body.amount,
    paidAt: body.paidAt,
    method: body.method,
    reference: body.reference,
    note: body.note,
    idempotencyKey,
  });
  if (!result.ok) return invoiceError(result.reason, result.details);

  const duplicate = result.data.duplicate;
  const response = apiJson(
    {
      paymentId: result.data.paymentId,
      invoiceId: id,
      duplicate,
      status: result.data.status,
    },
    duplicate ? 200 : 201,
  );
  if (duplicate) {
    response.headers.set("Idempotent-Replay", "true");
  } else {
    response.headers.set("Location", `/api/v1/invoices/${id}`);
  }
  return response;
}
