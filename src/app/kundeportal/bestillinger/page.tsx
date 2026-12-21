import { getTranslations } from "next-intl/server";
import { addDaysUtc, parseDateOnly, toDateOnly, todayInOslo } from "@/lib/dates";
import { parsePage } from "@/lib/pagination";
import Pagination, { paginationLabels } from "@/components/Pagination";
import PortalShell from "@/components/portal/PortalShell";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import { Field, Input } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { brandInset } from "@/components/ui/brandStyles";
import {
  portalCardTitle,
  portalPageTitle,
  successNotice,
} from "@/components/portal/portalStyles";
import prisma from "@/lib/prisma";
import {
  BOOKING_MIN_LEAD_HOURS,
  PORTAL_BOOKING_PAGE_SIZE,
  getPortalBookingRequests,
  type PortalBookingPage,
} from "@/server/portal";
import { getPortalSites } from "@/server/portal-expansion";
import BookingForm from "../BookingForm";
import BookingRequests from "../BookingRequests";
import { minimumBookingStart } from "../booking-window";
import {
  createPortalSiteAction,
  deletePortalSiteAction,
  setPortalPrimarySiteAction,
  updatePortalSiteAction,
} from "../portal-expansion-actions";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { requireModulePage } from "@/lib/module-guards";

