import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { moduleApiGuard } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { listStockCounts } from "@/server/stock-counts";

export const runtime = "nodejs";

/** Øktbasert liste over varetellinger innenfor aktørens avdelingsomfang. */
export async function GET(request: Request) {
  const guard = await moduleApiGuard("inventory");
  if (guard) return guard;
  const user = await getCurrentUser();
  if (!user?.isActive) return internalApiError("forbidden", 403);

  const url = new URL(request.url);
  const result = await listStockCounts(user, {
    q: url.searchParams.get("q") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
  });
  if (!result.ok) {
    if (result.reason === "forbidden") return internalApiError("forbidden", 403);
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
