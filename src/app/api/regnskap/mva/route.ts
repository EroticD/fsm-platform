import { NextResponse } from "next/server";
import { exportVatReturnCsv, getVatReturn } from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, requireAccountingApi } from "../_shared";

/** MVA-melding per termin som JSON eller CSV. */
export async function GET(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const query = {
    year: params.get("year") ?? undefined,
    term: params.get("termin") ?? params.get("term") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
  };
  if ((params.get("format") ?? "").toLowerCase() === "csv") {
    const result = await exportVatReturnCsv(auth.user, query);
    if (!result.ok) return failureResponse(result);
    return new NextResponse(result.data.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.data.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  const result = await getVatReturn(auth.user, query);
  if (!result.ok) return failureResponse(result);
  return jsonResponse({ report: result.data });
}
