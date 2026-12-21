import { getTranslations } from "next-intl/server";
import { getLocale } from "next-intl/server";
import { formatDateLocalized } from "@/lib/dates";
import { parsePage } from "@/lib/pagination";
import Pagination, { paginationLabels } from "@/components/Pagination";
import PortalShell from "@/components/portal/PortalShell";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import { buttonClassName } from "@/components/ui/Button";
import { portalPageTitle } from "@/components/portal/portalStyles";
import { getPortalDocuments } from "@/server/portal-expansion";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { requireModulePage } from "@/lib/module-guards";

function formatBytes(bytes: number, locale: string): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${units[index]}`;
}

export default async function PortalDocumentsPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string }>;
}) {
  await requireModulePage("documents");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;

  if (!context.access.capabilities.canViewDocuments) {
    return (
      <PortalShell
        active="dokumenter"
        customer={context.customer}
        userName={context.user.name ?? context.user.email ?? ""}
      >
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={portalPageTitle}>
            {t("portal.expansion.documents.title")}
          </h2>
          <p className="type-meta mt-2 text-muted">
            {t("portal.expansion.documents.forbidden")}
          </p>
        </Card>
      </PortalShell>
    );
  }

  const result = await getPortalDocuments(context.user, {
    page: parsePage(params.side),
  });

  return (
    <PortalShell
      active="dokumenter"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>
            {t("portal.expansion.documents.title")}
          </h2>
          <p className="type-meta mt-1 text-muted">
            {t("portal.expansion.documents.intro")}
          </p>
        </div>

        {!result.ok ? (
          <p className="type-meta text-muted">
            {t("portal.expansion.documents.forbidden")}
          </p>
        ) : result.data.items.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("portal.expansion.documents.empty")}
          />
        ) : (
          <ul className="divide-y divide-line">
            {result.data.items.map((document) => (
              <li
                key={document.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="type-ui break-words text-ink">{document.name}</p>
                  <p className="type-meta text-muted">
                    {formatDateLocalized(
                      document.uploadedAt,
                      locale,
                      undefined,
                      t("portal.expansion.common.unknownDate"),
                    )}{" "}
                    · {formatBytes(document.size, locale)}
                  </p>
                </div>
                <a
                  href={document.url}
                  className={`${buttonClassName({ variant: "secondary", size: "sm" })} shrink-0`}
                >
                  {t("portal.expansion.documents.download")}
                </a>
              </li>
            ))}
          </ul>
        )}

        {result.ok && (
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            hrefFor={(page) =>
              `/kundeportal/dokumenter${page > 1 ? `?side=${page}` : ""}`
            }
            labels={paginationLabels(t)}
            className="pt-3"
          />
        )}
      </Card>
    </PortalShell>
  );
}
