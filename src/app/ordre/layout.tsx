import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE } from "@/lib/sales-order";

export default async function OrdersLayout({ children }: { children: ReactNode }) {
  await requireModulePage(ORDERS_MODULE);
  const t = await getTranslations("common");
  const links: Array<{ href: string; label: string }> = [
    { href: "/ordre", label: t("ordersMinimum.layout.overview") },
    { href: "/ordre/ny", label: t("ordersMinimum.layout.newOrder") },
  ];
  return (
    <div className="office-app office-page">
      <div className="mx-auto max-w-6xl space-y-4">
        <nav
          aria-label={t("nav.orders")}
          className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-2"
        >
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="inline-flex min-h-10 items-center rounded-[10px] px-3 py-1.5 text-xs font-bold text-[var(--ink,#101310)] hover:bg-[var(--paper,#f2efe6)]"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </div>
  );
}
