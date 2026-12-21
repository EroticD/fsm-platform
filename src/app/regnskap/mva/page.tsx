import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import { vatTermForDate } from "@/lib/ledger-mva";
import { getVatReturn } from "@/server/accounting-ledger";
import { postVatSettlementAction } from "../actions";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default async function VatReturnPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; termin?: string; from?: string; to?: string; meldt?: string; error?: string }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }
  const params = await searchParams;
  const now = new Date();
  const defaultTerm = vatTermForDate(now);
  const year = params.year ? Number(params.year) : defaultTerm.year;
  const term = params.termin ? Number(params.termin) : defaultTerm.term;
  const query = params.from && params.to
    ? { from: params.from, to: params.to }
    : { year, term };
  const result = await getVatReturn(user, query);
  if (!result.ok) redirect("/regnskap");
  const report = result.data;
  const canManage = hasPermission(user, "customers.manage");
  const currentYear = now.getUTCFullYear();
  const years = Array.from({ length: 6 }, (_, index) => currentYear - 4 + index);
  const queryString = new URLSearchParams({ year: String(year), termin: String(term) });
  const csvHref = `/api/regnskap/mva?${queryString.toString()}&format=csv`;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">{t("accountingUi.layout.nav.vat")}</p>
          <h1 className="text-2xl font-black">
            {t("accountingUi.vat.title", {
              year: report.year,
              term: report.term > 0 ? report.term : "–",
            })}
          </h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            {t("accountingUi.vat.subtitle", { from: report.from, to: report.to })}
          </p>
        </div>
        <a className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold" href={csvHref}>
          {t("accountingUi.vat.exportCsv")}
        </a>
      </header>

      {params.meldt === "settled" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          {t("accountingUi.vat.settled")}
        </p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">{t("accountingUi.common.error", { error: params.error })}</p>
      ) : null}

      <form className="flex flex-wrap items-end gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3" action="/regnskap/mva">
        <label className="text-xs font-bold">
          <span className="block">{t("accountingUi.common.year")}</span>
          <select name="year" defaultValue={String(year)} className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2">
            {years.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold">
          <span className="block">{t("accountingUi.vat.termLabel")}</span>
          <select name="termin" defaultValue={String(term)} className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2">
            {[1, 2, 3, 4, 5, 6].map((value) => (
              <option key={value} value={value}>{t("accountingUi.vat.termOption", { term: value })}</option>
            ))}
          </select>
        </label>
        <button className="min-h-10 rounded-[10px] bg-[var(--ink,#101310)] px-3 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">{t("accountingUi.vat.showTerm")}</button>
        <span className="text-xs text-[var(--muted,#62685f)]">
          {t("accountingUi.vat.termNote")}
        </span>
      </form>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.vat.salesBase")}</p>
          <p className="text-xl font-black tabular-nums">{money(report.totals.salesBase)}</p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.vat.outgoingVat")}</p>
          <p className="text-xl font-black tabular-nums">{money(report.totals.outgoingVat)}</p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("accountingUi.vat.inputVat")}</p>
          <p className="text-xl font-black tabular-nums">{money(report.totals.inputVat)}</p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">
            {report.totals.payable ? t("accountingUi.vat.payable") : t("accountingUi.vat.refundable")}
          </p>
          <p className="text-xl font-black tabular-nums">{money(report.totals.netVat)}</p>
        </div>
      </section>

      <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="px-3 py-2">{t("accountingUi.vat.colCode")}</th>
              <th className="px-3 py-2">{t("accountingUi.common.description")}</th>
              <th className="px-3 py-2 text-right">{t("accountingUi.vat.colRate")}</th>
              <th className="px-3 py-2 text-right">{t("accountingUi.vat.colBase")}</th>
              <th className="px-3 py-2 text-right">{t("accountingUi.vat.colVat")}</th>
            </tr>
          </thead>
          <tbody>
            {report.lines.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-sm text-[var(--muted,#62685f)]">
                  {t("accountingUi.vat.empty")}
                </td>
              </tr>
            ) : (
              report.lines.map((line) => (
                <tr key={`${line.code}-${line.kind}-${line.rate}`} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                  <td className="px-3 py-2 font-mono font-bold">{line.code}</td>
                  <td className="px-3 py-2">{line.description}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{line.rate.toFixed(0)} %</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(line.base)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(line.vat)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="font-black">
              <td colSpan={4} className="px-3 py-2 text-right">{t("accountingUi.vat.netVat")}</td>
              <td className="px-3 py-2 text-right tabular-nums">{money(report.totals.netVat)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {canManage && report.term > 0 && report.lines.length > 0 ? (
        <form action={postVatSettlementAction} className="flex flex-wrap items-end gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <input type="hidden" name="year" value={year} />
          <input type="hidden" name="term" value={term} />
          <label className="text-xs font-bold">
            <span className="mb-1 block">{t("accountingUi.vat.settlementDate")}</span>
            <input name="date" type="date" className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2 text-sm" />
          </label>
          <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">
            {t("accountingUi.vat.postSettlement")}
          </button>
          <p className="text-xs text-[var(--muted,#62685f)]">
            {t("accountingUi.vat.settlementNote")}
          </p>
        </form>
      ) : null}

      <p className="text-xs text-[var(--muted,#62685f)]">
        {t("accountingUi.vat.seeAlso")}{" "}
        <Link className="font-bold underline" href="/regnskap/bilag?type=VAT_SETTLEMENT">{t("accountingUi.vat.settlementCta")}</Link>{" "}
        {t("accountingUi.vat.and")}{" "}
        <Link className="font-bold underline" href="/regnskap/revisjon">{t("accountingUi.vat.auditLink")}</Link>.
      </p>
    </div>
  );
}
