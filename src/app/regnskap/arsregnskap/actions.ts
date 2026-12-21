"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import {
  finalizeAnnualReport,
  saveAnnualReportNotes,
} from "@/server/annual-accounts";

function redirectBack(
  fiscalYearId: string,
  params: Record<string, string>,
): never {
  const query = new URLSearchParams({ year: fiscalYearId, ...params });
  redirect(`/regnskap/arsregnskap?${query.toString()}`);
}

function errorCode(result: { reason: string; details?: unknown }): string {
  const details = result.details as
    | { unbalanced?: boolean; finalized?: boolean }
    | undefined;
  if (details?.unbalanced) return "unbalanced";
  if (details?.finalized) return "finalized";
  return result.reason;
}

export async function saveAnnualReportNotesAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const fiscalYearId = String(formData.get("fiscalYearId") ?? "").trim();
  const result = await saveAnnualReportNotes(user, fiscalYearId, {
    accountingPrinciples: formData.get("accountingPrinciples"),
    goingConcern: formData.get("goingConcern"),
    employees: formData.get("employees"),
    eventsAfterBalanceDate: formData.get("eventsAfterBalanceDate"),
  });
  if (!result.ok) {
    redirectBack(fiscalYearId, { error: errorCode(result) });
  }
  revalidatePath("/regnskap/arsregnskap");
  redirectBack(fiscalYearId, { saved: "1" });
}

export async function finalizeAnnualReportAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const fiscalYearId = String(formData.get("fiscalYearId") ?? "").trim();
  const result = await finalizeAnnualReport(user, fiscalYearId);
  if (!result.ok) {
    redirectBack(fiscalYearId, { error: errorCode(result) });
  }
  revalidatePath("/regnskap/arsregnskap");
  redirectBack(fiscalYearId, { finalized: "1" });
}
