import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { brandInset } from "@/components/ui/brandStyles";
import { buttonClassName } from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import StatusBadge from "@/components/StatusBadge";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { getQuote } from "@/server/quotes";
import {
  canUsePriceBooksInQuotes,
  listPriceBooks,
} from "@/server/price-books";
import { priceBookErrorKey } from "@/app/prisbok/feedback";
import { PRICE_BOOK_TIERS } from "@/lib/schemas/price-book";
import {
  applyPriceBookAction,
  cloneQuoteAction,
  convertQuoteAction,
  createQuoteVersionAction,
  reissueQuoteTokenAction,
  reviseQuoteAction,
  sendQuoteAction,
} from "../actions";
import { convertQuoteToOrderAndWorkOrderAction } from "@/app/ordre/actions";
import { moduleEnabled } from "@/server/modules";

export default async function QuoteDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; token?: string; sent?: string; pricebook?: string }>;
}) {
  await requireModulePage("quotes");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const { id } = await params;
  const queryParams = await searchParams;
  const result = await getQuote(user, id);
  if (!result.ok) notFound();
  const quote = result.data;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const canManage = hasPermission(user, "customers.manage");
  const canConvert = canManage && hasPermission(user, "workorders.create");
  const ordersEnabled = await moduleEnabled("orders");
  const canUsePriceBooks = canUsePriceBooksInQuotes(user);
  const priceBookOptions =
    canManage && canUsePriceBooks && quote.status === "DRAFT"
      ? await listPriceBooks(user, { activeOnly: true })
      : null;
  const selectablePriceBooks =
    priceBookOptions && priceBookOptions.ok
      ? priceBookOptions.data.priceBooks.filter(
          (book) => book.isCurrent && book.itemCount > 0,
        )
      : [];
  const errorKeys = new Set([
    "forbidden",
    "invalid",
    "not_found",
    "conflict",
    "quote.locked",
    "quote.expired",
    "quote.notDraft",
    "quote.notSent",
    "quote.notAccepted",
    "quote.conversionRace",
    "token.expired",
    "token.used",
  ]);
  const errorCode = queryParams.error;
  const errorMessage = errorCode
    ? t(
        errorCode.startsWith("pricebook.")
          ? (priceBookErrorKey(errorCode) ?? "priceBook.errors.generic")
          : `quotes.errors.${errorKeys.has(errorCode) ? errorCode : "generic"}`,
      )
    : null;
  const token = queryParams.token;
  const approvalPath = token ? `/tilbud/godkjenn/${encodeURIComponent(token)}` : null;

  return (
    <PageShell size="narrow">
      <PageHeader
        title={quote.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{quote.quoteNumber ?? t("quotes.detail.noNumber")}</span>
            <StatusBadge
              status={quote.status}
              label={t(`quotes.status.${quote.status}`)}
            />
            <span>{t("quotes.detail.version", { version: quote.version })}</span>
          </span>
        }
        icon={<Icon name="file" className="h-5 w-5" />}
        actions={
          <>
            {canUsePriceBooks ? (
              <Link
                href="/prisbok"
                className={buttonClassName({ variant: "secondary" })}
              >
                <Icon name="list" className="h-4 w-4" />
                {t("priceBook.quote.link")}
              </Link>
            ) : null}
            <Link
              href={`/tilbud/${quote.id}/skriv`}
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="file" className="h-4 w-4" />
              {t("quotes.print.action")}
            </Link>
            <a
              href={`/api/tilbud/${quote.id}/pdf`}
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="file" className="h-4 w-4" />
              {t("quotes.detail.pdf")}
            </a>
            <Link
              href="/tilbud"
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("quotes.detail.back")}
            </Link>
          </>
        }
      />

      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      {queryParams.pricebook ? (
        <p className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3 text-sm font-bold">
          {t("priceBook.quote.applied")}
        </p>
      ) : null}
      {queryParams.sent && approvalPath ? (
        <section className={`${brandInset} border-[var(--ink,#101310)] p-4`}>
          <h2 className="text-sm font-black">{t("quotes.detail.linkTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-[var(--muted,#62685f)]">
            {t("quotes.detail.linkHint")}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input
              readOnly
              value={approvalPath ?? ""}
              className="min-w-64 flex-1 text-xs"
              aria-label={t("quotes.detail.linkTitle")}
            />
            <Link
              href={approvalPath ?? "#"}
              className={buttonClassName({ variant: "primary" })}
            >
              {t("quotes.detail.openLink")}
            </Link>
          </div>
        </section>
      ) : null}

      <Card as="section" className="p-4 sm:p-5">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("quotes.detail.customer")}
            </dt>
            <dd className="font-bold">{quote.customer?.name ?? quote.customerName ?? t("quotes.list.noCustomer")}</dd>
            {quote.customer ? (
              <dd className="text-xs text-[var(--muted,#62685f)]">
                <Link href={`/kunder/${quote.customer.id}`} className="underline">
                  {quote.customer.customerNumber ?? t("quotes.detail.openCustomer")}
                </Link>
              </dd>
            ) : null}
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("quotes.detail.contact")}
            </dt>
            <dd>{quote.contact?.name ?? t("quotes.detail.noContact")}</dd>
            {quote.contact?.email ? <dd className="text-xs">{quote.contact.email}</dd> : null}
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("quotes.detail.validUntil")}
            </dt>
            <dd>{quote.validUntil ? formatDateLocalized(quote.validUntil, locale) : t("quotes.detail.noDate")}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("quotes.detail.department")}
            </dt>
            <dd>{quote.department.name}</dd>
          </div>
          <div>
            <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("quotes.detail.currency")}
            </dt>
            <dd>
              {quote.currency}
              {quote.currency !== "NOK" || Number(quote.exchangeRate) !== 1
                ? ` · ${t("quotes.detail.exchangeRate")} ${Number(quote.exchangeRate).toFixed(4)}`
                : ""}
            </dd>
          </div>
          {quote.workOrder ? (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                {t("quotes.detail.workOrder")}
              </dt>
              <dd>
                <Link href={`/oppdrag/${quote.workOrder.id}`} className="underline">
                  {quote.workOrder.reference} · {quote.workOrder.title}
                </Link>
              </dd>
            </div>
          ) : null}
          {quote.contract ? (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                {t("quotes.detail.contract")}
              </dt>
              <dd>{quote.contract.title}</dd>
            </div>
          ) : null}
          {quote.product ? (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                {t("quotes.detail.equipment")}
              </dt>
              <dd>
                {quote.product.model}
                {quote.product.serialNumber ? ` · ${quote.product.serialNumber}` : ""}
              </dd>
            </div>
          ) : null}
          {quote.convertedSalesOrder ? (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                {t("quotes.detail.salesOrder")}
              </dt>
              <dd>
                <Link href={`/ordre/${quote.convertedSalesOrder.id}`} className="font-bold underline">
                  {quote.convertedSalesOrder.orderNumber} · {quote.convertedSalesOrder.title}
                </Link>
              </dd>
            </div>
          ) : null}
          {quote.convertedWorkOrderId ? (
            <div>
              <dt className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                {t("quotes.detail.converted")}
              </dt>
              <dd>
                <Link href={`/oppdrag/${quote.convertedWorkOrderId}`} className="font-bold underline">
                  {t("quotes.detail.openWorkOrder")}
                </Link>
              </dd>
            </div>
          ) : null}
        </dl>
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("quotes.detail.lines")}
        </h2>
        <div
          className="mt-3 overflow-x-auto"
          role="region"
          aria-label={t("quotes.detail.lines")}
          tabIndex={0}
        >
          <table className="office-table">
            <caption className="sr-only">{t("quotes.detail.lines")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("quotes.lines.description")}</th>
                <th scope="col" className="text-right">{t("quotes.lines.quantity")}</th>
                <th scope="col" className="text-right">{t("quotes.lines.unitPrice")}</th>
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
                  <td className="text-right">{formatAmount(line.unitPrice, quote.currency)}</td>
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
          {quote.currency !== "NOK" || Number(quote.exchangeRate) !== 1 ? (
            <div className="flex justify-between text-xs text-[var(--muted,#62685f)]">
              <dt>{t("quotes.detail.totalNok")}</dt>
              <dd>{formatAmount(quote.totalNok, "NOK")}</dd>
            </div>
          ) : null}
        </dl>
        {quote.vatBreakdown.length > 0 ? (
          <div className="mt-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
              {t("quotes.detail.vatBreakdown")}
            </h3>
            <table className="office-table mt-2 max-w-md">
              <thead>
                <tr>
                  <th scope="col">{t("quotes.lines.vatRate")}</th>
                  <th scope="col" className="text-right">{t("quotes.detail.taxableAmount")}</th>
                  <th scope="col" className="text-right">{t("quotes.detail.vatAmount")}</th>
                </tr>
              </thead>
              <tbody>
                {quote.vatBreakdown.map((entry) => (
                  <tr key={entry.vatRate}>
                    <td>{entry.vatRate} %</td>
                    <td className="text-right">{formatAmount(entry.taxableAmount, quote.currency)}</td>
                    <td className="text-right">{formatAmount(entry.vatAmount, quote.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {quote.acceptedAt || quote.acceptedBy ? (
          <div className="mt-4 rounded-xl border border-[var(--line,#dedcd1)] p-3 text-sm">
            <p className="font-bold">{t("quotes.detail.accepted")}</p>
            <p className="text-xs text-[var(--muted,#62685f)]">
              {quote.acceptedAt ? formatDateLocalized(quote.acceptedAt, locale) : ""}
            </p>
            {quote.acceptedBy ? (
              <p>{t("quotes.detail.acceptedBy")}: {quote.acceptedBy}</p>
            ) : null}
            {quote.acceptedComment ? (
              <p>{t("quotes.detail.acceptedComment")}: {quote.acceptedComment}</p>
            ) : null}
          </div>
        ) : null}
        {quote.rejectedAt || quote.rejectedBy ? (
          <div className="mt-4 rounded-xl border border-[var(--line,#dedcd1)] p-3 text-sm">
            <p className="font-bold">{t("quotes.detail.rejected")}</p>
            <p className="text-xs text-[var(--muted,#62685f)]">
              {quote.rejectedAt ? formatDateLocalized(quote.rejectedAt, locale) : ""}
            </p>
            {quote.rejectedBy ? (
              <p>{t("quotes.detail.rejectedBy")}: {quote.rejectedBy}</p>
            ) : null}
            {quote.rejectedReason ? (
              <p>{t("quotes.detail.rejectedReason", { reason: quote.rejectedReason })}</p>
            ) : null}
          </div>
        ) : null}
        {quote.notes ? (
          <div className={`${brandInset} mt-4 whitespace-pre-wrap p-3 text-sm`}>
            {quote.notes}
          </div>
        ) : null}
      </Card>

      {canManage ? (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
            {t("quotes.detail.actions")}
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {quote.status === "DRAFT" ? (
              <>
                <Link href={`/tilbud/${quote.id}/rediger`} className={buttonClassName({ variant: "secondary" })}>
                  <Icon name="edit" className="h-4 w-4" />
                  {t("quotes.detail.edit")}
                </Link>
                <form action={sendQuoteAction}>
                  <input type="hidden" name="id" value={quote.id} />
                  <SubmitButton className={buttonClassName({ variant: "primary" })} pendingLabel={t("quotes.detail.sending")}>
                    <Icon name="mail" className="h-4 w-4" />
                    {t("quotes.detail.send")}
                  </SubmitButton>
                </form>
                <form action={createQuoteVersionAction}>
                  <input type="hidden" name="id" value={quote.id} />
                  <SubmitButton className={buttonClassName({ variant: "secondary" })} pendingLabel={t("quotes.form.saving")}>
                    {t("quotes.detail.saveVersion")}
                  </SubmitButton>
                </form>
              </>
            ) : null}
            {quote.status === "SENT" ? (
              <form action={reissueQuoteTokenAction}>
                <input type="hidden" name="id" value={quote.id} />
                <SubmitButton className={buttonClassName({ variant: "secondary" })} pendingLabel={t("quotes.detail.sending")}>
                  <Icon name="mail" className="h-4 w-4" />
                  {t("quotes.detail.newLink")}
                </SubmitButton>
              </form>
            ) : null}
            {quote.status === "SENT" ||
            quote.status === "EXPIRED" ||
            quote.status === "REJECTED" ? (
              <form action={reviseQuoteAction}>
                <input type="hidden" name="id" value={quote.id} />
                <SubmitButton className={buttonClassName({ variant: "secondary" })} pendingLabel={t("quotes.detail.revising")}>
                  <Icon name="edit" className="h-4 w-4" />
                  {t("quotes.detail.newVersion")}
                </SubmitButton>
              </form>
            ) : null}
            {quote.status === "ACCEPTED" && canConvert && !ordersEnabled && !quote.convertedWorkOrderId ? (
              <form action={convertQuoteAction}>
                <input type="hidden" name="id" value={quote.id} />
                <SubmitButton className={buttonClassName({ variant: "primary" })} pendingLabel={t("quotes.detail.converting")}>
                  <Icon name="clipboard" className="h-4 w-4" />
                  {t("quotes.detail.convert")}
                </SubmitButton>
              </form>
            ) : null}
            {quote.status === "ACCEPTED" &&
            canConvert &&
            ordersEnabled &&
            !(quote.convertedWorkOrderId && quote.convertedSalesOrder) ? (
              <form action={convertQuoteToOrderAndWorkOrderAction}>
                <input type="hidden" name="quoteId" value={quote.id} />
                <SubmitButton className={buttonClassName({ variant: "primary" })} pendingLabel={t("quotes.detail.converting")}>
                  <Icon name="clipboard" className="h-4 w-4" />
                  {t("quotes.detail.createOrderAndWorkOrder")}
                </SubmitButton>
              </form>
            ) : null}
            <form action={cloneQuoteAction}>
              <input type="hidden" name="id" value={quote.id} />
              <SubmitButton className={buttonClassName({ variant: "secondary" })} pendingLabel={t("quotes.form.saving")}>
                <Icon name="file" className="h-4 w-4" />
                {t("quotes.detail.clone")}
              </SubmitButton>
            </form>
          </div>
          {quote.status === "DRAFT" &&
          canUsePriceBooks &&
          selectablePriceBooks.length > 0 ? (
            <div className="mt-4 border-t border-[var(--line,#dedcd1)] pt-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--muted,#62685f)]">
                {t("priceBook.quote.title")}
              </h3>
              <p className="mt-1 text-xs leading-5 text-[var(--muted,#62685f)]">
                {t("priceBook.quote.hint")}
              </p>
              <form
                action={applyPriceBookAction}
                className="mt-2 flex flex-wrap items-end gap-2"
              >
                <input type="hidden" name="id" value={quote.id} />
                <label className="min-w-48 flex-1">
                  <span className="mb-1 block text-xs font-bold">
                    {t("priceBook.quote.priceBook")}
                  </span>
                  <select
                    name="priceBookId"
                    required
                    className="min-h-11 w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
                  >
                    {selectablePriceBooks.map((book) => (
                      <option key={book.id} value={book.id}>
                        {book.name} ({book.currency})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-bold">
                    {t("priceBook.quote.tier")}
                  </span>
                  <select
                    name="tier"
                    defaultValue=""
                    className="min-h-11 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
                  >
                    <option value="">{t("priceBook.quote.wholeBook")}</option>
                    {PRICE_BOOK_TIERS.map((tier) => (
                      <option key={tier} value={tier}>
                        {t(`priceBook.tiers.${tier}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-bold">
                    {t("quotes.detail.priceBookMode")}
                  </span>
                  <select
                    name="mode"
                    defaultValue="skip"
                    className="min-h-11 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 text-sm"
                  >
                    <option value="skip">{t("quotes.detail.priceBookModeSkip")}</option>
                    <option value="overwrite">{t("quotes.detail.priceBookModeOverwrite")}</option>
                    <option value="append">{t("quotes.detail.priceBookModeAppend")}</option>
                  </select>
                </label>
                <SubmitButton
                  className={buttonClassName({ variant: "primary" })}
                  pendingLabel={t("priceBook.quote.applying")}
                >
                  <Icon name="plus" className="h-4 w-4" />
                  {t("priceBook.quote.apply")}
                </SubmitButton>
              </form>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card as="section" className="p-4 sm:p-5">
        <h2 className="border-b border-[var(--line,#dedcd1)] pb-2 text-xs font-black uppercase tracking-[0.12em]">
          {t("quotes.detail.history")}
        </h2>
        {quote.versions.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--muted,#62685f)]">{t("quotes.detail.noHistory")}</p>
        ) : (
          <ul className="mt-3 space-y-3 text-sm">
            {quote.versions.map((version) => (
              <li key={version.id} className="border-t border-[var(--line,#dedcd1)] pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {t("quotes.detail.version", { version: version.version })} ·{" "}
                    {t(`quotes.status.${version.status}`)}
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted,#62685f)]">
                    <span>
                      {formatDateLocalized(version.createdAt, locale)} ·{" "}
                      {formatAmount(version.total, quote.currency)}
                    </span>
                    <Link
                      href={`/api/tilbud/${quote.id}/pdf?version=${version.version}`}
                      className="font-bold underline"
                    >
                      {t("quotes.detail.pdf")}
                    </Link>
                  </span>
                </div>
                {version.snapshot ? (
                  <details className="mt-2 text-xs text-[var(--muted,#62685f)]">
                    <summary className="cursor-pointer font-bold text-[var(--ink,#101310)]">
                      {t("quotes.detail.snapshot")}
                    </summary>
                    <div className="mt-2 space-y-1">
                      <p className="font-bold text-[var(--ink,#101310)]">{version.snapshot.title}</p>
                      <p>
                        {t("quotes.detail.customer")}:{" "}
                        {version.snapshot.customerName ??
                          (version.snapshot.customer as { name?: string } | null)?.name ??
                          t("quotes.list.noCustomer")}
                      </p>
                      {version.snapshot.contact ? (
                        <p>
                          {t("quotes.detail.contact")}:{" "}
                          {(version.snapshot.contact as { name?: string }).name ?? ""}
                        </p>
                      ) : null}
                      <p>
                        {t("quotes.detail.validUntil")}:{" "}
                        {version.snapshot.validUntil
                          ? formatDateLocalized(new Date(version.snapshot.validUntil), locale)
                          : t("quotes.detail.noDate")}
                      </p>
                      <ul className="ml-4 list-disc">
                        {(version.snapshot.lines ?? []).map((line, index) => (
                          <li key={index}>
                            {line.description} · {line.quantity} {line.unit} ×{" "}
                            {formatAmount(line.unitPrice, version.snapshot!.currency)} ·{" "}
                            {line.vatRate} % ={" "}
                            {formatAmount(line.lineTotal, version.snapshot!.currency)}
                          </li>
                        ))}
                      </ul>
                      {Number(version.snapshot.discountTotal) > 0 ? (
                        <p>
                          {t("quotes.detail.discountTotal")}:{" "}
                          {formatAmount(version.snapshot.discountTotal, version.snapshot.currency)}
                        </p>
                      ) : null}
                      {(version.snapshot.vatBreakdown ?? []).map((entry) => (
                        <p key={entry.vatRate}>
                          {t("quotes.detail.vatBreakdown")} {entry.vatRate} %:{" "}
                          {formatAmount(entry.vatAmount, version.snapshot!.currency)}
                        </p>
                      ))}
                      {version.snapshot.notes ? (
                        <p className="whitespace-pre-wrap">{version.snapshot.notes}</p>
                      ) : null}
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {quote.rejectedReason ? (
          <p className="mt-3 rounded-xl border border-[color-mix(in_srgb,var(--risk-text,#b42318)_22%,transparent)] bg-[var(--risk-surface,#fdf4f2)] p-3 text-sm text-[var(--risk-text,#b42318)]">
            {t("quotes.detail.rejectedReason", { reason: quote.rejectedReason })}
          </p>
        ) : null}
        {quote.invoices.length > 0 ? (
          <div className="mt-3 border-t border-[var(--line,#dedcd1)] pt-3">
            <p className="text-xs font-bold uppercase text-[var(--muted,#62685f)]">{t("quotes.detail.invoices")}</p>
            <ul className="mt-1 space-y-1 text-sm">
              {quote.invoices.map((invoice) => (
                <li key={invoice.id}>
                  <Link href={`/faktura/${invoice.id}`} className="underline">
                    {invoice.invoiceNumber ?? t("quotes.detail.draftInvoice")} · {formatAmount(invoice.total)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>
    </PageShell>
  );
}
