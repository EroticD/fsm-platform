import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import PriceBookForm from "@/components/price-book/PriceBookForm";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { formatDateLocalized } from "@/lib/dates";
import {
  canManagePriceBooks,
  canReadPriceBooks,
  listPriceBooks,
} from "@/server/price-books";
import { createPriceBookAction } from "./actions";
import { priceBookErrorKey } from "./feedback";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("priceBook.list.title") };
}

export default async function PriceBooksPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; deleted?: string }>;
}) {
  await requireModulePage("quotes");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!canReadPriceBooks(user)) redirect("/");

  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const result = await listPriceBooks(user);
  if (!result.ok) redirect("/");

  const canManage = canManagePriceBooks(user);
  const errorMessage = params.error
    ? t(priceBookErrorKey(params.error) ?? "priceBook.errors.generic")
    : null;
  const { priceBooks } = result.data;

  const validityLabel = (book: (typeof priceBooks)[number]) => {
    const from = book.validFrom
      ? formatDateLocalized(book.validFrom, locale)
      : null;
    const to = book.validTo ? formatDateLocalized(book.validTo, locale) : null;
    if (from && to) {
      return t("priceBook.list.validityRange", { from, to });
    }
    if (from) return t("priceBook.list.validityFrom", { from });
    if (to) return t("priceBook.list.validityUntil", { to });
    return t("priceBook.list.alwaysValid");
  };

  return (
    <PageShell>
      <PageHeader
        title={t("priceBook.list.title")}
        subtitle={t("priceBook.list.subtitle")}
        icon={<Icon name="list" className="h-5 w-5" />}
        actions={
          <Link
            href="/tilbud"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("priceBook.list.backToQuotes")}
          </Link>
        }
      />

      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      {params.deleted ? (
        <p role="status" className="rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-5 py-4 text-sm font-bold">
          {t("priceBook.list.deleted")}
        </p>
      ) : null}

      <Card as="section" className="p-4 sm:p-5">
        {priceBooks.length === 0 ? (
          <EmptyState
            title={t("priceBook.list.emptyTitle")}
            description={t("priceBook.list.emptyDescription")}
          />
        ) : (
          <div
            className="overflow-x-auto"
            role="region"
            aria-label={t("priceBook.list.title")}
            tabIndex={0}
          >
            <table className="office-table">
              <caption className="sr-only">
                {t("priceBook.list.title")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("priceBook.list.name")}</th>
                  <th scope="col">{t("priceBook.list.currency")}</th>
                  <th scope="col">{t("priceBook.list.status")}</th>
                  <th scope="col">{t("priceBook.list.validity")}</th>
                  <th scope="col" className="text-right">
                    {t("priceBook.list.items")}
                  </th>
                  <th scope="col" className="text-right">
                    {t("priceBook.list.open")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {priceBooks.map((book) => (
                  <tr key={book.id}>
                    <td>
                      <Link
                        href={`/prisbok/${book.id}`}
                        className="font-bold underline"
                      >
                        {book.name}
                      </Link>
                      {book.description ? (
                        <p className="text-xs text-[var(--muted,#62685f)]">
                          {book.description}
                        </p>
                      ) : null}
                    </td>
                    <td>{book.currency}</td>
                    <td>
                      {book.isActive
                        ? t("priceBook.list.active")
                        : t("priceBook.list.inactive")}
                    </td>
                    <td>{validityLabel(book)}</td>
                    <td className="text-right">
                      {t("priceBook.list.itemsCount", {
                        count: book.itemCount,
                      })}
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/prisbok/${book.id}`}
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("priceBook.list.open")}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {canManage ? (
        <section className="space-y-3">
          <h2 className="type-title-3">{t("priceBook.list.createTitle")}</h2>
          <PriceBookForm
            action={createPriceBookAction}
            submitLabel={t("priceBook.list.createSubmit")}
            defaults={{
              name: "",
              description: "",
              currency: "NOK",
              isActive: true,
              validFrom: "",
              validTo: "",
            }}
          />
        </section>
      ) : null}
    </PageShell>
  );
}
