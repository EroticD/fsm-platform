// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger
// som historiske driftsdata, ikke UI-tekst.
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { cleanText, LIMITS } from "@/lib/sanitize";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceFailure,
  type ServiceResult,
} from "@/server/actor";
import { requireModule } from "@/server/modules";

/**
 * INV-01: Serie- og lotsporbarhet.
 *
 * Når en vare har `serialTracking` eller `lotTracking` på, må bevegelser som
 * mottak, forbruk og retur oppgi serienumre og/eller lotnumre. Hver serie
 * registreres i `InventorySerial` med status og lokasjon, og unikheten
 * (inventoryItemId, serialNumber) håndheves av databasen i tillegg til
 * forhåndssjekken her.
 */

export const TRACKING_ERROR_CODES = {
  serialRequired: "purchasing.serialRequired",
  lotRequired: "purchasing.lotRequired",
  serialCountMismatch: "purchasing.serialCountMismatch",
  serialDuplicate: "purchasing.serialDuplicate",
  serialNotFound: "purchasing.serialNotFound",
  invalidTracking: "purchasing.invalidTracking",
} as const;

const MAX_TRACKING_ENTRIES = 500;
const MAX_TRACKING_TEXT = 120;

function hasValue(value: unknown): boolean {
  return String(value ?? "").trim().length > 0;
}

function cleanId(value: unknown): string {
  return cleanText(value, { maxLength: LIMITS.line });
}

/** Deler opp en liste med serienumre/lotnumre fra skjema eller API. */
export function parseTrackingList(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  const raw: string[] = [];
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (entry === null || entry === undefined) continue;
      raw.push(String(entry));
    }
  } else {
    raw.push(String(value));
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const chunk of raw) {
    for (const piece of chunk.split(/[\n,;]+/)) {
      const text = piece.trim().slice(0, MAX_TRACKING_TEXT);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      result.push(text);
      if (result.length >= MAX_TRACKING_ENTRIES) return result;
    }
  }
  return result;
}

export function parseExpiryDate(value: unknown): Date | null | undefined {
  if (value === undefined) return null;
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const date = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export type TrackingFlags = {
  serialTracking?: boolean | null;
  lotTracking?: boolean | null;
};

export type TrackingInput = {
  serialNumbers?: unknown;
  lotNumbers?: unknown;
  expiryDate?: unknown;
};

export type TrackingPayload = {
  serialNumbers: string[];
  lotNumbers: string[];
  expiryDate: Date | null;
};

export type PreparedTracking =
  | { ok: true; data: TrackingPayload }
  | ServiceFailure;

/**
 * Validerer og normaliserer sporingsdata for én bevegelse. Ren funksjon, slik
 * at reglene kan testes uten database.
 */
export function prepareMovementTracking(input: {
  item: TrackingFlags;
  quantity: number;
  tracking: TrackingInput;
  requireTracking?: boolean;
}): PreparedTracking {
  const serialNumbers = parseTrackingList(input.tracking.serialNumbers);
  const lotNumbers = parseTrackingList(input.tracking.lotNumbers);
  const expiryDate = parseExpiryDate(input.tracking.expiryDate);
  if (expiryDate === undefined) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.invalidTracking });
  }
  const requireTracking = input.requireTracking !== false;

  if (requireTracking && input.item.serialTracking) {
    if (serialNumbers.length === 0) {
      return fail("invalid", { code: TRACKING_ERROR_CODES.serialRequired });
    }
    const quantity = input.quantity;
    if (
      !Number.isInteger(quantity) ||
      quantity <= 0 ||
      serialNumbers.length !== quantity
    ) {
      return fail("invalid", {
        code: TRACKING_ERROR_CODES.serialCountMismatch,
        expected: quantity,
        received: serialNumbers.length,
      });
    }
  }
  if (requireTracking && input.item.lotTracking && lotNumbers.length === 0) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.lotRequired });
  }
  if (
    !Number.isFinite(input.quantity) ||
    input.quantity < 0 ||
    input.quantity > 1_000_000
  ) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.invalidTracking });
  }

  return ok({
    serialNumbers,
    lotNumbers,
    expiryDate: expiryDate ?? null,
  });
}

