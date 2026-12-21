// i18n-ignore-file: årsregnskapssiden bruker norske regnskapsbegreper direkte.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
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

export const metadata: Metadata = {
  title: "Årsregnskap",
};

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

function formatNumber(value: number): string {
  return new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatNok(value: number): string {
  return `${formatNumber(value)} kr`;
}

const ERROR_MESSAGES: Record<string, string> = {
  forbidden: "Du har ikke tilgang til årsregnskapet.",
  not_found: "Fant ikke regnskapsåret.",
  invalid: "Ugyldig forespørsel.",
  conflict: "Handlingen kan ikke utføres nå.",
  finalized: "Årsrapporten er finalisert og kan ikke endres.",
  unbalanced:
    "Balanse balanserer ikke. Rett opp posteringene før rapporten finaliseres.",
};

function StatementSection({
  title,
  lines,
  totalLabel,
  total,
}: {
  title: string;
  lines: StatementLine[];
  totalLabel?: string;
  total?: number;
}) {
  return (
    <div className="space-y-1">
      <h3 className="type-eyebrow text-[var(--muted,#62685f)]">{title}</h3>
      {lines.length === 0 ? (
        <p className="text-sm text-[var(--muted,#62685f)]">Ingen posteringer.</p>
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
                {formatNok(line.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {totalLabel !== undefined && total !== undefined ? (
        <div className="flex items-baseline justify-between gap-4 border-t-2 border-[var(--ink,#101310)] pt-2 text-sm font-bold">
          <span>{totalLabel}</span>
          <span className="whitespace-nowrap tabular-nums">
            {formatNok(total)}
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
    ? (ERROR_MESSAGES[errorKey] ?? "Kunne ikke fullføre handlingen.")
    : null;
  const saved = param(params.saved) === "1";
  const justFinalized = param(params.finalized) === "1";

  return (
    <PageShell>
      <PageHeader
        eyebrow="Regnskap"
        title="Årsregnskap"
        subtitle="Resultatregnskap, balanse, noter og årsrapport per regnskapsår."
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          selected ? (
            <a
              href={`/api/regnskap/arsrapport/${encodeURIComponent(selected.id)}/pdf`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold hover:bg-[var(--ink,#101310)] hover:text-[var(--paper,#f2efe6)]"
            >
              <Icon name="file" className="h-4 w-4" />
              Last ned PDF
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
          Notene er lagret.
        </p>
      ) : null}
      {justFinalized ? (
        <p
          role="status"
          className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]"
        >
          Årsrapporten er finalisert. Tallene og notene er nå låst.
        </p>
      ) : null}

      {fiscalYears.length === 0 ? (
        <EmptyState
          icon={<Icon name="file" className="h-6 w-6" />}
          title="Ingen regnskapsår"
          description="Opprett et regnskapsår i regnskapsmodulen før årsregnskapet kan genereres."
        />
      ) : selected ? (
        <AnnualAccountsContent
          user={user}
          fiscalYears={fiscalYears}
          selectedId={selected.id}
        />
      ) : null}
    </PageShell>
  );
}

async function AnnualAccountsContent({
  user,
  fiscalYears,
  selectedId,
}: {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  fiscalYears: FiscalYearSummary[];
  selectedId: string;
}) {
  const result = await getAnnualAccounts(user, selectedId);
  if (!result.ok) {
    return (
      <ErrorBanner message="Kunne ikke hente årsregnskapet for valgt regnskapsår." />
    );
  }
  const view = result.data;
  const { fiscalYear, snapshot, notes, finalized, balanced } = view;
  const { incomeStatement, balanceSheet } = snapshot;

  return (
    <div className="space-y-4">
      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-end sm:justify-between sm:p-5">
        <form method="get" action="/regnskap/arsregnskap" className="flex flex-wrap items-end gap-2">
          <label className="min-w-44">
            <span className={LABEL}>Regnskapsår</span>
            <select
              name="year"
              defaultValue={fiscalYear.id}
              className="min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
            >
              {fiscalYears.map((year) => (
                <option key={year.id} value={year.id}>
                  {year.year}
                  {year.reportStatus === "FINALIZED"
                    ? " · finalisert"
                    : year.status === "CLOSED"
                      ? " · lukket"
                      : ""}
                </option>
              ))}
            </select>
          </label>
          <SubmitButton className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]">
            Vis
          </SubmitButton>
        </form>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-2.5 py-1 font-bold">
            Regnskapsår: {fiscalYear.status === "CLOSED" ? "Lukket" : "Åpen"}
          </span>
          <span
            className={`rounded-full border px-2.5 py-1 font-bold ${
              finalized
                ? "border-[#b6d7a6] bg-[#edf8e8] text-[#255d17]"
                : "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]"
            }`}
          >
            {finalized ? "Finalisert" : "Utkast"}
          </span>
          <span className="text-[var(--muted,#62685f)]">
            {toDateOnly(fiscalYear.startDate)} – {toDateOnly(fiscalYear.endDate)}
          </span>
        </div>
      </Card>

      {!balanced ? (
        <ErrorBanner
          message={`Balanse balanserer ikke (avvik ${formatNok(balanceSheet.difference)}). Kontroller hovedboken før finalisering.`}
        />
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="type-title-3">Resultatregnskap {fiscalYear.year}</h2>
          </div>
          <StatementSection
            title="Inntekter"
            lines={incomeStatement.incomeLines}
            totalLabel="Sum inntekter"
            total={incomeStatement.totalIncome}
          />
          <StatementSection
            title="Kostnader"
            lines={incomeStatement.expenseLines}
            totalLabel="Sum kostnader"
            total={incomeStatement.totalExpenses}
          />
          <div className="flex items-baseline justify-between gap-4 rounded-xl bg-[var(--paper,#f2efe6)] px-3 py-2.5 text-sm font-bold">
            <span>Årsresultat</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(incomeStatement.result)}
            </span>
          </div>
        </Card>

        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="type-title-3">Balanse {fiscalYear.year}</h2>
          </div>
          <StatementSection
            title="Eiendeler"
            lines={balanceSheet.assetLines}
            totalLabel="Sum eiendeler"
            total={balanceSheet.totalAssets}
          />
          <StatementSection
            title="Gjeld"
            lines={balanceSheet.liabilityLines}
            totalLabel="Sum gjeld"
            total={balanceSheet.totalLiabilities}
          />
          <StatementSection
            title="Egenkapital"
            lines={balanceSheet.equityLines}
          />
          <div className="flex items-baseline justify-between gap-4 border-t border-[var(--line,#dedcd1)] pt-1 text-sm">
            <span>Årsresultat</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(balanceSheet.result)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t-2 border-[var(--ink,#101310)] pt-2 text-sm font-bold">
            <span>Sum egenkapital</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(balanceSheet.totalEquity + balanceSheet.result)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-4 border-t-2 border-[var(--ink,#101310)] pt-2 text-sm font-bold">
            <span>Sum gjeld og egenkapital</span>
            <span className="whitespace-nowrap tabular-nums">
              {formatNok(balanceSheet.totalEquityAndLiabilities)}
            </span>
          </div>
          <p
            className={`text-xs font-bold ${
              balanced ? "text-[#255d17]" : "text-[var(--risk-text,#b42318)]"
            }`}
          >
            {balanced
              ? "Balanse balanserer."
              : `Avvik: ${formatNok(balanceSheet.difference)}`}
          </p>
        </Card>
      </div>

      <Card className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="type-title-3">Noter</h2>
          <span className="text-xs text-[var(--muted,#62685f)]">
            {finalized
              ? "Notene er låst i det finaliserte snapshotet."
              : "Notene lagres som utkast og fryses når årsrapporten finaliseres."}
          </span>
        </div>
        {finalized ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <NoteReadonly
              title="Regnskapsprinsipper"
              text={notes.accountingPrinciples}
            />
            <NoteReadonly title="Fortsett drift" text={notes.goingConcern} />
            <NoteReadonly title="Ansatte" text={notes.employees} />
            <NoteReadonly
              title="Hendelser etter balansedagen"
              text={notes.eventsAfterBalanceDate}
            />
          </div>
        ) : (
          <form action={saveAnnualReportNotesAction} className="space-y-4">
            <input type="hidden" name="fiscalYearId" value={fiscalYear.id} />
            <div className="grid gap-4 sm:grid-cols-2">
              <label>
                <span className={LABEL}>Regnskapsprinsipper</span>
                <textarea
                  name="accountingPrinciples"
                  defaultValue={notes.accountingPrinciples}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
              <label>
                <span className={LABEL}>Fortsett drift</span>
                <textarea
                  name="goingConcern"
                  defaultValue={notes.goingConcern}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
              <label>
                <span className={LABEL}>Ansatte</span>
                <textarea
                  name="employees"
                  defaultValue={notes.employees}
                  maxLength={8000}
                  className={TEXTAREA}
                />
              </label>
              <label>
                <span className={LABEL}>
                  Hendelser etter balansedagen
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
              pendingLabel="Lagrer …"
            >
              <Icon name="check" className="h-4 w-4" />
              Lagre noter
            </SubmitButton>
          </form>
        )}
      </Card>

      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="text-sm text-[var(--muted,#62685f)]">
          {finalized
            ? `Finalisert ${toDateOnly(view.report?.generatedAt ?? new Date())}${
                view.report?.generatedByName
                  ? ` av ${view.report.generatedByName}`
                  : ""
              }. Snapshotet er uforanderlig.`
            : "Finalisering fryser resultat, balanse og noter i et uforanderlig snapshot."}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/regnskap/arsrapport/${encodeURIComponent(fiscalYear.id)}/pdf`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-[var(--ink,#101310)] px-4 py-2 text-xs font-bold hover:bg-[var(--ink,#101310)] hover:text-[var(--paper,#f2efe6)]"
          >
            <Icon name="file" className="h-4 w-4" />
            {finalized ? "Last ned årsrapport" : "Last ned utkast (PDF)"}
          </a>
          {!finalized ? (
            <form action={finalizeAnnualReportAction}>
              <input type="hidden" name="fiscalYearId" value={fiscalYear.id} />
              <SubmitButton
                disabled={!balanced}
                pendingLabel="Finaliserer …"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]"
              >
                <Icon name="check" className="h-4 w-4" />
                Finaliser årsrapport
              </SubmitButton>
            </form>
          ) : null}
        </div>
      </Card>

      <p className="text-xs text-[var(--muted,#62685f)]">
        Tilbake til{" "}
        <Link href="/regnskap" className="underline">
          regnskapet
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
