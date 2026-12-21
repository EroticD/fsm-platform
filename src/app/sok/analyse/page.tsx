import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import { buttonClassName } from "@/components/ui/Button";
import SearchAnalyticsView from "@/components/sok/SearchAnalyticsView";
import { parseSearchAnalyticsDays } from "@/lib/search-analytics-format";
import { getCurrentUser } from "@/lib/session";
import { getSearchAnalytics } from "@/server/search-analytics";

export default async function SearchAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user?.isActive) redirect("/api/auth/signin");

  const resolvedParams = await searchParams;
  const days = parseSearchAnalyticsDays(resolvedParams.days);

  // Tjenestelaget er autoriteten: det krever audit.view eller administrator og
  // returnerer forbidden også når noen går rett på URL-en.
  const analytics = await getSearchAnalytics(user, days);
  if (!analytics.ok) redirect("/");

  const t = await getTranslations("common");

  return (
    <PageShell size="narrow">
      <div className="space-y-5">
        <PageHeader
          title={t("searchAdmin.title")}
          subtitle={t("searchAdmin.subtitle")}
          icon={<Icon name="chart" className="h-5 w-5" />}
          actions={
            <Link
              href="/sok"
              className={buttonClassName({ variant: "secondary" })}
            >
              <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
              {t("searchAdmin.backToSearch")}
            </Link>
          }
        />

        <SearchAnalyticsView data={analytics.data} selectedDays={days} />
      </div>
    </PageShell>
  );
}
