import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import { buttonClassName } from "@/components/ui/Button";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE } from "@/lib/sales-order";

export default async function OrdersLayout({ children }: { children: ReactNode }) {
  await requireModulePage(ORDERS_MODULE);
  const t = await getTranslations("common");
  const links: Array<{ href: string; label: string; icon: "list" | "plus" }> = [
    { href: "/ordre", label: t("ordersMinimum.layout.overview"), icon: "list" },
    { href: "/ordre/ny", label: t("ordersMinimum.layout.newOrder"), icon: "plus" },
  ];
  return (
    <>
      <div className="mx-auto w-full max-w-[90rem] px-3 pt-3 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8">
        <nav
          aria-label={t("nav.orders")}
          className="office-card flex flex-wrap gap-1.5 p-2"
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={buttonClassName({ variant: "ghost", size: "sm" })}
            >
              <Icon name={link.icon} className="h-4 w-4" />
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </>
  );
}
