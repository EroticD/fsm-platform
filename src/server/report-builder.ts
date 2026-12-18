// i18n-ignore-file: revisjonsteksten er lagrede driftsdata. Siden og
// eksporten oversetter alle visningsnavn med `reportBuilder.*`-nøklene.
/**
 * Tjenestelaget for rapportbyggeren (BI-01).
 *
 * Tilgangskontrollen følger lønnsomhet (src/server/bi.ts): bare aktive
 * kontor-/adminbrukere med `reports.view` kan liste, lagre, kjøre og eksportere
 * rapporter. I tillegg begrenser definisjonens `allowedRoles` hvilke roller en
 * delt definisjon kan kjøres av; det håndheves her på serveren og gir 403.
 *
 * Alle tall hentes via `getProfitability`, slik at felt-RBAC-maskeringen fra
 * BI-laget gjelder uendret for skjerm, CSV og PDF. Utleggsbeløp følger
 * `payrollAmounts`-gruppen og maskeres på samme måte; når gruppen er maskert
 * hentes aldri summen fra databasen.
 */

import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { parseDateOnly } from "@/lib/dates";
import {
  buildReportCsv,
  buildReportData,
  canRunReportRole,
  normalizeReportDefinitionInput,
  normalizeReportFilters,
  normalizeReportSections,
  parseStoredReportSections,
  reportBuilderFileName,
  type ReportData,
  type ReportDefinition,
  type ReportDefinitionInput,
  type ReportExpenses,
  type ReportSectionId,
} from "@/lib/report-builder";
import { renderReportBuilderPdf } from "@/lib/report-builder-pdf";
import { fieldAccess } from "@/lib/field-rbac";
import {
  normalizeBiFilters,
  type BiFilterInput,
  type BiFilters,
} from "@/lib/bi";
import { moduleEnabled } from "./modules";
import { loadFieldPolicyMatrix } from "./field-policy";
import { getProfitability } from "./bi";
import {
  can,
  fail,
  isAdminActor,
  isOfficeActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

const LIST_LIMIT = 100;

type DefinitionRow = {
  id: string;
  name: string;
  description: string | null;
  sections: Prisma.JsonValue;
  filters: Prisma.JsonValue;
  allowedRoles: string[];
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function canUseReportBuilder(actor: ServiceActor): boolean {
  return actor.isActive && isOfficeActor(actor) && can(actor, "reports.view");
}

/** Samme konvertering som i bi.ts: Decimal i kroner → hele øre. */
function oreFromMoney(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const nok =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : typeof value === "object" && "toString" in value
          ? Number(String(value))
          : NaN;
  return Number.isFinite(nok) ? Math.round(nok * 100) : 0;
}

function parseStoredFilters(value: unknown): BiFilters {
  const normalized = normalizeReportFilters(value ?? {});
  if (normalized.ok) return normalized.data;
  const fallback = normalizeBiFilters({});
  return fallback.ok
    ? fallback.data
    : { from: "", to: "", departmentId: null, customerId: null, technicianId: null };
}

function toDefinition(row: DefinitionRow): ReportDefinition {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    sections: parseStoredReportSections(row.sections),
    filters: parseStoredFilters(row.filters),
    allowedRoles: Array.isArray(row.allowedRoles) ? row.allowedRoles : [],
    createdById: row.createdById,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function definitionData(normalized: {
  name: string;
  description: string | null;
  sections: ReportSectionId[];
  filters: BiFilters;
  allowedRoles: string[];
}) {
  const filters: BiFilterInput = {
    from: normalized.filters.from,
    to: normalized.filters.to,
    departmentId: normalized.filters.departmentId ?? "",
    customerId: normalized.filters.customerId ?? "",
    technicianId: normalized.filters.technicianId ?? "",
  };
  return {
    name: normalized.name,
    description: normalized.description,
    sections: normalized.sections as unknown as Prisma.InputJsonValue,
    filters: {
      from: filters.from,
      to: filters.to,
      departmentId: normalized.filters.departmentId,
      customerId: normalized.filters.customerId,
      technicianId: normalized.filters.technicianId,
    } as Prisma.InputJsonValue,
    allowedRoles: normalized.allowedRoles,
  };
}

function auditMetadata(
  normalized: { sections: ReportSectionId[]; allowedRoles: string[]; filters: BiFilters },
): Prisma.InputJsonValue {
  return {
    sections: normalized.sections,
    allowedRoles: normalized.allowedRoles,
    from: normalized.filters.from,
    to: normalized.filters.to,
    departmentId: normalized.filters.departmentId,
    customerId: normalized.filters.customerId,
    technicianId: normalized.filters.technicianId,
  };
}

export async function listReportDefinitions(
  actor: ServiceActor,
): Promise<ServiceResult<ReportDefinition[]>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const where: Prisma.ReportDefinitionWhereInput = isAdminActor(actor)
    ? {}
    : {
        OR: [
          { createdById: actor.id },
          { allowedRoles: { has: actor.role } },
        ],
      };
  const rows = await prisma.reportDefinition.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: LIST_LIMIT,
  });
  return ok(rows.map(toDefinition));
}

