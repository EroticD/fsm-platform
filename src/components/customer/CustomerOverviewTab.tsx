import Link from "next/link";
import Icon, { type IconName } from "@/components/icons";
import { getLocale, getTranslations } from "next-intl/server";
import GoogleMapsLink from "@/components/GoogleMapsLink";
import MarkdownView from "@/components/MarkdownView";
import EmptyState from "@/components/EmptyState";
import SectionCard from "@/components/SectionCard";
import StatusBadge from "@/components/StatusBadge";
import { formatDateLocalized } from "@/lib/dates";
import type { CustomerDetailData } from "@/server/customers";
import CustomerActivityList from "./CustomerActivityList";
import {
  CUSTOMER_CARD,
  CUSTOMER_EYEBROW,
  CUSTOMER_INSET,
  CUSTOMER_LINK,
  CUSTOMER_MUTED,
} from "./customerStyles";

type OverdueOrder = {
  id: string;
  title: string;
  scheduledFor: Date | null;
  status: string;
};

type SecondaryNumber = {
  key: string;
  icon: IconName;
  label: string;
  value: number;
  href: string;
  show: boolean;
};

type OverviewProps = {
  customer: CustomerDetailData["customer"];
  customerId: string;
  office: boolean;
  totalOrders: number;
  activeOrders: number;
  completedOrders: number;
  reportCount: number;
  nextOrder: CustomerDetailData["nextOrder"];
  portalUserCount: number;
  activePortalCount: number;
  overdueCount: number;
  overdueOrders: OverdueOrder[];
  recentOrders: CustomerDetailData["recentOrders"];
  recentActivity: CustomerDetailData["recentActivity"];
};

