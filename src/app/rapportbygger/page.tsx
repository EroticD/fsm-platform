import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser, isOffice } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import { buttonClassName } from "@/components/ui/Button";
import {
  listReportDefinitions,
  runReport,
} from "@/server/report-builder";
import { serializeDefinition } from "@/server/report-builder-http";
import type { ReportSectionId } from "@/lib/report-builder";
import ReportBuilder, {
  type ReportDefinitionDto,
} from "@/components/report-builder/ReportBuilder";

const DEFAULT_SECTIONS: ReportSectionId[] = [
  "revenue",
  "costs",
  "margin",
  "hours",
  "orders",
];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("reportBuilder.meta.title") };
}

export default async function ReportBuilderPage() {
  await requireModulePage("bi");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!isOffice(user.role) || !hasPermission(user, "reports.view")) {
    redirect("/");
  }

  const t = await getTranslations("common");

  const [definitionsResult, reportResult] = await Promise.all([
    listReportDefinitions(user),
    runReport(user, { sections: DEFAULT_SECTIONS, filters: {} }),
  ]);

  if (!reportResult.ok) {
    return (
      <PageShell>
        <PageHeader
          title={t("reportBuilder.title")}
          subtitle={t("reportBuilder.subtitle")}
          icon={<Icon name="chart" className="h-5 w-5" />}
        />
        <ErrorBanner
          message={
            reportResult.reason === "too_large"
              ? t("reportBuilder.errors.tooLarge")
              : reportResult.reason === "forbidden"
                ? t("reportBuilder.errors.forbidden")
                : t("reportBuilder.errors.invalid")
          }
        />
      </PageShell>
    );
  }

  const definitions: ReportDefinitionDto[] = definitionsResult.ok
    ? definitionsResult.data.map(serializeDefinition)
    : [];

  return (
    <PageShell>
      <PageHeader
        title={t("reportBuilder.title")}
        subtitle={t("reportBuilder.subtitle")}
        icon={<Icon name="chart" className="h-5 w-5" />}
        actions={
          <Link
            href="/lonnsomhet"
            className={buttonClassName({ variant: "secondary", size: "sm" })}
          >
            <Icon name="arrowRight" className="h-4 w-4" />
            {t("reportBuilder.backToProfitability")}
          </Link>
        }
      />
      <ReportBuilder
        initialReport={reportResult.data}
        initialDefinitions={definitions}
        currentUserId={user.id}
        isAdmin={user.role === "ADMIN"}
      />
    </PageShell>
  );
}
