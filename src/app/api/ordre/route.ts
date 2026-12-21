import { createSalesOrder, listSalesOrders } from "@/server/sales-orders";
import { failureResponse, jsonResponse, readJson, requireOrdersApi } from "./_shared";

/** Liste over salgsordrer (GET) og oppretting av salgsordre (POST). */
export async function GET(request: Request) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await listSalesOrders(auth.user, {
    status: params.get("status") ?? undefined,
    query: params.get("q") ?? params.get("search") ?? undefined,
    customerId: params.get("customerId") ?? undefined,
    page: Number(params.get("page") ?? params.get("side") ?? "1") || 1,
    pageSize: Number(params.get("pageSize") ?? "25") || 25,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}

export async function POST(request: Request) {
  const auth = await requireOrdersApi();
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const result = await createSalesOrder(auth.user, {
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
  return jsonResponse(result.data, 201);
}
