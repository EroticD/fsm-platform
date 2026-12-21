import { unlinkWorkOrderFromSalesOrder } from "@/server/sales-orders";
import { failureResponse, jsonResponse, requireOrdersApi } from "../../../_shared";

/** Fjerner koblingen mellom ordren og et oppdrag. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; workOrderId: string }> },
) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const { id, workOrderId } = await context.params;
  const result = await unlinkWorkOrderFromSalesOrder(auth.user, id, workOrderId);
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}
