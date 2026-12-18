import { NextResponse } from "next/server";
import {
  guardTransferRoute,
  requireSameOrigin,
  transferFailureResponse,
  transferRateLimit,
} from "@/lib/customer-transfer/http";
import { downloadExportKey } from "@/server/customer-transfer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Laster ned nøkkelfilen for en kryptert eksport. Krever aktiv administrator,
 * samme-origin og samme eier som jobben. Svaret skal aldri caches eller deles.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const guard = await guardTransferRoute();
  if (!guard.ok) return guard.response;
  const { jobId } = await params;

  const origin = requireSameOrigin(request);
  if (origin) return origin;

  const limited = await transferRateLimit(
    `customer-transfer-key:${jobId}`,
    10,
    60 * 60 * 1000,
  );
  if (limited) return limited;

  const result = await downloadExportKey(guard.actor, jobId);
  if (!result.ok) return transferFailureResponse(result);

  return new NextResponse(result.data.content, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.data.fileName}"`,
      "Content-Length": String(Buffer.byteLength(result.data.content, "utf8")),
      "Cache-Control": "private, no-store",
      Vary: "Cookie",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Referrer-Policy": "no-referrer",
    },
  });
}
