import type { ReactNode } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireModulePage } from "@/lib/module-guards";
import { ACCOUNTING_MODULE } from "@/lib/ledger";
import PageShell from "@/components/PageShell";
import { buttonClassName } from "@/components/ui/Button";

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
    <PageShell>
      <nav
        aria-label={t("accountingUi.common.accounting")}
        className="office-card flex flex-wrap gap-1.5 p-2"
      >
        {LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={buttonClassName({ variant: "ghost", size: "sm" })}
          >
            {t(link.key)}
          </Link>
        ))}
      </nav>
      <div className="space-y-4">{children}</div>
    </PageShell>
  );
}