export default async function PortalBookingsPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string; feil?: string; lagret?: string }>;
}) {
  await requireModulePage("booking");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const params = await searchParams;
  const page = parsePage(params.side);
  const canManageSites = context.access.capabilities.canBook;

  const [bookingsResult, sitesResult, products] = await Promise.all([
    getPortalBookingRequests(context.user, { page }),
    getPortalSites(context.user),
    context.access.capabilities.canViewEquipment
      ? prisma.product.findMany({
          where: { customerId: context.access.customerId },
          orderBy: { model: "asc" },
          take: 100,
          select: { id: true, model: true, serialNumber: true },
        })
      : Promise.resolve([]),
  ]);

  const bookingHistory: PortalBookingPage = bookingsResult.ok
    ? bookingsResult.data
    : { items: [], total: 0, page: 1, totalPages: 1 };
  const sites = sitesResult.ok ? sitesResult.data : [];
  const minimumStart = minimumBookingStart(BOOKING_MIN_LEAD_HOURS);
  const today = todayInOslo();
  const horizonEnd = toDateOnly(
    addDaysUtc(parseDateOnly(today) ?? new Date(), 60),
  );
  const summary =
    bookingHistory.total > 0
      ? t("portal.pagination.showing", {
          from: (bookingHistory.page - 1) * PORTAL_BOOKING_PAGE_SIZE + 1,
          to: Math.min(
            bookingHistory.page * PORTAL_BOOKING_PAGE_SIZE,
            bookingHistory.total,
          ),
          total: bookingHistory.total,
        })
      : undefined;

  return (
    <PortalShell
      active="bestillinger"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>{t("portal.booking.title")}</h2>
          <p className="type-meta mt-1 text-muted">
            {context.access.capabilities.canBook
              ? t("portal.booking.desc")
              : t("portal.expansion.booking.forbidden")}
          </p>
        </div>

        {context.access.capabilities.canBook ? (
          <div className="mt-4">
            <BookingForm
              minDate={minimumStart.date}
              horizonEnd={horizonEnd}
              defaultContactName={context.user.name ?? ""}
              defaultContactPhone={context.customer.phone ?? ""}
              equipment={products.map((product) => ({
                id: product.id,
                label: product.serialNumber
                  ? `${product.model} · SN ${product.serialNumber}`
                  : product.model,
              }))}
              sites={sites}
            />
          </div>
        ) : null}

        <div className="mt-6">
          <BookingRequests
            bookings={bookingHistory.items}
            minDate={minimumStart.date}
            minLeadHours={BOOKING_MIN_LEAD_HOURS}
            horizonEnd={horizonEnd}
            sites={sites}
            summary={summary}
          />
        </div>
        <Pagination
          page={bookingHistory.page}
          totalPages={bookingHistory.totalPages}
          hrefFor={(target) =>
            `/kundeportal/bestillinger${target > 1 ? `?side=${target}` : ""}`
          }
          labels={paginationLabels(t)}
          className="pt-3"
        />
      </Card>

      {canManageSites && (
        <Card
          as="section"
          id="steder"
          className="scroll-mt-24 space-y-4 p-4 sm:p-5"
        >
          <div>
            <h2 className={portalCardTitle}>
              {t("portal.expansion.sites.title")}
            </h2>
            <p className="type-meta mt-1 text-muted">
              {t("portal.expansion.sites.description")}
            </p>
          </div>

          {params.feil && (
            <ErrorBanner message={t("portal.expansion.sites.error")} />
          )}
          {params.lagret && (
            <p role="status" className={successNotice}>
              {t("portal.expansion.sites.saved")}
            </p>
          )}

          <form
            action={createPortalSiteAction}
            className={`${brandInset} space-y-3 p-3`}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                id="portal-site-name"
                label={t("portal.expansion.sites.name")}
                required
              >
                <Input
                  id="portal-site-name"
                  name="name"
                  required
                  maxLength={200}
                />
              </Field>
              <Field
                id="portal-site-address"
                label={t("portal.expansion.sites.address")}
              >
                <Input
                  id="portal-site-address"
                  name="address"
                  maxLength={200}
                />
              </Field>
              <Field
                id="portal-site-postal"
                label={t("portal.expansion.sites.postalCode")}
              >
                <Input
                  id="portal-site-postal"
                  name="postalCode"
                  maxLength={20}
                />
              </Field>
              <Field
                id="portal-site-city"
                label={t("portal.expansion.sites.city")}
              >
                <Input
                  id="portal-site-city"
                  name="city"
                  maxLength={100}
                />
              </Field>
            </div>
            <label className="type-ui flex min-h-11 items-center gap-2 text-ink">
              <input type="checkbox" name="isPrimary" value="true" className="h-4 w-4" />
              {t("portal.expansion.sites.setPrimary")}
            </label>
            <button type="submit" className={buttonClassName()}>
              {t("portal.expansion.sites.add")}
            </button>
          </form>

          {sites.length === 0 ? (
            <EmptyState
              variant="plain"
              title={t("portal.expansion.sites.empty")}
            />
          ) : (
            <div className="space-y-2">
              {sites.map((site) => {
                const addressLine = [site.address, site.postalCode, site.city]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <div key={site.id} className={`${brandInset} p-3`}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="type-ui text-ink">
                          {site.name}
                          {site.isPrimary ? ` · ${t("portal.expansion.sites.primary")}` : ""}
                        </p>
                        <p className="type-meta text-muted">
                          {addressLine || t("portal.expansion.sites.noAddress")}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!site.isPrimary && (
                          <form action={setPortalPrimarySiteAction}>
                            <input type="hidden" name="id" value={site.id} />
                            <button
                              type="submit"
                              className={buttonClassName({
                                variant: "secondary",
                                size: "sm",
                              })}
                            >
                              {t("portal.expansion.sites.makePrimary")}
                            </button>
                          </form>
                        )}
                        <ConfirmSubmitForm
                          action={deletePortalSiteAction}
                          confirmMessage={t("portal.expansion.sites.deleteConfirm", {
                            name: site.name,
                          })}
                          confirmLabel={t("delete")}
                          danger
                          className="inline-flex"
                        >
                          <input type="hidden" name="id" value={site.id} />
                          <button
                            type="submit"
                            className={buttonClassName({
                              variant: "danger-outline",
                              size: "sm",
                            })}
                          >
                            {t("portal.expansion.sites.delete")}
                          </button>
                        </ConfirmSubmitForm>
                      </div>
                    </div>
                    <details className="mt-2 border-t border-line pt-2">
                      <summary className="type-ui flex min-h-11 cursor-pointer list-none items-center text-ink">
                        {t("portal.expansion.sites.edit")}
                      </summary>
                      <form action={updatePortalSiteAction} className="mt-2 space-y-3">
                        <input type="hidden" name="id" value={site.id} />
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field
                            id={`portal-site-${site.id}-name`}
                            label={t("portal.expansion.sites.name")}
                            required
                          >
                            <Input
                              id={`portal-site-${site.id}-name`}
                              name="name"
                              required
                              maxLength={200}
                              defaultValue={site.name}
                            />
                          </Field>
                          <Field
                            id={`portal-site-${site.id}-address`}
                            label={t("portal.expansion.sites.address")}
                          >
                            <Input
                              id={`portal-site-${site.id}-address`}
                              name="address"
                              maxLength={200}
                              defaultValue={site.address ?? ""}
                            />
                          </Field>
                          <Field
                            id={`portal-site-${site.id}-postal`}
                            label={t("portal.expansion.sites.postalCode")}
                          >
                            <Input
                              id={`portal-site-${site.id}-postal`}
                              name="postalCode"
                              maxLength={20}
                              defaultValue={site.postalCode ?? ""}
                            />
                          </Field>
                          <Field
                            id={`portal-site-${site.id}-city`}
                            label={t("portal.expansion.sites.city")}
                          >
                            <Input
                              id={`portal-site-${site.id}-city`}
                              name="city"
                              maxLength={100}
                              defaultValue={site.city ?? ""}
                            />
                          </Field>
                        </div>
                        <button
                          type="submit"
                          className={buttonClassName({ variant: "secondary" })}
                        >
                          {t("portal.expansion.sites.save")}
                        </button>
                      </form>
                    </details>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </PortalShell>
  );
}