type TrackingTx = Pick<
  Prisma.TransactionClient,
  "inventorySerial"
>;

/**
 * Registrerer mottatte serienumre. Eksisterende serienummer på samme vare
 * avvises som duplikat – det er aldri lov å motta samme serie to ganger.
 */
export async function registerSerialsOnReceipt(
  tx: TrackingTx,
  input: {
    itemId: string;
    locationId: string;
    item: TrackingFlags;
    quantity: number;
    tracking: TrackingPayload;
    purchaseOrderLineId?: string | null;
  },
): Promise<ServiceResult<{ created: number }>> {
  if (!input.item.serialTracking) return ok({ created: 0 });
  const serials = input.tracking.serialNumbers;
  if (serials.length === 0) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.serialRequired });
  }
  const existing = await tx.inventorySerial.findMany({
    where: {
      inventoryItemId: input.itemId,
      serialNumber: { in: serials },
    },
    select: { serialNumber: true },
  });
  if (existing.length > 0) {
    return fail("conflict", {
      code: TRACKING_ERROR_CODES.serialDuplicate,
      serialNumbers: existing.map((row) => row.serialNumber),
    });
  }

  const lots = input.tracking.lotNumbers;
  for (let index = 0; index < serials.length; index += 1) {
    const lotNumber = input.item.lotTracking
      ? (lots[index] ?? lots[0] ?? null)
      : (lots[0] ?? null);
    await tx.inventorySerial.create({
      data: {
        inventoryItemId: input.itemId,
        locationId: input.locationId,
        serialNumber: serials[index],
        lotNumber,
        status: "IN_STOCK",
        purchaseOrderLineId: input.purchaseOrderLineId ?? null,
      },
      select: { id: true },
    });
  }
  return ok({ created: serials.length });
}

/**
 * Merker serienumre ved uttak (forbruk, justering ut eller retur). Alle
 * seriene må finnes på lokasjonen og være tilgjengelige.
 */
export async function markSerialsOutbound(
  tx: TrackingTx,
  input: {
    itemId: string;
    locationId: string;
    item: TrackingFlags;
    serialNumbers: string[];
    status: "CONSUMED" | "RETURNED" | "SCRAPPED";
    workOrderId?: string | null;
  },
): Promise<ServiceResult<{ updated: number }>> {
  if (!input.item.serialTracking) return ok({ updated: 0 });
  if (input.serialNumbers.length === 0) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.serialRequired });
  }
  const rows = await tx.inventorySerial.findMany({
    where: {
      inventoryItemId: input.itemId,
      serialNumber: { in: input.serialNumbers },
      status: { in: ["IN_STOCK", "RESERVED"] },
    },
    select: { id: true, serialNumber: true, locationId: true },
  });
  const found = new Set(rows.map((row) => row.serialNumber));
  const missing = input.serialNumbers.filter((serial) => !found.has(serial));
  const wrongLocation = rows.filter(
    (row) => row.locationId && row.locationId !== input.locationId,
  );
  if (missing.length > 0 || wrongLocation.length > 0) {
    return fail("conflict", {
      code: TRACKING_ERROR_CODES.serialNotFound,
      missing,
      wrongLocation: wrongLocation.map((row) => row.serialNumber),
    });
  }
  await tx.inventorySerial.updateMany({
    where: { id: { in: rows.map((row) => row.id) } },
    data: {
      status: input.status,
      ...(input.workOrderId
        ? { workOrderId: input.workOrderId }
        : {}),
    },
  });
  return ok({ updated: rows.length });
}

