import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import { toDateOnly } from "@/lib/dates";
import prisma from "@/lib/prisma";
import { listBankAccounts, listBankTransactions } from "@/server/accounting-ledger";
import {
  autoMatchBankAction,
  createBankAccountAction,
  importBankCsvAction,
  matchBankTransactionAction,
} from "../actions";

const INPUT = "min-h-10 w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 text-sm";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STATUS_KEY: Record<string, string> = {
  UNMATCHED: "accountingUi.bank.statuses.UNMATCHED",
  MATCHED: "accountingUi.bank.statuses.MATCHED",
  IGNORED: "accountingUi.bank.statuses.IGNORED",
};

export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    bankAccountId?: string;
    meldt?: string;
    error?: string;
    imported?: string;
    skipped?: string;
    matched?: string;
    failed?: string;
    tx?: string;
  }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }
  const params = await searchParams;
  const canManage = hasPermission(user, "customers.manage");
  const accounts = await listBankAccounts();
  const result = await listBankTransactions(user, {
    bankAccountId: params.bankAccountId || undefined,
    status: params.status || undefined,
    pageSize: 200,
  });
  if (!result.ok) redirect("/regnskap");
  const { transactions, total } = result.data;
  const openInvoices = await prisma.invoice.findMany({
    where: { status: { in: ["SENT", "PARTIALLY_PAID", "OVERDUE"] } },
    select: {
      id: true,
      invoiceNumber: true,
      total: true,
      outstanding: true,
      kid: true,
      customer: { select: { name: true } },
    },
    orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }],
    take: 200,
  });

  const returnQuery = new URLSearchParams();
  if (params.status) returnQuery.set("status", params.status);
  if (params.bankAccountId) returnQuery.set("bankAccountId", params.bankAccountId);
  const returnTo = returnQuery.toString() ? `/regnskap/bank?${returnQuery.toString()}` : "/regnskap/bank";
  const today = toDateOnly(new Date());

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">{t("accountingUi.common.accounting")}</p>
        <h1 className="text-2xl font-black">{t("accountingUi.bank.title")}</h1>
        <p className="text-sm text-[var(--muted,#62685f)]">
          {t("accountingUi.bank.subtitle")}
        </p>
      </header>

      {params.meldt === "imported" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          {t("accountingUi.bank.imported", { imported: params.imported ?? "0", skipped: params.skipped ?? "0" })}
        </p>
      ) : null}
      {params.meldt === "matched" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          {t("accountingUi.bank.matched")}
        </p>
      ) : null}
      {params.meldt === "ignored" ? (
        <p role="status" className="rounded-xl border border-[#d8d3c4] bg-[#f6f3ea] px-4 py-3 text-sm font-bold">{t("accountingUi.bank.ignored")}</p>
      ) : null}
      {params.meldt === "autoMatched" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          {t("accountingUi.bank.autoMatched", { matched: params.matched ?? "0", failed: params.failed ?? "0" })}
        </p>
      ) : null}
      {params.meldt === "bankAccountCreated" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">{t("accountingUi.bank.bankAccountCreated")}</p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">{t("accountingUi.common.error", { error: params.error })}</p>
      ) : null}

      <section className="grid gap-3 lg:grid-cols-2">
        {canManage ? (
          <form action={importBankCsvAction} className="space-y-3 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
            <h2 className="text-sm font-black uppercase tracking-wide">{t("accountingUi.bank.importTitle")}</h2>
            <input type="hidden" name="returnTo" value={returnTo} />
            <label className="block text-xs font-bold">
              <span className="mb-1 block">{t("accountingUi.bank.bankAccount")}</span>
              <select name="bankAccountId" required className={INPUT}>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}{account.accountNumber ? ` (${account.accountNumber})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-bold">
                <span className="mb-1 block">{t("accountingUi.bank.format")}</span>
                <select name="format" defaultValue="auto" className={INPUT}>
                  <option value="auto">{t("accountingUi.bank.formatAuto")}</option>
                  <option value="csv">{t("accountingUi.bank.formatCsv")}</option>
                  <option value="ocr">{t("accountingUi.bank.formatOcr")}</option>
                </select>
              </label>
              <label className="block text-xs font-bold">
                <span className="mb-1 block">{t("accountingUi.bank.ocrDate")}</span>
                <input name="fallbackDate" type="date" defaultValue={today} className={INPUT} />
              </label>
            </div>
            <label className="block text-xs font-bold">
              <span className="mb-1 block">{t("accountingUi.bank.csvFile")}</span>
              <input name="file" type="file" accept=".csv,.txt,text/csv,text/plain" className="block w-full text-xs" />
            </label>
            <label className="block text-xs font-bold">
              <span className="mb-1 block">{t("accountingUi.bank.pasteLabel")}</span>
              <textarea
                name="csv"
                rows={4}
                placeholder={t("accountingUi.bank.pastePlaceholder")}
                className="w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 font-mono text-xs"
              />
            </label>
            <button className="min-h-10 rounded-[10px] bg-[var(--ink,#101310)] px-3 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
              {t("accountingUi.bank.importSubmit")}
            </button>
          </form>
        ) : null}

        {canManage ? (
          <div className="space-y-3">
            <form action={autoMatchBankAction} className="space-y-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
              <h2 className="text-sm font-black uppercase tracking-wide">{t("accountingUi.bank.autoMatchTitle")}</h2>
              <input type="hidden" name="returnTo" value={returnTo} />
              <label className="block text-xs font-bold">
                <span className="mb-1 block">{t("accountingUi.bank.bankAccountOptional")}</span>
                <select name="bankAccountId" className={INPUT}>
                  <option value="">{t("accountingUi.bank.allAccounts")}</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </label>
              <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">
                {t("accountingUi.bank.matchAll")}
              </button>
            </form>

            <form action={createBankAccountAction} className="space-y-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
              <h2 className="text-sm font-black uppercase tracking-wide">{t("accountingUi.bank.newAccountTitle")}</h2>
              <input type="hidden" name="returnTo" value={returnTo} />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">{t("accountingUi.common.name")}</span>
                  <input name="name" required placeholder={t("accountingUi.bank.namePlaceholder")} className={INPUT} />
                </label>
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">{t("accountingUi.bank.accountNumber")}</span>
                  <input name="accountNumber" placeholder="1234.56.78901" className={INPUT} />
                </label>
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">{t("accountingUi.bank.ledgerAccount")}</span>
                  <input name="ledgerAccountNumber" defaultValue="1920" className={INPUT} />
                </label>
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">{t("accountingUi.bank.currency")}</span>
                  <input name="currency" defaultValue="NOK" maxLength={3} className={INPUT} />
                </label>
              </div>
              <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">
                {t("accountingUi.bank.createAccount")}
              </button>
            </form>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3">
        <form className="flex flex-wrap items-end gap-2" action="/regnskap/bank">
          <label className="text-xs font-bold">
            <span className="block">{t("accountingUi.common.status")}</span>
            <select name="status" defaultValue={params.status ?? ""} className={INPUT}>
              <option value="">{t("accountingUi.common.all")}</option>
              <option value="UNMATCHED">{t("accountingUi.bank.statuses.UNMATCHED")}</option>
              <option value="MATCHED">{t("accountingUi.bank.statuses.MATCHED")}</option>
              <option value="IGNORED">{t("accountingUi.bank.statuses.IGNORED")}</option>
            </select>
          </label>
          <label className="text-xs font-bold">
            <span className="block">{t("accountingUi.bank.bankAccount")}</span>
            <select name="bankAccountId" defaultValue={params.bankAccountId ?? ""} className={INPUT}>
              <option value="">{t("accountingUi.common.all")}</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
          </label>
          <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">{t("accountingUi.common.filter")}</button>
          <span className="text-xs text-[var(--muted,#62685f)]">{t("accountingUi.bank.txCount", { total })}</span>
        </form>
      </section>

      <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="px-3 py-2">{t("accountingUi.common.date")}</th>
              <th className="px-3 py-2">{t("accountingUi.common.description")}</th>
              <th className="px-3 py-2">{t("accountingUi.bank.colKidRef")}</th>
              <th className="px-3 py-2 text-right">{t("accountingUi.bank.colAmount")}</th>
              <th className="px-3 py-2">{t("accountingUi.common.status")}</th>
              <th className="px-3 py-2">{t("accountingUi.bank.colAction")}</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-sm text-[var(--muted,#62685f)]">
                  {t("accountingUi.bank.empty")}
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id} className="border-b border-[var(--line,#dedcd1)] last:border-0 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {toDateOnly(tx.transactionDate)}
                    <p className="text-xs text-[var(--muted,#62685f)]">{tx.bankAccount?.name}</p>
                  </td>
                  <td className="px-3 py-2">
                    {tx.description}
                    {tx.matchedInvoiceId ? (
                      <p className="text-xs text-[var(--muted,#62685f)]">{t("accountingUi.bank.invoiceLabel", { id: tx.matchedInvoiceId })}</p>
                    ) : null}
                    {tx.note ? <p className="text-xs text-[var(--muted,#62685f)]">{t("accountingUi.bank.noteLabel", { note: tx.note })}</p> : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {tx.kid ? <p>KID {tx.kid}</p> : null}
                    {tx.reference ? <p>{tx.reference}</p> : null}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold">{money(tx.amount)} {tx.currency}</td>
                  <td className="px-3 py-2">{STATUS_KEY[tx.status] ? t(STATUS_KEY[tx.status]) : tx.status}</td>
                  <td className="px-3 py-2">
                    {tx.status === "UNMATCHED" && canManage ? (
                      <div className="space-y-2">
                        <form action={matchBankTransactionAction} className="space-y-1">
                          <input type="hidden" name="id" value={tx.id} />
                          <input type="hidden" name="mode" value="auto" />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <select name="invoiceId" defaultValue="" className={INPUT} aria-label={t("accountingUi.bank.selectInvoice")}>
                            <option value="">{t("accountingUi.bank.autoMatchOption")}</option>
                            {openInvoices.map((invoice) => (
                              <option key={invoice.id} value={invoice.id}>
                                {t("accountingUi.bank.invoiceOption", {
                                  number: invoice.invoiceNumber ?? invoice.id,
                                  customer: invoice.customer.name,
                                  outstanding: money(invoice.outstanding),
                                })}
                              </option>
                            ))}
                          </select>
                          <button className="min-h-9 rounded-[10px] bg-[var(--ink,#101310)] px-2 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
                            {t("accountingUi.bank.matchAndRegister")}
                          </button>
                        </form>
                        <div className="flex flex-wrap gap-1">
                          <form action={matchBankTransactionAction}>
                            <input type="hidden" name="id" value={tx.id} />
                            <input type="hidden" name="mode" value="manual" />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="note" value={t("accountingUi.bank.manualReconcile")} />
                            <button className="min-h-9 rounded-[10px] border border-[var(--ink,#101310)] px-2 text-xs font-bold" type="submit">
                              {t("accountingUi.bank.manualReconcile")}
                            </button>
                          </form>
                          <form action={matchBankTransactionAction}>
                            <input type="hidden" name="id" value={tx.id} />
                            <input type="hidden" name="mode" value="ignore" />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <button className="min-h-9 rounded-[10px] border border-[var(--line,#dedcd1)] px-2 text-xs font-bold" type="submit">
                              {t("accountingUi.bank.ignore")}
                            </button>
                          </form>
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--muted,#62685f)]">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
