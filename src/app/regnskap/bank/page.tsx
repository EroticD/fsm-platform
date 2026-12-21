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
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { BANK_BADGE_STATUS, neutralNotice, sectionTitle, successNotice } from "../_ui";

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
    <>
      <PageHeader
        eyebrow={t("accountingUi.common.accounting")}
        title={t("accountingUi.bank.title")}
        subtitle={t("accountingUi.bank.subtitle")}
      />

      {params.meldt === "imported" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.bank.imported", { imported: params.imported ?? "0", skipped: params.skipped ?? "0" })}
        </p>
      ) : null}
      {params.meldt === "matched" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.bank.matched")}
        </p>
      ) : null}
      {params.meldt === "ignored" ? (
        <p role="status" className={neutralNotice}>{t("accountingUi.bank.ignored")}</p>
      ) : null}
      {params.meldt === "autoMatched" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.bank.autoMatched", { matched: params.matched ?? "0", failed: params.failed ?? "0" })}
        </p>
      ) : null}
      {params.meldt === "bankAccountCreated" ? (
        <p role="status" className={successNotice}>{t("accountingUi.bank.bankAccountCreated")}</p>
      ) : null}
      <ErrorBanner message={params.error ? t("accountingUi.common.error", { error: params.error }) : undefined} />

      <section className="grid gap-3 lg:grid-cols-2">
        {canManage ? (
          <Card as="section" className="p-4">
            <form action={importBankCsvAction} className="space-y-3">
              <h2 className={sectionTitle}>{t("accountingUi.bank.importTitle")}</h2>
              <input type="hidden" name="returnTo" value={returnTo} />
              <Field id="bank-import-account" label={t("accountingUi.bank.bankAccount")} required>
                <Select id="bank-import-account" name="bankAccountId" required>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}{account.accountNumber ? ` (${account.accountNumber})` : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="bank-import-format" label={t("accountingUi.bank.format")}>
                  <Select id="bank-import-format" name="format" defaultValue="auto">
                    <option value="auto">{t("accountingUi.bank.formatAuto")}</option>
                    <option value="csv">{t("accountingUi.bank.formatCsv")}</option>
                    <option value="ocr">{t("accountingUi.bank.formatOcr")}</option>
                  </Select>
                </Field>
                <Field id="bank-import-date" label={t("accountingUi.bank.ocrDate")}>
                  <Input id="bank-import-date" name="fallbackDate" type="date" defaultValue={today} />
                </Field>
              </div>
              <Field id="bank-import-file" label={t("accountingUi.bank.csvFile")}>
                <Input id="bank-import-file" name="file" type="file" accept=".csv,.txt,text/csv,text/plain" />
              </Field>
              <Field id="bank-import-paste" label={t("accountingUi.bank.pasteLabel")}>
                <Textarea
                  id="bank-import-paste"
                  name="csv"
                  rows={4}
                  placeholder={t("accountingUi.bank.pastePlaceholder")}
                  className="font-mono text-xs"
                />
              </Field>
              <button className={buttonClassName({ variant: "primary" })} type="submit">
                {t("accountingUi.bank.importSubmit")}
              </button>
            </form>
          </Card>
        ) : null}

        {canManage ? (
          <div className="space-y-3">
            <Card as="section" className="p-4">
              <form action={autoMatchBankAction} className="space-y-2">
                <h2 className={sectionTitle}>{t("accountingUi.bank.autoMatchTitle")}</h2>
                <input type="hidden" name="returnTo" value={returnTo} />
                <Field id="bank-automatch-account" label={t("accountingUi.bank.bankAccountOptional")}>
                  <Select id="bank-automatch-account" name="bankAccountId">
                    <option value="">{t("accountingUi.bank.allAccounts")}</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}</option>
                    ))}
                  </Select>
                </Field>
                <button className={buttonClassName({ variant: "secondary" })} type="submit">
                  {t("accountingUi.bank.matchAll")}
                </button>
              </form>
            </Card>

            <Card as="section" className="p-4">
              <form action={createBankAccountAction} className="space-y-2">
                <h2 className={sectionTitle}>{t("accountingUi.bank.newAccountTitle")}</h2>
                <input type="hidden" name="returnTo" value={returnTo} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id="bank-account-name" label={t("accountingUi.common.name")} required>
                    <Input id="bank-account-name" name="name" required placeholder={t("accountingUi.bank.namePlaceholder")} />
                  </Field>
                  <Field id="bank-account-number" label={t("accountingUi.bank.accountNumber")}>
                    <Input id="bank-account-number" name="accountNumber" placeholder="1234.56.78901" />
                  </Field>
                  <Field id="bank-account-ledger" label={t("accountingUi.bank.ledgerAccount")}>
                    <Input id="bank-account-ledger" name="ledgerAccountNumber" defaultValue="1920" />
                  </Field>
                  <Field id="bank-account-currency" label={t("accountingUi.bank.currency")}>
                    <Input id="bank-account-currency" name="currency" defaultValue="NOK" maxLength={3} />
                  </Field>
                </div>
                <button className={buttonClassName({ variant: "secondary" })} type="submit">
                  {t("accountingUi.bank.createAccount")}
                </button>
              </form>
            </Card>
          </div>
        ) : null}
      </section>

      <Card className="p-3">
        <form className="flex flex-wrap items-end gap-2" action="/regnskap/bank">
          <Field id="bank-filter-status" label={t("accountingUi.common.status")} className="min-w-36">
            <Select id="bank-filter-status" name="status" defaultValue={params.status ?? ""}>
              <option value="">{t("accountingUi.common.all")}</option>
              <option value="UNMATCHED">{t("accountingUi.bank.statuses.UNMATCHED")}</option>
              <option value="MATCHED">{t("accountingUi.bank.statuses.MATCHED")}</option>
              <option value="IGNORED">{t("accountingUi.bank.statuses.IGNORED")}</option>
            </Select>
          </Field>
          <Field id="bank-filter-account" label={t("accountingUi.bank.bankAccount")} className="min-w-44">
            <Select id="bank-filter-account" name="bankAccountId" defaultValue={params.bankAccountId ?? ""}>
              <option value="">{t("accountingUi.common.all")}</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </Select>
          </Field>
          <button className={buttonClassName({ variant: "secondary" })} type="submit">
            {t("accountingUi.common.filter")}
          </button>
          <span className="text-xs text-muted">{t("accountingUi.bank.txCount", { total })}</span>
        </form>
      </Card>

      <Card className="overflow-x-auto">
        <table className="office-table min-w-[64rem]">
          <thead>
            <tr>
              <th scope="col">{t("accountingUi.common.date")}</th>
              <th scope="col">{t("accountingUi.common.description")}</th>
              <th scope="col">{t("accountingUi.bank.colKidRef")}</th>
              <th scope="col" className="text-right">{t("accountingUi.bank.colAmount")}</th>
              <th scope="col">{t("accountingUi.common.status")}</th>
              <th scope="col">{t("accountingUi.bank.colAction")}</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-sm text-muted">
                  {t("accountingUi.bank.empty")}
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id} className="align-top">
                  <td className="whitespace-nowrap">
                    {toDateOnly(tx.transactionDate)}
                    <p className="text-xs text-muted">{tx.bankAccount?.name}</p>
                  </td>
                  <td>
                    {tx.description}
                    {tx.matchedInvoiceId ? (
                      <p className="text-xs text-muted">{t("accountingUi.bank.invoiceLabel", { id: tx.matchedInvoiceId })}</p>
                    ) : null}
                    {tx.note ? <p className="text-xs text-muted">{t("accountingUi.bank.noteLabel", { note: tx.note })}</p> : null}
                  </td>
                  <td className="font-mono text-xs">
                    {tx.kid ? <p>KID {tx.kid}</p> : null}
                    {tx.reference ? <p>{tx.reference}</p> : null}
                  </td>
                  <td className="text-right font-bold tabular-nums">{money(tx.amount)} {tx.currency}</td>
                  <td>
                    <StatusBadge
                      status={BANK_BADGE_STATUS[tx.status] ?? tx.status}
                      label={STATUS_KEY[tx.status] ? t(STATUS_KEY[tx.status]) : tx.status}
                    />
                  </td>
                  <td>
                    {tx.status === "UNMATCHED" && canManage ? (
                      <div className="space-y-2">
                        <form action={matchBankTransactionAction} className="space-y-1">
                          <input type="hidden" name="id" value={tx.id} />
                          <input type="hidden" name="mode" value="auto" />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <Select name="invoiceId" defaultValue="" aria-label={t("accountingUi.bank.selectInvoice")} className="min-w-48">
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
                          </Select>
                          <button className={buttonClassName({ variant: "primary", size: "sm" })} type="submit">
                            {t("accountingUi.bank.matchAndRegister")}
                          </button>
                        </form>
                        <div className="flex flex-wrap gap-1">
                          <form action={matchBankTransactionAction}>
                            <input type="hidden" name="id" value={tx.id} />
                            <input type="hidden" name="mode" value="manual" />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="note" value={t("accountingUi.bank.manualReconcile")} />
                            <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="submit">
                              {t("accountingUi.bank.manualReconcile")}
                            </button>
                          </form>
                          <form action={matchBankTransactionAction}>
                            <input type="hidden" name="id" value={tx.id} />
                            <input type="hidden" name="mode" value="ignore" />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="submit">
                              {t("accountingUi.bank.ignore")}
                            </button>
                          </form>
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </>
  );
}
