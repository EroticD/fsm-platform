"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import {
  createDocumentTag,
  createTag,
  createTemplate,
  deleteDocumentTag,
  deleteTag,
  deleteTemplate,
  saveBranding,
  updateDocumentTag,
  updateTag,
} from "@/server/settings";
import { saveMapSettings } from "@/server/map-settings";
import { moduleEnabled } from "@/server/modules";

function revalidateSettings() {
  revalidatePath("/innstillinger");
}

export async function saveBrandingAction(formData: FormData) {
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await saveBranding(actor, {
    companyName: formData.get("companyName"),
    primaryColor: formData.get("primaryColor"),
    logoUrl: formData.get("logoUrl"),
    orgNumber: formData.get("orgNumber"),
    vatRegistered: formData.getAll("vatRegistered"),
    address: formData.get("address"),
    postalCode: formData.get("postalCode"),
    city: formData.get("city"),
    country: formData.get("country"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    website: formData.get("website"),
    bankAccount: formData.get("bankAccount"),
    iban: formData.get("iban"),
    bic: formData.get("bic"),
    invoiceFooter: formData.get("invoiceFooter"),
  });
  if (!result.ok) {
    if (result.reason === "invalid_logo") {
      redirect("/innstillinger?tab=merkevare&error=logo");
    }
    if (result.reason === "invalid_org_number" || result.reason === "invalid") {
      redirect("/innstillinger?tab=merkevare&error=branding");
    }
    return;
  }

  revalidateSettings();
}

export async function createTemplateAction(formData: FormData) {
  if (!(await moduleEnabled("reports"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await createTemplate(actor, {
    title: formData.get("title"),
    reportName: formData.get("reportName"),
    description: formData.get("description"),
    category: formData.get("category"),
    hmsType: formData.get("hmsType"),
    requiresUnits: formData.getAll("requiresUnits"),
  });
  if (!result.ok) return;

  revalidateSettings();
}

export async function deleteTemplateAction(formData: FormData) {
  if (!(await moduleEnabled("reports"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await deleteTemplate(actor, { id: formData.get("id") });
  if (!result.ok) return;

  revalidateSettings();
}

export async function createTagAction(formData: FormData) {
  if (!(await moduleEnabled("reports"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await createTag(actor, {
    name: formData.get("name"),
    color: formData.get("color"),
  });
  if (!result.ok) return;

  revalidateSettings();
}

export async function updateTagAction(formData: FormData) {
  if (!(await moduleEnabled("reports"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await updateTag(actor, {
    id: formData.get("id"),
    name: formData.get("name"),
    color: formData.get("color"),
  });
  if (!result.ok) return;

  revalidateSettings();
}

export async function deleteTagAction(formData: FormData) {
  if (!(await moduleEnabled("reports"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await deleteTag(actor, { id: formData.get("id") });
  if (!result.ok) return;

  revalidateSettings();
}

export async function createDocumentTagAction(formData: FormData) {
  if (!(await moduleEnabled("documents"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await createDocumentTag(actor, {
    name: formData.get("name"),
    color: formData.get("color"),
  });
  if (!result.ok) return;

  revalidateSettings();
}

export async function updateDocumentTagAction(formData: FormData) {
  if (!(await moduleEnabled("documents"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await updateDocumentTag(actor, {
    id: formData.get("id"),
    name: formData.get("name"),
    color: formData.get("color"),
  });
  if (!result.ok) return;

  revalidateSettings();
}

export async function deleteDocumentTagAction(formData: FormData) {
  if (!(await moduleEnabled("documents"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await deleteDocumentTag(actor, { id: formData.get("id") });
  if (!result.ok) return;

  revalidateSettings();
}

export async function saveMapSettingsAction(formData: FormData) {
  if (!(await moduleEnabled("map"))) redirect("/");
  const actor = await getCurrentUser();
  if (!actor) return;

  const result = await saveMapSettings(actor, {
    provider: formData.get("provider"),
    apiKey: formData.get("apiKey"),
    clearApiKey: formData.get("clearApiKey"),
    defaultLayer: formData.get("defaultLayer"),
    defaultZoom: formData.get("defaultZoom"),
    centerLat: formData.get("centerLat"),
    centerLng: formData.get("centerLng"),
    scrollWheelZoom: formData.get("scrollWheelZoom"),
  });

  if (!result.ok) {
    const error =
      result.reason === "missing_fields" ? "map-key" : "map-invalid";
    redirect(`/innstillinger?tab=kart&error=${error}`);
  }

  revalidatePath("/innstillinger");
  revalidatePath("/kart");
  redirect("/innstillinger?tab=kart&ok=map");
}
