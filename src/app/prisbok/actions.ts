"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import {
  addPriceBookItem,
  createPriceBook,
  deletePriceBook,
  deletePriceBookItem,
  setPriceBookActive,
  updatePriceBook,
  updatePriceBookItem,
} from "@/server/price-books";

function resultCode(result: { ok: false; reason: string; details?: unknown }): string {
  const details = result.details as { code?: string } | undefined;
  return details?.code ?? result.reason;
}

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function detailHref(id: string, query: string): string {
  return `/prisbok/${encodeURIComponent(id)}?${query}`;
}

export async function createPriceBookAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const result = await createPriceBook(user, {
    name: formData.get("name"),
    description: formData.get("description"),
    currency: formData.get("currency"),
    isActive: text(formData, "isActive") || "true",
    validFrom: formData.get("validFrom"),
    validTo: formData.get("validTo"),
  });
  if (!result.ok) {
    redirect(`/prisbok?error=${encodeURIComponent(resultCode(result))}`);
  }
  revalidatePath("/prisbok");
  redirect(detailHref(result.data.id, "created=1"));
}

export async function updatePriceBookAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const id = text(formData, "id");
  const result = await updatePriceBook(user, id, {
    name: formData.get("name"),
    description: formData.get("description"),
    currency: formData.get("currency"),
    isActive: formData.get("isActive"),
    validFrom: formData.get("validFrom"),
    validTo: formData.get("validTo"),
  });
  if (!result.ok) {
    redirect(detailHref(id, `error=${encodeURIComponent(resultCode(result))}`));
  }
  revalidatePath("/prisbok");
  revalidatePath(`/prisbok/${id}`);
  redirect(detailHref(id, "saved=1"));
}

export async function setPriceBookActiveAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const id = text(formData, "id");
  const result = await setPriceBookActive(user, id, formData.get("isActive"));
  if (!result.ok) {
    redirect(detailHref(id, `error=${encodeURIComponent(resultCode(result))}`));
  }
  revalidatePath("/prisbok");
  revalidatePath(`/prisbok/${id}`);
  redirect(detailHref(id, "saved=1"));
}

export async function deletePriceBookAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const id = text(formData, "id");
  const result = await deletePriceBook(user, id);
  if (!result.ok) {
    redirect(detailHref(id, `error=${encodeURIComponent(resultCode(result))}`));
  }
  revalidatePath("/prisbok");
  redirect("/prisbok?deleted=1");
}

export async function createPriceBookItemAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const priceBookId = text(formData, "priceBookId");
  const result = await addPriceBookItem(user, {
    priceBookId,
    tier: formData.get("tier"),
    label: formData.get("label"),
    description: formData.get("description"),
    inventoryItemId: formData.get("inventoryItemId"),
    unit: formData.get("unit"),
    costPrice: formData.get("costPrice"),
    salesPrice: formData.get("salesPrice"),
    quantity: formData.get("quantity"),
    included: formData.get("included") === "true",
    sortOrder: formData.get("sortOrder"),
  });
  if (!result.ok) {
    redirect(
      detailHref(
        priceBookId,
        `error=${encodeURIComponent(resultCode(result))}`,
      ),
    );
  }
  revalidatePath(`/prisbok/${priceBookId}`);
  redirect(detailHref(priceBookId, "saved=1"));
}

export async function updatePriceBookItemAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const priceBookId = text(formData, "priceBookId");
  const result = await updatePriceBookItem(user, {
    id: formData.get("id"),
    priceBookId,
    tier: formData.get("tier"),
    label: formData.get("label"),
    description: formData.get("description"),
    inventoryItemId: formData.get("inventoryItemId"),
    unit: formData.get("unit"),
    costPrice: formData.has("costPrice") ? formData.get("costPrice") : undefined,
    salesPrice: formData.get("salesPrice"),
    quantity: formData.get("quantity"),
    included: formData.get("included") === "true",
    sortOrder: formData.get("sortOrder"),
  });
  if (!result.ok) {
    redirect(
      detailHref(
        priceBookId,
        `error=${encodeURIComponent(resultCode(result))}`,
      ),
    );
  }
  revalidatePath(`/prisbok/${priceBookId}`);
  redirect(detailHref(priceBookId, "saved=1"));
}

export async function deletePriceBookItemAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const priceBookId = text(formData, "priceBookId");
  const result = await deletePriceBookItem(user, {
    id: formData.get("id"),
    priceBookId,
  });
  if (!result.ok) {
    redirect(
      detailHref(
        priceBookId,
        `error=${encodeURIComponent(resultCode(result))}`,
      ),
    );
  }
  revalidatePath(`/prisbok/${priceBookId}`);
  redirect(detailHref(priceBookId, "saved=1"));
}
