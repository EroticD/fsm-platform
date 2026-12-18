// i18n-ignore-file: loggmelding ved DB-feil i vedlikeholdssjekken; ikke UI-tekst.
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import {
  MAINTENANCE_SETTING_ID,
  isMaintenanceEnvEnabled,
  resolveMaintenanceState,
  type MaintenanceState,
} from "@/lib/maintenance-mode";

/**
 * Oppslag av vedlikeholdstilstand for proxyen og tjenestelaget.
 *
 * Miljøvariabelen sjekkes først og leser aldri databasen, slik at
 * nødoverstyringen virker umiddelbart også når databasen er treg eller nede.
 * Ellers leses `MaintenanceModeSetting` med en kort prosesscache (samme mønster
 * som modultilstanden): endringen slår inn raskt i alle replikaer, og
 * proxylaget slipper et databasekall på hver forespørsel. `setMaintenanceMode`
 * invaliderer cachen lokalt etter commit.
 */
export const MAINTENANCE_CACHE_TTL_MS = 5_000;

type MaintenanceCache = {
  state: MaintenanceState;
  expiresAt: number;
};

type MaintenanceGlobal = typeof globalThis & {
  __fsmMaintenanceStateCache?: MaintenanceCache;
};

export function invalidateMaintenanceCache(): void {
  (globalThis as MaintenanceGlobal).__fsmMaintenanceStateCache = undefined;
}

export type ReadMaintenanceStateOptions = {
  /** Hopp over prosesscachen (brukes av innstillingssiden og tester). */
  fresh?: boolean;
  /** Overstyr miljøet i tester. */
  env?: Record<string, string | undefined>;
  /** Overstyr «nå» i tester for stabil Retry-After/cache. */
  now?: number;
};

export async function readMaintenanceState(
  options: ReadMaintenanceStateOptions = {},
): Promise<MaintenanceState> {
  const env = options.env ?? process.env;

  // Nødoverstyringen vinner alltid og krever ingen DB-tilgang.
  if (isMaintenanceEnvEnabled(env)) {
    return resolveMaintenanceState(true, null);
  }

  const now = options.now ?? Date.now();
  const scope = globalThis as MaintenanceGlobal;
  const cached = scope.__fsmMaintenanceStateCache;
  if (!options.fresh && cached && cached.expiresAt > now) {
    return cached.state;
  }

  let setting = null;
  try {
    setting = await prisma.maintenanceModeSetting.findUnique({
      where: { id: MAINTENANCE_SETTING_ID },
      select: {
        enabled: true,
        message: true,
        plannedEndAt: true,
        updatedAt: true,
        updatedById: true,
      },
    });
  } catch (error) {
    // Feil åpen: en kortvarig databasefeil skal ikke låse hele appen i
    // vedlikeholdsmodus. Feilen logges uten hemmeligheter.
    logger.error("Vedlikeholdsmodus: kunne ikke lese innstillingen fra databasen", {
      error: error instanceof Error ? error.message : String(error),
    });
    const state = resolveMaintenanceState(false, null);
    scope.__fsmMaintenanceStateCache = {
      state,
      expiresAt: now + MAINTENANCE_CACHE_TTL_MS,
    };
    return state;
  }

  const state = resolveMaintenanceState(false, setting);
  scope.__fsmMaintenanceStateCache = {
    state,
    expiresAt: now + MAINTENANCE_CACHE_TTL_MS,
  };
  return state;
}
