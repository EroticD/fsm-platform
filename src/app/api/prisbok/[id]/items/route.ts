import { apiJson } from "@/lib/api-response";
import {
  addPriceBookItem,
  type PriceBookItemInput,
} from "@/server/price-books";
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

  const { id } = await params;
  const result = await addPriceBookItem(auth.user, {
    ...(body.data as PriceBookItemInput),
    priceBookId: id,
  });
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data, 201);
}
