import type { IconName } from "@/components/icons";
import { defaultPermissionsForRole, type Permission } from "@/lib/permissions";
import type { ModuleKey } from "@/lib/modules";
import type { ViewMode } from "@/lib/view-mode";

/**
 * Navigasjonen. Hvert element har en rettighet som kreves for å se det.
 *
 * Menyen er data, ikke en fast liste per rolle. Da kan egendefinerte roller
 * verken se eller klikke seg inn på sider de ikke har tilgang til, og nye
 * sider (som kartet) blir tilgjengelige for alle som faktisk kan bruke dem.
 *
 * `section` avgjør hvor elementet vises:
 *   - primary: hovedarbeidsområdene i toppmenyen på brede skjermer
 *   - menu:    sekundære sider i den alltid tilgjengelige hamburgermenyen
 *   - settings: pinnet nederst i hamburgermenyen, aldri i hovedmenyen
 *
 * `audience` skiller feltarbeid fra kontorarbeid. Montører får «I dag» som
 * hjem, kontoret beholder dashbordet.
 */
export type NavSection = "primary" | "menu" | "settings";
export type NavAudience = "field" | "office";

export type NavItem = {
  href: string;
  labelKey: string;
  icon: IconName;
  /** Én eller flere rettigheter. Minst én må være oppfylt. */
  requires?: Permission | Permission[];
  section?: NavSection;
  audience?: NavAudience;
  /** Modulen elementet krever. Utelatt betyr kjernedata (alltid tilgjengelig). */
  module?: ModuleKey;
};

/** Hendelsen som åpner den eksisterende menyen fra mobilens bunnlinje. */
export const OPEN_MENU_EVENT = "fsm:open-menu";

/** Sider som skal stå alene uten app-navigasjon. */
const AUTH_ROUTES = [
  "/logg-inn",
  "/glemt-passord",
  "/tilbakestill-passord",
  "/aktiver-konto",
  // Offentlige token-sider: kunden skal ikke se appmenyen eller kunne navigere
  // inn i saksbehandlingen fra en sporings- eller omtalelenke.
  "/sporing",
  "/anmeldelse",
];