export async function getReportDefinition(
  actor: ServiceActor,
  id: string,
): Promise<ServiceResult<ReportDefinition>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const trimmed = id.trim();
  if (!trimmed) return fail("invalid");
  const row = await prisma.reportDefinition.findUnique({ where: { id: trimmed } });
  if (!row) return fail("not_found");
  return ok(toDefinition(row));
}

export async function createReportDefinition(
  actor: ServiceActor,
  input: ReportDefinitionInput,
): Promise<ServiceResult<ReportDefinition>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const normalized = normalizeReportDefinitionInput(input);
  if (!normalized.ok) return fail("invalid");

  const duplicate = await prisma.reportDefinition.findFirst({
    where: {
      createdById: actor.id,
      name: { equals: normalized.data.name, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (duplicate) return fail("conflict");

  const data = definitionData(normalized.data);
  const row = await prisma.$transaction(async (tx) => {
    const created = await tx.reportDefinition.create({
      data: { ...data, createdById: actor.id },
    });
    await audit(tx, {
      entityType: "ReportDefinition",
      entityId: created.id,
      action: `Opprettet rapportdefinisjon «${normalized.data.name}»`,
      actionCode: "report_definition.created",
      actor: toAuditActor(actor),
      departmentId: actor.departmentId ?? null,
      metadata: auditMetadata(normalized.data),
    });
    return created;
  });

  return ok(toDefinition(row as DefinitionRow));
}

export async function updateReportDefinition(
  actor: ServiceActor,
  id: string,
  input: ReportDefinitionInput,
): Promise<ServiceResult<ReportDefinition>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const trimmed = id.trim();
  if (!trimmed) return fail("invalid");
  const normalized = normalizeReportDefinitionInput(input);
  if (!normalized.ok) return fail("invalid");

  const existing = await prisma.reportDefinition.findUnique({
    where: { id: trimmed },
    select: { id: true, createdById: true },
  });
  if (!existing) return fail("not_found");
  if (existing.createdById !== actor.id && !isAdminActor(actor)) {
    return fail("forbidden");
  }

  const duplicate = await prisma.reportDefinition.findFirst({
    where: {
      createdById: existing.createdById ?? actor.id,
      name: { equals: normalized.data.name, mode: "insensitive" },
      NOT: { id: trimmed },
    },
    select: { id: true },
  });
  if (duplicate) return fail("conflict");

  const data = definitionData(normalized.data);
  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.reportDefinition.update({
      where: { id: trimmed },
      data,
    });
    await audit(tx, {
      entityType: "ReportDefinition",
      entityId: trimmed,
      action: `Oppdaterte rapportdefinisjon «${normalized.data.name}»`,
      actionCode: "report_definition.updated",
      actor: toAuditActor(actor),
      departmentId: actor.departmentId ?? null,
      metadata: auditMetadata(normalized.data),
    });
    return updated;
  });

  return ok(toDefinition(row as DefinitionRow));
}

export async function deleteReportDefinition(
  actor: ServiceActor,
  id: string,
): Promise<ServiceResult<{ id: string }>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const trimmed = id.trim();
  if (!trimmed) return fail("invalid");

  const existing = await prisma.reportDefinition.findUnique({
    where: { id: trimmed },
    select: { id: true, name: true, createdById: true },
  });
  if (!existing) return fail("not_found");
  if (existing.createdById !== actor.id && !isAdminActor(actor)) {
    return fail("forbidden");
  }

  await prisma.$transaction(async (tx) => {
    await tx.reportDefinition.delete({ where: { id: trimmed } });
    await audit(tx, {
      entityType: "ReportDefinition",
      entityId: trimmed,
      action: `Slettet rapportdefinisjon «${existing.name}»`,
      actionCode: "report_definition.deleted",
      actor: toAuditActor(actor),
      departmentId: actor.departmentId ?? null,
    });
  });

  return ok({ id: trimmed });
}

