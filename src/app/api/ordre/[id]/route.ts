import { getSalesOrder, updateSalesOrder } from "@/server/sales-orders";
import { failureResponse, jsonResponse, readJson, requireOrdersApi } from "../_shared";

/** Henter én salgsordre (GET) eller oppdaterer en kladd (PATCH). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const result = await getSalesOrder(auth.user, id);
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const body = await readJson(request);
  const result = await updateSalesOrder(auth.user, id, {
    title: body.title,
    customerId: body.customerId,
    contactId: body.contactId,
    departmentId: body.departmentId,
    currency: body.currency,
    exchangeRate: body.exchangeRate,
    discountPercent: body.discountPercent,
    discountAmount: body.discountAmount,
    vatRate: body.vatRate,
    notes: body.notes,
    orderDate: body.orderDate,
    deliveryDate: body.deliveryDate,
    lines: body.lines,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}
