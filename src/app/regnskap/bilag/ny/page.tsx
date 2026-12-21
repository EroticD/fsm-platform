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
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";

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
    <>
      <PageHeader
        eyebrow={t("accountingUi.common.ledger")}
        title={t("accountingUi.newEntry.title")}
        subtitle={t("accountingUi.newEntry.subtitle")}
        actions={
          <Link
            className={buttonClassName({ variant: "secondary" })}
            href="/regnskap/bilag"
          >
            {t("accountingUi.newEntry.backToList")}
          </Link>
        }
      />

      <ErrorBanner message={params.error ? t("accountingUi.newEntry.submitError", { error: params.error }) : undefined} />

      <Card as="section" className="p-4">
        <form action={createJournalEntryAction} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field id="entry-date" label={t("accountingUi.common.date")} required>
              <Input id="entry-date" name="date" type="date" required defaultValue={today} />
            </Field>
            <Field id="entry-type" label={t("accountingUi.common.type")}>
              <Select id="entry-type" name="type" defaultValue="MANUAL">
                {JOURNAL_ENTRY_TYPES.map((type) => (
                  <option key={type} value={type}>{t(`accountingUi.common.entryType.${type}`)}</option>
                ))}
              </Select>
            </Field>
            <Field id="entry-description" label={t("accountingUi.common.description")} required className="sm:col-span-2">
              <Input id="entry-description" name="description" required maxLength={500} placeholder={t("accountingUi.newEntry.descriptionPlaceholder")} />
            </Field>
          </div>
          <Field id="entry-source-ref" label={t("accountingUi.newEntry.fieldSourceRef")}>
            <Input id="entry-source-ref" name="sourceReference" maxLength={200} placeholder={t("accountingUi.newEntry.sourceRefPlaceholder")} />
          </Field>

          <div className="overflow-x-auto">
            <table className="office-table min-w-[44rem]">
              <thead>
                <tr>
                  <th scope="col">{t("accountingUi.common.account")}</th>
                  <th scope="col">{t("accountingUi.newEntry.colText")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.common.debit")}</th>
                  <th scope="col" className="text-right">{t("accountingUi.common.credit")}</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: 8 }, (_, index) => (
                  <tr key={index}>
                    <td>
                      <Select name={`account_${index}`} defaultValue="" aria-label={t("accountingUi.newEntry.accountAria", { line: index + 1 })}>
                        <option value="">{t("accountingUi.newEntry.accountPlaceholder")}</option>
                        {accounts.filter((account) => account.isActive).map((account) => (
                          <option key={account.id} value={account.accountNumber}>
                            {account.accountNumber} {account.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td>
                      <Input name={`description_${index}`} aria-label={t("accountingUi.newEntry.textAria", { line: index + 1 })} />
                    </td>
                    <td>
                      <Input name={`debit_${index}`} inputMode="decimal" placeholder="0,00" className="text-right" aria-label={t("accountingUi.newEntry.debitAria", { line: index + 1 })} />
                    </td>
                    <td>
                      <Input name={`credit_${index}`} inputMode="decimal" placeholder="0,00" className="text-right" aria-label={t("accountingUi.newEntry.creditAria", { line: index + 1 })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted">
            {t("accountingUi.newEntry.note")}
          </p>
          <button className={buttonClassName({ variant: "primary" })} type="submit">
            {t("accountingUi.newEntry.submit")}
          </button>
        </form>
      </Card>
    </>
  );
}
