import Link from "next/link";
import Icon from "@/components/icons";
import EmptyState from "@/components/EmptyState";
import SectionCard from "@/components/SectionCard";
import StatusBadge from "@/components/StatusBadge";
import { buttonClassName } from "@/components/ui/Button";
import { getLocale, getTranslations } from "next-intl/server";
import { formatDateLocalized } from "@/lib/dates";
import { markdownToPlainText } from "@/lib/markdown";
import type { CustomerDetailData } from "@/server/customers";
import { CUSTOMER_INSET, CUSTOMER_LINK, CUSTOMER_MUTED } from "./customerStyles";

type OrdersTabProps = {
  customerId: string;
  canCreateWorkOrders: boolean;
  totalOrders: number;
  visibleWorkOrders: CustomerDetailData["visibleWorkOrders"];
  orderTotalPages: number;
  orderPage: number;
  pageSize: number;
};

export default async function CustomerOrdersTab({
  customerId,
  canCreateWorkOrders,
  totalOrders,
  visibleWorkOrders,
  orderTotalPages,
  orderPage,
  pageSize,
}: OrdersTabProps) {
  const t = await getTranslations("common");
  const locale = await getLocale();

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <Icon name="folder" className="h-5 w-5 shrink-0" />
          {t("customers.orders.title")}
        </span>
      }
      description={t("customers.orders.description")}
      action={
        canCreateWorkOrders ? (
          <Link
            href={`/oppdrag/ny?customerId=${customerId}`}
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            <Icon name="plus" className="h-4 w-4 shrink-0" />
            {t("customers.orders.newOrder")}
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {totalOrders === 0 ? (
          <EmptyState
            variant="plain"
            title={t("customers.orders.emptyTitle")}
            description={t("customers.orders.emptyDescription")}
          />
        ) : (
          <div className="space-y-2">
            {visibleWorkOrders.map((wo) => (
              <Link
                key={wo.id}
                href={`/oppdrag/${wo.id}`}
                className={`${CUSTOMER_INSET} block p-3 transition hover:border-[var(--ink,#101310)] hover:bg-[var(--surface,#fffdf8)]`}
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <h3 className="type-ui text-[var(--ink,#101310)]">
                      {wo.title}
                    </h3>
                    <p
                      className={`type-meta mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${CUSTOMER_MUTED}`}
                    >
                      {t("customers.orders.scheduled", {
                        date: formatDateLocalized(
                          wo.scheduledFor,
                          locale,
                          undefined,
                          t("customers.overview.noDate"),
                        ),
                      })}
                      {wo._count.reports > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <Icon
                            name="clipboard"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          {t("customers.orders.reportsDone", {
                            count: wo._count.reports,
                          })}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <StatusBadge status={wo.status} />
                </div>

                {wo.description && (
                  <p className="type-meta mt-2 line-clamp-2 rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-2 text-[var(--ink,#101310)]">
                    {markdownToPlainText(wo.description)}
                  </p>
                )}

                <div
                  className={`type-meta mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line,#dedcd1)] pt-2 ${CUSTOMER_MUTED}`}
                >
                  <span className="min-w-0">
                    <strong className="font-bold text-[var(--ink,#101310)]">
                      {t("customers.orders.technicians")}
                    </strong>{" "}
                    {wo.technicians.length > 0
                      ? wo.technicians
                          .map((technician) => technician.name)
                          .join(", ")
                      : t("customers.orders.unassigned")}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold text-[var(--ink,#101310)]">
                    {t("customers.orders.viewDetails")}
                    <Icon name="arrowRight" className="h-3.5 w-3.5 shrink-0" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}

        {orderTotalPages > 1 && (
          <div className="type-ui flex flex-wrap items-center justify-center gap-3 border-t border-[var(--line,#dedcd1)] pt-3">
            {orderPage > 1 && (
              <Link
                href={`?tab=oppdrag&side=${orderPage - 1}`}
                className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
              >
                <Icon name="arrowRight" className="h-3.5 w-3.5 rotate-180" />
                {t("customers.orders.previous")}
              </Link>
            )}
            <span className={`type-tabular ${CUSTOMER_MUTED}`}>
              {t("customers.orders.showing", {
                from: (orderPage - 1) * pageSize + 1,
                to: Math.min(orderPage * pageSize, totalOrders),
                total: totalOrders,
              })}
            </span>
            {orderPage < orderTotalPages && (
              <Link
                href={`?tab=oppdrag&side=${orderPage + 1}`}
                className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
              >
                {t("customers.orders.next")}
                <Icon name="arrowRight" className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        )}
      </div>
    </SectionCard>
  );
}
