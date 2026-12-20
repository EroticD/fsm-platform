"use client";

import { useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import Icon from "./icons";
import type { ModuleKey } from "@/lib/modules";
import { defaultViewMode, type ViewMode } from "@/lib/view-mode";
import {
  isAuthPath,
  isMobileTabActive,
  mobileTabItemsFor,
  OPEN_MENU_EVENT,
  type NavItem,
} from "@/lib/navigation";

/**
 * Fast bunnlinje. «Mer» åpner den samme menyen som hamburgerknappen i toppen,
 * slik at det bare finnes én dialog med fokusfelle og retur av fokus.
 *
 * Kontor og kundeportal bruker den lyse linjen på mobil. Montørene får den
 * mørke feltlinjen, som også er synlig på brede skjermer. Linjen skjules for
 * kundeportalen og innloggingssidene.
 */
export default function MobileTabBar({
  role,
  permissions,
  enabledModules,
  viewMode,
}: {
  role?: string | null;
  permissions?: string[];
  enabledModules?: ModuleKey[];
  viewMode?: ViewMode;
}) {
  const t = useTranslations("common");
  const pathname = usePathname();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const items = mobileTabItemsFor(role, permissions, enabledModules, viewMode);
  const fieldMode =
    role !== "CUSTOMER" &&
    (viewMode ? viewMode === "field" : defaultViewMode(role) === "field");

  if (
    role === "CUSTOMER" ||
    isAuthPath(pathname) ||
    pathname.startsWith("/kundeportal") ||
    items.length === 0
  ) {
    return null;
  }

  const hasActiveTab = items.some((item) =>
    isMobileTabActive(item.href, pathname),
  );

  function openMenu() {
    window.dispatchEvent(
      new CustomEvent(OPEN_MENU_EVENT, {
        detail: { opener: menuButtonRef.current },
      }),
    );
  }

  return (
    <nav
      aria-label={t("components.header.quickNav")}
      className={`fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] backdrop-blur ${fieldMode ? "[--focus-ring:var(--signal,#d8ff3e)]" : "[--focus-ring:var(--ink,#101310)]"} ${
        fieldMode
          ? "border-t border-[var(--field-line)] bg-[var(--field-card)] text-[var(--paper)] shadow-[0_-10px_30px_rgba(0,0,0,0.35)]"
          : "border-t border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)]/95 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] lg:hidden"
      }`}
    >
      <div className="mx-auto grid max-w-xl grid-cols-4">
        {items.map((item) => (
          <TabLink
            key={item.href}
            item={item}
            pathname={pathname}
            fieldMode={fieldMode}
          />
        ))}
        <button
          ref={menuButtonRef}
          type="button"
          onClick={openMenu}
          aria-haspopup="dialog"
          className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-2 text-2xs font-bold transition ${
            fieldMode
              ? hasActiveTab
                ? "text-[var(--paper,#f2efe6)]/60 hover:bg-[var(--paper,#f2efe6)]/5 hover:text-[var(--paper,#f2efe6)]"
                : "text-[var(--signal)]"
              : hasActiveTab
                ? "text-[var(--muted,#62685f)] hover:bg-[var(--paper,#f2efe6)] hover:text-[var(--ink,#101310)]"
                : "bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]"
          }`}
        >
          <Icon name="menu" className="h-5 w-5" />
          <span className="truncate">{t("components.header.more")}</span>
        </button>
      </div>
    </nav>
  );
}

function TabLink({
  item,
  pathname,
  fieldMode,
}: {
  item: NavItem;
  pathname: string;
  fieldMode: boolean;
}) {
  const t = useTranslations("common");
  const isActive = isMobileTabActive(item.href, pathname);

  return (
    <Link
      href={item.href}
      aria-current={isActive ? "page" : undefined}
      className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-2 text-2xs font-bold transition ${
        fieldMode
          ? isActive
            ? "bg-[var(--paper,#f2efe6)]/[0.06] text-[var(--signal)]"
            : "text-[var(--paper,#f2efe6)]/60 hover:bg-[var(--paper,#f2efe6)]/5 hover:text-[var(--paper,#f2efe6)]"
          : isActive
            ? "bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]"
            : "text-[var(--muted,#62685f)] hover:bg-[var(--paper,#f2efe6)] hover:text-[var(--ink,#101310)]"
      }`}
    >
      <Icon name={item.icon} className="h-5 w-5" />
      <span className="truncate">{t(`nav.${item.labelKey}`)}</span>
    </Link>
  );
}
