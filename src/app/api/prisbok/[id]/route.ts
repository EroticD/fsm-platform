import { apiJson } from "@/lib/api-response";
import {
  deletePriceBook,
  getPriceBook,
  updatePriceBook,
  type PriceBookInput,
} from "@/server/price-books";
import {
  assertMutationOrigin,
  readMutationBody,
  requireApiUser,
  serviceErrorResponse,
} from "../_helpers";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const { id } = await params;
  const result = await getPriceBook(auth.user, id);
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readMutationBody(request);
  if (body.response) return body.response;

  const { id } = await params;
  const result = await updatePriceBook(
    auth.user,
    id,
    body.data as PriceBookInput,
  );
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const originError = assertMutationOrigin(request);
  if (originError) return originError;

  const { id } = await params;
  const result = await deletePriceBook(auth.user, id);
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}
