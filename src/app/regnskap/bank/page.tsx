// i18n-ignore-file: regnskapsflatene er nye og tekstene legges i katalog av hovedagenten.
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import { toDateOnly } from "@/lib/dates";
import prisma from "@/lib/prisma";
import { listBankAccounts, listBankTransactions } from "@/server/accounting-ledger";
import {
  autoMatchBankAction,
  createBankAccountAction,
  importBankCsvAction,
  matchBankTransactionAction,
} from "../actions";

const INPUT = "min-h-10 w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 text-sm";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STATUS_LABEL: Record<string, string> = {
  UNMATCHED: "Uavstemt",
  MATCHED: "Avstemt",
  IGNORED: "Ignorert",
};

export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    bankAccountId?: string;
    meldt?: string;
    error?: string;
    imported?: string;
    skipped?: string;
    matched?: string;
    failed?: string;
    tx?: string;
  }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.view") && !hasPermission(user, "customers.manage")) {
    redirect("/");
  }
  const params = await searchParams;
  const canManage = hasPermission(user, "customers.manage");
  const accounts = await listBankAccounts();
  const result = await listBankTransactions(user, {
    bankAccountId: params.bankAccountId || undefined,
    status: params.status || undefined,
    pageSize: 200,
  });
  if (!result.ok) redirect("/regnskap");
  const { transactions, total } = result.data;
  const openInvoices = await prisma.invoice.findMany({
    where: { status: { in: ["SENT", "PARTIALLY_PAID", "OVERDUE"] } },
    select: {
      id: true,
      invoiceNumber: true,
      total: true,
      outstanding: true,
      kid: true,
      customer: { select: { name: true } },
    },
    orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }],
    take: 200,
  });

  const returnQuery = new URLSearchParams();
  if (params.status) returnQuery.set("status", params.status);
  if (params.bankAccountId) returnQuery.set("bankAccountId", params.bankAccountId);
  const returnTo = returnQuery.toString() ? `/regnskap/bank?${returnQuery.toString()}` : "/regnskap/bank";
  const today = toDateOnly(new Date());

  return (
    <div className="space-y-4">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">Regnskap</p>
        <h1 className="text-2xl font-black">Bankavstemming</h1>
        <p className="text-sm text-[var(--muted,#62685f)]">
          Importer CSV eller OCR-linjer med KID. Matching skjer på KID, fakturanummer/referanse eller eksakt utestående beløp.
        </p>
      </header>

      {params.meldt === "imported" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          Importerte {params.imported ?? "0"} transaksjoner ({params.skipped ?? "0"} duplikater hoppet over).
        </p>
      ) : null}
      {params.meldt === "matched" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          Banktransaksjonen ble matchet og bokført.
        </p>
      ) : null}
      {params.meldt === "ignored" ? (
        <p role="status" className="rounded-xl border border-[#d8d3c4] bg-[#f6f3ea] px-4 py-3 text-sm font-bold">Transaksjonen ble ignorert.</p>
      ) : null}
      {params.meldt === "autoMatched" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">
          Autoavstemming: {params.matched ?? "0"} matchet, {params.failed ?? "0"} uten treff.
        </p>
      ) : null}
      {params.meldt === "bankAccountCreated" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">Bankkontoen er opprettet.</p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">Feil: {params.error}</p>
      ) : null}

      <section className="grid gap-3 lg:grid-cols-2">
        {canManage ? (
          <form action={importBankCsvAction} className="space-y-3 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
            <h2 className="text-sm font-black uppercase tracking-wide">Importer bankfil</h2>
            <input type="hidden" name="returnTo" value={returnTo} />
            <label className="block text-xs font-bold">
              <span className="mb-1 block">Bankkonto</span>
              <select name="bankAccountId" required className={INPUT}>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}{account.accountNumber ? ` (${account.accountNumber})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-xs font-bold">
                <span className="mb-1 block">Format</span>
                <select name="format" defaultValue="auto" className={INPUT}>
                  <option value="auto">Auto</option>
                  <option value="csv">CSV</option>
                  <option value="ocr">OCR-linjer</option>
                </select>
              </label>
              <label className="block text-xs font-bold">
                <span className="mb-1 block">Dato for OCR-linjer</span>
                <input name="fallbackDate" type="date" defaultValue={today} className={INPUT} />
              </label>
            </div>
            <label className="block text-xs font-bold">
              <span className="mb-1 block">CSV-fil</span>
              <input name="file" type="file" accept=".csv,.txt,text/csv,text/plain" className="block w-full text-xs" />
            </label>
            <label className="block text-xs font-bold">
              <span className="mb-1 block">Eller lim inn CSV / OCR-tekst</span>
              <textarea
                name="csv"
                rows={4}
                placeholder={"Dato;Beskrivelse;Referanse;KID;Beløp;Valuta\n2026-05-01;Betaling F-2026-00001;;1234567890123;1250,00;NOK"}
                className="w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 font-mono text-xs"
              />
            </label>
            <button className="min-h-10 rounded-[10px] bg-[var(--ink,#101310)] px-3 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
              Importer transaksjoner
            </button>
          </form>
        ) : null}

        {canManage ? (
          <div className="space-y-3">
            <form action={autoMatchBankAction} className="space-y-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
              <h2 className="text-sm font-black uppercase tracking-wide">Autoavstem</h2>
              <input type="hidden" name="returnTo" value={returnTo} />
              <label className="block text-xs font-bold">
                <span className="mb-1 block">Bankkonto (valgfri)</span>
                <select name="bankAccountId" className={INPUT}>
                  <option value="">Alle kontoer</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.name}</option>
                  ))}
                </select>
              </label>
              <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">
                Match alle uavstemte
              </button>
            </form>

            <form action={createBankAccountAction} className="space-y-2 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
              <h2 className="text-sm font-black uppercase tracking-wide">Ny bankkonto</h2>
              <input type="hidden" name="returnTo" value={returnTo} />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">Navn</span>
                  <input name="name" required placeholder="Driftskonto" className={INPUT} />
                </label>
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">Kontonummer</span>
                  <input name="accountNumber" placeholder="1234.56.78901" className={INPUT} />
                </label>
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">Hovedbokkonto</span>
                  <input name="ledgerAccountNumber" defaultValue="1920" className={INPUT} />
                </label>
                <label className="block text-xs font-bold">
                  <span className="mb-1 block">Valuta</span>
                  <input name="currency" defaultValue="NOK" maxLength={3} className={INPUT} />
                </label>
              </div>
              <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">
                Opprett bankkonto
              </button>
            </form>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3">
        <form className="flex flex-wrap items-end gap-2" action="/regnskap/bank">
          <label className="text-xs font-bold">
            <span className="block">Status</span>
            <select name="status" defaultValue={params.status ?? ""} className={INPUT}>
              <option value="">Alle</option>
              <option value="UNMATCHED">Uavstemt</option>
              <option value="MATCHED">Avstemt</option>
              <option value="IGNORED">Ignorert</option>
            </select>
          </label>
          <label className="text-xs font-bold">
            <span className="block">Bankkonto</span>
            <select name="bankAccountId" defaultValue={params.bankAccountId ?? ""} className={INPUT}>
              <option value="">Alle</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>{account.name}</option>
              ))}
            </select>
          </label>
          <button className="min-h-10 rounded-[10px] border border-[var(--ink,#101310)] px-3 text-xs font-bold" type="submit">Filtrer</button>
          <span className="text-xs text-[var(--muted,#62685f)]">{total} transaksjoner</span>
        </form>
      </section>

      <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="px-3 py-2">Dato</th>
              <th className="px-3 py-2">Beskrivelse</th>
              <th className="px-3 py-2">KID / referanse</th>
              <th className="px-3 py-2 text-right">Beløp</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Handling</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-sm text-[var(--muted,#62685f)]">
                  Ingen banktransaksjoner. Importer en CSV-fil eller lim inn OCR-linjer.
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id} className="border-b border-[var(--line,#dedcd1)] last:border-0 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {toDateOnly(tx.transactionDate)}
                    <p className="text-xs text-[var(--muted,#62685f)]">{tx.bankAccount?.name}</p>
                  </td>
                  <td className="px-3 py-2">
                    {tx.description}
                    {tx.matchedInvoiceId ? (
                      <p className="text-xs text-[var(--muted,#62685f)]">Faktura: {tx.matchedInvoiceId}</p>
                    ) : null}
                    {tx.note ? <p className="text-xs text-[var(--muted,#62685f)]">Notat: {tx.note}</p> : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {tx.kid ? <p>KID {tx.kid}</p> : null}
                    {tx.reference ? <p>{tx.reference}</p> : null}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-bold">{money(tx.amount)} {tx.currency}</td>
                  <td className="px-3 py-2">{STATUS_LABEL[tx.status] ?? tx.status}</td>
                  <td className="px-3 py-2">
                    {tx.status === "UNMATCHED" && canManage ? (
                      <div className="space-y-2">
                        <form action={matchBankTransactionAction} className="space-y-1">
                          <input type="hidden" name="id" value={tx.id} />
                          <input type="hidden" name="mode" value="auto" />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <select name="invoiceId" defaultValue="" className={INPUT} aria-label="Velg faktura">
                            <option value="">Auto (KID/referanse/beløp)</option>
                            {openInvoices.map((invoice) => (
                              <option key={invoice.id} value={invoice.id}>
                                {invoice.invoiceNumber ?? invoice.id} · {invoice.customer.name} · utestående {money(invoice.outstanding)}
                              </option>
                            ))}
                          </select>
                          <button className="min-h-9 rounded-[10px] bg-[var(--ink,#101310)] px-2 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
                            Match og registrer betaling
                          </button>
                        </form>
                        <div className="flex flex-wrap gap-1">
                          <form action={matchBankTransactionAction}>
                            <input type="hidden" name="id" value={tx.id} />
                            <input type="hidden" name="mode" value="manual" />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="note" value="Manuell avstemming" />
                            <button className="min-h-9 rounded-[10px] border border-[var(--ink,#101310)] px-2 text-xs font-bold" type="submit">
                              Manuell avstemming
                            </button>
                          </form>
                          <form action={matchBankTransactionAction}>
                            <input type="hidden" name="id" value={tx.id} />
                            <input type="hidden" name="mode" value="ignore" />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <button className="min-h-9 rounded-[10px] border border-[var(--line,#dedcd1)] px-2 text-xs font-bold" type="submit">
                              Ignorer
                            </button>
                          </form>
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--muted,#62685f)]">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
