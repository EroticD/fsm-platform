import Link from "next/link";
import { getTranslations, getLocale } from "next-intl/server";
import { formatDateTimeLocalized } from "@/lib/dates";
import { parsePage } from "@/lib/pagination";
import Pagination, { paginationLabels } from "@/components/Pagination";
import PortalShell from "@/components/portal/PortalShell";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import { brandInset } from "@/components/ui/brandStyles";
import { portalPageTitle } from "@/components/portal/portalStyles";
import { getPortalMessageThreads } from "@/server/portal-expansion";
import { PortalNoAccess, loadPortalPage } from "../portal-page";
import { requireModulePage } from "@/lib/module-guards";

export default async function PortalMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ side?: string }>;
}) {
  await requireModulePage("sms");
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const result = await getPortalMessageThreads(context.user, {
    page: parsePage(params.side),
  });

  return (
    <PortalShell
      active="meldinger"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2 className={portalPageTitle}>
            {t("portal.expansion.messages.title")}
          </h2>
          <p className="type-meta mt-1 text-muted">
            {t("portal.expansion.messages.intro")}
          </p>
        </div>

        {!result.ok ? (
          <p className="type-meta text-muted">
            {t("portal.expansion.messages.errors.forbidden")}
          </p>
        ) : result.data.threads.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("portal.expansion.messages.empty")}
          />
        ) : (
          <ul className="space-y-2">
            {result.data.threads.map((thread) => {
              const last = thread.messages[0];
              return (
                <li key={thread.id}>
                  <Link
                    href={`/kundeportal/meldinger/${thread.id}`}
                    className={`${brandInset} flex min-h-11 flex-col gap-1 p-3 transition hover:border-ink`}
                  >
                    <span className="type-ui break-words text-ink">
                      {thread.subject ||
                        thread.workOrder?.title ||
                        t("portal.expansion.messages.noSubject")}
                    </span>
                    {last && (
                      <span className="type-meta line-clamp-2 break-words text-muted">
                        {last.body}
                      </span>
                    )}
                    <span className="type-meta text-muted">
                      {formatDateTimeLocalized(thread.lastMessageAt, locale)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}

        {result.ok && (
          <Pagination
            page={result.data.page}
            totalPages={result.data.totalPages}
            hrefFor={(page) =>
              `/kundeportal/meldinger${page > 1 ? `?side=${page}` : ""}`
            }
            labels={paginationLabels(t)}
            className="pt-3"
          />
        )}
      </Card>
    </PortalShell>
  );
}
