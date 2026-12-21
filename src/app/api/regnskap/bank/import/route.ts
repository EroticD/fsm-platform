import { importBankTransactions } from "@/server/accounting-ledger";
import { failureResponse, jsonResponse, readJson, requireAccountingApi } from "../../_shared";

/**
 * Importerer banktransaksjoner fra JSON { bankAccountId, text, format } eller
 * multipart/form-data med CSV-fil/tekst. Støtter CSV og OCR-linjer med KID.
 */
export async function POST(request: Request) {
  const auth = await requireAccountingApi();
  if (!auth.ok) return auth.response;
  const contentType = request.headers.get("content-type") ?? "";
  let input: {
    bankAccountId?: unknown;
    text?: unknown;
    format?: unknown;
    fallbackDate?: unknown;
  };
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("file");
    let text = String(form.get("csv") ?? form.get("text") ?? "");
    if (file && typeof file === "object" && "text" in file && typeof file.text === "function") {
      const fileText = await (file as File).text();
      if (fileText.trim()) text = fileText;
    }
    input = {
      bankAccountId: form.get("bankAccountId"),
      text,
      format: form.get("format") ?? "auto",
      fallbackDate: form.get("fallbackDate") ?? undefined,
    };
  } else {
    const body = await readJson(request);
    input = {
      bankAccountId: body.bankAccountId,
      text: body.text ?? body.csv,
      format: body.format,
      fallbackDate: body.fallbackDate,
    };
  }
  const result = await importBankTransactions(auth.user, input);
  if (!result.ok) return failureResponse(result);
  return jsonResponse(result.data);
}
