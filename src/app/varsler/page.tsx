import Link from "next/link";
import Icon from "@/components/icons";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import { parsePage } from "@/lib/pagination";
import { listNotifications } from "@/server/notifications";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import EmptyState from "@/components/EmptyState";
import SubmitButton from "@/components/SubmitButton";
import { buttonClassName } from "@/components/ui/Button";
import NotificationCard from "./NotificationCard";
import { markAllReadFormAction } from "./actions";

type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  sourceLabel: string | null;
  readAt: Date | null;
  createdAt: Date;
};

const CARD = "office-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("metadata.routes.varsler") };
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; p?: string }>;
}) {
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");

  const params = await searchParams;
  const requestedPage = parsePage(params.p);
  const unreadOnly = params.u === "1";

  const result = await listNotifications(user, {
    page: requestedPage,
    unreadOnly,
  });
  if (!result.ok) redirect("/");

  const data = result.data as {
    items: NotificationItem[];
    total: number;
    unread: number;
    page: number;
    totalPages: number;
  };

  // Behold filteret når man blar. Første side har ingen `p`-parameter.
  const pageLink = (target: number) => {
    const query = new URLSearchParams();
    if (unreadOnly) query.set("u", "1");
    if (target > 1) query.set("p", String(target));
    const qs = query.toString();
    return `/varsler${qs ? `?${qs}` : ""}`;
  };

  return (
    <PageShell size="narrow">
      <div className="space-y-4">
        <PageHeader
        title={t("p3.notifications.title")}
        subtitle={t("p3.notifications.unreadOf", {
          unread: data.unread,
          total: data.total,
        })}
        icon={<Icon name="bell" className="h-5 w-5" />}
        actions={
          <>
            <Link href="/varsler/innstillinger" className={buttonClassName({ variant: "secondary" })}>
              <Icon name="settings" className="h-4 w-4 shrink-0" />
              {t("p3.notifications.settings")}
            </Link>
            <Link
              href={unreadOnly ? "/varsler" : "/varsler?u=1"}
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="filter" className="h-4 w-4 shrink-0" />
              {unreadOnly
                ? t("p3.notifications.all")
                : t("p3.notifications.unreadOnly")}
            </Link>
            {data.unread > 0 && (
              <form action={markAllReadFormAction}>
                <SubmitButton className={buttonClassName({ variant: "primary" })}>
                  {t("p3.notifications.markAllRead")}
                </SubmitButton>
              </form>
            )}
          </>
        }
      />

      {data.items.length === 0 ? (
        <EmptyState
          icon={<Icon name="bell" className="h-6 w-6" />}
          title={t("p3.notifications.emptyTitle")}
          description={t("p3.notifications.emptyDescription")}
        />
      ) : (
        <ul className="space-y-3">
          {data.items.map((notification) => (
            <NotificationCard
              key={notification.id}
              notification={notification}
            />
          ))}
        </ul>
      )}

      {data.totalPages > 1 && (
        <nav
          aria-label={t("p3.notifications.paginationAria")}
          className={`${CARD} flex items-center justify-between gap-3 p-2 text-xs`}
        >
          {data.page > 1 ? (
            <Link
              href={pageLink(data.page - 1)}
              aria-label={t("p3.notifications.previousAria")}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              {t("p3.notifications.previous")}
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="inline-flex min-h-11 cursor-not-allowed items-center rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 font-bold text-[var(--muted,#62685f)]"
            >
              {t("p3.notifications.previous")}
            </span>
          )}
          <span className="text-center text-xs text-[var(--muted,#62685f)]">
            {t("p3.notifications.pageOf", { page: data.page, pages: data.totalPages })}
          </span>
          {data.page < data.totalPages ? (
            <Link
              href={pageLink(data.page + 1)}
              aria-label={t("p3.notifications.nextAria")}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              {t("p3.notifications.next")}
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className="inline-flex min-h-11 cursor-not-allowed items-center rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 font-bold text-[var(--muted,#62685f)]"
            >
              {t("p3.notifications.next")}
            </span>
          )}
        </nav>
      )}
      </div>
    </PageShell>
  );
}
