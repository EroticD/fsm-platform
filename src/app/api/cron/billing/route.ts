import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/secrets";
import { moduleEnabled } from "@/server/modules";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import { expireQuotes } from "@/server/quotes";
import { markOverdueInvoices } from "@/server/invoices";
import { runDunningSweep } from "@/server/dunning";
import {
  reconcileAccounting,
  runAccountingBackgroundSync,
} from "@/server/accounting";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Planlagt vedlikehold for tilbud og faktura. Kjøres med samme `CRON_SECRET`
 * som de øvrige cron-rutene. Alle operasjonene er idempotente, og modulene
 * kan slås av uavhengig av hverandre.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  }
  const token = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "")
    .trim();
  if (!token || !safeEqual(token, secret)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 401 });
  }

  const [quotesOn, invoicingOn, accountingOn] = await Promise.all([
    moduleEnabled("quotes"),
    moduleEnabled("invoicing"),
    moduleEnabled(ACCOUNTING_MODULE),
  ]);
  if (!quotesOn && !invoicingOn) {
    return NextResponse.json({ error: "module_disabled" }, { status: 404 });
  }

  const expiredQuotes = quotesOn ? await expireQuotes() : 0;
  const overdueInvoices = invoicingOn ? await markOverdueInvoices() : 0;
  const dunning = invoicingOn
    ? await runDunningSweep().catch(() => ({
        skipped: "error",
        reminders: 0,
        collectionNotices: 0,
        failures: 0,
        events: [],
      }))
    : { skipped: "moduleDisabled", reminders: 0, collectionNotices: 0, failures: 0, events: [] };
  const accountingSync = accountingOn
    ? await runAccountingBackgroundSync().catch(() => ({
        skipped: "error",
        invoices: 0,
        creditNotes: 0,
        refunds: 0,
        failures: 0,
      }))
    : null;
  const accountingReconcile = accountingOn
    ? await reconcileAccounting().catch(() => ({
        skipped: "error",
        checked: 0,
        updated: 0,
        payments: 0,
        failures: 0,
      }))
    : null;

  return NextResponse.json({
    ok: true,
    expiredQuotes,
    overdueInvoices,
    dunning: {
      reminders: dunning.reminders,
      collectionNotices: dunning.collectionNotices,
      failures: dunning.failures,
      skipped: dunning.skipped,
    },
    accounting: {
      background: accountingSync,
      reconcile: accountingReconcile,
    },
  });
}

export const POST = GET;
