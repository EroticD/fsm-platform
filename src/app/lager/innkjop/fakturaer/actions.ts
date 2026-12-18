"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { safeRelativeTarget } from "@/lib/safe-redirect";
import { moduleEnabled } from "@/server/modules";
import {
  createSupplierInvoice,
  matchSupplierInvoice,
  transitionSupplierInvoice,
  updateSupplierInvoice,
} from "@/server/supplier-invoices";

function detailsCode(result: { details?: unknown }): string {
  const details = result.details;
  if (details && typeof details === "object" && "code" in details) {
    const code = (details as { code?: unknown }).code;
    if (typeof code === "string") return code;
  }
  return "";
}

function backWith(
  formData: FormData,
  key: "meldt" | "feil",
  value: string,
  fallback: string,
): string {
  const path = safeRelativeTarget(String(formData.get("returnTo") ?? fallback));
  const url = new URL(path, "http://local.invalid");
  url.searchParams.set(key, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

function revalidateInvoices(invoiceId?: string) {
  revalidatePath("/lager");
  revalidatePath("/lager/innkjop");
  revalidatePath("/lager/innkjop/fakturaer");
  if (invoiceId) revalidatePath(`/lager/innkjop/fakturaer/${invoiceId}`);
}

function formLines(formData: FormData) {
  const descriptions = formData.getAll("lineDescription").map(String);
  const quantities = formData.getAll("lineQuantity").map(String);
  const unitPrices = formData.getAll("lineUnitPrice").map(String);
  const vatRates = formData.getAll("lineVatRate").map(String);
  const poLines = formData.getAll("linePurchaseOrderLineId").map(String);
  const lines: Array<{
    description: string;
    quantity: string;
    unitPrice: string;
    vatRate: string;
    purchaseOrderLineId: string;
  }> = [];
  for (let index = 0; index < descriptions.length; index += 1) {
    const description = (descriptions[index] ?? "").trim();
    const quantity = (quantities[index] ?? "").trim();
    const unitPrice = (unitPrices[index] ?? "").trim();
    if (!description && !quantity && !unitPrice) continue;
    lines.push({
      description,
      quantity,
      unitPrice,
      vatRate: (vatRates[index] ?? "25").trim() || "25",
      purchaseOrderLineId: (poLines[index] ?? "").trim(),
    });
  }
  return lines;
}

export async function createInvoiceAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const result = await createSupplierInvoice(actor, {
    supplierId: formData.get("supplierId"),
    purchaseOrderId: formData.get("purchaseOrderId"),
    invoiceNumber: formData.get("invoiceNumber"),
    invoiceDate: formData.get("invoiceDate"),
    dueDate: formData.get("dueDate"),
    notes: formData.get("notes"),
    currency: formData.get("currency"),
    lines: formLines(formData),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        "/lager/innkjop/fakturaer",
      ),
    );
  }
  revalidateInvoices(result.data.id);
  redirect(`/lager/innkjop/fakturaer/${result.data.id}?meldt=created`);
}

export async function updateInvoiceAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const id = String(formData.get("id") ?? "");
  const hasLines = formData.getAll("lineDescription").length > 0;
  const result = await updateSupplierInvoice(actor, {
    id,
    supplierId: formData.get("supplierId"),
    purchaseOrderId: formData.get("purchaseOrderId"),
    invoiceNumber: formData.get("invoiceNumber"),
    invoiceDate: formData.get("invoiceDate"),
    dueDate: formData.get("dueDate"),
    notes: formData.get("notes"),
    currency: formData.get("currency"),
    ...(hasLines ? { lines: formLines(formData) } : {}),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/innkjop/fakturaer/${id}`,
      ),
    );
  }
  revalidateInvoices(id);
  redirect(`/lager/innkjop/fakturaer/${id}?meldt=updated`);
}

export async function transitionInvoiceAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const id = String(formData.get("id") ?? "");
  const result = await transitionSupplierInvoice(actor, id, {
    status: formData.get("status"),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/innkjop/fakturaer/${id}`,
      ),
    );
  }
  revalidateInvoices(id);
  redirect(`/lager/innkjop/fakturaer/${id}?meldt=status`);
}

export async function matchInvoiceAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const id = String(formData.get("id") ?? "");
  const result = await matchSupplierInvoice(actor, id);
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/innkjop/fakturaer/${id}`,
      ),
    );
  }
  revalidateInvoices(id);
  redirect(`/lager/innkjop/fakturaer/${id}?meldt=matched`);
}
