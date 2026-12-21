"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import {
  createInvoice,
  markOverdueInvoices,
  registerCreditNote,
  registerPayment,
  reversePayment,
  sendInvoice,
  updateBillingSettings,
  updateInvoice,
  updateRefundStatus,
  type InvoiceInput,
} from "@/server/invoices";
import { createInvoicePaymentLink } from "@/server/payments";
import { syncInvoiceToAccounting } from "@/server/accounting";
import { runDunningSweep } from "@/server/dunning";
import { saveCurrency, saveTaxRate } from "@/server/billing-config";

function linesFrom(formData: FormData): unknown {
  const raw = formData.get("lines");
  if (typeof raw !== "string" || raw.length === 0) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Tomme rader fra skjemaet skal ikke blokkere «kopier linjer fra tilbud».
    return parsed.filter((line) => {
      if (!line || typeof line !== "object") return false;
      const row = line as Record<string, unknown>;
      return String(row.description ?? "").trim() !== "" || String(row.unitPrice ?? "").trim() !== "";
    });
  } catch {
    return [];
  }
}

function inputFrom(formData: FormData): InvoiceInput {
  return {
    customerId: formData.get("customerId"),
    contactId: formData.get("contactId"),
    workOrderId: formData.get("workOrderId"),
    reportId: formData.get("reportId"),
    quoteId: formData.get("quoteId"),
    salesOrderId: formData.get("salesOrderId"),
    departmentId: formData.get("departmentId"),
    issueDate: formData.get("issueDate"),
    dueDate: formData.get("dueDate"),
    notes: formData.get("notes"),
    vatRate: formData.get("vatRate"),
    currency: formData.get("currency"),
    exchangeRate: formData.get("exchangeRate"),
    discountPercent: formData.get("discountPercent"),
    discountAmount: formData.get("discountAmount"),
    lines: linesFrom(formData),
  };
}

function resultCode(result: { ok: false; reason: string; details?: unknown }): string {
  const details = result.details as { code?: string } | undefined;
  return details?.code ?? result.reason;
}

