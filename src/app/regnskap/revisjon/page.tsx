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
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">{t("accountingUi.common.accounting")}</p>
        <h1 className="text-2xl font-black">{t("accountingUi.audit.title")}</h1>
        <p className="text-sm text-[var(--muted,#62685f)]">
          {t("accountingUi.audit.subtitle")}
        </p>
      </header>

      {params.meldt === "closed" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          {t("accountingUi.audit.closedFiscalYear")}
        </p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">{t("accountingUi.common.error", { error: params.error })}</p>
      ) : null}

      <section className="space-y-3 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form className="flex items-end gap-2" action="/regnskap/revisjon">
            <label className="text-xs font-bold">
              <span className="mb-1 block">{t("accountingUi.common.year")}</span>
              <select name="year" defaultValue={String(safeYear)} className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2">
                {years.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
            <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">{t("accountingUi.audit.selectYear")}</button>
          </form>
          <div className="flex flex-wrap gap-2">
            <a className="rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]" href={`/api/regnskap/revisjonspakke?${baseQuery}&format=zip`}>
              {t("accountingUi.audit.downloadZip")}
            </a>
            <a className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold" href={`/api/regnskap/revisjonspakke?${baseQuery}&format=json`}>
              JSON
            </a>
            <a className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold" href={`/api/regnskap/revisjonspakke?${baseQuery}&format=csv&type=hovedbok`}>
              {t("accountingUi.audit.ledgerCsv")}
            </a>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {[
            ["mva", "accountingUi.audit.csvTypes.mva"],
            ["bank", "accountingUi.audit.csvTypes.bank"],
            ["fakturaer", "accountingUi.audit.csvTypes.invoices"],
            ["kreditnotaer", "accountingUi.audit.csvTypes.creditNotes"],
            ["revisjonslogg", "accountingUi.audit.csvTypes.auditLog"],
            ["kontoplan", "accountingUi.audit.csvTypes.chart"],
          ].map(([type, key]) => (
            <a key={type} className="rounded-[10px] border border-[var(--line,#dedcd1)] px-2.5 py-1.5" href={`/api/regnskap/revisjonspakke?${baseQuery}&format=csv&type=${type}`}>
              {t(key)}
            </a>
          ))}
        </div>
        <p className="text-xs text-[var(--muted,#62685f)]">
          {t("accountingUi.audit.summary", { year: safeYear, entries: entryCount, accounts: trialBalance.rows.length })}
        </p>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="mb-2 text-sm font-black uppercase tracking-wide">{t("accountingUi.audit.fiscalYearsTitle")}</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
                <th className="py-1">{t("accountingUi.common.year")}</th>
                <th className="py-1">{t("accountingUi.common.status")}</th>
                <th className="py-1">{t("accountingUi.audit.colClosed")}</th>
                <th className="py-1">{t("accountingUi.audit.colAction")}</th>
              </tr>
            </thead>
            <tbody>
              {fiscalYears.map((fy) => (
                <tr key={fy.id} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                  <td className="py-1.5 font-bold">{fy.year}</td>
                  <td className="py-1.5">{fy.status === "CLOSED" ? t("accountingUi.audit.statusClosed") : t("accountingUi.audit.statusOpen")}</td>
                  <td className="py-1.5 text-xs">{fy.closedAt ? toDateOnly(fy.closedAt) : "—"}</td>
                  <td className="py-1.5">
                    {canManage && fy.status === "OPEN" ? (
                      <form action={closeFiscalYearAction}>
                        <input type="hidden" name="id" value={fy.id} />
                        <input type="hidden" name="returnTo" value={`/regnskap/revisjon?year=${safeYear}`} />
                        <button className="min-h-9 rounded-[10px] border border-[var(--ink,#101310)] px-2 text-xs font-bold" type="submit">
                          {t("accountingUi.audit.closeYear")}
                        </button>
                      </form>
                    ) : (
                      <span className="text-xs text-[var(--muted,#62685f)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
            {t("accountingUi.audit.closedNote")}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="mb-2 text-sm font-black uppercase tracking-wide">{t("accountingUi.audit.balanceTitle", { year: safeYear })}</h2>
          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
                  <th className="py-1">{t("accountingUi.common.account")}</th>
                  <th className="py-1 text-right">{t("accountingUi.common.debit")}</th>
                  <th className="py-1 text-right">{t("accountingUi.common.credit")}</th>
                  <th className="py-1 text-right">{t("accountingUi.audit.colBalance")}</th>
                </tr>
              </thead>
              <tbody>
                {trialBalance.rows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-xs text-[var(--muted,#62685f)]">{t("accountingUi.audit.noEntriesYear")}</td>
                  </tr>
                ) : (
                  trialBalance.rows.map((row) => (
                    <tr key={row.accountId} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                      <td className="py-1.5">
                        <span className="font-mono font-bold">{row.accountNumber}</span> {row.accountName}
                      </td>
                      <td className="py-1.5 text-right tabular-nums">{money(row.debit)}</td>
                      <td className="py-1.5 text-right tabular-nums">{money(row.credit)}</td>
                      <td className="py-1.5 text-right tabular-nums font-bold">{money(row.balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="font-black">
                  <td className="pt-2">{t("accountingUi.common.total")}</td>
                  <td className="pt-2 text-right tabular-nums">{money(trialBalance.totalDebit)}</td>
                  <td className="pt-2 text-right tabular-nums">{money(trialBalance.totalCredit)}</td>
                  <td className="pt-2" />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <h2 className="mb-2 text-sm font-black uppercase tracking-wide">{t("accountingUi.audit.latestAuditLog")}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] uppercase text-[var(--muted,#62685f)]">
                <th className="py-1 pr-3">{t("accountingUi.audit.colSeq")}</th>
                <th className="py-1 pr-3">{t("accountingUi.audit.colTimestamp")}</th>
                <th className="py-1 pr-3">{t("accountingUi.audit.colEntity")}</th>
                <th className="py-1 pr-3">{t("accountingUi.audit.colAction")}</th>
                <th className="py-1">{t("accountingUi.audit.colUser")}</th>
              </tr>
            </thead>
            <tbody>
              {auditLog.map((row) => (
                <tr key={row.id} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                  <td className="py-1 pr-3 font-mono">{row.seq}</td>
                  <td className="py-1 pr-3 whitespace-nowrap">{row.createdAt.toISOString().slice(0, 19).replace("T", " ")}</td>
                  <td className="py-1 pr-3">{row.entityType} {row.entityId.slice(0, 10)}</td>
                  <td className="py-1 pr-3">{row.action}</td>
                  <td className="py-1">{row.userName ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
