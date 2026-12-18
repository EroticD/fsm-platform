import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import {
  exportReportCsv,
  exportReportPdf,
  type ReportExportInput,
} from "@/server/report-builder";
import {
  authorizeReportBuilderRequest,
  reportBuilderError,
} from "@/server/report-builder-http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fileHeaders(fileName: string, contentType: string, length: number) {
  return {
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${fileName}"`,
    "Content-Length": String(length),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
  };
}

/**
 * Eksport av en rapportdefinisjon (`?id=…`) eller en ulagret konfigurasjon
 * (`?sections=a,b&fra=…&til=…`). `?format=csv|pdf`, standard CSV. Samme
 * tjenestelag og maskering som forhåndsvisningen.
 */
export async function GET(request: Request) {
  const auth = await authorizeReportBuilderRequest();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const params = url.searchParams;
  const format = (params.get("format") ?? "csv").trim().toLowerCase();
  if (format !== "csv" && format !== "pdf") {
    return internalApiError("invalid_request", 400);
  }

  const id = params.get("id")?.trim();
  const sections = (params.get("sections") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  const input: ReportExportInput = {
    definitionId: id || null,
    sections,
    filters: {
      from: params.get("fra") ?? params.get("from") ?? "",
      to: params.get("til") ?? params.get("to") ?? "",
      departmentId: params.get("avdeling") ?? params.get("departmentId") ?? "",
      customerId: params.get("kunde") ?? params.get("customerId") ?? "",
      technicianId: params.get("tekniker") ?? params.get("technicianId") ?? "",
    },
    name: params.get("navn") ?? null,
    locale: params.get("locale") ?? "nb",
  };

  if (format === "csv") {
    const result = await exportReportCsv(auth.actor, input);
    if (!result.ok) return reportBuilderError(result.reason);
    return new NextResponse(result.data.csv, {
      headers: fileHeaders(
        result.data.fileName,
        "text/csv; charset=utf-8",
        Buffer.byteLength(result.data.csv, "utf8"),
      ),
    });
  }

  const result = await exportReportPdf(auth.actor, input);
  if (!result.ok) return reportBuilderError(result.reason);
  return new NextResponse(new Uint8Array(result.data.buffer), {
    headers: fileHeaders(
      result.data.fileName,
      "application/pdf",
      result.data.buffer.length,
    ),
  });
}
