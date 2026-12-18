"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Icon, { type IconName } from "@/components/icons";
import { settingsTabsFor, type SettingsTabKey } from "@/lib/settings-tabs";

type SettingsTabsProps = {
  currentTab: string;
  canBranding: boolean;
  canMap: boolean;
  canUsers: boolean;
  canWorkforce: boolean;
  canTemplates: boolean;
  canDocuments: boolean;
  canEquipment: boolean;
  canAudit: boolean;
  canStats: boolean;
  canSla: boolean;
  canSms: boolean;
  canDispatch: boolean;
  isAdmin: boolean;
  canCustomerTransfer: boolean;
  canModules: boolean;
};

type SettingsTabMeta = {
  icon: IconName | "apiKey";
  labelKey: string;
};

/** Ikon og oversettelsesnøkkel per fane. Rekkefølgen kommer fra lib-en. */
const TAB_META: Record<SettingsTabKey, SettingsTabMeta> = {
  branding: { icon: "image", labelKey: "settings.tabs.branding" },
  kart: { icon: "map", labelKey: "settings.tabs.map" },
  ansatte: { icon: "users", labelKey: "settings.tabs.employees" },
  kompetanse: { icon: "shield", labelKey: "settings.tabs.workforce" },
  maler: { icon: "list", labelKey: "settings.tabs.templates" },
  tags: { icon: "flag", labelKey: "settings.tabs.tags" },
  utstyr: { icon: "wrench", labelKey: "settings.tabs.equipment" },
  auditlog: { icon: "note", labelKey: "settings.tabs.auditLog" },
  bevis: { icon: "folder", labelKey: "settings.tabs.evidence" },
  statistikk: { icon: "chart", labelKey: "settings.tabs.statistics" },
  sla: { icon: "clock", labelKey: "settings.tabs.sla" },
  sms: { icon: "mail", labelKey: "settings.tabs.sms" },
  email: { icon: "mail", labelKey: "settings.tabs.email" },
  push: { icon: "bell", labelKey: "settings.tabs.push" },
  dispatch: { icon: "route", labelKey: "settings.tabs.dispatch" },
  oppdragsstatus: {
    icon: "check",
    labelKey: "settings.tabs.workOrderStatus",
  },
  roller: { icon: "shield", labelKey: "settings.tabs.roles" },
  avdelinger: { icon: "building", labelKey: "settings.tabs.departments" },
  api: { icon: "apiKey", labelKey: "settings.tabs.api" },
  sso: { icon: "shield", labelKey: "settings.tabs.sso" },
  sikkerhet: { icon: "shield", labelKey: "settings.tabs.security" },
  kundeoverforing: {
    icon: "folder",
    labelKey: "settings.tabs.customerTransfer",
  },
  moduler: { icon: "grid", labelKey: "settings.tabs.modules" },
  vedlikehold: { icon: "settings", labelKey: "maintenance.settings.tab" },
};

export const SETTINGS_TAB_SELECT_ID = "settings-tab-select";

/** Bygger lenken for en fane. Dype lenker (?tab=<nøkkel>) er stabil API. */
export function settingsTabHref(key: string): string {
  return `?tab=${encodeURIComponent(key)}`;
}

/** Navigerer til valgt fane via router. Eksportert for testing. */
export function navigateToSettingsTab(
  router: { push: (href: string) => void },
  key: string,
): void {
  router.push(settingsTabHref(key));
}

/** Monokrom nøkkel med låsehake – samme strek som resten av ikonsettet. */
function ApiKeyIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 9-9" />
      <path d="m17 6 2 2" />
      <path d="m14 9 2 2" />
    </svg>
  );
}

function TabIcon({
  icon,
  className,
}: {
  icon: SettingsTabMeta["icon"];
  className?: string;
}) {
  if (icon === "apiKey") return <ApiKeyIcon className={className} />;
  return <Icon name={icon} className={className} />;
}

export default function SettingsTabs({
  currentTab,
  canBranding,
  canMap,
  canUsers,
  canWorkforce,
  canTemplates,
  canDocuments,
  canEquipment,
  canAudit,
  canStats,
  canSla,
  canSms,
  canDispatch,
  isAdmin,
  canCustomerTransfer,
  canModules,
}: SettingsTabsProps) {
  const t = useTranslations("common");
  const router = useRouter();

  const allowedTabs = settingsTabsFor({
    canBranding,
    canMap,
    canUsers,
    canWorkforce,
    canTemplates,
    canDocuments,
    canEquipment,
    canAudit,
    canStats,
    canSla,
    canSms,
    canDispatch,
    isAdmin,
    canCustomerTransfer,
  }).filter((tab) => tab !== "moduler" || canModules);

  const activeMeta = TAB_META[currentTab as SettingsTabKey];

  return (
    <div
      data-settings-tabs
      className="office-card flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-3"
    >
      <label
        htmlFor={SETTINGS_TAB_SELECT_ID}
        className="text-xs font-bold tracking-wide text-[var(--muted,#62685f)] uppercase"
      >
        {t("settings.tabs.selectLabel")}
      </label>
      <div className="relative min-w-0 flex-1 sm:max-w-xs">
        {activeMeta && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--ink,#101310)]"
          >
            <TabIcon icon={activeMeta.icon} className="h-4 w-4" />
          </span>
        )}
        <select
          id={SETTINGS_TAB_SELECT_ID}
          value={currentTab}
          onChange={(event) => navigateToSettingsTab(router, event.target.value)}
          className="min-h-11 w-full cursor-pointer appearance-none rounded-[10px] border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] py-2 pr-9 pl-9 text-sm font-bold text-[var(--ink,#101310)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink,#101310)]"
        >
          {allowedTabs.map((tab) => (
            <option key={tab} value={tab}>
              {t(TAB_META[tab].labelKey)}
            </option>
          ))}
        </select>
        <Icon
          name="chevronDown"
          className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-[var(--muted,#62685f)]"
        />
      </div>
      {canAudit && (
        <Link
          href="/sok/analyse"
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[10px] border border-[var(--line,#dedcd1)] px-3 py-2 text-xs font-bold text-[var(--ink,#101310)] transition hover:bg-[var(--paper,#f2efe6)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink,#101310)]"
        >
          <Icon name="chart" className="h-4 w-4 shrink-0" />
          {t("searchAdmin.linkLabel")}
        </Link>
      )}
    </div>
  );
}
