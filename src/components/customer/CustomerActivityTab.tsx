import AuditLogTable from "@/components/AuditLogTable";
import CommentSection from "@/components/CommentSection";
import Card from "@/components/ui/Card";
import SectionCard from "@/components/SectionCard";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import type { CustomerDetailData } from "@/server/customers";
import CustomerActivityList from "./CustomerActivityList";
import { CUSTOMER_MUTED, LEGACY_SURFACE } from "./customerStyles";

type ActivityTabProps = {
  customerId: string;
  activity: CustomerDetailData["activityFeed"];
  auditLogs: CustomerDetailData["customerAuditLogs"];
  comments: CustomerDetailData["customerComments"];
  currentUserName: string | null;
  canManageCustomers: boolean;
};

/**
 * Aktivitetsdelen under «Mer». Strømmen blander kundekort, oppdrag, rapporter
 * og kontakter. Den rene revisjonsloggen ligger som en sammenleggbar fallback
 * for hendelser som ikke har en egen side å lenke til.
 */
export default async function CustomerActivityTab({
  customerId,
  activity,
  auditLogs,
  comments,
  currentUserName,
  canManageCustomers,
}: ActivityTabProps) {
  const t = await getTranslations("common");

  return (
    <div className="space-y-4">
      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Icon name="clipboard" className="h-4 w-4 shrink-0" />
            {t("customers.activity.feedTitle")}
          </span>
        }
      >
        <CustomerActivityList
          items={activity}
          emptyLabel={t("customers.activity.noActivity")}
        />
      </SectionCard>

      <SectionCard
        title={
          <span className="flex items-center gap-2">
            <Icon name="note" className="h-4 w-4 shrink-0" />
            {t("components.comment.titleCustomer")}
          </span>
        }
        action={
          <span className="type-meta text-[var(--muted,#62685f)]">
            {t("components.comment.count", { count: comments.length })}
          </span>
        }
      >
        <div
          className={`${LEGACY_SURFACE} [&>div]:border-0 [&>div]:bg-transparent [&>div]:p-0 [&>div]:shadow-none [&>div>div:first-child]:hidden [&_button[type=submit]]:bg-[var(--ink,#101310)] [&_button[type=submit]]:text-[var(--paper,#f2efe6)]`}
        >
          <CommentSection
            entityType="customer"
            entityId={customerId}
            existingComments={comments.map((c) => ({
              id: c.id,
              content: c.content,
              authorName: c.authorName,
              createdAt: c.createdAt.toISOString(),
            }))}
            currentUserName={currentUserName}
            canWrite={canManageCustomers}
          />
        </div>
      </SectionCard>

      <Card as="section" className="p-4 sm:p-5">
        <details>
          <summary className="type-title-3 flex min-h-11 cursor-pointer list-none items-center gap-2 text-[var(--ink,#101310)] [&::-webkit-details-marker]:hidden">
            <Icon name="note" className="h-4 w-4 shrink-0" />
            {t("customers.activity.auditOnlyTitle")}
          </summary>
          <p className={`type-meta mb-3 mt-1 ${CUSTOMER_MUTED}`}>
            {t("customers.activity.auditOnlyHint")}
          </p>
          <div className={`${LEGACY_SURFACE} [&_.text-3xl]:hidden`}>
            <AuditLogTable logs={auditLogs} />
          </div>
        </details>
      </Card>
    </div>
  );
}
