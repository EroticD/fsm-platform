import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, LEDGER_ACCOUNT_TYPES } from "@/lib/ledger";
import { listLedgerAccounts } from "@/server/accounting-ledger";
import { saveLedgerAccountAction } from "../actions";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { successNotice } from "../_ui";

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
    <>
      <PageHeader
        eyebrow={t("accountingUi.common.accounting")}
        title={t("accountingUi.chart.title")}
        subtitle={t("accountingUi.chart.subtitle")}
      />

      {params.meldt === "saved" ? (
        <p role="status" className={successNotice}>{t("accountingUi.chart.saved")}</p>
      ) : null}
      <ErrorBanner message={params.error ? t("accountingUi.common.error", { error: params.error }) : undefined} />

      {canManage ? (
        <Card as="section" className="p-4">
          <form action={saveLedgerAccountAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <Field id="chart-number" label={t("accountingUi.chart.accountNumber")} required>
              <Input id="chart-number" name="accountNumber" required pattern="[0-9]{4,8}" placeholder={t("accountingUi.chart.accountNumberPlaceholder")} />
            </Field>
            <Field id="chart-name" label={t("accountingUi.chart.accountName")} required className="lg:col-span-2">
              <Input id="chart-name" name="name" required maxLength={120} placeholder={t("accountingUi.chart.namePlaceholder")} />
            </Field>
            <Field id="chart-type" label={t("accountingUi.common.type")}>
              <Select id="chart-type" name="type" defaultValue="EXPENSE">
                {LEDGER_ACCOUNT_TYPES.map((type) => (
                  <option key={type} value={type}>{TYPE_KEY[type] ? t(TYPE_KEY[type]) : type}</option>
                ))}
              </Select>
            </Field>
            <div className="flex items-center gap-3">
              <label className="flex min-h-11 items-center gap-2 text-xs font-bold">
                <input type="checkbox" name="isActive" defaultChecked />
                {t("accountingUi.chart.active")}
              </label>
              <button className={buttonClassName({ variant: "primary" })} type="submit">
                {t("accountingUi.chart.save")}
              </button>
            </div>
            <p className="text-xs text-muted lg:col-span-5">
              {t("accountingUi.chart.upsertNote")}
            </p>
          </form>
        </Card>
      ) : null}

      <Card className="overflow-x-auto">
        <table className="office-table min-w-[36rem]">
          <thead>
            <tr>
              <th scope="col">{t("accountingUi.common.account")}</th>
              <th scope="col">{t("accountingUi.common.name")}</th>
              <th scope="col">{t("accountingUi.common.type")}</th>
              <th scope="col">{t("accountingUi.common.status")}</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id}>
                <td className="font-mono font-bold">{account.accountNumber}</td>
                <td>{account.name}</td>
                <td>{TYPE_KEY[account.type] ? t(TYPE_KEY[account.type]) : account.type}</td>
                <td>
                  <StatusBadge
                    status={account.isActive ? "COMPLETED" : "CREDITED"}
                    label={account.isActive ? t("accountingUi.chart.active") : t("accountingUi.chart.inactive")}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
