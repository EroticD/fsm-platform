import { getTranslations } from "next-intl/server";
import PageShell from "@/components/PageShell";
import SkeletonList, { Skeleton } from "@/components/Skeleton";

export default async function Loading() {
  const t = await getTranslations("common");

  return (
    <PageShell>
      <div
        className="space-y-4"
        role="status"
        aria-live="polite"
      >
        <Skeleton className="h-8 w-1/3" />
        <SkeletonList count={4} />
        <span className="sr-only">{t("components.loading")}</span>
      </div>
    </PageShell>
  );
}
