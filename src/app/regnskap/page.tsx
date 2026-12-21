// i18n-ignore-file: regnskapsflatene er nye og tekstene legges i katalog av hovedagenten.
import Link from "next/link";
import { redirect } from "next/navigation";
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
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">Regnskap</p>
          <h1 className="text-2xl font-black">Oversikt {data.year}</h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            Kontoplan, hovedbok, MVA, bankavstemming og revisjonspakke i én modul.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]" href="/regnskap/bilag/ny">
            Nytt bilag
          </Link>
          <Link className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold" href="/regnskap/revisjon">
            Revisjonspakke
          </Link>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Regnskapsår</p>
          <p className="text-2xl font-black">{data.fiscalYear?.year ?? data.year}</p>
          <p className="text-xs">{data.fiscalYear?.status === "CLOSED" ? "Lukket (periodelås)" : "Åpent"}</p>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Kontoer</p>
          <p className="text-2xl font-black">{data.accountsCount}</p>
          <Link className="text-xs font-bold underline" href="/regnskap/kontoplan">Se kontoplan</Link>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Bilag i år</p>
          <p className="text-2xl font-black">{data.entriesCount}</p>
          <Link className="text-xs font-bold underline" href="/regnskap/bilag">Se bilag</Link>
        </div>
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">Bank til avstemming</p>
          <p className="text-2xl font-black">{data.unmatchedBank}</p>
          <Link className="text-xs font-bold underline" href="/regnskap/bank">Åpne bank</Link>
        </div>
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="mb-2 text-sm font-black uppercase tracking-wide">Saldo per kontogruppe</h2>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
                <th className="py-1">Gruppe</th>
                <th className="py-1 text-right">Debet</th>
                <th className="py-1 text-right">Kredit</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label: "Eiendeler", rows: assets },
                { label: "Gjeld og egenkapital", rows: liabilities },
                { label: "Inntekter", rows: income },
                { label: "Kostnader", rows: expense },
              ].map((group) => {
                const debit = group.rows.reduce((sum, row) => sum + Number(row.debit), 0);
                const credit = group.rows.reduce((sum, row) => sum + Number(row.credit), 0);
                return (
                  <tr key={group.label} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                    <td className="py-1.5 font-bold">{group.label}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(debit)}</td>
                    <td className="py-1.5 text-right tabular-nums">{money(credit)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="font-black">
                <td className="pt-2">Sum</td>
                <td className="pt-2 text-right tabular-nums">{money(data.trialBalance.totalDebit)}</td>
                <td className="pt-2 text-right tabular-nums">{money(data.trialBalance.totalCredit)}</td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
            Konti 1500 kundefordringer, 1920 bank, 2600 utgående MVA, 2700 inngående MVA, 3000 salgsinntekt og 8800 årsresultat inngår i standard kontoplan.
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
          <h2 className="mb-2 text-sm font-black uppercase tracking-wide">Siste bilag</h2>
          {data.recentEntries.length === 0 ? (
            <p className="text-sm text-[var(--muted,#62685f)]">Ingen bilag bokført ennå.</p>
          ) : (
            <ul className="space-y-2">
              {data.recentEntries.map((entry) => (
                <li key={entry.id} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line,#dedcd1)] px-3 py-2">
                  <div>
                    <p className="text-sm font-bold">{entry.entryNumber}</p>
                    <p className="text-xs text-[var(--muted,#62685f)]">
                      {formatDateLocalized(entry.date)} · {entry.type} · {entry.description}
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
        <h2 className="mb-2 text-sm font-black uppercase tracking-wide">Hurtiglenker</h2>
        <div className="flex flex-wrap gap-2">
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/mva">MVA-melding</Link>
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/bank">Bankavstemming og KID</Link>
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/revisjon">Revisjonslogg og eksport</Link>
          <Link className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold" href="/regnskap/arsregnskap">Årsregnskap</Link>
        </div>
        <p className="mt-2 text-xs text-[var(--muted,#62685f)]">
          Driftskonto bokføres mot {ACCOUNTS.BANK}, kundefordringer mot {ACCOUNTS.RECEIVABLES} og MVA mot {ACCOUNTS.OUTPUT_VAT}/{ACCOUNTS.INPUT_VAT}.
        </p>
      </section>
    </div>
  );
}
