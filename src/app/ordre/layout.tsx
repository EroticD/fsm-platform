// i18n-ignore-file: ordreflatene er nye og tekstene legges i katalog av hovedagenten.
import type { ReactNode } from "react";
import Link from "next/link";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE } from "@/lib/sales-order";

const LINKS: Array<{ href: string; label: string }> = [
  { href: "/ordre", label: "Oversikt" },
  { href: "/ordre/ny", label: "Ny salgsordre" },
];

export default async function OrdersLayout({ children }: { children: ReactNode }) {
  await requireModulePage(ORDERS_MODULE);
  return (
    <div className="office-app office-page">
      <div className="mx-auto max-w-6xl space-y-4">
        <nav
          aria-label="Salgsordre"
          className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-2"
        >
          {LINKS.map((link) => (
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
