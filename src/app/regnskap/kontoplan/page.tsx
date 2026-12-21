// i18n-ignore-file: regnskapsflatene er nye og tekstene legges i katalog av hovedagenten.
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, LEDGER_ACCOUNT_TYPES } from "@/lib/ledger";
import { listLedgerAccounts } from "@/server/accounting-ledger";
import { saveLedgerAccountAction } from "../actions";

const INPUT = "min-h-10 w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 text-sm";

const TYPE_LABEL: Record<string, string> = {
  ASSET: "Eiendel",
  LIABILITY: "Gjeld",
  EQUITY: "Egenkapital",
  INCOME: "Inntekt",
  EXPENSE: "Kostnad",
};

export default async function ChartOfAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ meldt?: string; error?: string }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }
  const params = await searchParams;
  const accounts = await listLedgerAccounts();
  const canManage = hasPermission(user, "customers.manage");

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">Regnskap</p>
        <h1 className="text-2xl font-black">Kontoplan</h1>
        <p className="text-sm text-[var(--muted,#62685f)]">
          Norsk tilnærmet NS-kontoplan. Standardkontoene opprettes automatisk første gang regnskapet åpnes.
        </p>
      </header>

      {params.meldt === "saved" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">Kontoen er lagret.</p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">Feil: {params.error}</p>
      ) : null}

      {canManage ? (
        <form action={saveLedgerAccountAction} className="grid gap-3 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <label className="text-xs font-bold">
            <span className="mb-1 block">Kontonummer</span>
            <input name="accountNumber" required pattern="[0-9]{4,8}" placeholder="F.eks. 6540" className={INPUT} />
          </label>
          <label className="text-xs font-bold lg:col-span-2">
            <span className="mb-1 block">Kontonavn</span>
            <input name="name" required maxLength={120} placeholder="F.eks. Inventar og utstyr" className={INPUT} />
          </label>
          <label className="text-xs font-bold">
            <span className="mb-1 block">Type</span>
            <select name="type" defaultValue="EXPENSE" className={INPUT}>
              {LEDGER_ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>{TYPE_LABEL[type] ?? type}</option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" name="isActive" defaultChecked />
              Aktiv
            </label>
            <button className="min-h-10 rounded-[10px] bg-[var(--ink,#101310)] px-3 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
              Lagre konto
            </button>
          </div>
          <p className="text-xs text-[var(--muted,#62685f)] lg:col-span-5">
            Skriver du inn et eksisterende kontonummer, oppdateres navn, type og aktiv-status.
          </p>
        </form>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="px-3 py-2">Konto</th>
              <th className="px-3 py-2">Navn</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                <td className="px-3 py-2 font-mono font-bold">{account.accountNumber}</td>
                <td className="px-3 py-2">{account.name}</td>
                <td className="px-3 py-2">{TYPE_LABEL[account.type] ?? account.type}</td>
                <td className="px-3 py-2">{account.isActive ? "Aktiv" : "Inaktiv"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
