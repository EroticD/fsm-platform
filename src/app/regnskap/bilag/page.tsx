import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE, JOURNAL_ENTRY_TYPES } from "@/lib/ledger";
import { toDateOnly } from "@/lib/dates";
import { listJournalEntries } from "@/server/accounting-ledger";
import { reverseJournalEntryAction } from "../actions";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { ENTRY_BADGE_STATUS, successNotice } from "../_ui";

function money(value: unknown): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0,00";
  return number.toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STATUS_KEY: Record<string, string> = {
  POSTED: "accountingUi.common.entryStatus.POSTED",
  DRAFT: "accountingUi.common.entryStatus.DRAFT",
  REVERSED: "accountingUi.common.entryStatus.REVERSED",
};

const TYPE_KEY: Record<string, string> = {
  OPENING: "accountingUi.common.entryType.OPENING",
  INVOICE: "accountingUi.common.entryType.INVOICE",
  CREDIT_NOTE: "accountingUi.common.entryType.CREDIT_NOTE",
  PAYMENT: "accountingUi.common.entryType.PAYMENT",
  REFUND: "accountingUi.common.entryType.REFUND",
  MANUAL: "accountingUi.common.entryType.MANUAL",
  STOCK_ADJUSTMENT: "accountingUi.common.entryType.STOCK_ADJUSTMENT",
  VAT_SETTLEMENT: "accountingUi.common.entryType.VAT_SETTLEMENT",
  CLOSING: "accountingUi.common.entryType.CLOSING",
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
  const t = await getTranslations("common");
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
    <>
      <PageHeader
        eyebrow={t("accountingUi.common.ledger")}
        title={t("accountingUi.entries.title")}
        subtitle={t("accountingUi.entries.summary", { total })}
        actions={
          <Link
            className={buttonClassName({ variant: "primary" })}
            href="/regnskap/bilag/ny"
          >
            {t("accountingUi.entries.newEntry")}
          </Link>
        }
      />

      {params.meldt === "created" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.entries.created", { number: params.bilag ?? "" })}
        </p>
      ) : null}
      {params.meldt === "reversed" ? (
        <p role="status" className={successNotice}>
          {t("accountingUi.entries.reversed")}
        </p>
      ) : null}
      <ErrorBanner message={params.error ? t("accountingUi.common.error", { error: params.error }) : undefined} />

      <Card className="p-3">
        <form className="flex flex-wrap items-end gap-2" action="/regnskap/bilag">
          <Field id="entries-year" label={t("accountingUi.common.year")} className="min-w-28">
            <Select id="entries-year" name="year" defaultValue={params.year ?? ""}>
              <option value="">{t("accountingUi.common.all")}</option>
              {years.map((year) => (
                <option key={year} value={year}>{year}</option>
              ))}
            </Select>
          </Field>
          <Field id="entries-type" label={t("accountingUi.common.type")} className="min-w-40">
            <Select id="entries-type" name="type" defaultValue={params.type ?? ""}>
              <option value="">{t("accountingUi.common.all")}</option>
              {JOURNAL_ENTRY_TYPES.map((type) => (
                <option key={type} value={type}>{TYPE_KEY[type] ? t(TYPE_KEY[type]) : type}</option>
              ))}
            </Select>
          </Field>
          <Field id="entries-status" label={t("accountingUi.common.status")} className="min-w-36">
            <Select id="entries-status" name="status" defaultValue={params.status ?? ""}>
              <option value="">{t("accountingUi.common.all")}</option>
              <option value="POSTED">{t("accountingUi.common.entryStatus.POSTED")}</option>
              <option value="DRAFT">{t("accountingUi.common.entryStatus.DRAFT")}</option>
              <option value="REVERSED">{t("accountingUi.common.entryStatus.REVERSED")}</option>
            </Select>
          </Field>
          <Field id="entries-q" label={t("accountingUi.entries.search")} className="min-w-52 flex-1">
            <Input id="entries-q" name="q" defaultValue={params.q ?? ""} placeholder={t("accountingUi.entries.searchPlaceholder")} />
          </Field>
          <button className={buttonClassName({ variant: "secondary" })} type="submit">
            {t("accountingUi.common.filter")}
          </button>
        </form>
      </Card>

      <Card className="overflow-x-auto">
        <table className="office-table min-w-[60rem]">
          <thead>
            <tr>
              <th scope="col">{t("accountingUi.entries.colEntry")}</th>
              <th scope="col">{t("accountingUi.common.date")}</th>
              <th scope="col">{t("accountingUi.common.type")}</th>
              <th scope="col">{t("accountingUi.common.description")}</th>
              <th scope="col">{t("accountingUi.entries.colLines")}</th>
              <th scope="col" className="text-right">{t("accountingUi.common.debit")}</th>
              <th scope="col">{t("accountingUi.common.status")}</th>
              <th scope="col">{t("accountingUi.entries.colAction")}</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-6 text-center text-sm text-muted">
                  {t("accountingUi.entries.empty")}{" "}
                  <Link className="font-bold underline" href="/regnskap/bilag/ny">{t("accountingUi.entries.emptyCta")}</Link>.
                </td>
              </tr>
            ) : (
              entries.map((entry) => {
                const debitTotal = entry.lines.reduce((sum, line) => sum + Number(line.debit), 0);
                return (
                  <tr key={entry.id} className="align-top">
                    <td className="font-bold">{entry.entryNumber}</td>
                    <td className="whitespace-nowrap">{toDateOnly(entry.date)}</td>
                    <td>{TYPE_KEY[entry.type] ? t(TYPE_KEY[entry.type]) : entry.type}</td>
                    <td>
                      <p>{entry.description}</p>
                      {entry.sourceReference ? (
                        <p className="text-xs text-muted">{t("accountingUi.entries.sourceRef", { reference: entry.sourceReference })}</p>
                      ) : null}
                      <ul className="mt-1 space-y-0.5 text-xs text-muted">
                        {entry.lines.map((line) => (
                          <li key={line.id}>
                            {line.account.accountNumber} {line.account.name}:{" "}
                            {Number(line.debit) > 0 ? `D ${money(line.debit)}` : `K ${money(line.credit)}`}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="text-center">{entry.lines.length}</td>
                    <td className="text-right tabular-nums">{money(debitTotal)}</td>
                    <td>
                      <StatusBadge
                        status={ENTRY_BADGE_STATUS[entry.status] ?? entry.status}
                        label={STATUS_KEY[entry.status] ? t(STATUS_KEY[entry.status]) : entry.status}
                      />
                    </td>
                    <td>
                      {entry.status === "POSTED" ? (
                        <form action={reverseJournalEntryAction} className="flex flex-col gap-1">
                          <input type="hidden" name="id" value={entry.id} />
                          <input type="hidden" name="returnTo" value={hrefWith({})} />
                          <Input
                            name="reason"
                            placeholder={t("accountingUi.entries.reasonPlaceholder")}
                            aria-label={t("accountingUi.entries.reasonPlaceholder")}
                            className="min-w-36"
                          />
                          <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="submit">
                            {t("accountingUi.entries.reverse")}
                          </button>
                        </form>
                      ) : (
                        <span className="text-xs text-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Card>

      {totalPages > 1 ? (
        <nav className="flex items-center justify-between text-xs font-bold">
          <Link
            className={buttonClassName({ variant: "secondary", size: "sm" })}
            href={hrefWith({ side: String(Math.max(1, page - 1)) })}
          >
            {t("accountingUi.entries.prev")}
          </Link>
          <span>{t("accountingUi.entries.pageInfo", { page, totalPages })}</span>
          <Link
            className={buttonClassName({ variant: "secondary", size: "sm" })}
            href={hrefWith({ side: String(Math.min(totalPages, page + 1)) })}
          >
            {t("accountingUi.entries.next")}
          </Link>
        </nav>
      ) : null}
    </>
  );
}