function SummaryStat({
  icon,
  label,
  value,
  sub,
  href,
  danger = false,
}: {
  icon: IconName;
  label: string;
  value: React.ReactNode;
  sub?: string;
  href: string;
  danger?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex min-h-16 items-center gap-2.5 rounded-card border p-2.5 transition hover:-translate-y-px hover:border-[var(--ink,#101310)] sm:gap-3 sm:p-3 ${
        danger
          ? "border-[color-mix(in_srgb,var(--risk-text,#b42318)_30%,transparent)] bg-[var(--risk-surface,#fdf4f2)]"
          : `${CUSTOMER_CARD}`
      }`}
    >
      <span
        aria-hidden="true"
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
          danger
            ? "border-[color-mix(in_srgb,var(--risk-text,#b42318)_30%,transparent)] bg-[var(--surface,#fffdf8)] text-[var(--risk-text,#b42318)]"
            : "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--ink,#101310)]"
        }`}
      >
        <Icon name={icon} className="h-4 w-4" strokeWidth={2} />
      </span>
      <span className="min-w-0">
        <span
          className={`type-title-2 block truncate type-tabular ${
            danger
              ? "text-[var(--risk-text,#b42318)]"
              : "text-[var(--ink,#101310)]"
          }`}
        >
          {value}
        </span>
        <span
          className={`type-eyebrow mt-0.5 block truncate ${
            danger
              ? "text-[var(--risk-text,#b42318)]"
              : "text-[var(--muted,#62685f)]"
          }`}
        >
          {label}
        </span>
        {sub ? (
          <span className={`type-meta mt-0.5 block truncate ${CUSTOMER_MUTED}`}>
            {sub}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

export default async function CustomerOverviewTab({
  customer,
  customerId,
  office,
  totalOrders,
  activeOrders,
  completedOrders,
  reportCount,
  nextOrder,
  portalUserCount,
  activePortalCount,
  overdueCount,
  overdueOrders,
  recentOrders,
  recentActivity,
}: OverviewProps) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const inactivePortalUsers = Math.max(0, portalUserCount - activePortalCount);

  const attentionIds = new Set<string>([
    ...overdueOrders.map((order) => order.id),
    ...(nextOrder ? [nextOrder.id] : []),
  ]);
  const otherRecentOrders = recentOrders
    .filter((order) => !attentionIds.has(order.id))
    .slice(0, 3);

  const secondaryNumbers = ([
    {
      key: "totalOrders",
      icon: "folder",
      label: t("customers.overview.totalOrders"),
      value: totalOrders,
      href: "?tab=oppdrag",
      show: totalOrders > 0,
    },
    {
      key: "completedOrders",
      icon: "check",
      label: t("customers.overview.completedOrders"),
      value: completedOrders,
      href: "?tab=oppdrag",
      show: completedOrders > 0,
    },
    {
      key: "reports",
      icon: "clipboard",
      label: t("customers.overview.reports"),
      value: reportCount,
      href: "?tab=oppdrag&vis=rapporter",
      show: reportCount > 0,
    },
    {
      key: "contracts",
      icon: "file",
      label: t("customers.overview.contracts"),
      value: customer._count.contracts,
      href: "?tab=avtaler",
      show: customer._count.contracts > 0,
    },
    {
      key: "contacts",
      icon: "user",
      label: t("customers.overview.contacts"),
      value: customer._count.contacts,
      href: "?tab=kontakter",
      show: customer._count.contacts > 0,
    },
    {
      key: "attachments",
      icon: "image",
      label: t("customers.overview.attachments"),
      value: customer._count.attachments,
      href: "?tab=vedlegg",
      show: customer._count.attachments > 0,
    },
    ...(office
      ? ([
          {
            key: "portalUsers",
            icon: "shield",
            label: t("customers.overview.portalUsers"),
            value: portalUserCount,
            href: "?tab=portal",
            show: portalUserCount > 0,
          },
        ] satisfies SecondaryNumber[])
      : []),
  ] satisfies SecondaryNumber[]).filter((entry) => entry.show);

  return (
    <div className="space-y-4">
      {/* Kompakt nøkkeltallstripe – resten er sekundære tall nederst. */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <SummaryStat
          icon="folder"
          label={t("customers.overview.openOrders")}
          value={activeOrders}
          href="?tab=oppdrag"
        />
        <SummaryStat
          icon="clock"
          label={t("customers.overview.overdue")}
          value={overdueCount}
          href="?tab=oppdrag"
          danger={overdueCount > 0}
        />
        <SummaryStat
          icon="calendar"
          label={t("customers.overview.nextVisit")}
          value={
            nextOrder
              ? formatDateLocalized(
                  nextOrder.scheduledFor,
                  locale,
                  undefined,
                  t("customers.overview.noDate"),
                )
              : t("customers.overview.none")
          }
          sub={nextOrder?.title}
          href="?tab=oppdrag"
        />
        <SummaryStat
          icon="wrench"
          label={t("customers.overview.unitsDocs")}
          value={`${customer._count.products} / ${customer._count.attachments}`}
          href="?tab=utstyr"
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        {/* Bedrift, kontaktpersoner og portalstatus */}
        <div className="min-w-0 lg:col-span-2">
          <SectionCard
            title={
              <span className="flex items-center gap-2">
                <Icon name="building" className="h-4 w-4 shrink-0" strokeWidth={2} />
                {t("customers.overview.companyInfo")}
              </span>
            }
            action={
              office ? (
                <Link
                  href={`/kunder/${customerId}/rediger`}
                  className={CUSTOMER_LINK}
                >
                  <Icon name="edit" className="h-3.5 w-3.5" />
                  {t("customers.overview.change")}
                </Link>
              ) : undefined
            }
          >
            <dl className="grid grid-cols-1 gap-x-3 gap-y-2.5 type-meta sm:grid-cols-2">
              <div className="sm:col-span-2">
                <dt className={CUSTOMER_EYEBROW}>
                  {t("customers.overview.address")}
                </dt>
                <dd className="mt-0.5 text-[var(--ink,#101310)]">
                  <GoogleMapsLink
                    address={customer.address}
                    postalCode={customer.postalCode}
                    city={customer.city}
                    label={customer.address || t("customers.overview.notProvided")}
                    className={CUSTOMER_LINK}
                  />
                  <span className={`block ${CUSTOMER_MUTED}`}>
                    {customer.postalCode || ""} {customer.city || ""}
                  </span>
                </dd>
              </div>
              <div>
                <dt className={CUSTOMER_EYEBROW}>
                  {t("customers.overview.phone")}
                </dt>
                <dd className="mt-0.5">
                  {customer.phone ? (
                    <a
                      href={`tel:${customer.phone}`}
                      className={`inline-flex items-center gap-1 ${CUSTOMER_LINK}`}
                    >
                      <Icon name="phone" className="h-3.5 w-3.5 shrink-0" />
                      {customer.phone}
                    </a>
                  ) : (
                    <span className={CUSTOMER_MUTED}>
                      {t("customers.overview.notProvided")}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className={CUSTOMER_EYEBROW}>
                  {t("customers.overview.email")}
                </dt>
                <dd className="mt-0.5">
                  {customer.email ? (
                    <a
                      href={`mailto:${customer.email}`}
                      className={`inline-flex min-w-0 items-center gap-1 break-all ${CUSTOMER_LINK}`}
                    >
                      <Icon name="mail" className="h-3.5 w-3.5 shrink-0" />
                      {customer.email}
                    </a>
                  ) : (
                    <span className={CUSTOMER_MUTED}>
                      {t("customers.overview.notProvided")}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className={CUSTOMER_EYEBROW}>
                  {t("customers.overview.department")}
                </dt>
                <dd className="mt-0.5 text-[var(--ink,#101310)]">
                  {customer.department?.name ||
                    t("customers.overview.noDepartment")}
                </dd>
              </div>
              <div>
                <dt className={CUSTOMER_EYEBROW}>
                  {t("customers.overview.responsibleTechnician")}
                </dt>
                <dd className="mt-0.5 text-[var(--ink,#101310)]">
                  {customer.responsibleTechnician?.name ||
                    t("customers.overview.noResponsible")}
                </dd>
              </div>
              {customer.notes && (
                <div className="sm:col-span-2">
                  <dt className={CUSTOMER_EYEBROW}>
                    {t("customers.overview.notes")}
                  </dt>
                  <dd className={`type-meta mt-0.5 ${CUSTOMER_MUTED}`}>
                    <MarkdownView value={customer.notes} />
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-4 border-t border-[var(--line,#dedcd1)] pt-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className={`flex items-center gap-1.5 ${CUSTOMER_EYEBROW}`}>
                  <Icon name="user" className="h-3.5 w-3.5 shrink-0" />
                  {t("customers.overview.contactsTitle")}
                </h3>
                <Link
                  href="?tab=kontakter"
                  className={`inline-flex min-h-11 items-center ${CUSTOMER_LINK}`}
                >
                  {t("customers.overview.manageContacts")}
                </Link>
              </div>
              {customer.contacts.length === 0 ? (
                <EmptyState
                  variant="plain"
                  title={t("customers.overview.noContacts")}
                />
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {customer.contacts.slice(0, 3).map((contact) => (
                    <li
                      key={contact.id}
                      className={`${CUSTOMER_INSET} px-2.5 py-1.5`}
                    >
                      <p className="type-ui text-[var(--ink,#101310)]">
                        {contact.name}
                        {contact.role ? (
                          <span className={`type-meta font-normal ${CUSTOMER_MUTED}`}>
                            {" "}
                            · {contact.role}
                          </span>
                        ) : null}
                      </p>
                      {(contact.phone || contact.email) && (
                        <p
                          className={`type-meta mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 truncate ${CUSTOMER_MUTED}`}
                        >
                          {contact.phone && (
                            <a
                              href={`tel:${contact.phone}`}
                              className={`inline-flex items-center gap-1 ${CUSTOMER_LINK}`}
                            >
                              <Icon
                                name="phone"
                                className="h-3 w-3 shrink-0"
                              />
                              {contact.phone}
                            </a>
                          )}
                          {contact.email && (
                            <a
                              href={`mailto:${contact.email}`}
                              className={`inline-flex min-w-0 items-center gap-1 truncate ${CUSTOMER_LINK}`}
                            >
                              <Icon name="mail" className="h-3 w-3 shrink-0" />
                              {contact.email}
                            </a>
                          )}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {office && (
              <div className={`${CUSTOMER_INSET} mt-3 p-3`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className={`flex items-center gap-1.5 ${CUSTOMER_EYEBROW}`}>
                    <Icon name="shield" className="h-3.5 w-3.5 shrink-0" />
                    {t("customers.overview.portalStatus")}
                  </h3>
                  <Link
                    href="?tab=portal"
                    className={`inline-flex min-h-11 items-center ${CUSTOMER_LINK}`}
                  >
                    {t("customers.overview.managePortal")}
                  </Link>
                </div>
                <p className="type-ui mt-1 text-[var(--ink,#101310)]">
                  {portalUserCount === 0
                    ? t("customers.overview.portalNone")
                    : t("customers.overview.portalActive", {
                        count: portalUserCount,
                      })}
                </p>
                {inactivePortalUsers > 0 && (
                  <p className={`type-meta ${CUSTOMER_MUTED}`}>
                    {t("customers.overview.portalInactive", {
                      count: inactivePortalUsers,
                    })}
                  </p>
                )}
              </div>
            )}
          </SectionCard>
        </div>

        {/* Forfalt og kommende arbeid */}
        <div className="min-w-0 space-y-4 lg:col-span-3">
          <SectionCard
            title={
              <span className="flex items-center gap-2">
                <Icon name="clock" className="h-4 w-4 shrink-0" strokeWidth={2} />
                {t("customers.overview.overdueWork")}
              </span>
            }
            description={
              overdueCount > 0
                ? t("customers.overview.overdueCount", {
                    count: overdueCount,
                  })
                : t("customers.overview.noOverdue")
            }
            action={
              <Link
                href="?tab=oppdrag"
                className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
              >
                {t("customers.overview.seeAll", { count: totalOrders })}
                <Icon name="arrowRight" className="h-3.5 w-3.5" />
              </Link>
            }
          >
            {overdueCount === 0 && !nextOrder ? (
              <EmptyState
                variant="plain"
                title={t("customers.overview.noOverdueOrUpcoming")}
              />
            ) : (
              <div className="space-y-2">
                {overdueOrders.map((order) => (
                  <Link
                    key={order.id}
                    href={`/oppdrag/${order.id}`}
                    className="block rounded-xl border border-[color-mix(in_srgb,var(--risk-text,#b42318)_30%,transparent)] bg-[var(--risk-surface,#fdf4f2)] p-2.5 transition hover:border-[var(--risk-text,#b42318)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-ui truncate text-[var(--risk-text,#b42318)]">
                        {order.title}
                      </span>
                      <StatusBadge status={order.status} />
                    </div>
                    <p className="type-meta mt-1 flex items-center gap-1.5 font-bold text-[var(--risk-text,#b42318)]">
                      <Icon name="clock" className="h-3.5 w-3.5 shrink-0" />
                      {t("customers.overview.overdueDate", {
                        date: formatDateLocalized(
                          order.scheduledFor,
                          locale,
                          undefined,
                          t("customers.overview.noDate"),
                        ),
                      })}
                    </p>
                  </Link>
                ))}

                {nextOrder && (
                  <Link
                    href={`/oppdrag/${nextOrder.id}`}
                    className="block rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--surface,#fffdf8)] p-2.5 transition hover:border-[var(--ink,#101310)] hover:border-l-[var(--signal,#d8ff3e)]"
                  >
                    <p className={`type-eyebrow ${CUSTOMER_MUTED}`}>
                      {t("customers.overview.nextVisit")}
                    </p>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="type-ui truncate text-[var(--ink,#101310)]">
                        {nextOrder.title}
                      </span>
                      <StatusBadge status={nextOrder.status} />
                    </div>
                    <p className="type-meta mt-1 flex items-center gap-1.5 font-bold text-[var(--ink,#101310)]">
                      <Icon name="calendar" className="h-3.5 w-3.5 shrink-0" />
                      {t("customers.overview.nextVisitDate", {
                        date: formatDateLocalized(
                          nextOrder.scheduledFor,
                          locale,
                          undefined,
                          t("customers.overview.noDate"),
                        ),
                      })}
                    </p>
                  </Link>
                )}

                {overdueCount > overdueOrders.length && (
                  <Link
                    href="?tab=oppdrag"
                    className={`flex min-h-11 items-center justify-center gap-1 ${CUSTOMER_LINK}`}
                  >
                    {t("customers.overview.seeAll", {
                      count: overdueCount,
                    })}
                    <Icon name="arrowRight" className="h-3.5 w-3.5 shrink-0" />
                  </Link>
                )}
              </div>
            )}
          </SectionCard>

          {otherRecentOrders.length > 0 && (
            <SectionCard
              title={
                <span className="flex items-center gap-2">
                  <Icon name="folder" className="h-4 w-4 shrink-0" strokeWidth={2} />
                  {t("customers.overview.recentOrders")}
                </span>
              }
              action={
                <Link
                  href="?tab=oppdrag"
                  className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
                >
                  {t("customers.overview.seeAll", { count: totalOrders })}
                  <Icon name="arrowRight" className="h-3.5 w-3.5" />
                </Link>
              }
            >
              <div className="space-y-2">
                {otherRecentOrders.map((order) => (
                  <Link
                    key={order.id}
                    href={`/oppdrag/${order.id}`}
                    className={`${CUSTOMER_INSET} block p-2.5 transition hover:border-[var(--ink,#101310)]`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-ui truncate text-[var(--ink,#101310)]">
                        {order.title}
                      </span>
                      <StatusBadge status={order.status} />
                    </div>
                    <p
                      className={`type-meta mt-1 flex flex-wrap items-center gap-x-2 ${CUSTOMER_MUTED}`}
                    >
                      {formatDateLocalized(
                        order.scheduledFor,
                        locale,
                        undefined,
                        t("customers.overview.noDate"),
                      )}
                      {order._count.reports > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <Icon
                            name="clipboard"
                            className="h-3.5 w-3.5 shrink-0"
                          />
                          {t("customers.overview.checklists", {
                            count: order._count.reports,
                          })}
                        </span>
                      ) : null}
                    </p>
                  </Link>
                ))}
              </div>
            </SectionCard>
          )}
        </div>
      </div>

      {/* Aktivitetsstrømmen ligger over de sekundære tallene. */}
      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Icon name="clipboard" className="h-4 w-4 shrink-0" strokeWidth={2} />
            {t("customers.overview.recentActivity")}
          </span>
        }
        action={
          <Link
            href="?tab=aktivitet"
            className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
          >
            {t("customers.overview.seeAllActivity")}
            <Icon name="arrowRight" className="h-3.5 w-3.5" />
          </Link>
        }
      >
        <CustomerActivityList
          items={recentActivity}
          emptyLabel={t("customers.overview.noActivity")}
          showKind={false}
        />
      </SectionCard>

      {secondaryNumbers.length > 0 && (
        <section aria-label={t("customers.overview.moreNumbers")}>
          <h2 className={`mb-2 ${CUSTOMER_EYEBROW}`}>
            {t("customers.overview.moreNumbers")}
          </h2>
          <div className="flex flex-wrap gap-2">
            {secondaryNumbers.map((entry) => (
              <Link
                key={entry.key}
                href={entry.href}
                className="type-meta inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 font-bold text-[var(--ink,#101310)] transition hover:border-[var(--ink,#101310)] hover:bg-[var(--paper,#f2efe6)]"
              >
                <Icon
                  name={entry.icon}
                  className="h-3.5 w-3.5 shrink-0"
                  strokeWidth={2}
                />
                <span>{entry.label}</span>
                <span className="type-tabular font-bold">{entry.value}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
