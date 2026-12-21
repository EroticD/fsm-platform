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
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { successNotice } from "../_ui";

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
    <>
      <PageHeader
        eyebrow={t("accountingUi.layout.nav.vat")}
        title={t("accountingUi.vat.title", {
          year: report.year,
          term: report.term > 0 ? report.term : "–",
        })}
        subtitle={t("accountingUi.vat.subtitle", { from: report.from, to: report.to })}
        actions={
          <a className={buttonClassName({ variant: "secondary" })} href={csvHref}>
            {t("accountingUi.vat.exportCsv")}
          </a>
        }
      />

      {params.meldt === "settled" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.vat.settled")}
        </p>
      ) : null}
      <ErrorBanner message={params.error ? t("accountingUi.common.error", { error: params.error }) : undefined} />

      <Card className="p-3">
        <form className="flex flex-wrap items-end gap-2" action="/regnskap/mva">
          <Field id="vat-year" label={t("accountingUi.common.year")} className="min-w-28">
            <Select id="vat-year" name="year" defaultValue={String(year)}>
              {years.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </Select>
          </Field>
          <Field id="vat-term" label={t("accountingUi.vat.termLabel")} className="min-w-36">
            <Select id="vat-term" name="termin" defaultValue={String(term)}>
              {[1, 2, 3, 4, 5, 6].map((value) => (
                <option key={value} value={value}>{t("accountingUi.vat.termOption", { term: value })}</option>
              ))}
            </Select>
          </Field>
          <button className={buttonClassName({ variant: "secondary" })} type="submit">
            {t("accountingUi.vat.showTerm")}
          </button>
          <span className="max-w-md text-xs text-muted">
            {t("accountingUi.vat.termNote")}
          </span>
        </form>
      </Card>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.vat.salesBase")}</p>
          <p className="mt-1 text-xl font-black tabular-nums">{money(report.totals.salesBase)}</p>
        </Card>
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.vat.outgoingVat")}</p>
          <p className="mt-1 text-xl font-black tabular-nums">{money(report.totals.outgoingVat)}</p>
        </Card>
        <Card className="p-4">
          <p className="type-eyebrow text-muted">{t("accountingUi.vat.inputVat")}</p>
          <p className="mt-1 text-xl font-black tabular-nums">{money(report.totals.inputVat)}</p>
        </Card>
        <Card className="p-4">
          <p className="type-eyebrow text-muted">
            {report.totals.payable ? t("accountingUi.vat.payable") : t("accountingUi.vat.refundable")}
          </p>
          <p className="mt-1 text-xl font-black tabular-nums">{money(report.totals.netVat)}</p>
        </Card>
      </section>

      <Card className="overflow-x-auto">
        <table className="office-table min-w-[36rem]">
          <thead>
            <tr>
              <th scope="col">{t("accountingUi.vat.colCode")}</th>
              <th scope="col">{t("accountingUi.common.description")}</th>
              <th scope="col" className="text-right">{t("accountingUi.vat.colRate")}</th>
              <th scope="col" className="text-right">{t("accountingUi.vat.colBase")}</th>
              <th scope="col" className="text-right">{t("accountingUi.vat.colVat")}</th>
            </tr>
          </thead>
          <tbody>
            {report.lines.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-sm text-muted">
                  {t("accountingUi.vat.empty")}
                </td>
              </tr>
            ) : (
              report.lines.map((line) => (
                <tr key={`${line.code}-${line.kind}-${line.rate}`}>
                  <td className="font-mono font-bold">{line.code}</td>
                  <td>{line.description}</td>
                  <td className="text-right tabular-nums">{line.rate.toFixed(0)} %</td>
                  <td className="text-right tabular-nums">{money(line.base)}</td>
                  <td className="text-right tabular-nums">{money(line.vat)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="font-black">
              <td colSpan={4} className="text-right">{t("accountingUi.vat.netVat")}</td>
              <td className="text-right tabular-nums">{money(report.totals.netVat)}</td>
            </tr>
          </tfoot>
        </table>
      </Card>

      {canManage && report.term > 0 && report.lines.length > 0 ? (
        <Card as="section" className="p-4">
          <form action={postVatSettlementAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="year" value={year} />
            <input type="hidden" name="term" value={term} />
            <Field id="vat-settlement-date" label={t("accountingUi.vat.settlementDate")} className="min-w-44">
              <Input id="vat-settlement-date" name="date" type="date" />
            </Field>
            <button className={buttonClassName({ variant: "primary" })} type="submit">
              {t("accountingUi.vat.postSettlement")}
            </button>
            <p className="max-w-md text-xs text-muted">
              {t("accountingUi.vat.settlementNote")}
            </p>
          </form>
        </Card>
      ) : null}

      <p className="text-xs text-muted">
        {t("accountingUi.vat.seeAlso")}{" "}
        <Link className="font-bold underline" href="/regnskap/bilag?type=VAT_SETTLEMENT">{t("accountingUi.vat.settlementCta")}</Link>{" "}
        {t("accountingUi.vat.and")}{" "}
        <Link className="font-bold underline" href="/regnskap/revisjon">{t("accountingUi.vat.auditLink")}</Link>.
      </p>
    </>
  );
}
