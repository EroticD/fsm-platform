import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Link from "next/link";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import PageShell from "@/components/PageShell";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Textarea from "@/components/ui/Textarea";
import { requireModulePage } from "@/lib/module-guards";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { getQuoteByToken } from "@/server/quotes";
import { acceptQuoteAction, rejectQuoteAction } from "../../actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("quotes.approval.title") };
}

const SUCCESS_NOTICE =
  "rounded-2xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-5 py-4 text-sm font-bold text-[var(--success-text,#283509)]";
const RISK_NOTICE =
  "rounded-2xl border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] px-5 py-4 text-sm font-bold text-[var(--risk-text,#b42318)]";
const NEUTRAL_NOTICE =
  "rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-5 py-4 text-sm font-bold text-[var(--ink,#101310)]";

export default async function QuoteApprovalPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ result?: string; error?: string }>;
}) {
  await requireModulePage("quotes");
  const { token } = await params;
  const query = await searchParams;
  const result = await getQuoteByToken(token);
  if (!result.ok) notFound();
  const quote = result.data;
  const t = await getTranslations("common");
  const locale = await getLocale();

  const tokenExpired = quote.tokenExpired;
  const canDecide = quote.canDecide;
  const errorKeys = new Set(["forbidden", "invalid", "not_found", "conflict", "token.expired", "token.used", "quote.expired"]);
  const errorMessage = query.error
    ? t(`quotes.approval.errors.${errorKeys.has(query.error) ? query.error : "generic"}`)
    : null;

  return (
    <PageShell size="narrow">
      <main className="space-y-4">
        <header className="rounded-2xl bg-[var(--ink,#101310)] px-5 py-5 text-[var(--paper,#f2efe6)]">
          <p className="type-eyebrow text-[color-mix(in_srgb,var(--paper,#f2efe6)_70%,transparent)]">
            {t("quotes.approval.eyebrow")}
          </p>
          <h1 className="type-title-2 mt-1">{quote.title}</h1>
          <p className="type-meta mt-1 text-[color-mix(in_srgb,var(--paper,#f2efe6)_80%,transparent)]">
            {quote.quoteNumber ?? t("quotes.detail.noNumber")}
            {quote.customerName ? ` · ${quote.customerName}` : ""}
          </p>
        </header>

        {query.result === "accepted" || quote.status === "ACCEPTED" ? (
          <p role="status" className={SUCCESS_NOTICE}>
            {t("quotes.approval.accepted")}
          </p>
        ) : null}
        {query.result === "rejected" || quote.status === "REJECTED" ? (
          <p role="status" className={RISK_NOTICE}>
            {t("quotes.approval.rejected")}
          </p>
        ) : null}
        {quote.status === "EXPIRED" || tokenExpired ? (
          <p role="status" className={NEUTRAL_NOTICE}>
            {t("quotes.approval.expired")}
          </p>
        ) : null}
        {errorMessage ? <ErrorBanner message={errorMessage} /> : null}

        <Card as="section" className="p-4 sm:p-6">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="type-eyebrow text-[var(--muted,#62685f)]">{t("quotes.approval.validUntil")}</dt>
              <dd>{quote.validUntil ? formatDateLocalized(quote.validUntil, locale) : t("quotes.detail.noDate")}</dd>
            </div>
            <div>
              <dt className="type-eyebrow text-[var(--muted,#62685f)]">{t("quotes.approval.contact")}</dt>
              <dd>{quote.contactName ?? t("quotes.detail.noContact")}</dd>
            </div>
          </dl>

          <div className="mt-4 overflow-x-auto" role="region" aria-label={t("quotes.detail.lines")} tabIndex={0}>
            <table className="office-table">
              <caption className="sr-only">{t("quotes.detail.lines")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("quotes.lines.description")}</th>
                  <th scope="col" className="text-right">{t("quotes.lines.quantity")}</th>
                  <th scope="col" className="text-right">{t("quotes.lines.discountPercent")}</th>
                  <th scope="col" className="text-right">{t("quotes.lines.vatRate")}</th>
                  <th scope="col" className="text-right">{t("quotes.lines.total")}</th>
                </tr>
              </thead>
              <tbody>
                {quote.lines.map((line) => (
                  <tr key={line.id}>
                    <td>{line.description}</td>
                    <td className="text-right">{line.quantity.toFixed(2)} {line.unit}</td>
                    <td className="text-right">
                      {Number(line.discountPercent ?? 0) > 0
                        ? `${Number(line.discountPercent).toFixed(2)} %`
                        : Number(line.discountAmount ?? 0) > 0
                          ? formatAmount(line.discountAmount, quote.currency)
                          : "—"}
                    </td>
                    <td className="text-right">{line.vatRate.toFixed(2)} %</td>
                    <td className="text-right font-bold">{formatAmount(line.lineTotal, quote.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
            <div className="flex justify-between"><dt>{t("quotes.detail.subtotal")}</dt><dd>{formatAmount(quote.subtotal, quote.currency)}</dd></div>
            {Number(quote.discountTotal ?? 0) > 0 ? (
              <div className="flex justify-between">
                <dt>{t("quotes.detail.discountTotal")}</dt>
                <dd>-{formatAmount(quote.discountTotal, quote.currency)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between"><dt>{t("quotes.detail.vatTotal")}</dt><dd>{formatAmount(quote.vatTotal, quote.currency)}</dd></div>
            <div className="flex justify-between border-t border-[var(--ink,#101310)] pt-1 text-base font-black"><dt>{t("quotes.detail.total")}</dt><dd>{formatAmount(quote.total, quote.currency)}</dd></div>
          </dl>
          {(quote.vatBreakdown ?? []).length > 0 ? (
            <div className="mt-3 text-xs">
              <p className="type-eyebrow text-[var(--muted,#62685f)]">{t("quotes.detail.vatBreakdown")}</p>
              {(quote.vatBreakdown ?? []).map((entry) => (
                <p key={entry.vatRate}>
                  {entry.vatRate} %: {formatAmount(entry.taxableAmount, quote.currency)} ·{" "}
                  {formatAmount(entry.vatAmount, quote.currency)}
                </p>
              ))}
            </div>
          ) : null}
          {quote.acceptedBy ? (
            <p className="mt-3 text-xs">
              {t("quotes.detail.acceptedBy")}: {quote.acceptedBy}
              {quote.acceptedComment ? ` · ${quote.acceptedComment}` : ""}
            </p>
          ) : null}
          {quote.rejectedBy ? (
            <p className="mt-3 text-xs">
              {t("quotes.detail.rejectedBy")}: {quote.rejectedBy}
              {quote.rejectedReason ? ` · ${quote.rejectedReason}` : ""}
            </p>
          ) : null}
          {quote.notes ? (
            <div className="mt-4 whitespace-pre-wrap rounded-xl bg-[var(--paper,#f2efe6)] p-3 text-sm">{quote.notes}</div>
          ) : null}
        </Card>

        {canDecide ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Card as="section" className="p-4 sm:p-6">
              <h2 className="type-title-3">{t("quotes.approval.acceptTitle")}</h2>
              <p className="mt-1 text-xs leading-5 text-[var(--muted,#62685f)]">{t("quotes.approval.acceptHint")}</p>
              <form action={acceptQuoteAction} className="mt-3 space-y-3">
                <input type="hidden" name="token" value={token} />
                <Field label={t("quotes.approval.name")} required>
                  <Input name="name" required maxLength={200} />
                </Field>
                <Field label={t("quotes.approval.comment")}>
                  <Textarea name="comment" rows={2} maxLength={2000} />
                </Field>
                <SubmitButton
                  className={`${buttonClassName({ variant: "primary" })} w-full`}
                  pendingLabel={t("quotes.approval.accepting")}
                >
                  <Icon name="check" className="h-4 w-4" />
                  {t("quotes.approval.accept")}
                </SubmitButton>
              </form>
            </Card>
            <Card as="section" className="p-4 sm:p-6">
              <h2 className="type-title-3">{t("quotes.approval.rejectTitle")}</h2>
              <p className="mt-1 text-xs leading-5 text-[var(--muted,#62685f)]">{t("quotes.approval.rejectHint")}</p>
              <form action={rejectQuoteAction} className="mt-3 space-y-3">
                <input type="hidden" name="token" value={token} />
                <Field label={t("quotes.approval.name")} required>
                  <Input name="name" required maxLength={200} />
                </Field>
                <Field label={t("quotes.approval.reason")} required>
                  <Textarea name="reason" required rows={2} maxLength={2000} />
                </Field>
                <SubmitButton
                  className={`${buttonClassName({ variant: "danger-outline" })} w-full`}
                  pendingLabel={t("quotes.approval.rejecting")}
                >
                  <Icon name="close" className="h-4 w-4" />
                  {t("quotes.approval.reject")}
                </SubmitButton>
              </form>
            </Card>
          </div>
        ) : null}

        <p className="text-center text-xs text-[var(--muted,#62685f)]">
          <Link href="/" className="underline">{t("quotes.approval.home")}</Link>
        </p>
      </main>
    </PageShell>
  );
}
