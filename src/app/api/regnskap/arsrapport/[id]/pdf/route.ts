// i18n-ignore-file: API-feil og filnavn er driftsdata, ikke UI-tekst.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { internalApiError } from "@/lib/api-errors";
import { attachmentDisposition, inlineDisposition } from "@/lib/http";
import { allowRequestDb } from "@/lib/rate-limit-db";
import { getRequestLocale } from "@/lib/request-locale";
import { MODULE_BY_KEY, type ModuleKey } from "@/lib/modules";
import { moduleEnabled } from "@/server/modules";
import {
  canAccessAnnualAccounts,
  getAnnualReportPdf,
} from "@/server/annual-accounts";

export const runtime = "nodejs";

const ACCOUNTING_MODULE = "accounting" as ModuleKey;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (Object.prototype.hasOwnProperty.call(MODULE_BY_KEY, ACCOUNTING_MODULE)) {
    if (!(await moduleEnabled(ACCOUNTING_MODULE))) {
      return internalApiError("not_found", 404);
    }
  }

  const viewer = await getCurrentUser();
  if (!viewer) return internalApiError("not_authenticated", 401);
  if (!viewer.isActive || !canAccessAnnualAccounts(viewer)) {
    return internalApiError("forbidden", 403);
  }

  const limit = await allowRequestDb(`annual-report-pdf:${viewer.id}`, 20, 60_000);
  if (!limit.allowed) {
    return internalApiError("rate_limited", 429, {
      headers: { "Retry-After": String(limit.retryAfterSeconds) },
    });
  }

  const { id } = await params;
  const fiscalYearId = id?.trim();
  if (!fiscalYearId || !/^[A-Za-z0-9_-]{1,64}$/.test(fiscalYearId)) {
    return internalApiError("invalid_data", 400);
  }

  const url = new URL(request.url);
  const wantsInline =
    url.searchParams.get("inline") === "1" &&
    url.searchParams.get("download") !== "1";

  const result = await getAnnualReportPdf(
    viewer,
    fiscalYearId,
    await getRequestLocale(),
  );
  if (!result.ok) {
    if (result.reason === "forbidden") return internalApiError("forbidden", 403);
    if (result.reason === "not_found") return internalApiError("not_found", 404);
    if (result.reason === "invalid") return internalApiError("invalid_data", 400);
    return internalApiError("server_error", 500);
  }

  const fileName = result.data.fileName.toLowerCase().endsWith(".pdf")
    ? result.data.fileName
    : `${result.data.fileName}.pdf`;

  return new NextResponse(new Uint8Array(result.data.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": wantsInline
        ? inlineDisposition(fileName)
        : attachmentDisposition(fileName),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
