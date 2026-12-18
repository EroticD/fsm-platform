import { NextResponse } from "next/server";
import { apiJson, API_RESPONSE_HEADERS } from "@/lib/api-response";
import {
  createReportDefinition,
  listReportDefinitions,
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

/** Lagrede rapportdefinisjoner brukeren eier eller kan kjøre. */
export async function GET() {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;

  const result = await listReportDefinitions(auth.actor);
  if (!result.ok) return reportBuilderError(result.reason);
  return apiJson(result.data.map(serializeDefinition));
}

/** Oppretter en ny rapportdefinisjon. Validering skjer i tjenestelaget. */
export async function POST(request: Request) {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;
  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const body = await readJsonObject(request);
  if (!body.ok) return body.response;

  const result = await createReportDefinition(auth.actor, body.data);
  if (!result.ok) return reportBuilderError(result.reason);
  return NextResponse.json(
    { data: serializeDefinition(result.data) },
    { status: 201, headers: API_RESPONSE_HEADERS },
  );
}
