import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import PortalShell from "@/components/portal/PortalShell";
import Card from "@/components/ui/Card";
import StatusBadge from "@/components/StatusBadge";
import Icon from "@/components/icons";
import { buttonClassName } from "@/components/ui/Button";
import { brandInset } from "@/components/ui/brandStyles";
import { portalPageTitle } from "@/components/portal/portalStyles";
import { requireModulePage } from "@/lib/module-guards";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { paymentProviderInfo } from "@/lib/payments/provider";
import { getPortalInvoice } from "@/server/invoices";
import { PortalNoAccess, loadPortalPage } from "../../portal-page";

export default async function PortalInvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireModulePage("invoicing");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const { id } = await params;
  const result = await getPortalInvoice(context.user, id);
  if (!result.ok) notFound();
  const invoice = result.data;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const paymentInfo = paymentProviderInfo();
  const canPay =
    paymentInfo.configured &&
    paymentInfo.provider === invoice.paymentProvider &&
    Boolean(invoice.paymentLinkUrl) &&
    invoice.paymentStatus === "PENDING" &&
    Number(invoice.outstanding.toString()) > 0;
  const invoiceLabel = invoice.invoiceNumber ?? t("invoicing.list.draftNumber");

  return (
    <PortalShell active="oversikt" customer={context.customer} userName={context.user.name ?? context.user.email ?? ""}>
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className={`${portalPageTitle} break-words`}>
              {invoiceLabel}
            </h2>
            <p className="type-meta text-muted">
              {invoice.issueDate ? formatDateLocalized(invoice.issueDate, locale) : t("invoicing.list.noDate")}
              {invoice.dueDate ? ` · ${t("invoicing.list.due", { date: formatDateLocalized(invoice.dueDate, locale) })}` : ""}
            </p>
          </div>
          <StatusBadge
            status={invoice.status}
            label={t(`invoicing.status.${invoice.status}`)}
          />
        </div>

        <div className={`${brandInset} overflow-x-auto`}>
          <table className="office-table" aria-label={invoiceLabel}>
            <caption className="sr-only">{invoiceLabel}</caption>
            <thead>
              <tr>
                <th scope="col">{t("invoicing.lines.description")}</th>
                <th scope="col" className="text-right">{t("invoicing.lines.quantity")}</th>
                <th scope="col" className="text-right">{t("invoicing.lines.total")}</th>
              </tr>
            </thead>
            <tbody>
              {invoice.lines.map((line) => (
                <tr key={line.id}>
                  <td>{line.description}</td>
                  <td className="text-right tabular-nums">{line.quantity.toFixed(2)} {line.unit}</td>
                  <td className="text-right font-bold tabular-nums">{formatAmount(line.lineTotal, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <dl className="type-ui ml-auto max-w-xs space-y-1">
          <div className="flex justify-between"><dt>{t("invoicing.detail.subtotal")}</dt><dd className="tabular-nums">{formatAmount(invoice.subtotal, invoice.currency)}</dd></div>
          <div className="flex justify-between"><dt>{t("invoicing.detail.vat")}</dt><dd className="tabular-nums">{formatAmount(invoice.vatTotal, invoice.currency)}</dd></div>
          <div className="flex justify-between border-t border-ink pt-1 font-bold"><dt>{t("invoicing.detail.total")}</dt><dd className="tabular-nums">{formatAmount(invoice.total, invoice.currency)}</dd></div>
          <div className="flex justify-between"><dt>{t("invoicing.detail.paid")}</dt><dd className="tabular-nums">{formatAmount(invoice.paidTotal, invoice.currency)}</dd></div>
          <div className="flex justify-between"><dt>{t("invoicing.detail.credited")}</dt><dd className="tabular-nums">{formatAmount(invoice.creditedTotal, invoice.currency)}</dd></div>
          <div className="type-title-3 flex justify-between"><dt>{t("invoicing.detail.outstanding")}</dt><dd className="tabular-nums">{formatAmount(invoice.outstanding, invoice.currency)}</dd></div>
        </dl>

        {canPay && invoice.paymentLinkUrl ? (
          <div className="rounded-xl border border-ink p-3">
            <a href={invoice.paymentLinkUrl} className={buttonClassName()}>
              {t("portal.invoices.pay")}
            </a>
            <p className="type-meta mt-2 text-muted">
              {t("portal.invoices.payHint")}
            </p>
          </div>
        ) : null}
        <p className="type-meta rounded-xl bg-paper p-3 text-muted">
          {canPay
            ? t("portal.invoices.paymentPending")
            : t("portal.invoices.manualPayment", { reference: invoice.invoiceNumber ?? invoice.id })}
        </p>
        {invoice.notes ? <p className="text-sm whitespace-pre-wrap text-ink">{invoice.notes}</p> : null}
        <div className="pt-1">
          <Link
            href="/kundeportal/faktura"
            className={buttonClassName({ variant: "ghost", size: "sm" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("portal.invoices.back")}
          </Link>
        </div>
      </Card>
    </PortalShell>
  );
}
