import { createJournalEntry, listJournalEntries } from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, readJson, requireAccountingApi } from "../_shared";

/** Liste over bilag (GET) og oppretting av manuelt bilag (POST). */
export async function GET(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await listJournalEntries(auth.user, {
    year: params.get("year") ?? undefined,
    status: params.get("status") ?? undefined,
    type: params.get("type") ?? undefined,
    search: params.get("q") ?? params.get("search") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    page: Number(params.get("page") ?? params.get("side") ?? "1") || 1,
    pageSize: Number(params.get("pageSize") ?? "50") || 50,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}

export async function POST(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const result = await createJournalEntry(auth.user, {
    date: body.date,
    description: body.description,
    type: body.type ?? "MANUAL",
    status: body.status,
    sourceType: body.sourceType,
    sourceId: body.sourceId,
    sourceReference: body.sourceReference,
    lines: body.lines,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(
    { entry: result.data.entry, created: result.data.created },
    result.data.created ? 201 : 200,
  );
}
