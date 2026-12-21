import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { moduleApiGuard } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { getStockCount } from "@/server/stock-counts";

export const runtime = "nodejs";

/** Øktbasert detaljvisning for én varetelling med linjer og avviksrapport. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await moduleApiGuard("inventory");
  if (guard) return guard;
  const user = await getCurrentUser();
  if (!user?.isActive) return internalApiError("forbidden", 403);

  const { id } = await params;
  const result = await getStockCount(user, id);
  if (!result.ok) {
    if (result.reason === "forbidden") return internalApiError("forbidden", 403);
    if (result.reason === "not_found") return internalApiError("not_found", 404);
    return internalApiError("invalid_data", 400);
  }

  return NextResponse.json(
    { data: result.data },
    {
      headers: {
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
