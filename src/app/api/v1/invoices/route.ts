import { authenticateApiRequest } from "@/lib/api-auth";
import { apiError, apiJson } from "@/lib/api-response";
import { parseDateOnly } from "@/lib/dates";
import { moduleEnabled } from "@/server/modules";
import {
  isInvoiceStatus,
  listInvoices,
  type InvoiceStatusValue,
} from "@/server/invoices";
import {
  canReadInvoices,
  invoiceError,
  serializeInvoiceList,
} from "./_shared";

export const runtime = "nodejs";

function text(value: string | null): string {
  return (value ?? "").trim();
}

/** Fakturaer i brukerens avdelings- eller kundeomfang. */
export async function GET(request: Request) {
  const auth = await authenticateApiRequest(request);
  if (!auth.ok) return auth.response;

  if (!(await moduleEnabled("invoicing"))) {
    return apiError("not_found", 404, {
      messageKey: "errors.api.notFound",
    });
  }
  if (!canReadInvoices(auth.actor)) {
    return apiError("forbidden", 403, {
      messageKey: "errors.api.forbidden",
    });
  }

  const url = new URL(request.url);
  const params = url.searchParams;
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const limit = Math.max(
    1,
    Math.min(100, Number.parseInt(params.get("limit") ?? "50", 10) || 50),
  );
  const statusRaw = text(params.get("status"));
  if (statusRaw && !isInvoiceStatus(statusRaw)) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.validation",
      details: { field: "status" },
    });
  }
  const from = text(params.get("from"));
  if (from && !parseDateOnly(from)) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.validation",
      details: { field: "from" },
    });
  }
  const to = text(params.get("to"));
  if (to && !parseDateOnly(to)) {
    return apiError("validation_error", 400, {
      messageKey: "errors.api.validation",
      details: { field: "to" },
    });
  }
  const overdueRaw = text(params.get("overdue"));
  const customerId = text(params.get("customerId")).slice(0, 100);
  const query = text(params.get("q")).slice(0, 100);

  const result = await listInvoices(auth.actor, {
    page,
    pageSize: limit,
    status: statusRaw ? (statusRaw as InvoiceStatusValue) : null,
    overdue: overdueRaw === "1" || overdueRaw === "true",
    customerId: customerId || undefined,
    query: query || undefined,
    from: from || undefined,
    to: to || undefined,
  });
  if (!result.ok) return invoiceError(result.reason, result.details);

  const total = result.data.total;
  return apiJson(result.data.invoices.map(serializeInvoiceList), {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  });
}
