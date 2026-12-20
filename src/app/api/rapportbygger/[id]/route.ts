import { apiJson } from "@/lib/api-response";
import {
  deleteReportDefinition,
  getReportDefinition,
  updateReportDefinition,
} from "@/server/report-builder";
import {
  authorizeReportBuilderRequest,
  readJsonObject,
  reportBuilderError,
  requireSameOrigin,
  serializeDefinition,
} from "@/server/report-builder-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

/** Henter én rapportdefinisjon. `allowedRoles` sjekkes ved kjøring/eksport. */
export async function GET(_request: Request, { params }: Context) {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;
  const { id } = await params;

  const result = await getReportDefinition(auth.actor, id);
  if (!result.ok) return reportBuilderError(result.reason);
  return apiJson(serializeDefinition(result.data));
}

/** Oppdaterer en definisjon. Bare eier eller administrator har lov. */
export async function PATCH(request: Request, { params }: Context) {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const body = await readJsonObject(request);
  if (!body.ok) return body.response;
  const { id } = await params;

  const result = await updateReportDefinition(auth.actor, id, body.data);
  if (!result.ok) return reportBuilderError(result.reason);
  return apiJson(serializeDefinition(result.data));
}

/** Sletter en definisjon. Bare eier eller administrator har lov. */
export async function DELETE(request: Request, { params }: Context) {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const { id } = await params;
  const result = await deleteReportDefinition(auth.actor, id);
  if (!result.ok) return reportBuilderError(result.reason);
  return apiJson(result.data);
}
