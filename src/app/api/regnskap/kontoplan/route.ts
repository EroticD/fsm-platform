import { listLedgerAccounts, saveLedgerAccount } from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, readJson, requireAccountingApi } from "../_shared";

/** Kontoplan: les (GET) og opprett/oppdater konto (POST). */
export async function GET() {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const accounts = await listLedgerAccounts();
  return jsonResponse({ accounts });
}

export async function POST(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const result = await saveLedgerAccount(auth.user, {
    id: body.id,
    accountNumber: body.accountNumber,
    name: body.name,
    type: body.type,
    isActive: body.isActive,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data, result.data.created ? 201 : 200);
}
