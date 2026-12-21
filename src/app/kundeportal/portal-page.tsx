import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { requireModulePage } from "@/lib/module-guards";
import {
  resolvePortalAccess,
  type PortalAccess,
} from "@/server/portal-access";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";

export type PortalPageContext = {
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
  access: PortalAccess;
  customer: {
    id: string;
    name: string;
    brandColor: string | null;
    logoUrl: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    postalCode: string | null;
    city: string | null;
  };
};

/**
 * Felles oppstart for portalens sider. Siden avgjør selv hvilke data den
 * henter, men identitet, kunde og delegasjon resolves alltid på nytt.
 */
export async function loadPortalPage(): Promise<PortalPageContext | null> {
  await requireModulePage("portal");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const access = await resolvePortalAccess(user);
  if (!access.ok) return null;

  const customer = await prisma.customer.findFirst({
    where: { id: access.data.customerId, deletedAt: null },
    select: {
      id: true,
      name: true,
      brandColor: true,
      logoUrl: true,
      phone: true,
      email: true,
      address: true,
      postalCode: true,
      city: true,
    },
  });
  if (!customer) return null;
  return { user, access: access.data, customer };
}

export async function PortalNoAccess() {
  const { getTranslations } = await import("next-intl/server");
  const t = await getTranslations("common");
  return (
    <PageShell className="flex min-h-screen items-center justify-center">
      <Card className="w-full max-w-md p-8 text-center">
        <span
          aria-hidden="true"
          className="mx-auto mb-4 block h-1 w-10 rounded-full bg-alarm"
        />
        <h1 className="type-title-2 mb-2 break-words text-[var(--risk-text,#b42318)]">
          {t("portal.noAccessTitle")}
        </h1>
        <p className="type-meta text-muted">{t("portal.noAccessDesc")}</p>
      </Card>
    </PageShell>
  );
}