export type ReportRunInput = {
  sections?: unknown;
  filters?: unknown;
  name?: string | null;
  description?: string | null;
};

function normalizeRunInput(
  input: ReportRunInput,
):
  | { ok: true; sections: ReportSectionId[]; filters: BiFilters }
  | { ok: false; reason: "invalid" } {
  const sections = normalizeReportSections(input.sections);
  if (!sections) return { ok: false, reason: "invalid" };
  const filters = normalizeReportFilters(input.filters);
  if (!filters.ok) return { ok: false, reason: "invalid" };
  return { ok: true, sections, filters: filters.data };
}

function cleanLabel(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

/**
 * Utleggsaggregat for utvalgte utleggsseksjoner. Avviste og kladd-utlegg
 * holdes utenfor; innsendte (PENDING) og godkjente (APPROVED) teller.
 * Avdelingsomfanget følger BI: kontor er låst til egen avdeling, admin kan
 * velge fritt. Når `masked` er sann hentes bare antall – aldri summen.
 */
async function loadReportExpenses(
  actor: ServiceActor,
  filters: BiFilters,
  masked: boolean,
): Promise<{ expenses: ReportExpenses | null; masked: boolean }> {
  if (!(await moduleEnabled("fieldExpenses"))) {
    return { expenses: null, masked: false };
  }
  const fromDate = parseDateOnly(filters.from);
  const toDate = parseDateOnly(filters.to);
  if (!fromDate || !toDate) return { expenses: null, masked: false };

  const scopeDepartmentId =
    actor.role === "ADMIN" ? filters.departmentId : actor.departmentId;
  if (actor.role !== "ADMIN" && !scopeDepartmentId) {
    return {
      expenses: {
        available: true,
        count: 0,
        amountOre: masked ? null : 0,
        vatOre: masked ? null : 0,
      },
      masked,
    };
  }

  const where: Prisma.ExpenseWhereInput = {
    date: { gte: fromDate, lte: toDate },
    status: { in: ["PENDING", "APPROVED"] },
    ...(scopeDepartmentId ? { departmentId: scopeDepartmentId } : {}),
    ...(filters.technicianId ? { userId: filters.technicianId } : {}),
  };

  if (masked) {
    const count = await prisma.expense.count({ where });
    return {
      expenses: { available: true, count, amountOre: null, vatOre: null },
      masked: true,
    };
  }

  const aggregate = await prisma.expense.aggregate({
    where,
    _count: true,
    _sum: { amount: true, vatAmount: true },
  });
  return {
    expenses: {
      available: true,
      count: aggregate._count ?? 0,
      amountOre: oreFromMoney(aggregate._sum?.amount ?? 0),
      vatOre: oreFromMoney(aggregate._sum?.vatAmount ?? 0),
    },
    masked: false,
  };
}

export async function runReport(
  actor: ServiceActor,
  input: ReportRunInput,
): Promise<ServiceResult<ReportData>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const normalized = normalizeRunInput(input);
  if (!normalized.ok) return fail("invalid");
  const { sections, filters } = normalized;

  // Samme avdelingssperre som BI: en ansatt kan ikke be om en annen avdeling.
  if (
    filters.departmentId &&
    actor.role !== "ADMIN" &&
    filters.departmentId !== actor.departmentId
  ) {
    return fail("forbidden");
  }

  const matrix = await loadFieldPolicyMatrix();
  const summary = await getProfitability(actor, {
    from: filters.from,
    to: filters.to,
    departmentId: filters.departmentId ?? "",
    customerId: filters.customerId ?? "",
    technicianId: filters.technicianId ?? "",
  });
  if (!summary.ok) return fail(summary.reason);

  let expenses: ReportExpenses | null = null;
  let expensesMasked = false;
  if (sections.includes("expenses")) {
    expensesMasked = fieldAccess(actor, "payrollAmounts", {}, matrix).masked;
    const loaded = await loadReportExpenses(actor, filters, expensesMasked);
    expenses = loaded.expenses;
    expensesMasked = loaded.masked;
  }

  const report = buildReportData({
    summary: summary.data,
    sections,
    expenses,
    expensesMasked,
    name: cleanLabel(input.name, 80),
    description: cleanLabel(input.description, 300),
  });
  return ok(report);
}

