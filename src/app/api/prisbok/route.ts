import { apiJson } from "@/lib/api-response";
import {
  createPriceBook,
  listPriceBooks,
  type PriceBookInput,
} from "@/server/price-books";
import {
  readMutationBody,
  requireApiUser,
  serviceErrorResponse,
} from "./_helpers";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? url.searchParams.get("query");
  const active = url.searchParams.get("active");
  const activeOnly = active === "1" || active === "true";

  const result = await listPriceBooks(auth.user, { query, activeOnly });
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data);
}

export async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.response) return auth.response;

  const body = await readMutationBody(request);
  if (body.response) return body.response;

  const result = await createPriceBook(
    auth.user,
    body.data as PriceBookInput,
  );
  if (!result.ok) return serviceErrorResponse(result);
  return apiJson(result.data, 201);
}
