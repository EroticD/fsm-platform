import { apiJson } from "@/lib/api-response";
import { runReport } from "@/server/report-builder";
import {
  authorizeReportBuilderRequest,
  readJsonObject,
  reportBuilderError,
  requireSameOrigin,
} from "@/server/report-builder-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Forhåndsvisning av en ulagret rapportkonfigurasjon (seksjoner + filtere). */
export async function POST(request: Request) {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const body = await readJsonObject(request);
  if (!body.ok) return body.response;

  const result = await runReport(auth.actor, {
    sections: body.data.sections,
    filters: body.data.filters,
    name: typeof body.data.name === "string" ? body.data.name : null,
    description:
      typeof body.data.description === "string" ? body.data.description : null,
  });
  if (!result.ok) return reportBuilderError(result.reason);
  return apiJson(result.data);
}
