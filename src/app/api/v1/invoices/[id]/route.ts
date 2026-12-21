import { authenticateApiRequest } from "@/lib/api-auth";
import { apiError, apiJson } from "@/lib/api-response";
import { moduleEnabled } from "@/server/modules";
import { getInvoice } from "@/server/invoices";
import {
  canReadInvoices,
  invoiceError,
  serializeInvoiceDetail,
} from "../_shared";

export const runtime = "nodejs";

/** Én faktura med linjer, betalinger og kreditnotaer. */
export async function GET(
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
  if (!canReadInvoices(auth.actor)) {
    return apiError("forbidden", 403, {
      messageKey: "errors.api.forbidden",
    });
  }

  const { id } = await params;
  const result = await getInvoice(auth.actor, id);
  if (!result.ok) return invoiceError(result.reason, result.details);
  return apiJson(serializeInvoiceDetail(result.data));
}
