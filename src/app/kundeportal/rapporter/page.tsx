import { getTranslations } from "next-intl/server";
import { parsePage } from "@/lib/pagination";
import PortalShell from "@/components/portal/PortalShell";
import ReportHistory from "@/components/portal/ReportHistory";
import Card from "@/components/ui/Card";
import { portalPageTitle } from "@/components/portal/portalStyles";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { requireModulePage } from "@/lib/module-guards";

export default async function PortalReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string }>;
}) {
  await requireModulePage("reports");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const params = await searchParams;

  return (
    <PortalShell
      active="rapporter"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      {context.access.capabilities.canViewDocuments ? (
        <ReportHistory page={parsePage(params.side)} />
      ) : (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={portalPageTitle}>
            {t("portal.expansion.reports.title")}
          </h2>
          <p className="type-meta mt-2 text-muted">
            {t("portal.expansion.reports.forbidden")}
          </p>
        </Card>
      )}
    </PortalShell>
  );
}
