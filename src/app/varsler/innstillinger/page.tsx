import Link from "next/link";
import Icon from "@/components/icons";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/session";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import { buttonClassName } from "@/components/ui/Button";
import NotificationPreferences from "./NotificationPreferences";

export default async function NotificationSettingsPage() {
  const t = await getTranslations("common");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");

  return (
    <PageShell size="narrow">
      <PageHeader
        title={t("p3.notificationSettings.title")}
        subtitle={t("p3.notificationSettings.description")}
        icon={<Icon name="settings" className="h-5 w-5" />}
        actions={
          <Link
            href="/varsler"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("p3.notificationSettings.toNotifications")}
          </Link>
        }
      />
      <NotificationPreferences />
    </PageShell>
  );
}
