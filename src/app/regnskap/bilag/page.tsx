// i18n-ignore-file: regnskapsflatene er nye og tekstene legges i katalog av hovedagenten.
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, JOURNAL_ENTRY_TYPES } from "@/lib/ledger";
import { toDateOnly } from "@/lib/dates";
import { listJournalEntries } from "@/server/accounting-ledger";
import { reverseJournalEntryAction } from "../actions";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STATUS_LABEL: Record<string, string> = {
  POSTED: "Bokført",
  DRAFT: "Utkast",
  REVERSED: "Reversert",
};

const TYPE_LABEL: Record<string, string> = {
  OPENING: "Åpningsbalanse",
  INVOICE: "Faktura",
  CREDIT_NOTE: "Kreditnota",
  PAYMENT: "Betaling",
  REFUND: "Refusjon",
  MANUAL: "Manuelt",
  STOCK_ADJUSTMENT: "Lagerjustering",
  VAT_SETTLEMENT: "MVA-oppgjør",
  CLOSING: "Årsavslutning",
};

export default async function JournalEntriesPage({
  searchParams,
}: {
  searchParams: Promise<{
    year?: string;
    status?: string;
    type?: string;
    q?: string;
    side?: string;
    meldt?: string;
    error?: string;
    bilag?: string;
  }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }
  const params = await searchParams;
  const page = Math.max(1, Number(params.side ?? "1") || 1);
  const result = await listJournalEntries(user, {
    year: params.year || undefined,
    status: params.status || undefined,
    type: params.type || undefined,
    search: params.q || undefined,
    page,
    pageSize: 50,
  });
  if (!result.ok) redirect("/regnskap");
  const { entries, total, pageSize } = result.data;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentYear = new Date().getUTCFullYear();
  const years = Array.from({ length: 7 }, (_, index) => currentYear - 3 + index);

  const hrefWith = (updates: Record<string, string | null>) => {
    const query = new URLSearchParams();
    if (params.year) query.set("year", params.year);
    if (params.status) query.set("status", params.status);
    if (params.type) query.set("type", params.type);
    if (params.q) query.set("q", params.q);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null) query.delete(key);
      else query.set(key, value);
    }
    const text = query.toString();
    return text ? `/regnskap/bilag?${text}` : "/regnskap/bilag";
  };

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">Hovedbok</p>
          <h1 className="text-2xl font-black">Bilag</h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            {total} bilag · bilagsnummer B-ÅÅÅÅ-NNNNN · debet = kredit kontrolleres ved bokføring.
          </p>
        </div>
        <Link className="rounded-[10px] bg-[var(--ink,#101310)] px-3 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]" href="/regnskap/bilag/ny">
          Nytt bilag
        </Link>
      </header>

      {params.meldt === "created" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          Bilag {params.bilag ?? ""} bokført.
        </p>
      ) : null}
      {params.meldt === "reversed" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          Bilaget ble reversert med et motbilag.
        </p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">
          Feil: {params.error}
        </p>
      ) : null}

      <form className="flex flex-wrap items-end gap-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3" action="/regnskap/bilag">
        <label className="text-xs font-bold">
          <span className="block">År</span>
          <select name="year" defaultValue={params.year ?? ""} className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2">
            <option value="">Alle</option>
            {years.map((year) => (
              <option key={year} value={year}>{year}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold">
          <span className="block">Type</span>
          <select name="type" defaultValue={params.type ?? ""} className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2">
            <option value="">Alle</option>
            {JOURNAL_ENTRY_TYPES.map((type) => (
              <option key={type} value={type}>{TYPE_LABEL[type] ?? type}</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-bold">
          <span className="block">Status</span>
          <select name="status" defaultValue={params.status ?? ""} className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2">
            <option value="">Alle</option>
            <option value="POSTED">Bokført</option>
            <option value="DRAFT">Utkast</option>
            <option value="REVERSED">Reversert</option>
          </select>
        </label>
        <label className="text-xs font-bold">
          <span className="block">Søk</span>
          <input name="q" defaultValue={params.q ?? ""} placeholder="Bilagsnummer eller tekst" className="min-h-10 rounded-lg border border-[var(--line,#dedcd1)] px-2" />
        </label>
        <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">Filtrer</button>
      </form>

      <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="px-3 py-2">Bilag</th>
              <th className="px-3 py-2">Dato</th>
              <th className="px-3 py-2">Type</th>
              <th className="px-3 py-2">Beskrivelse</th>
              <th className="px-3 py-2">Linjer</th>
              <th className="px-3 py-2 text-right">Debet</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Handling</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-sm text-[var(--muted,#62685f)]">
                  Ingen bilag funnet.{" "}
                  <Link className="font-bold underline" href="/regnskap/bilag/ny">Opprett et manuelt bilag</Link>.
                </td>
              </tr>
            ) : (
              entries.map((entry) => {
                const debitTotal = entry.lines.reduce((sum, line) => sum + Number(line.debit), 0);
                return (
                  <tr key={entry.id} className="border-b border-[var(--line,#dedcd1)] last:border-0 align-top">
                    <td className="px-3 py-2 font-bold">{entry.entryNumber}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{toDateOnly(entry.date)}</td>
                    <td className="px-3 py-2">{TYPE_LABEL[entry.type] ?? entry.type}</td>
                    <td className="px-3 py-2">
                      <p>{entry.description}</p>
                      {entry.sourceReference ? (
                        <p className="text-xs text-[var(--muted,#62685f)]">Kilde: {entry.sourceReference}</p>
                      ) : null}
                      <ul className="mt-1 space-y-0.5 text-xs text-[var(--muted,#62685f)]">
                        {entry.lines.map((line) => (
                          <li key={line.id}>
                            {line.account.accountNumber} {line.account.name}:{" "}
                            {Number(line.debit) > 0 ? `D ${money(line.debit)}` : `K ${money(line.credit)}`}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="px-3 py-2 text-center">{entry.lines.length}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(debitTotal)}</td>
                    <td className="px-3 py-2">{STATUS_LABEL[entry.status] ?? entry.status}</td>
                    <td className="px-3 py-2">
                      {entry.status === "POSTED" ? (
                        <form action={reverseJournalEntryAction} className="flex flex-col gap-1">
                          <input type="hidden" name="id" value={entry.id} />
                          <input type="hidden" name="returnTo" value={hrefWith({})} />
                          <input name="reason" placeholder="Årsak (valgfri)" className="min-h-9 rounded-lg border border-[var(--line,#dedcd1)] px-2 text-xs" />
                          <button className="min-h-9 rounded-[10px] border border-[var(--ink,#101310)] px-2 text-xs font-bold" type="submit">
                            Reverser
                          </button>
                        </form>
                      ) : (
                        <span className="text-xs text-[var(--muted,#62685f)]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 ? (
        <nav className="flex items-center justify-between text-xs font-bold">
          <Link
            className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2"
            href={hrefWith({ side: String(Math.max(1, page - 1)) })}
          >
            Forrige
          </Link>
          <span>Side {page} av {totalPages}</span>
          <Link
            className="rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2"
            href={hrefWith({ side: String(Math.min(totalPages, page + 1)) })}
          >
            Neste
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
