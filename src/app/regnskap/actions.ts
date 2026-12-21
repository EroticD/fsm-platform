"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { moduleEnabled } from "@/server/modules";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import {
  closeFiscalYear,
  createBankAccount,
  createJournalEntry,
  importBankTransactions,
  matchBankTransaction,
  autoMatchBankTransactions,
  reverseJournalEntry,
  saveLedgerAccount,
} from "@/server/accounting-ledger";
import { postVatSettlement } from "@/server/ledger-posting";

/** Tynne server actions for regnskapsflatene. All logikk ligger i tjenestelaget. */

function detailsCode(result: { reason?: string; details?: unknown }): string {
  const details = result.details;
  if (details && typeof details === "object") {
    const record = details as { ledgerError?: unknown; code?: unknown };
    if (typeof record.ledgerError === "string") return record.ledgerError;
    if (typeof record.code === "string") return record.code;
  }
  return result.reason ?? "error";
}

function safePath(value: FormDataEntryValue | null, fallback: string): string {
  const text = String(value ?? "");
  if (text.startsWith("/regnskap")) return text;
  return fallback;
}

function backWith(
  formData: FormData,
  key: "meldt" | "error",
  value: string,
  fallback: string,
  extra: Record<string, string> = {},
): string {
  const base = safePath(formData.get("returnTo"), fallback);
  const url = new URL(base, "http://local.invalid");
  url.searchParams.set(key, value);
  for (const [name, extraValue] of Object.entries(extra)) {
    if (extraValue) url.searchParams.set(name, extraValue);
  }
  return `${url.pathname}${url.search}`;
}

async function requireActor() {
  if (!(await moduleEnabled(ACCOUNTING_MODULE))) redirect("/");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  return user;
}

export async function createJournalEntryAction(formData: FormData) {
  const user = await requireActor();
  const lines: Array<Record<string, unknown>> = [];
  for (let index = 0; index < 8; index += 1) {
    const accountNumber = String(formData.get(`account_${index}`) ?? "").trim();
    const description = String(formData.get(`description_${index}`) ?? "").trim();
    const debit = String(formData.get(`debit_${index}`) ?? "").trim();
    const credit = String(formData.get(`credit_${index}`) ?? "").trim();
    if (!accountNumber && !debit && !credit) continue;
    lines.push({
      accountNumber,
      description: description || undefined,
      debit: debit || undefined,
      credit: credit || undefined,
      sortOrder: index,
    });
  }
  const result = await createJournalEntry(user, {
    date: formData.get("date"),
    description: formData.get("description"),
    type: formData.get("type") ?? "MANUAL",
    sourceReference: formData.get("sourceReference"),
    lines,
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/bilag/ny"));
  }
  revalidatePath("/regnskap");
  revalidatePath("/regnskap/bilag");
  redirect(
    `/regnskap/bilag?meldt=created&bilag=${encodeURIComponent(result.data.entry.entryNumber)}`,
  );
}

export async function reverseJournalEntryAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const result = await reverseJournalEntry(user, id, {
    date: formData.get("date") || undefined,
    reason: formData.get("reason") || undefined,
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/bilag"));
  }
  revalidatePath("/regnskap");
  revalidatePath("/regnskap/bilag");
  redirect("/regnskap/bilag?meldt=reversed");
}

export async function saveLedgerAccountAction(formData: FormData) {
  const user = await requireActor();
  const result = await saveLedgerAccount(user, {
    id: formData.get("id") || undefined,
    accountNumber: formData.get("accountNumber"),
    name: formData.get("name"),
    type: formData.get("type"),
    isActive: formData.get("isActive") === null ? "false" : "true",
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/kontoplan"));
  }
  revalidatePath("/regnskap/kontoplan");
  redirect("/regnskap/kontoplan?meldt=saved");
}

export async function createBankAccountAction(formData: FormData) {
  const user = await requireActor();
  const result = await createBankAccount(user, {
    name: formData.get("name"),
    accountNumber: formData.get("accountNumber"),
    ledgerAccountNumber: formData.get("ledgerAccountNumber") || undefined,
    currency: formData.get("currency") || "NOK",
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/bank"));
  }
  revalidatePath("/regnskap/bank");
  redirect("/regnskap/bank?meldt=bankAccountCreated");
}

export async function importBankCsvAction(formData: FormData) {
  const user = await requireActor();
  let text = String(formData.get("csv") ?? "");
  const file = formData.get("file");
  if (file && typeof file === "object" && "text" in file && typeof file.text === "function") {
    const fileText = await (file as File).text();
    if (fileText.trim()) text = fileText;
  }
  const result = await importBankTransactions(user, {
    bankAccountId: formData.get("bankAccountId"),
    text,
    format: formData.get("format") || "auto",
    fallbackDate: formData.get("fallbackDate") || undefined,
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/bank"));
  }
  revalidatePath("/regnskap/bank");
  revalidatePath("/regnskap");
  redirect(
    backWith(formData, "meldt", "imported", "/regnskap/bank", {
      imported: String(result.data.imported),
      skipped: String(result.data.skipped),
    }),
  );
}

export async function matchBankTransactionAction(formData: FormData) {
  const user = await requireActor();
  const id = String(formData.get("id") ?? "");
  const result = await matchBankTransaction(user, id, {
    mode: formData.get("mode") || "auto",
    invoiceId: formData.get("invoiceId") || undefined,
    entryId: formData.get("entryId") || undefined,
    note: formData.get("note") || undefined,
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/bank"));
  }
  revalidatePath("/regnskap/bank");
  revalidatePath("/regnskap");
  revalidatePath("/regnskap/bilag");
  redirect(
    backWith(formData, "meldt", result.data.reason === "ignored" ? "ignored" : "matched", "/regnskap/bank", {
      tx: id,
    }),
  );
}

export async function autoMatchBankAction(formData: FormData) {
  const user = await requireActor();
  const result = await autoMatchBankTransactions(
    user,
    String(formData.get("bankAccountId") ?? "") || undefined,
  );
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/bank"));
  }
  revalidatePath("/regnskap/bank");
  revalidatePath("/regnskap");
  redirect(
    backWith(formData, "meldt", "autoMatched", "/regnskap/bank", {
      matched: String(result.data.matched),
      failed: String(result.data.failed),
    }),
  );
}

export async function closeFiscalYearAction(formData: FormData) {
  const user = await requireActor();
  const result = await closeFiscalYear(user, {
    id: formData.get("id") || undefined,
    year: formData.get("year") || undefined,
  });
  if (!result.ok) {
    redirect(backWith(formData, "error", detailsCode(result), "/regnskap/revisjon"));
  }
  revalidatePath("/regnskap/revisjon");
  revalidatePath("/regnskap");
  redirect("/regnskap/revisjon?meldt=closed");
}

export async function postVatSettlementAction(formData: FormData) {
  const user = await requireActor();
  const year = String(formData.get("year") ?? "");
  const term = String(formData.get("term") ?? "");
  const result = await postVatSettlement({
    year,
    term,
    date: formData.get("date") || undefined,
    actor: user,
  });
  if (!result.ok) {
    redirect(
      backWith(formData, "error", detailsCode(result), `/regnskap/mva?year=${year}&termin=${term}`),
    );
  }
  revalidatePath("/regnskap/mva");
  revalidatePath("/regnskap/bilag");
  redirect(
    `/regnskap/mva?year=${encodeURIComponent(year)}&termin=${encodeURIComponent(term)}&meldt=settled`,
  );
}
