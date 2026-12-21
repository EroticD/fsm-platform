import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import PortalShell from "@/components/portal/PortalShell";
import Pagination, { paginationLabels } from "@/components/Pagination";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import StatusBadge from "@/components/StatusBadge";
import { buttonClassName } from "@/components/ui/Button";
import { brandInset } from "@/components/ui/brandStyles";
import {
  portalLink,
  portalPageTitle,
} from "@/components/portal/portalStyles";
import { requireModulePage } from "@/lib/module-guards";
import { formatDateLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { paymentProviderInfo } from "@/lib/payments/provider";
import { parsePage } from "@/lib/pagination";
import { getPortalInvoices } from "@/server/invoices";
import { PortalNoAccess, loadPortalPage } from "../portal-page";

export default async function PortalInvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string }>;
}) {
  await requireModulePage("invoicing");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const result = await getPortalInvoices(context.user, { page: parsePage(params.side) });
  const paymentsEnabled = paymentProviderInfo();

  return (
    <PortalShell
      active="oversikt"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>{t("portal.invoices.title")}</h2>
          <p className="type-meta mt-1 text-muted">{t("portal.invoices.intro")}</p>
        </div>

        {!result.ok ? (
          <p className="type-meta text-muted">{t("portal.invoices.forbidden")}</p>
        ) : result.data.invoices.length === 0 ? (
          <EmptyState variant="plain" title={t("portal.invoices.empty")} />
        ) : (
          <ul className="space-y-3">
            {result.data.invoices.map((invoice) => (
              <li key={invoice.id} className={`${brandInset} min-w-0 p-3`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      href={`/kundeportal/faktura/${invoice.id}`}
                      className={`type-ui break-words ${portalLink}`}
                    >
                      {invoice.invoiceNumber ?? t("invoicing.list.draftNumber")}
                    </Link>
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
                <dl className="type-meta mt-2 grid gap-1 text-muted sm:grid-cols-3">
                  <div className="flex gap-1">
                    <dt className="font-bold text-ink">{t("portal.invoices.total")}:</dt>
                    <dd className="tabular-nums">{formatAmount(invoice.total, invoice.currency)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-bold text-ink">{t("portal.invoices.paid")}:</dt>
                    <dd className="tabular-nums">{formatAmount(invoice.paidTotal, invoice.currency)}</dd>
                  </div>
                  <div className="flex gap-1">
                    <dt className="font-bold text-ink">{t("portal.invoices.outstanding")}:</dt>
                    <dd className="font-bold tabular-nums text-ink">{formatAmount(invoice.outstanding, invoice.currency)}</dd>
                  </div>
                </dl>
                {paymentsEnabled.configured &&
                paymentsEnabled.provider === invoice.paymentProvider &&
                invoice.paymentLinkUrl &&
                invoice.paymentStatus === "PENDING" &&
                Number(invoice.outstanding.toString()) > 0 ? (
                  <a
                    href={invoice.paymentLinkUrl}
                    className={`mt-2 ${buttonClassName({ variant: "secondary", size: "sm" })}`}
                  >
                    {t("portal.invoices.pay")}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {result.ok ? (
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            hrefFor={(page) => `/kundeportal/faktura${page > 1 ? `?side=${page}` : ""}`}
            labels={paginationLabels(t)}
            className="pt-3"
          />
        ) : null}
        <p className="type-meta border-t border-line pt-3 text-muted">
          {t("portal.invoices.manualPayment")}
        </p>
      </Card>
    </PortalShell>
  );
}
