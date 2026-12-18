"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { safeRelativeTarget } from "@/lib/safe-redirect";
import { moduleEnabled } from "@/server/modules";
import {
  createReorderRule,
  deleteReorderRule,
  runReorderJob,
  updateReorderRule,
} from "@/server/reorder";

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
  fallback = "/lager/innkjop/etterfylling",
): string {
  const path = safeRelativeTarget(String(formData.get("returnTo") ?? fallback));
  const url = new URL(path, "http://local.invalid");
  url.searchParams.set(key, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

function revalidateReorder() {
  revalidatePath("/lager");
  revalidatePath("/lager/innkjop");
  revalidatePath("/lager/innkjop/etterfylling");
}

export async function createReorderRuleAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const result = await createReorderRule(actor, {
    itemId: formData.get("itemId"),
    locationId: formData.get("locationId"),
    minQuantity: formData.get("minQuantity"),
    reorderQuantity: formData.get("reorderQuantity"),
    preferredSupplierId: formData.get("preferredSupplierId"),
    isActive: formData.get("isActive") === null ? "false" : "true",
    autoApprove: formData.get("autoApprove") === null ? "false" : "true",
  });
  if (!result.ok) {
    redirect(backWith(formData, "feil", detailsCode(result) || result.reason));
  }
  revalidateReorder();
  redirect("/lager/innkjop/etterfylling?meldt=created");
}

export async function updateReorderRuleAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const result = await updateReorderRule(actor, {
    id: formData.get("id"),
    itemId: formData.get("itemId"),
    locationId: formData.get("locationId"),
    minQuantity: formData.get("minQuantity"),
    reorderQuantity: formData.get("reorderQuantity"),
    preferredSupplierId: formData.get("preferredSupplierId"),
    isActive: formData.get("isActive") === null ? "false" : "true",
    autoApprove: formData.get("autoApprove") === null ? "false" : "true",
  });
  if (!result.ok) {
    redirect(backWith(formData, "feil", detailsCode(result) || result.reason));
  }
  revalidateReorder();
  redirect("/lager/innkjop/etterfylling?meldt=updated");
}

export async function deleteReorderRuleAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const result = await deleteReorderRule(actor, String(formData.get("id") ?? ""));
  if (!result.ok) {
    redirect(backWith(formData, "feil", detailsCode(result) || result.reason));
  }
  revalidateReorder();
  redirect("/lager/innkjop/etterfylling?meldt=deleted");
}

export async function runReorderJobAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");
  const result = await runReorderJob(actor);
  if (!result.ok) {
    redirect(backWith(formData, "feil", detailsCode(result) || result.reason));
  }
  revalidateReorder();
  redirect(
    `/lager/innkjop/etterfylling?meldt=run&triggered=${result.data.triggered}&evaluated=${result.data.evaluated}`,
  );
}