/** Setter serier tilbake til lager ved kansellering av retur. */
export async function restoreSerials(
  tx: TrackingTx,
  input: {
    itemId: string;
    locationId: string;
    serialNumbers: string[];
  },
): Promise<number> {
  if (input.serialNumbers.length === 0) return 0;
  const result = await tx.inventorySerial.updateMany({
    where: {
      inventoryItemId: input.itemId,
      serialNumber: { in: input.serialNumbers },
      status: { in: ["RETURNED", "IN_STOCK", "RESERVED"] },
    },
    data: { status: "IN_STOCK", locationId: input.locationId },
  });
  return result.count;
}

/** Velger tilgjengelige serier på lokasjonen for en retur. */
export async function pickSerialsForReturn(
  tx: TrackingTx,
  input: { itemId: string; locationId: string; quantity: number },
): Promise<ServiceResult<{ serialNumbers: string[] }>> {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.invalidTracking });
  }
  const rows = await tx.inventorySerial.findMany({
    where: {
      inventoryItemId: input.itemId,
      locationId: input.locationId,
      status: "IN_STOCK",
    },
    orderBy: { createdAt: "asc" },
    take: input.quantity,
    select: { serialNumber: true },
  });
  if (rows.length < input.quantity) {
    return fail("invalid", {
      code: TRACKING_ERROR_CODES.serialRequired,
      available: rows.length,
      requested: input.quantity,
    });
  }
  return ok({ serialNumbers: rows.map((row) => row.serialNumber) });
}

