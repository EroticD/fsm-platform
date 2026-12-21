import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import PageShell from "@/components/PageShell";
import PageHeader from "@/components/PageHeader";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Icon from "@/components/icons";
import { MODULE_BY_KEY, type ModuleKey } from "@/lib/modules";
import { moduleEnabled } from "@/server/modules";
import { getCurrentUser } from "@/lib/session";
import { toDateOnly } from "@/lib/dates";
import type { StatementLine } from "@/lib/annual-accounts";
import {
  canAccessAnnualAccounts,
  getAnnualAccounts,
  listFiscalYears,
  type FiscalYearSummary,
} from "@/server/annual-accounts";
import {
  finalizeAnnualReportAction,
  saveAnnualReportNotesAction,
} from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("annualAccountsUi.meta.title") };
}

const ACCOUNTING_MODULE = "accounting" as ModuleKey;

async function requireAccountingModulePage(): Promise<void> {
  // Modulkatalogen eies av regnskapsmodulen. Er nøkkelen registrert, håndheves
  // den; før registreringen er siden tilgjengelig for autoriserte brukere.
  if (!Object.prototype.hasOwnProperty.call(MODULE_BY_KEY, ACCOUNTING_MODULE)) {
    return;
  }
  if (!(await moduleEnabled(ACCOUNTING_MODULE))) notFound();
}

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function intlLocale(locale: string): string {
  const base = locale.split("-")[0];
  if (base === "en") return "en-GB";
  if (base === "pl") return "pl-PL";
  if (base === "de") return "de-DE";
  return "nb-NO";
}

function formatNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatNok(value: number, locale: string, currency: string): string {
  return `${formatNumber(value, locale)} ${currency}`;
}

const ERROR_KEYS: Record<string, string> = {
  forbidden: "annualAccountsUi.errors.forbidden",
  not_found: "annualAccountsUi.errors.notFound",
  invalid: "annualAccountsUi.errors.invalid",
  conflict: "annualAccountsUi.errors.conflict",
  finalized: "annualAccountsUi.errors.finalized",
  unbalanced: "annualAccountsUi.errors.unbalanced",
};