export function isAuthPath(pathname: string): boolean {
  return AUTH_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export const STAFF_NAV: NavItem[] = [
  {
    href: "/",
    labelKey: "dashboard",
    icon: "home",
    requires: "workorders.view",
    section: "primary",
    audience: "office",
  },
  {
    href: "/mine-oppdrag",
    labelKey: "today",
    icon: "route",
    requires: "workorders.view",
    section: "primary",
    audience: "field",
  },
  {
    href: "/oppdrag",
    labelKey: "workOrders",
    icon: "clipboard",
    requires: "workorders.view",
    section: "primary",
  },
  {
    href: "/kalender",
    labelKey: "calendar",
    icon: "calendar",
    requires: "workorders.view",
    module: "calendar",
    section: "primary",
  },
  {
    href: "/kunder",
    labelKey: "customers",
    icon: "building",
    requires: "customers.view",
    section: "primary",
  },
  {
    href: "/meldinger",
    labelKey: "sms",
    icon: "mail",
    requires: "workorders.view",
    module: "sms",
    section: "primary",
  },
  {
    href: "/bookinger",
    labelKey: "bookings",
    icon: "clipboard",
    requires: "workorders.view",
    module: "booking",
    section: "menu",
  },
  {
    href: "/avtaler",
    labelKey: "contracts",
    icon: "file",
    requires: "contracts.view",
    module: "contracts",
    section: "menu",
  },
  {
    href: "/tilbud",
    labelKey: "quotes",
    icon: "file",
    requires: "workorders.create",
    section: "menu",
    module: "quotes",
  },
  {
    href: "/ordre",
    labelKey: "orders",
    icon: "clipboard",
    requires: "workorders.view",
    section: "menu",
    module: "orders",
  },
  {
    href: "/faktura",
    labelKey: "invoices",
    icon: "chart",
    requires: "workorders.view",
    section: "menu",
    module: "invoicing",
  },
  {
    href: "/regnskap",
    labelKey: "accounting",
    icon: "chart",
    requires: ["customers.manage", "settings.manage"],
    section: "menu",
    module: "accounting",
  },
  {
    href: "/lager",
    labelKey: "inventory",
    icon: "wrench",
    requires: "equipment.view",
    section: "menu",
    module: "inventory",
  },
  {
    href: "/utlegg",
    labelKey: "expenses",
    icon: "route",
    requires: "workorders.view",
    section: "menu",
    module: "fieldExpenses",
  },
  {
    href: "/lonnsomhet",
    labelKey: "profitability",
    icon: "chart",
    requires: "reports.view",
    section: "menu",
    module: "bi",
  },
  {
    href: "/prisbok",
    labelKey: "priceBook",
    icon: "file",
    requires: "workorders.create",
    section: "menu",
    module: "quotes",
  },
  {
    href: "/rapportbygger",
    labelKey: "reportBuilder",
    icon: "chart",
    requires: "reports.view",
    section: "menu",
    module: "bi",
  },
  {
    href: "/enheter",
    labelKey: "units",
    icon: "wrench",
    requires: "equipment.view",
    module: "equipment",
    section: "menu",
  },
  {
    href: "/skann",
    labelKey: "scan",
    icon: "camera",
    requires: ["equipment.view", "workorders.view"],
    module: "equipment",
    section: "menu",
  },
  {
    href: "/sok",
    labelKey: "search",
    icon: "search",
    section: "menu",
  },
  {
    href: "/rapporter",
    labelKey: "reports",
    icon: "chart",
    requires: "reports.view",
    module: "reports",
    section: "primary",
  },
  {
    href: "/hms",
    labelKey: "hms",
    icon: "shield",
    requires: ["templates.view", "reports.view"],
    module: "reports",
    section: "menu",
  },
  {
    href: "/dokumenter",
    labelKey: "documents",
    icon: "file",
    requires: "documents.view",
    module: "documents",
    section: "menu",
  },
  {
    href: "/kart",
    labelKey: "map",
    icon: "map",
    requires: "workorders.view",
    module: "map",
    section: "menu",
  },
  {
    href: "/oppdrag/ny",
    labelKey: "newWorkOrder",
    icon: "plus",
    requires: "workorders.create",
    section: "menu",
  },
  {
    href: "/varsler",
    labelKey: "notifications",
    icon: "bell",
    section: "menu",
  },
  {
    href: "/mine-oppdrag/kunder",
    labelKey: "customersEquipment",
    icon: "wrench",
    requires: "customers.view",
    section: "menu",
    audience: "field",
  },
  {
    href: "/innstillinger",
    labelKey: "settings",
    icon: "settings",
    requires: [
      "settings.manage",
      "users.view",
      "templates.view",
      "reports.view",
      "documents.manage",
      "audit.view",
      "dispatch.configure",
    ],
    section: "settings",
  },
];

/** Kundeportalbrukere har bare sin egen portal og egen kontosikkerhet. */
export const CUSTOMER_NAV: NavItem[] = [
  {
    href: "/kundeportal",
    labelKey: "customerPortal",
    icon: "user",
    module: "portal",
    section: "primary",
  },
  {
    href: "/innstillinger?tab=sikkerhet",
    labelKey: "accountSecurity",
    icon: "shield",
    section: "settings",
  },
];

export function hasAnyPermission(
  permissions: ReadonlySet<string> | readonly string[],
  required?: Permission | Permission[],
): boolean {
  if (!required) return true;
  const list = Array.isArray(required) ? required : [required];
  const set =
    permissions instanceof Set ? permissions : new Set(permissions);
  return list.some((permission) => set.has(permission));
}

/**
 * Hjemmet til en rolle. Montører starter i feltportalen «I dag» på mobil og på
 * kontordashbordet på desktop, kunder i kundeportalen, mens kontor og
 * administrator alltid beholder dashbordet.
 *
 * Uten `options` regnes enheten som desktop. Det holder eksisterende kall
 * uendret og gir montører dashbordet når vi ikke vet hvilken enhet de bruker.
 */
export type HomePathOptions = {
  mobile?: boolean;
};

export function homePathForRole(
  role?: string | null,
  { mobile = false }: HomePathOptions = {},
): string {
  if (role === "TECHNICIAN") return mobile ? "/mine-oppdrag" : "/";
  if (role === "CUSTOMER") return "/kundeportal";
  return "/";
}

/**
 * Filtrerer menyen for en bruker. `permissions` er de effektive
 * rettighetene; tom liste faller tilbake til rollens standardrettigheter når
 * rollen er kjent (brukes av tester og eldre kall).
 *
 * Montører ser «I dag» i stedet for dashbordet, og rapportene flyttes ned i
 * hamburgermenyen slik at hovedlinjen holder seg på fire arbeidsområder.
 */
function moduleAllowed(
  item: NavItem,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
): boolean {
  if (!item.module || item.module === "core") return true;
  // Eldre kall uten moduldata ser hele menyen.
  if (enabledModules === undefined) return true;
  const set =
    enabledModules instanceof Set
      ? enabledModules
      : new Set(enabledModules);
  return set.has(item.module);
}

export function navItemsFor(
  role?: string | null,
  permissions?: readonly string[] | null,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
  viewMode?: ViewMode,
): NavItem[] {
  if (role === "CUSTOMER") {
    return CUSTOMER_NAV.filter((item) => moduleAllowed(item, enabledModules));
  }
  const effective =
    permissions && permissions.length > 0
      ? permissions
      : defaultPermissionsForRole(role);
  // Administrator ser alt, også når rettighetslista av en eller annen grunn
  // skulle være tom.
  const all = role === "ADMIN" ? new Set(["*"]) : new Set(effective);
  // Valgt visningsmodus styrer hvilken flate menyen viser. Uten eksplisitt
  // modus beholder vi den gamle rollestandarden (montør = felt).
  const audience: NavAudience =
    viewMode ?? (role === "TECHNICIAN" ? "field" : "office");
  const allowed = (item: NavItem) =>
    moduleAllowed(item, enabledModules) &&
    (!item.audience || item.audience === audience) &&
    (role === "ADMIN" ? true : hasAnyPermission(all, item.requires));
  return STAFF_NAV.filter(allowed).map((item) => {
    if (item.href === "/oppdrag/ny" && audience === "field") {
      return { ...item, href: "/mine-oppdrag/ny" };
    }
    if (item.href === "/rapporter" && audience === "field") {
      return { ...item, section: "menu" as const };
    }
    return item;
  });
}

/** Hovedarbeidsområdene som vises i toppmenyen på brede skjermer. */
export function primaryNavFor(items: readonly NavItem[]): NavItem[] {
  return items.filter((item) => (item.section ?? "primary") === "primary");
}

/** Sekundære sider som alltid bor i hamburgermenyen. */
export function menuNavFor(items: readonly NavItem[]): NavItem[] {
  return items.filter((item) => item.section === "menu");
}

/** Innstillinger som pinnes nederst i hamburgermenyen. */
export function settingsNavItem(
  items: readonly NavItem[],
): NavItem | undefined {
  return items.find((item) => item.section === "settings");
}

/**
 * Fanene i mobilens bunnlinje. «Mer» er ikke et navigasjonselement – den
 * åpner den eksisterende hovedmenyen – så den legges på av komponenten.
 */
export function mobileTabItemsFor(
  role?: string | null,
  permissions?: readonly string[] | null,
  enabledModules?: ReadonlySet<ModuleKey> | readonly ModuleKey[],
  viewMode?: ViewMode,
): NavItem[] {
  const items = navItemsFor(role, permissions, enabledModules, viewMode);
  const field =
    viewMode !== undefined
      ? viewMode === "field"
      : role === "TECHNICIAN";
  const hrefs = field
    ? ["/mine-oppdrag", "/oppdrag", "/varsler"]
    : ["/", "/oppdrag", "/kalender"];
  return hrefs
    .map((href) => items.find((item) => item.href === href))
    .filter((item): item is NavItem => Boolean(item));
}

/**
 * Finner elementet som skal markeres som aktivt. Den lengste treffende stien
 * vinner, slik at «/oppdrag/ny» ikke også markerer «/oppdrag».
 */
export function activeNavHref(
  items: readonly NavItem[],
  pathname: string,
): string | null {
  let match: string | null = null;
  for (const item of items) {
    // Elementer kan peke på en fane med query, f.eks. kundens sikkerhetsfane.
    // Aktive markeringen skal fortsatt følge selve siden.
    const itemPath = item.href.split(/[?#]/, 1)[0] || "/";
    const isMatch =
      pathname === itemPath ||
      (itemPath !== "/" && pathname.startsWith(`${itemPath}/`));
    if (isMatch && (!match || itemPath.length > match.split(/[?#]/, 1)[0].length)) {
      match = item.href;
    }
  }
  return match;
}

/** Er en bunnfane aktiv? Rotnivået matcher bare nøyaktig. */
export function isMobileTabActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