/** Siste kjente lotnumre mottatt på lokasjonen for en vare. */
export async function pickLotsForReturn(
  tx: Pick<Prisma.TransactionClient, "stockMovement">,
  input: { itemId: string; locationId: string },
): Promise<ServiceResult<{ lotNumbers: string[] }>> {
  const movements = await tx.stockMovement.findMany({
    where: {
      itemId: input.itemId,
      locationId: input.locationId,
      type: "IN",
      NOT: { lotNumbers: { isEmpty: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { lotNumbers: true },
  });
  const unique = new Set<string>();
  for (const movement of movements) {
    for (const lot of movement.lotNumbers) unique.add(lot);
    if (unique.size > 0) break;
  }
  if (unique.size === 0) {
    return fail("invalid", { code: TRACKING_ERROR_CODES.lotRequired });
  }
  return ok({ lotNumbers: Array.from(unique) });
}

function locationScope(actor: ServiceActor): Prisma.InventoryLocationWhereInput {
  if (!actor?.isActive) return { id: { in: [] } };
  if (isAdminActor(actor)) return {};
  if (!actor.departmentId) return { id: { in: [] } };
  return { departmentId: actor.departmentId };
}

export type TrackingSearchSerial = {
  id: string;
  serialNumber: string;
  lotNumber: string | null;
  status: string;
  itemId: string;
  sku: string;
  itemName: string;
  locationId: string | null;
  locationName: string | null;
  purchaseOrderLineId: string | null;
  workOrderId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type TrackingSearchMovement = {
  id: string;
  type: string;
  quantity: number;
  reason: string | null;
  serialNumbers: string[];
  lotNumbers: string[];
  expiryDate: Date | null;
  itemId: string;
  sku: string;
  itemName: string;
  locationName: string;
  createdAt: Date;
};

export type TrackingSearchResult = {
  query: string;
  serials: TrackingSearchSerial[];
  movements: TrackingSearchMovement[];
};

/**
 * Søker etter serienummer eller lotnummer på tvers av varer, lokasjoner og
 * bevegelser. Avdelingssperren følger lokasjonen serien/bevegelsen hører til.
 */
export async function searchTracking(
  actor: ServiceActor,
  params: { q?: unknown } = {},
): Promise<ServiceResult<TrackingSearchResult>> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  if (!actor?.isActive || !can(actor, "equipment.view")) return fail("forbidden");
  const query = cleanText(params.q, { maxLength: LIMITS.short });
  if (!query) {
    return ok({ query: "", serials: [], movements: [] });
  }

  const scope = locationScope(actor);
  const [serialRows, movementRows] = await Promise.all([
    prisma.inventorySerial.findMany({
      where: {
        AND: [
          { location: scope },
          {
            OR: [
              { serialNumber: { contains: query, mode: "insensitive" } },
              { lotNumber: { contains: query, mode: "insensitive" } },
            ],
          },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true,
        serialNumber: true,
        lotNumber: true,
        status: true,
        inventoryItemId: true,
        locationId: true,
        purchaseOrderLineId: true,
        workOrderId: true,
        createdAt: true,
        updatedAt: true,
        inventoryItem: { select: { sku: true, name: true } },
        location: { select: { name: true } },
      },
    }),
    prisma.stockMovement.findMany({
      where: {
        AND: [
          { location: scope },
          {
            OR: [
              { serialNumbers: { has: query } },
              { lotNumbers: { has: query } },
              { reason: { contains: query, mode: "insensitive" } },
            ],
          },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        type: true,
        quantity: true,
        reason: true,
        serialNumbers: true,
        lotNumbers: true,
        expiryDate: true,
        itemId: true,
        createdAt: true,
        item: { select: { sku: true, name: true } },
        location: { select: { name: true } },
      },
    }),
  ]);

  return ok({
    query,
    serials: serialRows.map((row) => ({
      id: row.id,
      serialNumber: row.serialNumber,
      lotNumber: row.lotNumber,
      status: row.status,
      itemId: row.inventoryItemId,
      sku: row.inventoryItem.sku,
      itemName: row.inventoryItem.name,
      locationId: row.locationId,
      locationName: row.location?.name ?? null,
      purchaseOrderLineId: row.purchaseOrderLineId,
      workOrderId: row.workOrderId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
    movements: movementRows.map((row) => ({
      id: row.id,
      type: row.type,
      quantity: Number(row.quantity),
      reason: row.reason,
      serialNumbers: row.serialNumbers,
      lotNumbers: row.lotNumbers,
      expiryDate: row.expiryDate,
      itemId: row.itemId,
      sku: row.item.sku,
      itemName: row.item.name,
      locationName: row.location.name,
      createdAt: row.createdAt,
    })),
  });
}

/** Lister serier for én vare (brukes av varesiden og API). */
export async function listItemSerials(
  actor: ServiceActor,
  itemId: string,
): Promise<
  ServiceResult<{
    serials: Array<{
      id: string;
      serialNumber: string;
      lotNumber: string | null;
      status: string;
      locationName: string | null;
    }>;
  }>
> {
  if (!(await requireModule("inventory"))) return fail("not_found");
  if (!actor?.isActive || !can(actor, "equipment.view")) return fail("forbidden");
  const id = cleanId(itemId);
  if (!id) return fail("not_found");
  const rows = await prisma.inventorySerial.findMany({
    where: { inventoryItemId: id, location: locationScope(actor) },
    orderBy: [{ status: "asc" }, { serialNumber: "asc" }],
    take: 500,
    select: {
      id: true,
      serialNumber: true,
      lotNumber: true,
      status: true,
      location: { select: { name: true } },
    },
  });
  return ok({
    serials: rows.map((row) => ({
      id: row.id,
      serialNumber: row.serialNumber,
      lotNumber: row.lotNumber,
      status: row.status,
      locationName: row.location?.name ?? null,
    })),
  });
}

/** Logger en sporingsoppdatering i revisjonskjeden. */
export async function auditTracking(
  tx: Prisma.TransactionClient,
  input: {
    actor: ServiceActor;
    entityType: string;
    entityId: string;
    action: string;
    actionCode: string;
    departmentId?: string | null;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await audit(tx, {
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    actionCode: input.actionCode,
    actor: toAuditActor(input.actor),
    departmentId: input.departmentId,
    metadata: input.metadata,
  });
}

export { hasValue as _hasValueForTracking };
