import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import { buttonClassName } from "@/components/ui/Button";
import CalendarTabs from "@/app/kalender/CalendarTabs";
import type {
  CalendarTabKey,
  CalendarTabQuery,
} from "@/lib/calendar-tabs";

/**
 * Felles ramme for alle kalenderflatene: ressursoversikt, måned, uke,
 * to uker, timegrid, dag og dispatch. Ett tydelig sidehode («Kalender»),
 * periode, fanebyte og primærhandlingen «Nytt oppdrag» – uten dupliserte
 * titler.
 */
export default async function CalendarShell({
  active,
  canDispatch,
  canReports,
  query,
  subtitle,
  periodLabel,
  canCreate,
  newWorkOrderHref = "/oppdrag/ny",
  children,
}: {
  active: CalendarTabKey;
  canDispatch: boolean;
  canReports: boolean;
  query?: CalendarTabQuery;
  subtitle: string;
  periodLabel?: string | null;
  canCreate: boolean;
  newWorkOrderHref?: string;
  children: ReactNode;
}) {
  const t = await getTranslations("common");

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("calendar.page.eyebrow")}
        title={t("calendar.page.title")}
        subtitle={subtitle}
        actions={
          <>
            {periodLabel ? (
              <div className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-1.5">
                <p className="type-eyebrow text-[var(--muted,#62685f)]">
                  {t("calendar.header.period")}
                </p>
                <p className="type-ui type-tabular capitalize text-[var(--ink,#101310)]">
                  {periodLabel}
                </p>
              </div>
            ) : null}
            {canCreate ? (
              <Link
                href={newWorkOrderHref}
                className={`${buttonClassName({ variant: "primary", size: "sm" })} w-full whitespace-nowrap sm:w-auto`}
              >
                <Icon name="plus" className="h-4 w-4" />
                {t("calendar.common.newWorkOrder")}
              </Link>
            ) : null}
          </>
        }
      />

      <CalendarTabs
        active={active}
        canDispatch={canDispatch}
        canReports={canReports}
        query={query}
      />

      {children}
    </PageShell>
  );
}
