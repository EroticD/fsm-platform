import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE } from "@/lib/ledger";

const LINKS: Array<{ href: string; key: string }> = [
  { href: "/regnskap", key: "accountingUi.layout.nav.overview" },
  { href: "/regnskap/bilag", key: "accountingUi.layout.nav.entries" },
  { href: "/regnskap/bilag/ny", key: "accountingUi.layout.nav.newEntry" },
  { href: "/regnskap/kontoplan", key: "accountingUi.layout.nav.chart" },
  { href: "/regnskap/mva", key: "accountingUi.layout.nav.vat" },
  { href: "/regnskap/bank", key: "accountingUi.layout.nav.bank" },
  { href: "/regnskap/revisjon", key: "accountingUi.layout.nav.audit" },
  { href: "/regnskap/arsregnskap", key: "accountingUi.layout.nav.annual" },
];

export default async function AccountingLayout({ children }: { children: ReactNode }) {
  await requireModulePage(ACCOUNTING_MODULE);
  const t = await getTranslations("common");
  return (
    <div className="office-app office-page">
      <div className="mx-auto max-w-6xl space-y-4">
        <nav
          aria-label={t("accountingUi.common.accounting")}
          className="flex flex-wrap gap-1.5 rounded-2xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-2"
        >
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="inline-flex min-h-10 items-center rounded-[10px] px-3 py-1.5 text-xs font-bold text-[var(--ink,#101310)] hover:bg-[var(--paper,#f2efe6)]"
            >
              {t(link.key)}
            </Link>
          ))}
        </nav>
        {children}
      </div>
    </div>
  );
}
