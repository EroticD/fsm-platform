// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger
// som vises via `src/lib/audit-actions.ts`. De er historiske data, ikke UI-tekst.
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { can, fail, isAdminActor, ok, toAuditActor } from "@/server/actor";
import type { ServiceActor, ServiceResult } from "@/server/actor";
import {
  MAINTENANCE_MESSAGE_MAX_LENGTH,
  MAINTENANCE_SETTING_ID,
  buildMaintenanceView,
  isMaintenanceEnvEnabled,
  normalizeMaintenanceMessage,
  parsePlannedEndAt,
  type MaintenanceModeView,
} from "@/lib/maintenance-mode";
import { invalidateMaintenanceCache } from "@/lib/maintenance-state";

/**
 * Tjenestelaget for global vedlikeholdsmodus (PLAT-11).
 *
 * Bare ADMIN med `settings.manage` kan lese administrasjonsvisningen og endre
 * innstillingen. Endringen og revisjonsraden skrives i samme transaksjon, slik
 * at en vellykket endring aldri står uten logg. Miljøvariabelen
 * `MAINTENANCE_MODE` overstyrer alltid databasen; den kan ikke endres herfra.
 */

const SETTING_SELECT = {
  enabled: true,
  message: true,
  plannedEndAt: true,
  updatedAt: true,
  updatedById: true,
} as const;

type SettingRow = {
  enabled: boolean;
  message: string | null;
  plannedEndAt: Date | null;
  updatedAt: Date;
  updatedById: string | null;
};

export function canManageMaintenanceMode(actor: ServiceActor): boolean {
  return (
    actor.isActive &&
    isAdminActor(actor) &&
    can(actor, "settings.manage")
  );
}

/** Leser gjeldende innstilling (fersk fra databasen) og miljøoverstyringen. */
export async function getMaintenanceModeView(
  actor: ServiceActor,
): Promise<ServiceResult<MaintenanceModeView>> {
  if (!canManageMaintenanceMode(actor)) return fail("forbidden");

  const setting = (await prisma.maintenanceModeSetting.findUnique({
    where: { id: MAINTENANCE_SETTING_ID },
    select: SETTING_SELECT,
  })) as SettingRow | null;
  return ok(buildMaintenanceView(isMaintenanceEnvEnabled(), setting));
}

export type SetMaintenanceModeInput = {
  enabled: boolean;
  message?: string | null;
  plannedEndAt?: string | Date | null;
};

type ValidatedInput = {
  enabled: boolean;
  message: string | null;
  plannedEndAt: Date | null;
};

function validateInput(
  input: unknown,
  now: Date,
):
  | { ok: true; value: ValidatedInput }
  | { ok: false; details: Record<string, unknown> } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, details: { code: "maintenance.invalidInput" } };
  }
  const raw = input as Record<string, unknown>;

  if (typeof raw.enabled !== "boolean") {
    return {
      ok: false,
      details: { code: "maintenance.invalidEnabled", field: "enabled" },
    };
  }

  if (raw.message !== undefined && raw.message !== null && typeof raw.message !== "string") {
    return {
      ok: false,
      details: { code: "maintenance.invalidMessage", field: "message" },
    };
  }
  const message = normalizeMaintenanceMessage(
    typeof raw.message === "string" ? raw.message : null,
  );
  if (message && message.length > MAINTENANCE_MESSAGE_MAX_LENGTH) {
    return {
      ok: false,
      details: {
        code: "maintenance.messageTooLong",
        field: "message",
        max: MAINTENANCE_MESSAGE_MAX_LENGTH,
      },
    };
  }

  const parsedEnd = parsePlannedEndAt(raw.plannedEndAt);
  if (!parsedEnd.ok) {
    return {
      ok: false,
      details: { code: "maintenance.invalidPlannedEnd", field: "plannedEndAt" },
    };
  }
  if (
    raw.enabled === true &&
    parsedEnd.value &&
    parsedEnd.value.getTime() <= now.getTime()
  ) {
    return {
      ok: false,
      details: { code: "maintenance.plannedEndInPast", field: "plannedEndAt" },
    };
  }

  return {
    ok: true,
    value: {
      enabled: raw.enabled,
      message,
      plannedEndAt: parsedEnd.value,
    },
  };
}

/**
 * Slår vedlikeholdsmodus på/av og lagrer melding og planlagt sluttid.
 *
 * Ugyldig input avvises før transaksjonen. Revisjonsraden har stabil kode
 * `maintenance.mode.updated` og norsk handlingstekst for visning.
 */
export async function setMaintenanceMode(
  actor: ServiceActor,
  input: unknown,
): Promise<ServiceResult<MaintenanceModeView>> {
  if (!canManageMaintenanceMode(actor)) return fail("forbidden");

  const now = new Date();
  const validated = validateInput(input, now);
  if (!validated.ok) return fail("invalid", validated.details);
  const { enabled, message, plannedEndAt } = validated.value;

  const saved = (await prisma.$transaction(async (tx) => {
    const previous = (await tx.maintenanceModeSetting.findUnique({
      where: { id: MAINTENANCE_SETTING_ID },
      select: SETTING_SELECT,
    })) as SettingRow | null;

    const row = (await tx.maintenanceModeSetting.upsert({
      where: { id: MAINTENANCE_SETTING_ID },
      create: {
        id: MAINTENANCE_SETTING_ID,
        enabled,
        message,
        plannedEndAt,
        updatedById: actor.id,
      },
      update: {
        enabled,
        message,
        plannedEndAt,
        updatedById: actor.id,
      },
      select: SETTING_SELECT,
    })) as SettingRow;

    await audit(tx, {
      entityType: "MaintenanceModeSetting",
      entityId: MAINTENANCE_SETTING_ID,
      action: enabled
        ? "Slått på vedlikeholdsmodus"
        : "Slått av vedlikeholdsmodus",
      actionCode: "maintenance.mode.updated",
      actor: toAuditActor(actor),
      metadata: {
        enabled,
        previousEnabled: previous?.enabled ?? false,
        message,
        plannedEndAt: plannedEndAt ? plannedEndAt.toISOString() : null,
      },
    });

    return row;
  }));

  // Lokal cache skal se endringen med en gang; andre replikaer ser den innen
  // MAINTENANCE_CACHE_TTL_MS.
  invalidateMaintenanceCache();

  return ok(buildMaintenanceView(isMaintenanceEnvEnabled(), saved));
}
