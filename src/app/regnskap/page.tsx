import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, ACCOUNTS } from "@/lib/ledger";
import { getLedgerDashboard } from "@/server/accounting-ledger";
import { formatDateLocalized } from "@/lib/dates";
import PageHeader from "@/components/PageHeader";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import { brandInset } from "@/components/ui/brandStyles";
import { sectionTitle } from "./_ui";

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
    <>
      <PageHeader
        eyebrow={t("accountingUi.common.accounting")}
        title={t("accountingUi.overview.title", { year: data.year })}
        subtitle={t("accountingUi.overview.subtitle")}
        actions={
          <>
            <Link
              className={buttonClassName({ variant: "primary" })}
              href="/regnskap/bilag/ny"
            >
              {t("accountingUi.overview.newEntry")}
            </Link>
            <Link
              className={buttonClassName({ variant: "secondary" })}
              href="/regnskap/revisjon"
            >
              {t("accountingUi.overview.auditPackage")}
            </Link>
          </>
        }
      />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.overview.fiscalYear")}</p>
          <p className="mt-1 text-2xl font-black tabular-nums">{data.fiscalYear?.year ?? data.year}</p>
          <p className="text-xs text-muted">
            {data.fiscalYear?.status === "CLOSED" ? t("accountingUi.overview.closedLocked") : t("accountingUi.overview.open")}
          </p>
        </Card>
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.overview.accountsLabel")}</p>
          <p className="mt-1 text-2xl font-black tabular-nums">{data.accountsCount}</p>
          <Link className="text-xs font-bold underline underline-offset-4" href="/regnskap/kontoplan">
            {t("accountingUi.overview.viewChart")}
          </Link>
        </Card>
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.overview.entriesThisYear")}</p>
          <p className="mt-1 text-2xl font-black tabular-nums">{data.entriesCount}</p>
          <Link className="text-xs font-bold underline underline-offset-4" href="/regnskap/bilag">
            {t("accountingUi.overview.viewEntries")}
          </Link>
        </Card>
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.overview.bankToReconcile")}</p>
          <p className="mt-1 text-2xl font-black tabular-nums">{data.unmatchedBank}</p>
          <Link className="text-xs font-bold underline underline-offset-4" href="/regnskap/bank">
            {t("accountingUi.overview.openBank")}
          </Link>
        </Card>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className={`${sectionTitle} mb-2`}>{t("accountingUi.overview.balanceByGroup")}</h2>
          <div className="overflow-x-auto">
            <table className="office-table">
              <thead>
                <tr>
                  <th scope="col">{t("accountingUi.overview.colGroup")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.common.debit")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.common.credit")}</th>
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
                    <tr key={group.key}>
                      <td className="font-bold">{t(group.key)}</td>
                      <td className="text-right tabular-nums">{money(debit)}</td>
                      <td className="text-right tabular-nums">{money(credit)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-black">
                  <td>{t("accountingUi.common.total")}</td>
                  <td className="text-right tabular-nums">{money(data.trialBalance.totalDebit)}</td>
                  <td className="text-right tabular-nums">{money(data.trialBalance.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            {t("accountingUi.overview.standardChartNote")}
          </p>
        </Card>

        <Card className="p-4">
          <h2 className={`${sectionTitle} mb-2`}>{t("accountingUi.overview.recentEntries")}</h2>
          {data.recentEntries.length === 0 ? (
            <p className="text-sm text-muted">{t("accountingUi.overview.noEntries")}</p>
          ) : (
            <ul className="space-y-2">
              {data.recentEntries.map((entry) => (
                <li key={entry.id} className={`${brandInset} flex items-center justify-between gap-2 px-3 py-2`}>
                  <div>
                    <p className="text-sm font-bold">{entry.entryNumber}</p>
                    <p className="text-xs text-muted">
                      {formatDateLocalized(entry.date)} · {t(`accountingUi.common.entryType.${entry.type}`)} · {entry.description}
                    </p>
                  </div>
                  <span className="text-sm font-black tabular-nums">{money(entry.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <Card as="section" className="p-4 text-sm">
        <h2 className={`${sectionTitle} mb-2`}>{t("accountingUi.overview.quickLinks")}</h2>
        <div className="flex flex-wrap gap-2">
          <Link className={buttonClassName({ variant: "secondary", size: "sm" })} href="/regnskap/mva">
            {t("accountingUi.overview.vatReturn")}
          </Link>
          <Link className={buttonClassName({ variant: "secondary", size: "sm" })} href="/regnskap/bank">
            {t("accountingUi.overview.bankReconciliationKid")}
          </Link>
          <Link className={buttonClassName({ variant: "secondary", size: "sm" })} href="/regnskap/revisjon">
            {t("accountingUi.overview.auditLogExport")}
          </Link>
          <Link className={buttonClassName({ variant: "secondary", size: "sm" })} href="/regnskap/arsregnskap">
            {t("accountingUi.overview.annualAccounts")}
          </Link>
        </div>
        <p className="mt-2 text-xs text-muted">
          {t("accountingUi.overview.postingNote", {
            bank: ACCOUNTS.BANK,
            receivables: ACCOUNTS.RECEIVABLES,
            outputVat: ACCOUNTS.OUTPUT_VAT,
            inputVat: ACCOUNTS.INPUT_VAT,
          })}
        </p>
      </Card>
    </>
  );
}
