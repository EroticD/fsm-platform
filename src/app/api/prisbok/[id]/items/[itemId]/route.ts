import { apiJson } from "@/lib/api-response";
import {
  deletePriceBookItem,
  updatePriceBookItem,
  type PriceBookItemInput,
} from "@/server/price-books";
import {
  assertMutationOrigin,
  readMutationBody,
  requireApiUser,
  serviceErrorResponse,
} from "../../../_helpers";

export const runtime = "nodejs";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readMutationBody(request);
  if (body.response) return body.response;

  const { id, itemId } = await params;
  const result = await updatePriceBookItem(auth.user, {
    ...(body.data as PriceBookItemInput),
    priceBookId: id,
    id: itemId,
  });
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const originError = assertMutationOrigin(request);
  if (originError) return originError;

  const { id, itemId } = await params;
  const result = await deletePriceBookItem(auth.user, {
    priceBookId: id,
    id: itemId,
  });
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}
