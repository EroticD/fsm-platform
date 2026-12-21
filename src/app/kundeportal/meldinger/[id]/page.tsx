import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations, getLocale } from "next-intl/server";
import { formatDateTimeLocalized } from "@/lib/dates";
import PortalShell from "@/components/portal/PortalShell";
import Card from "@/components/ui/Card";
import Icon from "@/components/icons";
import { buttonClassName } from "@/components/ui/Button";
import { portalPageTitle } from "@/components/portal/portalStyles";
import { getPortalMessageThread } from "@/server/portal-expansion";
import PortalMessageForm from "../PortalMessageForm";
import { PortalNoAccess, loadPortalPage } from "../../portal-page";

export default async function PortalMessageThreadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await loadPortalPage();
  if (!context) return <PortalNoAccess />;
  const t = await getTranslations("common");
  const locale = await getLocale();
  const { id } = await params;
  const result = await getPortalMessageThread(context.user, id);

  if (!result.ok && result.reason === "not_found") notFound();

  return (
    <PortalShell
      active="meldinger"
      customer={context.customer}
      userName={context.user.name ?? context.user.email ?? ""}
    >
      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <Link
          href="/kundeportal/meldinger"
          className={buttonClassName({ variant: "ghost", size: "sm" })}
        >
          <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
          {t("portal.expansion.messages.back")}
        </Link>

        {!result.ok ? (
          <p className="type-meta text-muted">
            {t("portal.expansion.messages.errors.notFound")}
          </p>
        ) : (
          <>
            <h2 className={`${portalPageTitle} break-words`}>
              {result.data.thread.subject ||
                result.data.thread.workOrder?.title ||
                t("portal.expansion.messages.noSubject")}
            </h2>
            <ol className="space-y-3">
              {result.data.thread.messages.map((message) => {
                const mine = message.authorUserId === context.user.id;
                return (
                  <li
                    key={message.id}
                    className={`max-w-[85%] rounded-2xl border p-3 ${
                      mine
                        ? "ml-auto border-ink bg-ink text-paper"
                        : "border-line bg-surface text-ink"
                    }`}
                  >
                    <p className="text-sm whitespace-pre-wrap break-words">
                      {message.body}
                    </p>
                    <p
                      className={`type-meta mt-1 ${
                        mine ? "text-paper/70" : "text-muted"
                      }`}
                    >
                      {formatDateTimeLocalized(message.createdAt, locale)}
                      {" · "}
                      {t(
                        mine
                          ? "portal.expansion.messages.fromYou"
                          : "portal.expansion.messages.fromOffice",
                      )}
                    </p>
                  </li>
                );
              })}
            </ol>
            <div className="border-t border-line pt-4">
              <PortalMessageForm
                threadId={result.data.thread.id}
                consent={result.data.consent}
              />
            </div>
          </>
        )}
      </Card>
    </PortalShell>
  );
}