export async function runReportDefinition(
  actor: ServiceActor,
  id: string,
): Promise<ServiceResult<ReportData>> {
  if (!canUseReportBuilder(actor)) return fail("forbidden");
  const trimmed = id.trim();
  if (!trimmed) return fail("invalid");
  const row = await prisma.reportDefinition.findUnique({ where: { id: trimmed } });
  if (!row) return fail("not_found");
  const definition = toDefinition(row);
  if (!canRunReportRole(actor.role, definition.allowedRoles)) {
    return fail("forbidden");
  }
  return runReport(actor, {
    sections: definition.sections,
    filters: definition.filters,
    name: definition.name,
    description: definition.description,
  });
}

export type ReportExportInput = {
  definitionId?: string | null;
  sections?: unknown;
  filters?: unknown;
  name?: unknown;
  locale?: string | null;
};

export type ReportCsvExport = {
  csv: string;
  fileName: string;
  checksum: string;
  rowCount: number;
  filters: BiFilters;
};

export type ReportPdfExport = {
  buffer: Buffer;
  fileName: string;
  checksum: string;
  rowCount: number;
  filters: BiFilters;
};

async function resolveExportReport(
  actor: ServiceActor,
  input: ReportExportInput,
): Promise<ServiceResult<ReportData>> {
  const definitionId =
    typeof input.definitionId === "string" ? input.definitionId.trim() : "";
  if (definitionId) return runReportDefinition(actor, definitionId);
  return runReport(actor, {
    sections: input.sections,
    filters: input.filters,
    name: typeof input.name === "string" ? input.name : null,
  });
}

async function auditExport(
  actor: ServiceActor,
  report: ReportData,
  format: "csv" | "pdf",
  checksum: string,
  rowCount: number,
  definitionId: string | null,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await audit(tx, {
      entityType: "ReportDefinition",
      entityId: definitionId ?? checksum,
      action: `Eksporterte rapport «${report.name ?? "Uten navn"}» som ${format.toUpperCase()} for ${report.filters.from}–${report.filters.to}`,
      actionCode: "report_definition.exported",
      actor: toAuditActor(actor),
      departmentId: report.filters.departmentId ?? actor.departmentId ?? null,
      metadata: {
        format,
        checksum,
        rowCount,
        definitionId,
        sections: report.sections,
        from: report.filters.from,
        to: report.filters.to,
        departmentId: report.filters.departmentId,
        customerId: report.filters.customerId,
        technicianId: report.filters.technicianId,
        redacted: report.redactedFields.length > 0,
      },
    });
  });
}

function exportDefinitionId(input: ReportExportInput): string | null {
  return typeof input.definitionId === "string" && input.definitionId.trim()
    ? input.definitionId.trim()
    : null;
}

/** CSV-eksport med samme tallgrunnlag som forhåndsvisningen. */
export async function exportReportCsv(
  actor: ServiceActor,
  input: ReportExportInput,
): Promise<ServiceResult<ReportCsvExport>> {
  const resolved = await resolveExportReport(actor, input);
  if (!resolved.ok) return resolved;
  const report = resolved.data;
  const csv = buildReportCsv(report);
  const checksum = createHash("sha256").update(csv, "utf8").digest("hex");
  const fileName = reportBuilderFileName(report, "csv");
  const rowCount = report.metrics.length;
  await auditExport(
    actor,
    report,
    "csv",
    checksum,
    rowCount,
    exportDefinitionId(input),
  );
  return ok({ csv, fileName, checksum, rowCount, filters: report.filters });
}

/** PDF-eksport via react-pdf, med samme maskering som skjerm og CSV. */
export async function exportReportPdf(
  actor: ServiceActor,
  input: ReportExportInput,
): Promise<ServiceResult<ReportPdfExport>> {
  const resolved = await resolveExportReport(actor, input);
  if (!resolved.ok) return resolved;
  const report = resolved.data;
  const buffer = await renderReportBuilderPdf(report, {
    locale: input.locale ?? "nb",
  });
  const checksum = createHash("sha256").update(buffer).digest("hex");
  const fileName = reportBuilderFileName(report, "pdf");
  const rowCount = report.metrics.length;
  await auditExport(
    actor,
    report,
    "pdf",
    checksum,
    rowCount,
    exportDefinitionId(input),
  );
  return ok({ buffer, fileName, checksum, rowCount, filters: report.filters });
}
