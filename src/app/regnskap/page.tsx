import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, ACCOUNTS } from "@/lib/ledger";
import { getLedgerDashboard } from "@/server/accounting-ledger";
import { formatDateLocalized } from "@/lib/dates";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default async function AccountingOverviewPage() {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }

  const data = await getLedgerDashboard();
  const balance = data.trialBalance.rows;
  const assets = balance.filter((row) => row.accountType === "ASSET");
  const liabilities = balance.filter((row) => row.accountType === "LIABILITY" || row.accountType === "EQUITY");
  const income = balance.filter((row) => row.accountType === "INCOME");
  const expense = balance.filter((row) => row.accountType === "EXPENSE");

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">{t("accountingUi.common.accounting")}</p>
          <h1 className="text-2xl font-black">{t("accountingUi.overview.title", { year: data.year })}</h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            {t("accountingUi.overview.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]" href="/regnskap/bilag/ny">
            {t("accountingUi.overview.newEntry")}
          </Link>
          <Link className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold" href="/regnskap/revisjon">
            {t("accountingUi.overview.auditPackage")}
          </Link>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.overview.fiscalYear")}</p>
          <p className="text-2xl font-black">{data.fiscalYear?.year ?? data.year}</p>
          <p className="text-xs">{data.fiscalYear?.status === "CLOSED" ? t("accountingUi.overview.closedLocked") : t("accountingUi.overview.open")}</p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.overview.accountsLabel")}</p>
          <p className="text-2xl font-black">{data.accountsCount}</p>
          <Link className="text-xs font-bold underline" href="/regnskap/kontoplan">{t("accountingUi.overview.viewChart")}</Link>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.overview.entriesThisYear")}</p>
          <p className="text-2xl font-black">{data.entriesCount}</p>
          <Link className="text-xs font-bold underline" href="/regnskap/bilag">{t("accountingUi.overview.viewEntries")}</Link>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.overview.bankToReconcile")}</p>
          <p className="text-2xl font-black">{data.unmatchedBank}</p>
          <Link className="text-xs font-bold underline" href="/regnskap/bank">{t("accountingUi.overview.openBank")}</Link>
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="mb-2 text-sm font-black uppercase tracking-wide">{t("accountingUi.overview.balanceByGroup")}</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
                <th className="py-1">{t("accountingUi.overview.colGroup")}</th>
                <th className="py-1 text-right">{t("accountingUi.common.debit")}</th>
                <th className="py-1 text-right">{t("accountingUi.common.credit")}</th>
              </tr>
            </thead>
            <tbody>
              {[
                { key: "accountingUi.overview.groups.assets", rows: assets },
                { key: "accountingUi.overview.groups.liabilitiesEquity", rows: liabilities },
                { key: "accountingUi.overview.groups.income", rows: income },
                { key: "accountingUi.overview.groups.expenses", rows: expense },
              ].map((group) => {
                const debit = group.rows.reduce((sum, row) => sum + Number(row.debit), 0);
                const credit = group.rows.reduce((sum, row) => sum + Number(row.credit), 0);
                return (
                  <tr key={group.key} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                    <td className="py-1.5 font-bold">{t(group.key)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(debit)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(credit)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-black">
                <td className="pt-2">{t("accountingUi.common.total")}</td>
                <td className="pt-2 text-right tabular-nums">{money(data.trialBalance.totalDebit)}</td>
                <td className="pt-2 text-right tabular-nums">{money(data.trialBalance.totalCredit)}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
            {t("accountingUi.overview.standardChartNote")}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="mb-2 text-sm font-black uppercase tracking-wide">{t("accountingUi.overview.recentEntries")}</h2>
          {data.recentEntries.length === 0 ? (
            <p className="text-sm text-[var(--muted,#62685f)]">{t("accountingUi.overview.noEntries")}</p>
          ) : (
            <ul className="space-y-2">
              {data.recentEntries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line,#dedcd1)] px-3 py-2">
                  <div>
                    <p className="text-sm font-bold">{entry.entryNumber}</p>
                    <p className="text-xs text-[var(--muted,#62685f)]">
                      {formatDateLocalized(entry.date)} · {t(`accountingUi.common.entryType.${entry.type}`)} · {entry.description}
                    </p>
                  </div>
                  <span className="text-sm font-black tabular-nums">{money(entry.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4 text-sm">
        <h2 className="mb-2 text-sm font-black uppercase tracking-wide">{t("accountingUi.overview.quickLinks")}</h2>
        <div className="flex flex-wrap gap-2">
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/mva">{t("accountingUi.overview.vatReturn")}</Link>
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/bank">{t("accountingUi.overview.bankReconciliationKid")}</Link>
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/revisjon">{t("accountingUi.overview.auditLogExport")}</Link>
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/arsregnskap">{t("accountingUi.overview.annualAccounts")}</Link>
        </div>
        <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
          {t("accountingUi.overview.postingNote", {
            bank: ACCOUNTS.BANK,
            receivables: ACCOUNTS.RECEIVABLES,
            outputVat: ACCOUNTS.OUTPUT_VAT,
            inputVat: ACCOUNTS.INPUT_VAT,
          })}
        </p>
      </section>
    </div>
  );
}
