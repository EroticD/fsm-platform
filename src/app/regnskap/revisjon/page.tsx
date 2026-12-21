import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import { toDateOnly } from "@/lib/dates";
import prisma from "@/lib/prisma";
import { getTrialBalance, listFiscalYears } from "@/server/accounting-ledger";
import { closeFiscalYearAction } from "../actions";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { OPEN_CLOSED_BADGE_STATUS, sectionTitle, successNotice } from "../_ui";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; meldt?: string; error?: string }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }
  const params = await searchParams;
  const currentYear = new Date().getUTCFullYear();
  const year = params.year ? Number(params.year) : currentYear;
  const safeYear = Number.isInteger(year) && year >= 2000 && year <= 2200 ? year : currentYear;
  const from = new Date(Date.UTC(safeYear, 0, 1));
  const to = new Date(Date.UTC(safeYear, 11, 31));
  const canManage = hasPermission(user, "customers.manage");

  const [fiscalYears, trialBalance, auditLog, entryCount] = await Promise.all([
    listFiscalYears(),
    getTrialBalance(from, to),
    prisma.auditLog.findMany({
      orderBy: [{ seq: "desc" }],
      take: 40,
      select: {
        id: true,
        seq: true,
        createdAt: true,
        entityType: true,
        entityId: true,
        action: true,
        actionCode: true,
        userName: true,
      },
    }),
    prisma.journalEntry.count({ where: { date: { gte: from, lte: to } } }),
  ]);
  const years = Array.from({ length: 7 }, (_, index) => currentYear - 3 + index);
  const baseQuery = `year=${safeYear}`;

  return (
    <>
      <PageHeader
        eyebrow={t("accountingUi.common.accounting")}
        title={t("accountingUi.audit.title")}
        subtitle={t("accountingUi.audit.subtitle")}
      />

      {params.meldt === "closed" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.audit.closedFiscalYear")}
        </p>
      ) : null}
      <ErrorBanner message={params.error ? t("accountingUi.common.error", { error: params.error }) : undefined} />

      <Card as="section" className="space-y-3 p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form className="flex items-end gap-2" action="/regnskap/revisjon">
            <Field id="audit-year" label={t("accountingUi.common.year")} className="min-w-28">
              <Select id="audit-year" name="year" defaultValue={String(safeYear)}>
                {years.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </Field>
            <button className={buttonClassName({ variant: "secondary" })} type="submit">
              {t("accountingUi.audit.selectYear")}
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            <a className={buttonClassName({ variant: "primary" })} href={`/api/regnskap/revisjonspakke?${baseQuery}&format=zip`}>
              {t("accountingUi.audit.downloadZip")}
            </a>
            <a className={buttonClassName({ variant: "secondary" })} href={`/api/regnskap/revisjonspakke?${baseQuery}&format=json`}>
              JSON
            </a>
            <a className={buttonClassName({ variant: "secondary" })} href={`/api/regnskap/revisjonspakke?${baseQuery}&format=csv&type=hovedbok`}>
              {t("accountingUi.audit.ledgerCsv")}
            </a>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            ["mva", "accountingUi.audit.csvTypes.mva"],
            ["bank", "accountingUi.audit.csvTypes.bank"],
            ["fakturaer", "accountingUi.audit.csvTypes.invoices"],
            ["kreditnotaer", "accountingUi.audit.csvTypes.creditNotes"],
            ["revisjonslogg", "accountingUi.audit.csvTypes.auditLog"],
            ["kontoplan", "accountingUi.audit.csvTypes.chart"],
          ].map(([type, key]) => (
            <a
              key={type}
              className={buttonClassName({ variant: "ghost", size: "sm" })}
              href={`/api/regnskap/revisjonspakke?${baseQuery}&format=csv&type=${type}`}
            >
              {t(key)}
            </a>
          ))}
        </div>
        <p className="text-xs text-muted">
          {t("accountingUi.audit.summary", { year: safeYear, entries: entryCount, accounts: trialBalance.rows.length })}
        </p>
      </Card>

      <section className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className={`${sectionTitle} mb-2`}>{t("accountingUi.audit.fiscalYearsTitle")}</h2>
          <div className="overflow-x-auto">
            <table className="office-table min-w-[32rem]">
              <thead>
                <tr>
                  <th scope="col">{t("accountingUi.common.year")}</th>
                  <th scope="col">{t("accountingUi.common.status")}</th>
                  <th scope="col">{t("accountingUi.audit.colClosed")}</th>
                  <th scope="col">{t("accountingUi.audit.colAction")}</th>
                </tr>
              </thead>
              <tbody>
                {fiscalYears.map((fy) => (
                  <tr key={fy.id}>
                    <td className="font-bold">{fy.year}</td>
                    <td>
                      <StatusBadge
                        status={OPEN_CLOSED_BADGE_STATUS[fy.status] ?? fy.status}
                        label={fy.status === "CLOSED" ? t("accountingUi.audit.statusClosed") : t("accountingUi.audit.statusOpen")}
                      />
                    </td>
                    <td className="text-xs">{fy.closedAt ? toDateOnly(fy.closedAt) : "—"}</td>
                    <td>
                      {canManage && fy.status === "OPEN" ? (
                        <form action={closeFiscalYearAction}>
                          <input type="hidden" name="id" value={fy.id} />
                          <input type="hidden" name="returnTo" value={`/regnskap/revisjon?year=${safeYear}`} />
                          <button className={buttonClassName({ variant: "danger-outline", size: "sm" })} type="submit">
                            {t("accountingUi.audit.closeYear")}
                          </button>
                        </form>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted">
            {t("accountingUi.audit.closedNote")}
          </p>
        </Card>

        <Card className="p-4">
          <h2 className={`${sectionTitle} mb-2`}>{t("accountingUi.audit.balanceTitle", { year: safeYear })}</h2>
          <div className="max-h-80 overflow-y-auto">
            <table className="office-table min-w-[32rem]">
              <thead>
                <tr>
                  <th scope="col">{t("accountingUi.common.account")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.common.debit")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.common.credit")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.audit.colBalance")}</th>
                </tr>
              </thead>
              <tbody>
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-xs text-muted">{t("accountingUi.audit.noEntriesYear")}</td>
                  </tr>
                ) : (
                  trialBalance.rows.map((row) => (
                    <tr key={row.accountId}>
                      <td>
                        <span className="font-mono font-bold">{row.accountNumber}</span> {row.accountName}
                      </td>
                      <td className="text-right tabular-nums">{money(row.debit)}</td>
                      <td className="text-right tabular-nums">{money(row.credit)}</td>
                      <td className="text-right font-bold tabular-nums">{money(row.balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="font-black">
                  <td>{t("accountingUi.common.total")}</td>
                  <td className="text-right tabular-nums">{money(trialBalance.totalDebit)}</td>
                  <td className="text-right tabular-nums">{money(trialBalance.totalCredit)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      </section>

      <Card as="section" className="p-4">
        <h2 className={`${sectionTitle} mb-2`}>{t("accountingUi.audit.latestAuditLog")}</h2>
        <div className="overflow-x-auto">
          <table className="office-table min-w-[44rem]">
            <thead>
              <tr>
                <th scope="col">{t("accountingUi.audit.colSeq")}</th>
                <th scope="col">{t("accountingUi.audit.colTimestamp")}</th>
                <th scope="col">{t("accountingUi.audit.colEntity")}</th>
                <th scope="col">{t("accountingUi.audit.colAction")}</th>
                <th scope="col">{t("accountingUi.audit.colUser")}</th>
              </tr>
            </thead>
            <tbody>
              {auditLog.map((row) => (
                <tr key={row.id}>
                  <td className="font-mono">{row.seq}</td>
                  <td className="whitespace-nowrap">{row.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
                  <td>{row.entityType} {row.entityId.slice(0, 10)}</td>
                  <td>{row.action}</td>
                  <td>{row.userName ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
