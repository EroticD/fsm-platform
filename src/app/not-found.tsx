import Link from "next/link";
import { getTranslations } from "next-intl/server";
import prisma from "@/lib/prisma";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { buttonClassName } from "@/components/ui/Button";
import BrandMark from "@/components/BrandMark";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";

/**
 * Merkevaretilpasset 404-side. Den ligger i app-roten, så både innloggede og
 * utloggede får en forklaring på norsk/engelsk i stedet for Next.js' standard
 * engelske «This page could not be found». Fargen kommer fra den samme
 * CSS-variabelen som resten av appen bruker.
 */
export default async function NotFound() {
  const t = await getTranslations("common");

  const branding = await prisma.branding.findFirst().catch(() => null);
  const companyName = branding?.companyName?.trim() || "FSM System";

  // 404-siden skal ikke krasje selv om sesjonen eller databasen er midlertidig
  // utilgjengelig. Da viser vi bare de nøytrale lenkene.
  let canViewWorkOrders = false;
  try {
    const user = await getCurrentUser();
    canViewWorkOrders = hasPermission(user, "workorders.view");
  } catch {
    canViewWorkOrders = false;
  }

  return (
    <PageShell className="flex min-h-[60vh] items-center justify-center">
      <Card className="w-full max-w-md p-8 text-center [--focus-ring:var(--ink,#101310)]">
        <BrandMark size={56} className="mx-auto mb-4" />
        <p className="type-eyebrow text-[var(--muted,#62685f)]">404</p>
        <h1 className="type-title-1 mt-1 text-[var(--ink,#101310)]">
          {t("notFound.title")}
        </h1>
        <p className="type-meta mt-2 text-[var(--muted,#62685f)]">
          {t("notFound.description", { companyName })}
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link
            href="/"
            className={buttonClassName({ variant: "primary" })}
          >
            {t("notFound.dashboard")}
          </Link>
          <Link
            href="/sok"
            className={buttonClassName({ variant: "secondary" })}
          >
            {t("notFound.search")}
          </Link>
          {canViewWorkOrders && (
            <Link
              href="/oppdrag"
              className={buttonClassName({ variant: "secondary" })}
            >
              {t("notFound.workOrders")}
            </Link>
          )}
        </div>
      </Card>
    </PageShell>
  );
}
