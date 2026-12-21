import { autoMatchBankTransactions } from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, readJson, requireAccountingApi } from "../../_shared";

/** Autoavstemmer alle uavstemte banktransaksjoner (eventuelt for én konto). */
export async function POST(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const bankAccountId =
    typeof body.bankAccountId === "string" && body.bankAccountId.trim()
      ? body.bankAccountId.trim()
      : undefined;
  const result = await autoMatchBankTransactions(auth.user, bankAccountId);
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}
