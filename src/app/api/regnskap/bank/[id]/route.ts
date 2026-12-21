import { matchBankTransaction } from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, readJson, requireAccountingApi } from "../../_shared";

/**
 * Matcher én banktransaksjon: auto (KID/referanse/beløp), eksplisitt faktura,
 * manuell avstemming eller ignore. `mode` styrer handlingen.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const { id } = await context.params;
  const body = await readJson(request);
  const result = await matchBankTransaction(auth.user, id, {
    mode: body.mode,
    invoiceId: body.invoiceId,
    entryId: body.entryId,
    note: body.note,
  });
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}
