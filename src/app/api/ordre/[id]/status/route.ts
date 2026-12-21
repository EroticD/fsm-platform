import { updateSalesOrderStatus } from "@/server/sales-orders";
import { failureResponse, jsonResponse, readJson, requireOrdersApi } from "../../_shared";

/** Endrer status på en salgsordre (POST { status }). */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const body = await readJson(request);
  const result = await updateSalesOrderStatus(auth.user, id, body.status);
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}
