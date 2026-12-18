import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { auditRequestContext, auditStandalone } from "@/lib/audit";
import { moduleApiGuard } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { getPurchaseOrderDispatchPayload } from "@/server/purchase-dispatch";

export const runtime = "nodejs";

/**
 * Nedlasting/API for ordreutsending. Returnerer den samme payloaden som ble
 * generert for ordren (JSON, CSV eller EDIFACT), avgrenset til aktørens
 * avdelinger. Øktbasert rute; den offentlige v1-API-et har egen autentisering.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await moduleApiGuard("inventory");
  if (guard) return guard;
  const user = await getCurrentUser();
  if (!user?.isActive) return internalApiError("forbidden", 403);

  const { id } = await params;
  const url = new URL(request.url);
  const result = await getPurchaseOrderDispatchPayload(user, id, {
    format: url.searchParams.get("format") ?? undefined,
    method: url.searchParams.get("method") ?? undefined,
  });
  if (!result.ok) {
    if (result.reason === "forbidden") return internalApiError("forbidden", 403);
    if (result.reason === "not_found") return internalApiError("not_found", 404);
    if (result.reason === "invalid") return internalApiError("invalid_data", 400);
    return internalApiError("invalid_data", 409);
  }

  try {
    await auditStandalone({
      entityType: "PurchaseOrder",
      entityId: result.data.orderId,
      action: `Lastet ned utsending for ${result.data.orderNumber} (${result.data.format})`,
      actionCode: "purchasing.order.dispatch_downloaded",
      actor: {
        id: user.id,
        name: user.name ?? null,
        email: user.email ?? null,
        departmentId: user.departmentId ?? null,
      },
      metadata: {
        format: result.data.format,
        method: result.data.method,
      },
      context: await auditRequestContext(),
    });
  } catch (error) {
    console.error("[audit] kunne ikke logge dispatch-download", error);
  }

  return new NextResponse(result.data.content, {
    headers: {
      "Content-Type": result.data.contentType,
      "Content-Disposition": `attachment; filename="${result.data.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
