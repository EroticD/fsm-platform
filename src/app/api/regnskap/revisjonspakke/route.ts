import { NextResponse } from "next/server";
import { exportAuditPackage } from "@/server/accounting-ledger";
import { failureResponse, requireAccountingApi } from "../_shared";

/** Revisjonspakke som ZIP, JSON eller CSV (hovedbok, MVA, bank, fakturaer m.m.). */
export async function GET(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await exportAuditPackage(auth.user, {
    year: params.get("year") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    format: params.get("format") ?? undefined,
    type: params.get("type") ?? undefined,
  });
  if (!result.ok) return failureResponse(result);
  const { body, filename, contentType, format } = result.data;
  const responseBody =
    typeof body === "string" ? body : new Uint8Array(body);
  return new NextResponse(responseBody, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Audit-Package-Format": format,
    },
  });
}
