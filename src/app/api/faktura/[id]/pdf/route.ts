// i18n-ignore-file: revisjonshandlinger er stabile driftsdata, ikke UI-tekst.
import { NextResponse } from "next/server";
import { internalApiError } from "@/lib/api-errors";
import { auditRequestContext, auditStandalone } from "@/lib/audit";
import { attachmentDisposition, inlineDisposition } from "@/lib/http";
import { moduleApiGuard } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { getInvoicePdf } from "@/server/invoices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function logPdfView(input: {
  userId: string;
  invoiceId: string;
  inline: boolean;
}) {
  try {
    const user = await getCurrentUser();
    if (!user) return;
    await auditStandalone({
      entityType: "Invoice",
      entityId: input.invoiceId,
      action: "Viste faktura-PDF",
      actor: {
        id: user.id,
        name: user.name ?? null,
        email: user.email ?? null,
        departmentId: user.departmentId ?? null,
      },
      actionCode: "invoice.pdf.viewed",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { delivery: input.inline ? "inline" : "attachment" },
      context: await auditRequestContext(),
    });
  } catch {
    // Revisjonslogging skal ikke hindre nedlasting av et gyldig dokument.
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await moduleApiGuard("invoicing");
  if (guard) return guard;
  const user = await getCurrentUser();
  if (!user?.isActive) return internalApiError("forbidden", 403);
  const { id } = await params;
  const url = new URL(request.url);
  const wantsInline =
    url.searchParams.get("inline") === "1" && url.searchParams.get("download") !== "1";
  const result = await getInvoicePdf(user, id);
  if (!result.ok) {
    if (result.reason === "not_found") return internalApiError("not_found", 404);
    if (result.reason === "forbidden") return internalApiError("forbidden", 403);
    if (result.reason === "conflict") return internalApiError("conflict", 409);
    return internalApiError("server_error", 500);
  }
  await logPdfView({ userId: user.id, invoiceId: id, inline: wantsInline });
  return new NextResponse(new Uint8Array(result.data.buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": wantsInline
        ? inlineDisposition(result.data.fileName)
        : attachmentDisposition(result.data.fileName),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
