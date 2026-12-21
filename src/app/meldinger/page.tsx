import { requireModulePage } from "@/lib/module-guards";
import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { buttonClassName } from "@/components/ui/Button";
import SubmitButton from "@/components/SubmitButton";
import ErrorBanner from "@/components/ErrorBanner";
import EmptyState from "@/components/EmptyState";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateTimeLocalized } from "@/lib/dates";
import { parsePage } from "@/lib/pagination";
import { listMessageThreads } from "@/server/messaging";
import { startWorkOrderThreadAction } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("sms.page.title") };
}

const INK_BUTTON = buttonClassName({ variant: "secondary" });
const SIGNAL_BUTTON = buttonClassName({ variant: "primary" });
const MUTED = "type-meta text-[var(--muted,#62685f)]";

function errorKey(reason: string | undefined): string | null {
  if (!reason) return null;
  if (reason === "forbidden") return "sms.errors.forbidden";
  if (reason === "not_found") return "sms.errors.not_found";
  if (reason === "invalid" || reason === "missing_fields" || reason === "invalid_contact") {
    return "sms.errors.invalid";
  }
  return "sms.errors.generic";
}

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{
    side?: string;
    u?: string;
    q?: string;
    oppdrag?: string;
    kunde?: string;
    error?: string;
  }>;
}) {
  await requireModulePage("sms");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (
    !hasPermission(user, "workorders.view") &&
    !hasPermission(user, "workorders.update") &&
    !hasPermission(user, "workorders.edit")
  ) {
    redirect("/");
  }

  const t = await getTranslations("common");
  const locale = await getLocale();
  const params = await searchParams;
  const page = parsePage(params.side);
  const unreadOnly = params.u === "1";
  const query = (params.q ?? "").trim().slice(0, 100);
  const workOrderId = (params.oppdrag ?? "").trim().slice(0, 64);
  const customerId = (params.kunde ?? "").trim().slice(0, 64);

  const result = await listMessageThreads(user, {
    page,
    unreadOnly,
    query,
    workOrderId,
    customerId,
  });
  if (!result.ok) redirect("/");

  const data = result.data;
  const pageLink = (target: number) => {
    const next = new URLSearchParams();
    if (unreadOnly) next.set("u", "1");
    if (query) next.set("q", query);
    if (workOrderId) next.set("oppdrag", workOrderId);
    if (customerId) next.set("kunde", customerId);
    if (target > 1) next.set("side", String(target));
    const qs = next.toString();
    return `/meldinger${qs ? `?${qs}` : ""}`;
  };

  const clearHref = unreadOnly ? "/meldinger?u=1" : "/meldinger";
  const errorMessage = errorKey(params.error);

  return (
    <PageShell size="narrow">
      <div className="space-y-5">
        <PageHeader
        title={t("sms.page.title")}
        subtitle={t("sms.page.subtitle", { unread: data.unread })}
        icon={<Icon name="mail" className="h-5 w-5" />}
        actions={
          <>
            <Link
              href={unreadOnly ? clearHref : "/meldinger?u=1"}
              className={INK_BUTTON}
            >
              <Icon name="filter" className="h-4 w-4 shrink-0" />
              {unreadOnly ? t("sms.page.all") : t("sms.page.unreadOnly")}
            </Link>
            <Link href="/" className={INK_BUTTON}>
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("nav.dashboard")}
            </Link>
          </>
        }
      />

      {errorMessage && <ErrorBanner message={t(errorMessage)} />}

      <Card className="flex flex-wrap gap-2 p-3">
        <form className="flex flex-1 flex-wrap gap-2" action="/meldinger">
          {unreadOnly && <input type="hidden" name="u" value="1" />}
          {workOrderId && <input type="hidden" name="oppdrag" value={workOrderId} />}
          {customerId && <input type="hidden" name="kunde" value={customerId} />}
          <label htmlFor="sms-search" className="sr-only">
            {t("sms.page.search")}
          </label>
          <Input
            id="sms-search"
            name="q"
            type="search"
            defaultValue={query}
            placeholder={t("sms.page.searchPlaceholder")}
            className="min-w-0 flex-1"
          />
          <SubmitButton className={SIGNAL_BUTTON}>
            {t("sms.page.search")}
          </SubmitButton>
          {(query || workOrderId || customerId) && (
            <Link href="/meldinger" className={INK_BUTTON}>
              {t("sms.page.clearFilters")}
            </Link>
          )}
        </form>
      </Card>

      {data.threads.length === 0 ? (
        <EmptyState
          icon={<Icon name="mail" className="h-6 w-6" />}
          title={t("sms.page.emptyTitle")}
          description={t("sms.page.emptyDescription")}
          action={
            workOrderId ? (
              <form action={startWorkOrderThreadAction}>
                <input type="hidden" name="workOrderId" value={workOrderId} />
                <SubmitButton className={SIGNAL_BUTTON}>
                  {t("sms.page.startThread")}
                </SubmitButton>
              </form>
            ) : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {data.threads.map((thread) => {
            const last = thread.messages[0];
            return (
              <li key={thread.id}>
                <Card className="p-0">
                <Link
                  href={`/meldinger/${thread.id}`}
                  className="block p-4 transition-colors hover:bg-[var(--paper,#f2efe6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ink,#101310)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="type-title-3 truncate text-[var(--ink,#101310)]">
                        {thread.customer.name}
                      </p>
                      <p className={`mt-0.5 truncate ${MUTED}`}>
                        {thread.contact?.name ?? t("sms.thread.contact")}
                        {thread.workOrder ? ` · ${thread.workOrder.title}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {thread.unreadCount > 0 && (
                        <span className="type-tabular inline-flex min-w-6 items-center justify-center rounded-full bg-[var(--signal,#d8ff3e)] px-2 py-0.5 text-xs font-black text-[var(--ink,#101310)]">
                          {thread.unreadCount}
                        </span>
                      )}
                      <time className={MUTED}>
                        {formatDateTimeLocalized(thread.lastMessageAt, locale)}
                      </time>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-sm text-[var(--ink,#101310)]">
                    {last?.body ?? t("sms.page.noMessages")}
                  </p>
                </Link>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {data.totalPages > 1 && (
        <nav className="office-card flex items-center justify-between gap-3 p-2 text-xs">
          {data.page > 1 ? (
            <Link href={pageLink(data.page - 1)} className={INK_BUTTON}>
              {t("sms.page.previous")}
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className={`${buttonClassName({ variant: "secondary" })} cursor-not-allowed opacity-50`}
            >
              {t("sms.page.previous")}
            </span>
          )}
          <span className={MUTED}>
            {t("sms.page.pageOf", { page: data.page, pages: data.totalPages })}
          </span>
          {data.page < data.totalPages ? (
            <Link href={pageLink(data.page + 1)} className={INK_BUTTON}>
              {t("sms.page.next")}
            </Link>
          ) : (
            <span
              aria-disabled="true"
              className={`${buttonClassName({ variant: "secondary" })} cursor-not-allowed opacity-50`}
            >
              {t("sms.page.next")}
            </span>
          )}
        </nav>
      )}
      </div>
    </PageShell>
  );
}
