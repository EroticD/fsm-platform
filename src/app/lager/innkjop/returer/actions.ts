"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { safeRelativeTarget } from "@/lib/safe-redirect";
import { moduleEnabled } from "@/server/modules";
import {
  createSupplierReturn,
  transitionSupplierReturn,
} from "@/server/supplier-returns";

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

function revalidateReturns(returnId?: string) {
  revalidatePath("/lager");
  revalidatePath("/lager/innkjop");
  revalidatePath("/lager/innkjop/returer");
  if (returnId) revalidatePath(`/lager/innkjop/returer/${returnId}`);
}

function formLines(formData: FormData) {
  const items = formData.getAll("lineItemId").map(String);
  const locations = formData.getAll("lineLocationId").map(String);
  const quantities = formData.getAll("lineQuantity").map(String);
  const costs = formData.getAll("lineUnitCost").map(String);
  const lines: Array<{
    itemId: string;
    locationId: string;
    quantity: string;
    unitCost: string;
  }> = [];
  for (let index = 0; index < items.length; index += 1) {
    const itemId = (items[index] ?? "").trim();
    const locationId = (locations[index] ?? "").trim();
    const quantity = (quantities[index] ?? "").trim();
    if (!itemId && !locationId && !quantity) continue;
    lines.push({
      itemId,
      locationId,
      quantity,
      unitCost: (costs[index] ?? "0").trim() || "0",
    });
  }
  return lines;
}

export async function createReturnAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const result = await createSupplierReturn(actor, {
    supplierId: formData.get("supplierId"),
    purchaseOrderId: formData.get("purchaseOrderId"),
    supplierInvoiceId: formData.get("supplierInvoiceId"),
    reason: formData.get("reason"),
    lines: formLines(formData),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        "/lager/innkjop/returer",
      ),
    );
  }
  revalidateReturns(result.data.id);
  redirect(`/lager/innkjop/returer/${result.data.id}?meldt=created`);
}

export async function transitionReturnAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const id = String(formData.get("id") ?? "");
  const result = await transitionSupplierReturn(actor, id, {
    status: formData.get("status"),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/innkjop/returer/${id}`,
      ),
    );
  }
  revalidateReturns(id);
  redirect(`/lager/innkjop/returer/${id}?meldt=status`);
}
