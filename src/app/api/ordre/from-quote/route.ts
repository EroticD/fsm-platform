import { createSalesOrderFromQuote } from "@/server/sales-orders";
import { failureResponse, jsonResponse, readJson, requireOrdersApi } from "../_shared";

/** Konverterer et tilbud til salgsordre (idempotent via SalesOrder.quoteId). */
export async function POST(request: Request) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const quoteId = typeof body.quoteId === "string" ? body.quoteId : "";
  const result = await createSalesOrderFromQuote(auth.user, quoteId);
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data, result.data.replay ? 200 : 201);
}
