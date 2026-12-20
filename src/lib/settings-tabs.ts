import type { ModuleKey } from "@/lib/modules";

export type SettingsTabKey =
  | "branding"
  | "kart"
  | "ansatte"
  | "kompetanse"
  | "maler"
  | "tags"
  | "utstyr"
  | "auditlog"
  | "bevis"
  | "statistikk"
  | "sla"
  | "sms"
  | "email"
  | "push"
  | "dispatch"
  | "oppdragsstatus"
  | "roller"
  | "avdelinger"
  | "api"
  | "sso"
  | "sikkerhet"
  | "kundeoverforing"
  | "moduler"
  | "vedlikehold";

export type SettingsTabPermissions = {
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
};

/**
 * Fanene i alfabetisk rekkefølge på den kanoniske tab-nøkkelen.
 *
 * Rekkefølgen er bevisst uavhengig av språk: den sorteres på nøkkelen (ikke på
 * den oversatte etiketten), slik at brukere ser samme rekkefølge uansett
 * hvilket språk grensesnittet vises på. En eksplisitt liste gjør rekkefølgen
 * stabil også om kjøretidens locale skulle endre seg.
 */
export const SETTINGS_TAB_ORDER: readonly SettingsTabKey[] = [
  "ansatte",
  "api",
  "auditlog",
  "avdelinger",
  "bevis",
  "branding",
  "dispatch",
  "email",
  "kart",
  "kompetanse",
  "kundeoverforing",
  "maler",
  "moduler",
  "oppdragsstatus",
  "push",
  "roller",
  "sikkerhet",
  "sla",
  "sms",
  "sso",
  "statistikk",
  "tags",
  "utstyr",
  "vedlikehold",
];

/**
 * Modulene en fane hører til. Tom liste betyr kjernedata som alltid er
 * tilgjengelig. `tags` vises hvis minst én av reports/documents er på.
 */
const TAB_MODULES: Partial<Record<SettingsTabKey, readonly ModuleKey[]>> = {
  kart: ["map"],
  maler: ["reports"],
  tags: ["reports", "documents"],
  utstyr: ["equipment"],
  bevis: ["auditExport"],
  statistikk: ["reports"],
  sla: ["contracts"],
  sms: ["sms"],
  dispatch: ["calendar"],
  api: ["api"],
  sso: ["sso"],
  kundeoverforing: ["transfer"],
};

function hasAnyModule(
  required: readonly ModuleKey[] | undefined,
  enabled: ReadonlySet<ModuleKey> | readonly ModuleKey[] | undefined,
): boolean {
  if (!required || required.length === 0) return true;
  // Eldre kall (og tester) som ikke kjenner modultilstand skal se alle faner.
  if (enabled === undefined) return true;
  const set = enabled instanceof Set ? enabled : new Set(enabled);
  return required.some((key) => key === "core" || set.has(key));
}

/** Er modulen/fanens datagrunnlag slått på? */
export function isSettingsTabModuleEnabled(
  tab: SettingsTabKey,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
): boolean {
  return hasAnyModule(TAB_MODULES[tab], enabledModules);
}

export function isSettingsTabAllowed(
  tab: SettingsTabKey,
  permissions: SettingsTabPermissions,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
): boolean {
  if (!isSettingsTabModuleEnabled(tab, enabledModules)) return false;
  switch (tab) {
    case "branding":
      return permissions.canBranding;
    case "kart":
      return permissions.canMap;
    case "ansatte":
      return permissions.canUsers;
    case "kompetanse":
      return permissions.canWorkforce;
    case "maler":
      return permissions.canTemplates;
    case "tags":
      return permissions.canTemplates || permissions.canDocuments;
    case "utstyr":
      return permissions.canEquipment;
    case "auditlog":
      return permissions.canAudit;
    case "bevis":
      return permissions.isAdmin;
    case "statistikk":
      return permissions.canStats;
    case "sla":
      return permissions.canSla;
    case "sms":
      return permissions.canSms;
    case "email":
    case "push":
      return permissions.isAdmin;
    case "dispatch":
      return permissions.canDispatch;
    case "oppdragsstatus":
      return permissions.isAdmin;
    case "roller":
    case "avdelinger":
    case "api":
    case "sso":
      return permissions.isAdmin;
    case "sikkerhet":
      return true;
    case "kundeoverforing":
      return permissions.canCustomerTransfer;
    case "moduler":
    case "vedlikehold":
      return permissions.isAdmin;
  }
}

/**
 * De tillatte fanene i den alfabetiske, språkuavhengige rekkefølgen. Brukes av
 * rullegardinen på /innstillinger slik at valgene alltid har samme rekkefølge.
 */
export function settingsTabsFor(
  permissions: SettingsTabPermissions,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
): SettingsTabKey[] {
  return SETTINGS_TAB_ORDER.filter((tab) =>
    isSettingsTabAllowed(tab, permissions, enabledModules),
  );
}

/**
 * Velger fanen som faktisk skal vises. En direkte lenke til en fane brukeren
 * ikke har tilgang til skal aldri gi en tom side – vi faller tilbake til første
 * tillatte fane i stedet.
 */
export function chooseSettingsTab(
  requested: string | undefined,
  permissions: SettingsTabPermissions,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
): SettingsTabKey {
  if (
    requested &&
    (SETTINGS_TAB_ORDER as readonly string[]).includes(requested) &&
    isSettingsTabAllowed(
      requested as SettingsTabKey,
      permissions,
      enabledModules,
    )
  ) {
    return requested as SettingsTabKey;
  }

  return settingsTabsFor(permissions, enabledModules)[0] ?? "sikkerhet";
}