function StatementSection({
  title,
  lines,
  totalLabel,
  total,
  locale,
  currency,
  noEntries,
}: {
  title: string;
  lines: StatementLine[];
  totalLabel?: string;
  total?: number;
  locale: string;
  currency: string;
  noEntries: string;
}) {
  return (
    <div className="space-y-1">
      <h3 className="type-eyebrow text-[var(--muted,#62685f)]">{title}</h3>
      {lines.length === 0 ? (
        <p className="text-sm text-[var(--muted,#62685f)]">{noEntries}</p>
      ) : (
        <ul className="divide-y divide-[var(--line,#dedcd1)]">
          {lines.map((line) => (
            <li
              key={`${line.accountNumber}-${line.name}`}
              className="flex items-baseline justify-between gap-4 py-1.5 text-sm"
            >
              <span>
                <span className="font-mono text-xs text-[var(--muted,#62685f)]">
                  {line.accountNumber}
                </span>{" "}
                {line.name}
              </span>
              <span className="whitespace-nowrap font-medium tabular-nums">
                {formatNok(line.amount, locale, currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {totalLabel !== undefined && total !== undefined ? (
        <div className="flex items-baseline justify-between gap-4 border-t-2 border-[var(--ink,#101310)] pt-2 text-sm font-bold">
          <span>{totalLabel}</span>
          <span className="whitespace-nowrap tabular-nums">
            {formatNok(total, locale, currency)}
          </span>
        </div>
      ) : null}
    </div>
  );
}

const TEXTAREA =
  "min-h-24 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm leading-6 text-[var(--ink,#101310)] outline-none focus:border-[var(--ink,#101310)] focus:ring-2 focus:ring-[var(--signal,#d8ff3e)]";
const LABEL = "mb-1 block text-xs font-bold uppercase tracking-[0.12em]";

export default async function AnnualAccountsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAccountingModulePage();
  const t = await getTranslations("common");
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!canAccessAnnualAccounts(user)) redirect("/");

  const params = await searchParams;
  const yearsResult = await listFiscalYears(user);
  if (!yearsResult.ok) redirect("/");
  const fiscalYears = yearsResult.data.fiscalYears;

  const requestedYear = param(params.year);
  const selected =
    fiscalYears.find((year) => year.id === requestedYear) ?? fiscalYears[0];

  const errorKey = param(params.error);
  const errorMessage = errorKey
    ? t(ERROR_KEYS[errorKey] ?? "annualAccountsUi.feedback.defaultError")
    : null;
  const saved = param(params.saved) === "1";
  const justFinalized = param(params.finalized) === "1";

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("annualAccountsUi.eyebrow")}
        title={t("annualAccountsUi.title")}
        subtitle={t("annualAccountsUi.subtitle")}
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          selected ? (
            <a
              href={`/api/regnskap/arsrapport/${encodeURIComponent(selected.id)}/pdf`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold hover:bg-[var(--ink,#101310)] hover:text-[var(--paper,#f2efe6)]"
            >
              <Icon name="file" className="h-4 w-4" />
              {t("annualAccountsUi.downloadPdf")}
            </a>
          ) : null
        }
      />

      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      {saved ? (
        <p
          role="status"
          className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]"
        >
          {t("annualAccountsUi.feedback.saved")}
        </p>
      ) : null}
      {justFinalized ? (
        <p
          role="status"
          className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]"
        >
          {t("annualAccountsUi.feedback.finalized")}
        </p>
      ) : null}

      {fiscalYears.length === 0 ? (
        <EmptyState
          icon={<Icon name="file" className="h-6 w-6" />}
          title={t("annualAccountsUi.empty.title")}
          description={t("annualAccountsUi.empty.description")}
        />
      ) : selected ? (
        <AnnualAccountsContent
          user={user}
          fiscalYears={fiscalYears}
          selectedId={selected.id}
          locale={locale}
        />
      ) : null}
    </PageShell>
  );
}

async function AnnualAccountsContent({
  user,
  fiscalYears,
  selectedId,
  locale,
}: {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  fiscalYears: FiscalYearSummary[];
  selectedId: string;
  locale: string;
}) {
  const t = await getTranslations("common");
  const currency = t("annualAccountsUi.currency");
  const result = await getAnnualAccounts(user, selectedId);
  if (!result.ok) {
    return <ErrorBanner message={t("annualAccountsUi.feedback.loadError")} />;
  }
  const view = result.data;
  const { fiscalYear, snapshot, notes, finalized, balanced } = view;
  const { incomeStatement, balanceSheet } = snapshot;
  const yearStatus =
    fiscalYear.status === "CLOSED"
      ? t("annualAccountsUi.status.closed")
      : t("annualAccountsUi.status.open");

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <form
          method="get"
          action="/regnskap/arsregnskap"
          className="flex flex-wrap items-end gap-2"
        >
          <label className="min-w-44">
            <span className={LABEL}>
              {t("annualAccountsUi.selector.yearLabel")}
            </span>
            <select
              name="year"
              defaultValue={fiscalYear.id}
              className="min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
            >
              {fiscalYears.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.year}
                  {year.reportStatus === "FINALIZED"
                    ? t("annualAccountsUi.selector.finalizedSuffix")
                    : year.status === "CLOSED"
                      ? t("annualAccountsUi.selector.closedSuffix")
                      : ""}
                </option>
              ))}
            </select>
          </label>
          <SubmitButton className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]">
            {t("annualAccountsUi.selector.show")}
          </SubmitButton>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-1 font-bold">
            {t("annualAccountsUi.selector.yearBadge", { status: yearStatus })}
          </span>
          <span
            className={`rounded-full border px-2.5 py-1 font-bold ${
              finalized
                ? "border-[#b6d7a6] bg-[#edf8e8] text-[#255d17]"
                : "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]"
            }`}
          >
            {finalized
              ? t("annualAccountsUi.badge.finalized")
              : t("annualAccountsUi.badge.draft")}
          </span>
          <span className="text-[var(--muted,#62685f)]">
            {toDateOnly(fiscalYear.startDate)} – {toDateOnly(fiscalYear.endDate)}
          </span>
        </div>
      </Card>

      {!balanced ? (
        <ErrorBanner
          message={t("annualAccountsUi.feedback.unbalanced", {
            difference: formatNok(balanceSheet.difference, locale, currency),
          })}
        />
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="type-title-3">
              {t("annualAccountsUi.statements.incomeTitle", {
                year: fiscalYear.year,
              })}
            </h2>
          </div>
          <StatementSection
            title={t("annualAccountsUi.statements.income")}
            lines={incomeStatement.incomeLines}
            totalLabel={t("annualAccountsUi.statements.totalIncome")}
            total={incomeStatement.totalIncome}
            locale={locale}
            currency={currency}
            noEntries={t("annualAccountsUi.statements.noEntries")}
          />
          <StatementSection
            title={t("annualAccountsUi.statements.expenses")}
            lines={incomeStatement.expenseLines}
            totalLabel={t("annualAccountsUi.statements.totalExpenses")}
            total={incomeStatement.totalExpenses}
            locale={locale}
            currency={currency}
            noEntries={t("annualAccountsUi.statements.noEntries")}
          />
          <div className="flex items-baseline justify-between gap-4 rounded-xl bg-[var(--paper,#f2efe6)] px-3 py-2.5 text-sm font-bold">
            <span>{t("annualAccountsUi.statements.result")}</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(incomeStatement.result, locale, currency)}
            </span>
          </div>
        </Card>

        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="type-title-3">
              {t("annualAccountsUi.statements.balanceTitle", {
                year: fiscalYear.year,
              })}
            </h2>
          </div>
          <StatementSection
            title={t("annualAccountsUi.statements.assets")}
            lines={balanceSheet.assetLines}
            totalLabel={t("annualAccountsUi.statements.totalAssets")}
            total={balanceSheet.totalAssets}
            locale={locale}
            currency={currency}
            noEntries={t("annualAccountsUi.statements.noEntries")}
          />
          <StatementSection
            title={t("annualAccountsUi.statements.liabilities")}
            lines={balanceSheet.liabilityLines}
            totalLabel={t("annualAccountsUi.statements.totalLiabilities")}
            total={balanceSheet.totalLiabilities}
            locale={locale}
            currency={currency}
            noEntries={t("annualAccountsUi.statements.noEntries")}
          />
          <StatementSection
            title={t("annualAccountsUi.statements.equity")}
            lines={balanceSheet.equityLines}
            locale={locale}
            currency={currency}
            noEntries={t("annualAccountsUi.statements.noEntries")}
          />
          <div className="flex items-baseline justify-between gap-4 border-t border-[var(--line,#dedcd1)] pt-1 text-sm">
            <span>{t("annualAccountsUi.statements.annualResult")}</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(balanceSheet.result, locale, currency)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t-2 border-[var(--ink,#101310)] pt-2 text-sm font-bold">
            <span>{t("annualAccountsUi.statements.totalEquity")}</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(
                balanceSheet.totalEquity + balanceSheet.result,
                locale,
                currency,
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t-2 border-[var(--ink,#101310)] pt-2 text-sm font-bold">
            <span>
              {t("annualAccountsUi.statements.totalEquityAndLiabilities")}
            </span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(
                balanceSheet.totalEquityAndLiabilities,
                locale,
                currency,
              )}
            </span>
          </div>
          <p
            className={`text-xs font-bold ${
              balanced ? "text-[#255d17]" : "text-[var(--risk-text,#b42318)]"
            }`}
          >
            {balanced
              ? t("annualAccountsUi.feedback.balanced")
              : t("annualAccountsUi.feedback.unbalancedShort", {
                  difference: formatNok(
                    balanceSheet.difference,
                    locale,
                    currency,
                  ),
                })}
          </p>
        </Card>
      </div>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="type-title-3">{t("annualAccountsUi.notes.title")}</h2>
          <span className="text-xs text-[var(--muted,#62685f)]">
            {finalized
              ? t("annualAccountsUi.notes.lockedHint")
              : t("annualAccountsUi.notes.draftHint")}
          </span>
        </div>
        {finalized ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <NoteReadonly
              title={t("annualAccountsUi.notes.accountingPrinciples")}
              text={notes.accountingPrinciples}
            />
            <NoteReadonly
              title={t("annualAccountsUi.notes.goingConcern")}
              text={notes.goingConcern}
            />
            <NoteReadonly
              title={t("annualAccountsUi.notes.employees")}
              text={notes.employees}
            />
            <NoteReadonly
              title={t("annualAccountsUi.notes.eventsAfterBalanceDate")}
              text={notes.eventsAfterBalanceDate}
            />
          </div>
        ) : (
          <form action={saveAnnualReportNotesAction} className="space-y-4">
            <input type="hidden" name="fiscalYearId" value={fiscalYear.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <label>
                <span className={LABEL}>
                  {t("annualAccountsUi.notes.accountingPrinciples")}
                </span>
                <textarea
                  name="accountingPrinciples"
                  defaultValue={notes.accountingPrinciples}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
              <label>
                <span className={LABEL}>
                  {t("annualAccountsUi.notes.goingConcern")}
                </span>
                <textarea
                  name="goingConcern"
                  defaultValue={notes.goingConcern}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
              <label>
                <span className={LABEL}>
                  {t("annualAccountsUi.notes.employees")}
                </span>
                <textarea
                  name="employees"
                  defaultValue={notes.employees}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
              <label>
                <span className={LABEL}>
                  {t("annualAccountsUi.notes.eventsAfterBalanceDate")}
                </span>
                <textarea
                  name="eventsAfterBalanceDate"
                  defaultValue={notes.eventsAfterBalanceDate}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
            </div>
            <SubmitButton
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-4 py-2 text-xs font-bold"
              pendingLabel={t("annualAccountsUi.notes.saving")}
            >
              <Icon name="check" className="h-4 w-4" />
              {t("annualAccountsUi.notes.save")}
            </SubmitButton>
          </form>
        )}
      </Card>

      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="text-sm text-[var(--muted,#62685f)]">
          {finalized
            ? view.report?.generatedByName
              ? t("annualAccountsUi.finalization.finalizedWithUser", {
                  date: toDateOnly(view.report?.generatedAt ?? new Date()),
                  name: view.report.generatedByName,
                })
              : t("annualAccountsUi.finalization.finalizedWithoutUser", {
                  date: toDateOnly(view.report?.generatedAt ?? new Date()),
                })
            : t("annualAccountsUi.finalization.draftInfo")}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/regnskap/arsrapport/${encodeURIComponent(fiscalYear.id)}/pdf`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-4 py-2 text-xs font-bold hover:bg-[var(--ink,#101310)] hover:text-[var(--paper,#f2efe6)]"
          >
            <Icon name="file" className="h-4 w-4" />
            {finalized
              ? t("annualAccountsUi.finalization.downloadFinal")
              : t("annualAccountsUi.finalization.downloadDraft")}
          </a>
          {!finalized ? (
            <form action={finalizeAnnualReportAction}>
              <input type="hidden" name="fiscalYearId" value={fiscalYear.id} />
              <SubmitButton
                disabled={!balanced}
                pendingLabel={t("annualAccountsUi.finalization.finalizing")}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
              >
                <Icon name="check" className="h-4 w-4" />
                {t("annualAccountsUi.finalization.finalize")}
              </SubmitButton>
            </form>
          ) : null}
        </div>
      </Card>

      <p className="text-xs text-[var(--muted,#62685f)]">
        {t("annualAccountsUi.back.prefix")}{" "}
        <Link href="/regnskap" className="underline">
          {t("annualAccountsUi.back.link")}
        </Link>
        .
      </p>
    </div>
  );
}

function NoteReadonly({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
      <h3 className="mb-1 text-xs font-bold uppercase tracking-[0.12em]">
        {title}
      </h3>
      <p className="whitespace-pre-wrap text-sm leading-6">{text}</p>
    </div>
  );
}
