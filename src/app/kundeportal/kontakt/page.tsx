import { getTranslations } from "next-intl/server";
import prisma from "@/lib/prisma";
import PortalShell from "@/components/portal/PortalShell";
import ContactUpdateForm from "@/components/portal/ContactUpdateForm";
import Card from "@/components/ui/Card";
import Icon from "@/components/icons";
import { brandInset } from "@/components/ui/brandStyles";
import {
  portalEyebrow,
  portalLink,
  portalPageTitle,
} from "@/components/portal/portalStyles";
import { getPortalSites } from "@/server/portal-expansion";
import { PortalNoAccess, loadPortalPage } from "../portal-page";

export default async function PortalContactPage() {
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");

  const [customer, sitesResult] = await Promise.all([
    prisma.customer.findFirst({
      where: { id: context.access.customerId, deletedAt: null },
      select: {
        address: true,
        postalCode: true,
        city: true,
        phone: true,
        email: true,
        department: {
          select: {
            name: true,
            address: true,
            postalCode: true,
            city: true,
            phone: true,
            email: true,
          },
        },
        responsibleTechnician: {
          select: { name: true, phone: true, email: true },
        },
      },
    }),
    getPortalSites(context.user),
  ]);
  const sites = sitesResult.ok ? sitesResult.data : [];

  return (
    <PortalShell
      active="kontakt"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <h2 className={portalPageTitle}>{t("portal.contact.title")}</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className={`${brandInset} min-w-0 p-3`}>
            <p className={portalEyebrow}>
              {customer?.department
                ? t("portal.contact.department")
                : t("portal.contact.company")}
            </p>
            <p className="type-ui break-words text-ink">
              {customer?.department?.name || context.customer.name}
            </p>
            <p className="type-meta mt-1 break-words text-muted">
              {customer?.department?.address ||
                customer?.address ||
                t("portal.contact.notProvided")}
              {customer?.department?.postalCode || customer?.postalCode
                ? `, ${customer?.department?.postalCode || customer?.postalCode}`
                : ""}
              {customer?.department?.city || customer?.city
                ? ` ${customer?.department?.city || customer?.city}`
                : ""}
            </p>
            {(customer?.department?.phone || customer?.phone) && (
              <p className="type-meta mt-1 flex items-center gap-1.5">
                <Icon name="phone" className="h-4 w-4 shrink-0" />
                <a
                  href={`tel:${customer?.department?.phone || customer?.phone}`}
                  className={portalLink}
                >
                  {customer?.department?.phone || customer?.phone}
                </a>
              </p>
            )}
            {(customer?.department?.email || customer?.email) && (
              <p className="type-meta flex items-center gap-1.5">
                <Icon name="mail" className="h-4 w-4 shrink-0" />
                <a
                  href={`mailto:${customer?.department?.email || customer?.email}`}
                  className={`min-w-0 break-words ${portalLink}`}
                >
                  {customer?.department?.email || customer?.email}
                </a>
              </p>
            )}
          </div>

          <div className={`${brandInset} min-w-0 p-3`}>
            <p className={portalEyebrow}>
              {t("portal.contact.responsible")}
            </p>
            {customer?.responsibleTechnician ? (
              <>
                <p className="type-ui text-ink">
                  {customer.responsibleTechnician.name}
                </p>
                {customer.responsibleTechnician.phone && (
                  <p className="type-meta mt-1 flex items-center gap-1.5">
                    <Icon name="phone" className="h-4 w-4 shrink-0" />
                    <a
                      href={`tel:${customer.responsibleTechnician.phone}`}
                      className={portalLink}
                    >
                      {customer.responsibleTechnician.phone}
                    </a>
                  </p>
                )}
                {customer.responsibleTechnician.email && (
                  <p className="type-meta flex items-center gap-1.5">
                    <Icon name="mail" className="h-4 w-4 shrink-0" />
                    <a
                      href={`mailto:${customer.responsibleTechnician.email}`}
                      className={`min-w-0 break-words ${portalLink}`}
                    >
                      {customer.responsibleTechnician.email}
                    </a>
                  </p>
                )}
              </>
            ) : (
              <p className="type-meta text-muted">
                {t("portal.contact.noResponsible")}
              </p>
            )}
          </div>
        </div>

        <div>
          <h3 className={portalEyebrow}>
            {t("portal.expansion.contact.sitesTitle")}
          </h3>
          {sites.length === 0 ? (
            <p className="type-meta mt-2 text-muted">
              {t("portal.expansion.contact.noSites")}
            </p>
          ) : (
            <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {sites.map((site) => (
                <li key={site.id} className={`${brandInset} min-w-0 p-3`}>
                  <p className="type-ui flex flex-wrap items-center gap-2 text-ink">
                    {site.name}
                    {site.isPrimary && (
                      <span className="type-micro rounded-full border border-line bg-surface px-2 py-0.5 text-muted">
                        {t("portal.expansion.contact.primary")}
                      </span>
                    )}
                  </p>
                  <p className="type-meta break-words text-muted">
                    {[site.address, site.postalCode, site.city]
                      .filter(Boolean)
                      .join(", ") || t("portal.contact.notProvided")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-line pt-4">
          <ContactUpdateForm />
        </div>
      </Card>
    </PortalShell>
  );
}
