"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { safeRelativeTarget } from "@/lib/safe-redirect";
import { moduleEnabled } from "@/server/modules";
import { dispatchPurchaseOrder } from "@/server/purchase-dispatch";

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

export async function dispatchPurchaseOrderAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const orderId = String(formData.get("purchaseOrderId") ?? "");
  const result = await dispatchPurchaseOrder(actor, orderId, {
    method: formData.get("method"),
    reference: formData.get("reference"),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/innkjop/${orderId}`,
      ),
    );
  }
  revalidatePath("/lager");
  revalidatePath("/lager/innkjop");
  revalidatePath(`/lager/innkjop/${orderId}`);
  redirect(`/lager/innkjop/${orderId}?meldt=dispatched`);
}
