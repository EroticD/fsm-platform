import {
  createWorkOrderForSalesOrder,
  linkWorkOrderToSalesOrder,
} from "@/server/sales-orders";
import { failureResponse, jsonResponse, readJson, requireOrdersApi } from "../../_shared";

/**
 * Kobler et eksisterende oppdrag (`{ workOrderId }`) eller oppretter et nytt
 * oppdrag fra ordren (`{ title?, description?, scheduledFor?, scheduledTo?, siteId? }`).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const body = await readJson(request);
  const workOrderId =
    typeof body.workOrderId === "string" ? body.workOrderId.trim() : "";

  if (workOrderId) {
    const result = await linkWorkOrderToSalesOrder(auth.user, id, workOrderId);
    if (!result.ok) return failureResponse(result);
    return jsonResponse(result.data, result.data.alreadyLinked ? 200 : 201);
  }

  const result = await createWorkOrderForSalesOrder(auth.user, id, {
    title: body.title,
    description: body.description,
    scheduledFor: body.scheduledFor,
    scheduledTo: body.scheduledTo,
    siteId: body.siteId,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data, 201);
}
