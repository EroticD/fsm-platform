import { internalApiError } from "@/lib/api-errors";
import { apiJson } from "@/lib/api-response";
import { applyPriceBookToQuote } from "@/server/quotes";
import {
  readMutationBody,
  requireApiUser,
  serviceErrorResponse,
} from "../../_helpers";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readMutationBody(request);
  if (body.response) return body.response;

  const quoteId = body.data.quoteId;
  if (typeof quoteId !== "string" || quoteId.trim() === "") {
    return internalApiError("missing_field", 400, {
      messageKey: "errors.api.missingField",
    });
  }

  const { id } = await params;
  const result = await applyPriceBookToQuote(auth.user, quoteId, {
    priceBookId: id,
    tier: body.data.tier,
  });
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}