export async function createInvoiceAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const result = await createInvoice(user, inputFrom(formData));
  if (!result.ok) {
    redirect(`/faktura/ny?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  redirect(`/faktura/${result.data.id}`);
}

export async function updateInvoiceAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("id") ?? "");
  const result = await updateInvoice(user, invoiceId, inputFrom(formData));
  if (!result.ok) {
    redirect(
      `/faktura/${encodeURIComponent(invoiceId)}/rediger?error=${encodeURIComponent(resultCode(result))}`,
    );
  }
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(`/faktura/${result.data.id}`);
}

export async function sendInvoiceAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("id") ?? "");
  const result = await sendInvoice(user, invoiceId);
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(`/faktura/${encodeURIComponent(invoiceId)}?sent=1`);
}

export async function registerPaymentAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("id") ?? "");
  const result = await registerPayment(user, invoiceId, {
    amount: formData.get("amount"),
    paidAt: formData.get("paidAt"),
    method: formData.get("method"),
    reference: formData.get("reference"),
    note: formData.get("note"),
    idempotencyKey: formData.get("idempotencyKey") || randomUUID(),
  });
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(
    `/faktura/${encodeURIComponent(invoiceId)}?payment=${result.data.duplicate ? "duplicate" : "ok"}`,
  );
}

export async function createPaymentLinkAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("id") ?? "");
  const result = await createInvoicePaymentLink(user, invoiceId);
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(`/faktura/${encodeURIComponent(invoiceId)}?paymentLink=1`);
}

export async function syncInvoiceAccountingAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("id") ?? "");
  const result = await syncInvoiceToAccounting(user, invoiceId);
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(
    `/faktura/${encodeURIComponent(invoiceId)}?accounting=${result.data.alreadySynced ? "already" : result.data.status.toLowerCase()}`,
  );
}

export async function registerCreditNoteAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("id") ?? "");
  const result = await registerCreditNote(user, invoiceId, {
    amount: formData.get("amount"),
    reason: formData.get("reason"),
    issuedAt: formData.get("issuedAt"),
    idempotencyKey: formData.get("idempotencyKey") || randomUUID(),
    refundMethod: formData.get("refundMethod"),
    refundReference: formData.get("refundReference"),
    refundNote: formData.get("refundNote"),
  });
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(`/faktura/${encodeURIComponent(invoiceId)}?credit=1`);
}

export async function reversePaymentAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("invoiceId") ?? formData.get("id") ?? "");
  const paymentId = String(formData.get("paymentId") ?? "");
  const result = await reversePayment(user, paymentId, {
    reason: formData.get("reason"),
  });
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(`/faktura/${encodeURIComponent(invoiceId)}?reversed=1`);
}

export async function updateRefundAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const refundId = String(formData.get("refundId") ?? "");
  const result = await updateRefundStatus(user, refundId, {
    status: formData.get("status"),
    method: formData.get("method"),
    reference: formData.get("reference"),
    note: formData.get("note"),
    paidAt: formData.get("paidAt"),
  });
  if (!result.ok) {
    redirect(`/faktura/${encodeURIComponent(invoiceId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura");
  revalidatePath(`/faktura/${invoiceId}`);
  redirect(`/faktura/${encodeURIComponent(invoiceId)}?refund=1`);
}

export async function runDunningAction() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (user.role !== "ADMIN" || !hasPermission(user, "settings.manage")) redirect("/");
  const result = await runDunningSweep();
  revalidatePath("/faktura");
  redirect(`/faktura?dunning=${result.reminders + result.collectionNotices}`);
}

export async function markOverdueAction() {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (user.role !== "ADMIN" || !hasPermission(user, "settings.manage")) redirect("/");
  const count = await markOverdueInvoices();
  revalidatePath("/faktura");
  redirect(`/faktura?overdueSweep=${count}`);
}

export async function updateBillingSettingsAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const result = await updateBillingSettings(user, {
    vatRate: formData.get("vatRate"),
    invoiceDueDays: formData.get("invoiceDueDays"),
    quoteValidityDays: formData.get("quoteValidityDays"),
    approvalTokenTtlHours: formData.get("approvalTokenTtlHours"),
    invoicePrefix: formData.get("invoicePrefix"),
    creditNotePrefix: formData.get("creditNotePrefix"),
    dunningEnabled: formData.get("dunningEnabled"),
    firstReminderDays: formData.get("firstReminderDays"),
    secondReminderDays: formData.get("secondReminderDays"),
    collectionNoticeDays: formData.get("collectionNoticeDays"),
    reminderFee: formData.get("reminderFee"),
    lateInterestRate: formData.get("lateInterestRate"),
  });
  if (!result.ok) {
    redirect(`/faktura/innstillinger?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/faktura/innstillinger");
  redirect("/faktura/innstillinger?saved=1");
}

export async function saveTaxRateAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (user.role !== "ADMIN" || !hasPermission(user, "settings.manage")) redirect("/faktura");
  const result = await saveTaxRate(user, {
    id: formData.get("id") || undefined,
    code: formData.get("code"),
    name: formData.get("name"),
    rate: formData.get("rate"),
    countryCode: formData.get("countryCode"),
    vatCode: formData.get("vatCode"),
    vatReturnCode: formData.get("vatReturnCode"),
    externalCode: formData.get("externalCode"),
    isDefault: formData.get("isDefault") === "on" || formData.get("isDefault") === "true",
    active: formData.get("active") === "on" || formData.get("active") === "true",
    sortOrder: formData.get("sortOrder"),
  });
  if (!result.ok) {
    redirect(`/faktura/innstillinger?error=${encodeURIComponent(resultCode(result))}#tax-rates`);
  }
  revalidatePath("/faktura/innstillinger");
  redirect("/faktura/innstillinger?taxSaved=1#tax-rates");
}

export async function saveCurrencyAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (user.role !== "ADMIN" || !hasPermission(user, "settings.manage")) redirect("/faktura");
  const result = await saveCurrency(user, {
    code: formData.get("code"),
    name: formData.get("name"),
    symbol: formData.get("symbol"),
    decimals: formData.get("decimals"),
    active: formData.get("active") === "on" || formData.get("active") === "true",
    sortOrder: formData.get("sortOrder"),
    exchangeRateToNok: formData.get("exchangeRateToNok"),
  });
  if (!result.ok) {
    redirect(`/faktura/innstillinger?error=${encodeURIComponent(resultCode(result))}#currencies`);
  }
  revalidatePath("/faktura/innstillinger");
  redirect("/faktura/innstillinger?currencySaved=1#currencies");
}
