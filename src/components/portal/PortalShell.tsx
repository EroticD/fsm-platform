import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { portalBranding } from "@/lib/portal-branding";
import Icon from "@/components/icons";
import PageShell from "@/components/PageShell";
import PortalTabs, { type PortalTab } from "./PortalTabs";
import { portalHeaderActionClassName } from "./portalStyles";

export type PortalShellCustomer = {
  id: string;
  name: string;
  brandColor: string | null;
  logoUrl: string | null;
};

/**
 * Felles ramme for kundeportalen. Kundens merkevarefarge brukes som aksent,
 * aldri som tekstbakgrunn, slik at kontrasten er forutsigbar. Logoen vises
 * bare når den er en trygg opplastings-URL.
 */
export default async function PortalShell({
  active,
  customer,
  userName,
  headerAction,
  children,
}: {
  active: PortalTab;
  customer: PortalShellCustomer;
  userName: string;
  /** Valgfri ekstra handling i det mørke hodet, f.eks. «oppdater». */
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = await getTranslations("common");
  const locale = await getLocale();
  const branding = portalBranding(customer);
  const brand = branding.color;
  const logo = branding.logo;
  const initial = branding.initial;

  return (
    <PageShell className="overflow-x-hidden">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="relative overflow-hidden rounded-[20px] border border-ink bg-ink px-5 py-6 text-paper shadow-[4px_4px_0_var(--signal,#d8ff3e)] [--focus-ring:var(--signal,#d8ff3e)] sm:px-7 sm:py-7">
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-1.5"
            style={{ backgroundColor: brand }}
          />
          <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              {logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logo}
                  alt={t("portal.expansion.branding.logoAlt", {
                    customerName: customer.name,
                  })}
                  className="h-12 w-12 shrink-0 rounded-xl bg-paper object-contain p-1"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-lg font-extrabold text-ink"
                  style={{ backgroundColor: brand }}
                >
                  {initial}
                </span>
              )}
              <div className="min-w-0">
                <p className="type-eyebrow text-paper/65">
                  {t("portal.headerEyebrow")}
                </p>
                <h1 className="type-title-1 mt-1 break-words text-paper">
                  {t("portal.headerTitle", { customerName: customer.name })}
                </h1>
                <p className="type-ui mt-1 text-paper/80">
                  {t("portal.headerWelcome", { userName })}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Link href="/" className={portalHeaderActionClassName}>
                <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
                {t("portal.home")}
              </Link>
              <Link
                href="/innstillinger?tab=sikkerhet"
                className={portalHeaderActionClassName}
              >
                <Icon name="shield" className="h-4 w-4 shrink-0" />
                {t("nav.accountSecurity")}
              </Link>
              {headerAction}
            </div>
          </div>
          <p className="type-micro mt-3 text-paper/60" lang={locale}>
            {t("portal.expansion.branding.poweredBy")}
          </p>
        </header>

        <PortalTabs active={active} />
        {children}
      </div>
    </PageShell>
  );
}
