"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { safeRelativeTarget } from "@/lib/safe-redirect";
import { moduleEnabled } from "@/server/modules";
import {
  cancelStockCount,
  completeStockCount,
  createStockCount,
  lockStockCount,
  recordStockCountLine,
  startStockCount,
} from "@/server/stock-counts";

/**
 * Tynne server actions for varetelling. All validering, autorisasjon,
 * avdelingssperre, transaksjoner og revisjon ligger i
 * `src/server/stock-counts.ts`.
 */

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

function revalidateStockCounts(countId?: string) {
  revalidatePath("/lager");
  revalidatePath("/lager/varetelling");
  if (countId) revalidatePath(`/lager/varetelling/${countId}`);
}

export async function createStockCountAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const result = await createStockCount(actor, {
    locationId: formData.get("locationId"),
    notes: formData.get("notes"),
    itemIds: formData.getAll("itemId"),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        "/lager/varetelling",
      ),
    );
  }
  revalidateStockCounts(result.data.id);
  redirect(`/lager/varetelling/${result.data.id}?meldt=created`);
}

export async function startStockCountAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const countId = String(formData.get("countId") ?? "");
  const result = await startStockCount(actor, countId);
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/varetelling/${countId}`,
      ),
    );
  }
  revalidateStockCounts(countId);
  redirect(
    backWith(
      formData,
      "meldt",
      "started",
      `/lager/varetelling/${countId}`,
    ),
  );
}

export async function recordStockCountLineAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const countId = String(formData.get("countId") ?? "");
  const result = await recordStockCountLine(actor, {
    countId,
    lineId: formData.get("lineId"),
    countedQty: formData.get("countedQty"),
    comment: formData.get("comment"),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/varetelling/${countId}`,
      ),
    );
  }
  revalidateStockCounts(countId);
  redirect(
    backWith(formData, "meldt", "line-saved", `/lager/varetelling/${countId}`),
  );
}

export async function completeStockCountAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const countId = String(formData.get("countId") ?? "");
  const result = await completeStockCount(actor, countId, {
    reason: formData.get("reason"),
  });
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/varetelling/${countId}`,
      ),
    );
  }
  revalidateStockCounts(countId);
  redirect(
    backWith(
      formData,
      "meldt",
      result.data.alreadyCompleted ? "completed" : `completed-${result.data.adjustedLines}`,
      `/lager/varetelling/${countId}`,
    ),
  );
}

export async function lockStockCountAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const countId = String(formData.get("countId") ?? "");
  const result = await lockStockCount(actor, countId);
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/varetelling/${countId}`,
      ),
    );
  }
  revalidateStockCounts(countId);
  redirect(backWith(formData, "meldt", "locked", `/lager/varetelling/${countId}`));
}

export async function cancelStockCountAction(formData: FormData) {
  if (!(await moduleEnabled("inventory"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) redirect("/api/auth/signin");

  const countId = String(formData.get("countId") ?? "");
  const result = await cancelStockCount(actor, countId);
  if (!result.ok) {
    redirect(
      backWith(
        formData,
        "feil",
        detailsCode(result) || result.reason,
        `/lager/varetelling/${countId}`,
      ),
    );
  }
  revalidateStockCounts(countId);
  redirect(backWith(formData, "meldt", "cancelled", `/lager/varetelling/${countId}`));
}
