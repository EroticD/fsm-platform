import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import PrintButton from "@/components/billing/PrintButton";
import { formatAmount } from "@/lib/billing";
import { formatDateLocalized } from "@/lib/dates";
import {
  partyAddressLines,
  type DocumentSnapshot,
} from "@/lib/invoice-snapshot";

/**
 * Utskriftsvisning av et dokument. Den leser alltid snapshotet, slik at en
 * utstedt faktura/kreditnota skrives ut med de frosne partene, linjene, MVA-
 * spesifikasjonen, KID og referansene – også om kundekortet er endret senere.
 */
export default async function DocumentPrintView({
  snapshot,
  backHref,
}: {
  snapshot: DocumentSnapshot;
  backHref: string;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const isCredit = snapshot.kind === "credit_note";
  const currency = snapshot.currency || "NOK";
  const seller = snapshot.seller;
  const buyer = snapshot.buyer;
  const references = snapshot.references;
  const hasReferences =
    references.quoteNumber ||
    references.orderNumber ||
    references.workOrderReference ||
    references.reportNumber;

  return (
    <div className="min-h-screen bg-[var(--canvas,#f4f5f2)] px-3 py-6 print:bg-white print:px-0 print:py-0">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <Link
            href={backHref}
            className="inline-flex min-h-11 items-center rounded-[10px] border border-[var(--line,#dedcd1)] px-4 text-xs font-bold"
          >
            {t("invoicing.print.back")}
          </Link>
          <div className="flex flex-wrap gap-2">
            <PrintButton label={t("invoicing.print.print")} />
          </div>
        </div>

        <article className="rounded-2xl border border-[var(--line,#dedcd1)] bg-white p-6 text-[#101310] shadow-sm print:border-0 print:shadow-none sm:p-10">
          <header className="flex flex-col justify-between gap-4 border-b-2 border-[#101310] pb-4 sm:flex-row sm:items-start">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#62685f]">
                {isCredit ? t("invoicing.print.creditNoteDocument") : t("invoicing.print.document")}
              </p>
              <h1 className="mt-1 text-2xl font-black">{snapshot.documentNumber}</h1>
              <p className="mt-1 text-sm">
                {t("invoicing.form.issueDate")}: {formatDateLocalized(snapshot.issueDate, locale)}
              </p>
              {snapshot.dueDate ? (
                <p className="text-sm">
                  {t("invoicing.form.dueDate")}: {formatDateLocalized(snapshot.dueDate, locale)}
                </p>
              ) : null}
              {isCredit && snapshot.creditNote?.invoiceNumber ? (
                <p className="text-sm">
                  {t("invoicing.print.originalInvoice")}: {snapshot.creditNote.invoiceNumber}
                  {snapshot.creditNote.invoiceDate
                    ? ` (${formatDateLocalized(snapshot.creditNote.invoiceDate, locale)})`
                    : ""}
                </p>
              ) : null}
            </div>
            <div className="text-sm sm:text-right">
              <p className="font-bold">{seller.name}</p>
              {seller.orgNumber ? (
                <p>
                  {t("invoicing.detail.orgNumber")}: {seller.orgNumber}
                </p>
              ) : null}
              {seller.vatRegistered !== false && seller.orgNumber ? (
                <p>
                  {t("invoicing.print.vatNumber")}: NO{seller.orgNumber}MVA
                </p>
              ) : null}
              {partyAddressLines(seller).map((line) => (
                <p key={line}>{line}</p>
              ))}
              {seller.email ? <p>{seller.email}</p> : null}
              {seller.phone ? <p>{seller.phone}</p> : null}
              {seller.bankAccount ? (
                <p>
                  {t("invoicing.print.bankAccount")}: {seller.bankAccount}
                </p>
              ) : null}
              {seller.iban ? (
                <p>
                  IBAN: {seller.iban}
                </p>
              ) : null}
              {seller.bic ? <p>BIC: {seller.bic}</p> : null}
            </div>
          </header>

          <section className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-[#62685f]">
                {t("invoicing.print.buyer")}
              </h2>
              <p className="mt-1 font-bold">{buyer.name}</p>
              {buyer.orgNumber ? (
                <p>
                  {t("invoicing.detail.orgNumber")}: {buyer.orgNumber}
                </p>
              ) : null}
              {partyAddressLines(buyer).map((line) => (
                <p key={line}>{line}</p>
              ))}
              {buyer.email ? <p>{buyer.email}</p> : null}
              {buyer.phone ? <p>{buyer.phone}</p> : null}
            </div>
            <dl className="space-y-1">
              {snapshot.contactName ? (
                <div>
                  <dt className="inline font-bold">{t("invoicing.detail.contact")}: </dt>
                  <dd className="inline">{snapshot.contactName}</dd>
                </div>
              ) : null}
              {snapshot.kid ? (
                <div>
                  <dt className="inline font-bold">{t("invoicing.print.kid")}: </dt>
                  <dd className="inline font-mono">{snapshot.kid}</dd>
                </div>
              ) : null}
              {hasReferences ? (
                <div className="space-y-0.5">
                  {references.quoteNumber ? (
                    <p>
                      {t("invoicing.print.quote")}: {references.quoteNumber}
                    </p>
                  ) : null}
                  {references.orderNumber ? (
                    <p>
                      {t("invoicing.print.order")}: {references.orderNumber}
                    </p>
                  ) : null}
                  {references.workOrderReference ? (
                    <p>
                      {t("invoicing.print.workOrder")}: {references.workOrderReference}
                    </p>
                  ) : null}
                  {references.reportNumber ? (
                    <p>
                      {t("invoicing.print.report")}: {references.reportNumber}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {currency !== "NOK" ? (
                <p>
                  {t("invoicing.form.currency")}: {currency} · {t("invoicing.form.exchangeRate")}:{" "}
                  {snapshot.exchangeRate}
                </p>
              ) : null}
            </dl>
          </section>

          <table className="mt-6 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#101310] text-xs uppercase text-[#62685f]">
                <th className="pb-2">{t("invoicing.lines.description")}</th>
                <th className="pb-2 text-right">{t("invoicing.lines.quantity")}</th>
                <th className="pb-2 text-right">{t("invoicing.lines.unitPrice")}</th>
                <th className="pb-2 text-right">{t("invoicing.lines.discountAmount")}</th>
                <th className="pb-2 text-right">{t("invoicing.lines.vatRate")}</th>
                <th className="pb-2 text-right">{t("invoicing.lines.total")}</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.lines.map((line, index) => (
                <tr key={`${index}-${line.description}`} className="border-b border-[#dedcd1]">
                  <td className="py-2">
                    <span>{line.description}</span>
                    {line.vatCode ? (
                      <span className="block text-xs text-[#62685f]">
                        {t("invoicing.print.vatCode")}: {line.vatCode}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-right">
                    {line.quantity} {line.unit}
                  </td>
                  <td className="py-2 text-right">{formatAmount(line.unitPrice, currency)}</td>
                  <td className="py-2 text-right">
                    {Number(line.lineDiscount) > 0
                      ? formatAmount(line.lineDiscount, currency)
                      : "–"}
                  </td>
                  <td className="py-2 text-right">{line.vatRate} %</td>
                  <td className="py-2 text-right">{formatAmount(line.lineTotal, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="ml-auto mt-4 max-w-xs space-y-1 text-sm">
            <div className="flex justify-between">
              <dt>{t("invoicing.detail.subtotal")}</dt>
              <dd>{formatAmount(snapshot.subtotal, currency)}</dd>
            </div>
            {Number(snapshot.discountTotal) > 0 ? (
              <div className="flex justify-between">
                <dt>{t("invoicing.print.discountTotal")}</dt>
                <dd>{formatAmount(snapshot.discountTotal, currency)}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt>{t("invoicing.detail.vat")}</dt>
              <dd>{formatAmount(snapshot.vatTotal, currency)}</dd>
            </div>
            <div className="flex justify-between border-t border-[#101310] pt-1 text-base font-black">
              <dt>{t("invoicing.detail.total")}</dt>
              <dd>{formatAmount(snapshot.total, currency)}</dd>
            </div>
            {currency !== "NOK" ? (
              <div className="flex justify-between">
                <dt>{t("invoicing.print.totalNok")}</dt>
                <dd>{formatAmount(snapshot.totalNok, "NOK")}</dd>
              </div>
            ) : null}
          </dl>

          {snapshot.vatBreakdown.length > 0 ? (
            <section className="mt-6">
              <h2 className="border-b border-[#101310] pb-1 text-xs font-bold uppercase tracking-[0.12em] text-[#62685f]">
                {t("invoicing.print.vatBreakdown")}
              </h2>
              <table className="mt-2 w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase text-[#62685f]">
                    <th className="py-1">{t("invoicing.lines.vatRate")}</th>
                    <th className="py-1 text-right">{t("invoicing.print.taxable")}</th>
                    <th className="py-1 text-right">{t("invoicing.detail.vat")}</th>
                    <th className="py-1 text-right">{t("invoicing.print.vatCode")}</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.vatBreakdown.map((entry) => (
                    <tr key={entry.vatRate} className="border-b border-[#dedcd1]">
                      <td className="py-1">{entry.vatRate} %</td>
                      <td className="py-1 text-right">
                        {formatAmount(entry.taxableAmount, currency)}
                      </td>
                      <td className="py-1 text-right">
                        {formatAmount(entry.vatAmount, currency)}
                      </td>
                      <td className="py-1 text-right">{entry.vatCode ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          {isCredit && snapshot.creditNote?.reason ? (
            <p className="mt-4 rounded-xl border border-[#dedcd1] p-3 text-sm">
              <strong>{t("invoicing.detail.creditReason")}:</strong> {snapshot.creditNote.reason}
            </p>
          ) : null}

          <footer className="mt-8 border-t border-[#dedcd1] pt-3 text-xs leading-5 text-[#62685f]">
            <p className="font-bold text-[#101310]">{t("invoicing.print.paymentTitle")}</p>
            <p>
              {t("invoicing.print.paymentHint", {
                reference: snapshot.kid || snapshot.documentNumber,
              })}
            </p>
            {snapshot.notes ? (
              <p className="mt-2 whitespace-pre-wrap">{snapshot.notes}</p>
            ) : null}
          </footer>
        </article>
      </div>
    </div>
  );
}
