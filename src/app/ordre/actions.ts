"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { moduleEnabled } from "@/server/modules";
import { ORDERS_MODULE } from "@/lib/sales-order";
import {
  createSalesOrder,
  createSalesOrderAndWorkOrderFromQuote,
  createSalesOrderFromQuote,
  createWorkOrderForSalesOrder,
  linkWorkOrderToSalesOrder,
  unlinkWorkOrderFromSalesOrder,
  updateSalesOrder,
  updateSalesOrderStatus,
  type SalesOrderInput,
} from "@/server/sales-orders";

/** Tynne server actions for ordreflatene. All logikk ligger i tjenestelaget. */

function linesFrom(formData: FormData): unknown {
  const raw = formData.get("lines");
  if (typeof raw !== "string" || raw.length === 0) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((line) => {
      if (!line || typeof line !== "object") return false;
      const row = line as Record<string, unknown>;
      return (
        String(row.description ?? "").trim() !== "" ||
        String(row.unitPrice ?? "").trim() !== ""
      );
    });
  } catch {
    return [];
  }
}

function inputFrom(formData: FormData): SalesOrderInput {
  return {
    title: formData.get("title"),
    customerId: formData.get("customerId"),
    contactId: formData.get("contactId"),
    departmentId: formData.get("departmentId"),
    currency: formData.get("currency"),
    exchangeRate: formData.get("exchangeRate"),
    discountPercent: formData.get("discountPercent"),
    discountAmount: formData.get("discountAmount"),
    vatRate: formData.get("vatRate"),
    notes: formData.get("notes"),
    orderDate: formData.get("orderDate"),
    deliveryDate: formData.get("deliveryDate"),
    lines: linesFrom(formData),
  };
}

function resultCode(result: { ok: false; reason: string; details?: unknown }): string {
  const details = result.details as { code?: string } | undefined;
  return details?.code ?? result.reason;
}

async function requireActor() {
  if (!(await moduleEnabled(ORDERS_MODULE))) redirect("/");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  return user;
}

export async function createSalesOrderAction(formData: FormData) {
  const user = await requireActor();
  const result = await createSalesOrder(user, inputFrom(formData));
  if (!result.ok) {
    redirect(`/ordre/ny?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/ordre");
  redirect(`/ordre/${result.data.id}`);
}

export async function updateSalesOrderAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const result = await updateSalesOrder(user, id, inputFrom(formData));
  if (!result.ok) {
    redirect(`/ordre/${encodeURIComponent(id)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/ordre");
  revalidatePath(`/ordre/${id}`);
  redirect(`/ordre/${id}?saved=1`);
}

export async function changeSalesOrderStatusAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const result = await updateSalesOrderStatus(user, id, formData.get("status"));
  if (!result.ok) {
    redirect(`/ordre/${encodeURIComponent(id)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/ordre");
  revalidatePath(`/ordre/${id}`);
  redirect(`/ordre/${id}?status=1`);
}

export async function linkWorkOrderAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const workOrderId = String(formData.get("workOrderId") ?? "");
  const result = await linkWorkOrderToSalesOrder(user, id, workOrderId);
  if (!result.ok) {
    redirect(`/ordre/${encodeURIComponent(id)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath(`/ordre/${id}`);
  redirect(`/ordre/${id}?linked=1`);
}

export async function unlinkWorkOrderAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const workOrderId = String(formData.get("workOrderId") ?? "");
  const result = await unlinkWorkOrderFromSalesOrder(user, id, workOrderId);
  if (!result.ok) {
    redirect(`/ordre/${encodeURIComponent(id)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath(`/ordre/${id}`);
  redirect(`/ordre/${id}?unlinked=1`);
}

export async function createWorkOrderAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const result = await createWorkOrderForSalesOrder(user, id, {
    title: formData.get("title"),
    description: formData.get("description"),
    scheduledFor: formData.get("scheduledFor"),
    scheduledTo: formData.get("scheduledTo"),
  });
  if (!result.ok) {
    redirect(`/ordre/${encodeURIComponent(id)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath(`/ordre/${id}`);
  revalidatePath(`/oppdrag/${result.data.workOrderId}`);
  redirect(`/ordre/${id}?workorder=1`);
}

/** Brukes av tilbuds-UI-et for å konvertere et tilbud til salgsordre. */
export async function convertQuoteToSalesOrderAction(formData: FormData) {
  const user = await requireActor();
  const quoteId = String(formData.get("quoteId") ?? formData.get("id") ?? "");
  const result = await createSalesOrderFromQuote(user, quoteId);
  if (!result.ok) {
    redirect(`/tilbud/${encodeURIComponent(quoteId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/ordre");
  revalidatePath(`/tilbud/${quoteId}`);
  redirect(`/ordre/${result.data.id}`);
}

/**
 * Primærhandling for aksepterte tilbud: oppretter salgsordre og
 * arbeidsoppdrag i én operasjon og lander på ordren med oppdraget synlig.
 */
export async function convertQuoteToOrderAndWorkOrderAction(formData: FormData) {
  const user = await requireActor();
  const quoteId = String(formData.get("quoteId") ?? formData.get("id") ?? "");
  const result = await createSalesOrderAndWorkOrderFromQuote(user, quoteId);
  if (!result.ok) {
    redirect(`/tilbud/${encodeURIComponent(quoteId)}?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/ordre");
  revalidatePath(`/ordre/${result.data.salesOrderId}`);
  revalidatePath(`/oppdrag/${result.data.workOrderId}`);
  revalidatePath(`/tilbud/${quoteId}`);
  redirect(`/ordre/${result.data.salesOrderId}?workorder=1`);
}
