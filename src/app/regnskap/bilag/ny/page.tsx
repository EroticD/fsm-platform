import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, JOURNAL_ENTRY_TYPES } from "@/lib/ledger";
import { toDateOnly } from "@/lib/dates";
import { listLedgerAccounts } from "@/server/accounting-ledger";
import { createJournalEntryAction } from "../../actions";

const INPUT = "min-h-10 w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 text-sm";

export default async function NewJournalEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.manage")) redirect("/regnskap/bilag");
  const params = await searchParams;
  const accounts = await listLedgerAccounts();
  const today = toDateOnly(new Date());

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">{t("accountingUi.common.ledger")}</p>
          <h1 className="text-2xl font-black">{t("accountingUi.newEntry.title")}</h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            {t("accountingUi.newEntry.subtitle")}
          </p>
        </div>
        <Link className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold" href="/regnskap/bilag">
          {t("accountingUi.newEntry.backToList")}
        </Link>
      </header>

      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">
          {t("accountingUi.newEntry.submitError", { error: params.error })}
        </p>
      ) : null}

      <form action={createJournalEntryAction} className="space-y-4 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-bold">
            <span className="mb-1 block">{t("accountingUi.common.date")}</span>
            <input name="date" type="date" required defaultValue={today} className={INPUT} />
          </label>
          <label className="text-xs font-bold">
            <span className="mb-1 block">{t("accountingUi.common.type")}</span>
            <select name="type" defaultValue="MANUAL" className={INPUT}>
              {JOURNAL_ENTRY_TYPES.map((type) => (
                <option key={type} value={type}>{t(`accountingUi.common.entryType.${type}`)}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-bold sm:col-span-2">
            <span className="mb-1 block">{t("accountingUi.common.description")}</span>
            <input name="description" required maxLength={500} placeholder={t("accountingUi.newEntry.descriptionPlaceholder")} className={INPUT} />
          </label>
        </div>
        <label className="block text-xs font-bold">
          <span className="mb-1 block">{t("accountingUi.newEntry.fieldSourceRef")}</span>
          <input name="sourceReference" maxLength={200} placeholder={t("accountingUi.newEntry.sourceRefPlaceholder")} className={INPUT} />
        </label>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
                <th className="py-1 pr-2">{t("accountingUi.common.account")}</th>
                <th className="py-1 pr-2">{t("accountingUi.newEntry.colText")}</th>
                <th className="py-1 pr-2 text-right">{t("accountingUi.common.debit")}</th>
                <th className="py-1 text-right">{t("accountingUi.common.credit")}</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 8 }, (_, index) => (
                <tr key={index}>
                  <td className="py-1 pr-2">
                    <select name={`account_${index}`} defaultValue="" className={INPUT} aria-label={t("accountingUi.newEntry.accountAria", { line: index + 1 })}>
                      <option value="">{t("accountingUi.newEntry.accountPlaceholder")}</option>
                      {accounts.filter((account) => account.isActive).map((account) => (
                        <option key={account.id} value={account.accountNumber}>
                          {account.accountNumber} {account.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1 pr-2">
                    <input name={`description_${index}`} className={INPUT} aria-label={t("accountingUi.newEntry.textAria", { line: index + 1 })} />
                  </td>
                  <td className="py-1 pr-2">
                    <input name={`debit_${index}`} inputMode="decimal" placeholder="0,00" className={`${INPUT} text-right`} aria-label={t("accountingUi.newEntry.debitAria", { line: index + 1 })} />
                  </td>
                  <td className="py-1">
                    <input name={`credit_${index}`} inputMode="decimal" placeholder="0,00" className={`${INPUT} text-right`} aria-label={t("accountingUi.newEntry.creditAria", { line: index + 1 })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-[var(--muted,#62685f)]">
          {t("accountingUi.newEntry.note")}
        </p>
        <button className="min-h-11 rounded-[10px] bg-[var(--ink,#101310)] px-4 py-2 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
          {t("accountingUi.newEntry.submit")}
        </button>
      </form>
    </div>
  );
}
