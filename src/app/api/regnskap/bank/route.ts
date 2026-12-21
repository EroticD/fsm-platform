import {
  createBankAccount,
  listBankAccounts,
  listBankTransactions,
} from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, readJson, requireAccountingApi } from "../_shared";

/** Bankkontoer og transaksjoner. GET = les, POST = opprett bankkonto. */
export async function GET(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const accounts = await listBankAccounts();
  const transactions = await listBankTransactions(auth.user, {
    bankAccountId: params.get("bankAccountId") ?? undefined,
    status: params.get("status") ?? undefined,
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    page: Number(params.get("page") ?? "1") || 1,
    pageSize: Number(params.get("pageSize") ?? "100") || 100,
  });
  if (!transactions.ok) return failureResponse(transactions);
  return jsonResponse({ accounts, ...transactions.data });
}

export async function POST(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const body = await readJson(request);
  const result = await createBankAccount(auth.user, {
    name: body.name,
    accountNumber: body.accountNumber,
    ledgerAccountNumber: body.ledgerAccountNumber,
    currency: body.currency,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data, 201);
}
