import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, LEDGER_ACCOUNT_TYPES } from "@/lib/ledger";
import { listLedgerAccounts } from "@/server/accounting-ledger";
import { saveLedgerAccountAction } from "../actions";

const INPUT = "min-h-10 w-full rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 text-sm";

const TYPE_KEY: Record<string, string> = {
  ASSET: "accountingUi.common.accountType.ASSET",
  LIABILITY: "accountingUi.common.accountType.LIABILITY",
  EQUITY: "accountingUi.common.accountType.EQUITY",
  INCOME: "accountingUi.common.accountType.INCOME",
  EXPENSE: "accountingUi.common.accountType.EXPENSE",
};

export default async function ChartOfAccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ meldt?: string; error?: string }>;
}) {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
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
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">{t("accountingUi.common.accounting")}</p>
        <h1 className="text-2xl font-black">{t("accountingUi.chart.title")}</h1>
        <p className="text-sm text-[var(--muted,#62685f)]">
          {t("accountingUi.chart.subtitle")}
        </p>
      </header>

      {params.meldt === "saved" ? (
        <p role="status" className="rounded-xl border border-[#b6d7a6] bg-[#edf8e8] px-4 py-3 text-sm font-bold text-[#255d17]">{t("accountingUi.chart.saved")}</p>
      ) : null}
      {params.error ? (
        <p role="alert" className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]">{t("accountingUi.common.error", { error: params.error })}</p>
      ) : null}

      {canManage ? (
        <form action={saveLedgerAccountAction} className="grid gap-3 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <label className="text-xs font-bold">
            <span className="mb-1 block">{t("accountingUi.chart.accountNumber")}</span>
            <input name="accountNumber" required pattern="[0-9]{4,8}" placeholder={t("accountingUi.chart.accountNumberPlaceholder")} className={INPUT} />
          </label>
          <label className="text-xs font-bold lg:col-span-2">
            <span className="mb-1 block">{t("accountingUi.chart.accountName")}</span>
            <input name="name" required maxLength={120} placeholder={t("accountingUi.chart.namePlaceholder")} className={INPUT} />
          </label>
          <label className="text-xs font-bold">
            <span className="mb-1 block">{t("accountingUi.common.type")}</span>
            <select name="type" defaultValue="EXPENSE" className={INPUT}>
              {LEDGER_ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>{TYPE_KEY[type] ? t(TYPE_KEY[type]) : type}</option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" name="isActive" defaultChecked />
              {t("accountingUi.chart.active")}
            </label>
            <button className="min-h-10 rounded-[10px] bg-[var(--ink,#101310)] px-3 text-xs font-bold text-[var(--paper,#f2efe6)]" type="submit">
              {t("accountingUi.chart.save")}
            </button>
          </div>
          <p className="text-xs text-[var(--muted,#62685f)] lg:col-span-5">
            {t("accountingUi.chart.upsertNote")}
          </p>
        </form>
      ) : null}

      <div className="overflow-x-auto rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--line,#dedcd1)] text-xs uppercase text-[var(--muted,#62685f)]">
              <th className="px-3 py-2">{t("accountingUi.common.account")}</th>
              <th className="px-3 py-2">{t("accountingUi.common.name")}</th>
              <th className="px-3 py-2">{t("accountingUi.common.type")}</th>
              <th className="px-3 py-2">{t("accountingUi.common.status")}</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id} className="border-b border-[var(--line,#dedcd1)] last:border-0">
                <td className="px-3 py-2 font-mono font-bold">{account.accountNumber}</td>
                <td className="px-3 py-2">{account.name}</td>
                <td className="px-3 py-2">{TYPE_KEY[account.type] ? t(TYPE_KEY[account.type]) : account.type}</td>
                <td className="px-3 py-2">{account.isActive ? t("accountingUi.chart.active") : t("accountingUi.chart.inactive")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
