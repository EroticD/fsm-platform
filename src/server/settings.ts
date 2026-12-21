// i18n-ignore-file: revisjonshandlinger og grupperingsetiketter lagres som data;
// revisjonsloggen oversettes ved visning i audit-actions.ts.
import type { Prisma, WorkStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit, auditRequestContext, auditStandalone } from "@/lib/audit";
import { isSafeLogoUrl } from "@/lib/logo";
import { isValidOrgNumber, normalizeOrgNumber } from "@/lib/brreg";
import { isBrandingLogoForActor } from "@/lib/upload-ownership";
import {
  LIMITS,
  cleanColor,
  cleanEmail,
  cleanPhone,
  cleanStatus,
  cleanText,
  cleanUrl,
} from "@/lib/sanitize";
import { cleanTemplateFieldsJson } from "@/lib/template-fields";
import { resolveTemplateClassification } from "@/lib/template-category";
import {
  can,
  fail,
  isAdminActor,
  ok,
  staffScopeFor,
  toAuditActor,
  workOrderScopeFor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

/** Fanene i innstillinger som krever en administrasjonsrettighet. */
export function canUseSettings(actor: ServiceActor): boolean {
  return (
    isAdminActor(actor) ||
    can(actor, "settings.manage") ||
    can(actor, "users.view") ||
    can(actor, "templates.manage") ||
    can(actor, "documents.manage") ||
    can(actor, "audit.view") ||
    can(actor, "reports.view")
  );
}

/**
 * Merkevare, maler, tags, avdelinger og roller for innstillingssiden.
 * Avdelinger og roller vises bare til administrator, som før.
 */
export async function getSettingsOverview(actor: ServiceActor) {
  if (!canUseSettings(actor)) return fail("forbidden");

  const isAdmin = isAdminActor(actor);
  const [branding, templates, tags, documentTags] = await Promise.all([
    prisma.branding.findFirst(),
    prisma.template.findMany({
      orderBy: { title: "asc" },
      // Brukes til å advare før en mal slettes mens den fortsatt er i bruk.
      include: {
        _count: { select: { reports: true, workOrder: true, contracts: true } },
      },
    }),
    prisma.tag.findMany({ orderBy: { name: "asc" } }),
    prisma.documentTag.findMany({ orderBy: { name: "asc" } }),
  ]);

  const departments = isAdmin
    ? await prisma.department.findMany({
        orderBy: [{ isDefault: "desc" }, { name: "asc" }],
        include: {
          _count: { select: { users: true, workOrders: true, contracts: true } },
        },
      })
    : [];
  const departmentRows = departments.map((department) => ({
    id: department.id,
    name: department.name,
    description: department.description,
    phone: department.phone,
    email: department.email,
    address: department.address,
    city: department.city,
    postalCode: department.postalCode,
    isActive: department.isActive,
    isDefault: department.isDefault,
    trackingEnabled: department.trackingEnabled,
    autoCloseMode: department.autoCloseMode,
    autoCloseTime: department.autoCloseTime,
    autoCloseDelayMinutes: department.autoCloseDelayMinutes,
    users: department._count.users,
    workOrders: department._count.workOrders,
    contracts: department._count.contracts,
  }));

  const roles = isAdmin
    ? await prisma.role.findMany({
        orderBy: [{ isSystem: "desc" }, { label: "asc" }],
        include: { _count: { select: { users: true } } },
      })
    : [];
  const roleRows = roles.map((role) => ({
    key: role.key,
    label: role.label,
    description: role.description,
    permissions: role.permissions,
    isSystem: role.isSystem,
    users: role._count.users,
  }));

  return ok({ branding, templates, tags, documentTags, departmentRows, roleRows });
}

export type SettingsOverviewResult = Awaited<
  ReturnType<typeof getSettingsOverview>
>;
export type SettingsOverviewData = Extract<
  SettingsOverviewResult,
  { ok: true }
>["data"];

export type AuditLogParams = {
  search: string;
  dateFrom: string;
  dateTo: string;
  page: number;
};

/** Aktivitetsloggen er bare for brukere med `audit.view`. */
export async function getAuditLogPage(
  actor: ServiceActor,
  params: AuditLogParams,
) {
  if (!can(actor, "audit.view")) return fail("forbidden");

  const pageSize = 50;
  const page = Math.max(1, params.page);
  const where: Prisma.AuditLogWhereInput = {};

  // Samme avdelingssperre som resten av innstillingene: administrator ser alt,
  // andre ser bare hendelser fra egen avdeling. Eldre rader uten avdeling er
  // bare synlige for administrator, slik at en slettet eller ukjent avdeling
  // ikke lekker historikk.
  if (!isAdminActor(actor)) {
    where.departmentId = actor.departmentId ?? { in: [] };
  }

  const searchQuery = params.search.trim();
  if (searchQuery) {
    where.OR = [
      { action: { contains: searchQuery, mode: "insensitive" } },
      { userName: { contains: searchQuery, mode: "insensitive" } },
      { entityType: { contains: searchQuery, mode: "insensitive" } },
    ];
  }

  if (params.dateFrom) {
    where.createdAt = { gte: new Date(params.dateFrom) };
  }
  if (params.dateTo) {
    where.createdAt = {
      ...(typeof where.createdAt === "object" && where.createdAt !== null
        ? where.createdAt
        : {}),
      lte: new Date(`${params.dateTo}T23:59:59`),
    };
  }

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: pageSize,
      skip: (page - 1) * pageSize,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return ok({ logs, total, page, pageSize });
}

export type StatisticsParams = {
  dateFrom: string;
  dateTo: string;
  status: string;
  customer: string;
  technician: string;
};

/**
 * Oppdragsstatistikk, alltid avdelingssperret. Tallene regnes ut i databasen
 * med count/groupBy i stedet for å laste alle oppdragene.
 */
export async function getStatistics(
  actor: ServiceActor,
  params: StatisticsParams,
) {
  if (!can(actor, "reports.view")) return fail("forbidden");

  const statusFilter = cleanStatus(params.status);
  const customerFilter = params.customer;
  const technicianFilter = params.technician;

  const statsWhere: Prisma.WorkOrderWhereInput = {
    ...workOrderScopeFor(actor),
  };
  if (params.dateFrom) {
    statsWhere.scheduledFor = { gte: new Date(params.dateFrom) };
  }
  if (params.dateTo) {
    statsWhere.scheduledFor = {
      ...(typeof statsWhere.scheduledFor === "object" &&
      statsWhere.scheduledFor !== null &&
      !(statsWhere.scheduledFor instanceof Date)
        ? statsWhere.scheduledFor
        : {}),
      lte: new Date(`${params.dateTo}T23:59:59`),
    };
  }
  if (statusFilter) statsWhere.status = statusFilter as WorkStatus;
  if (customerFilter) statsWhere.customerId = customerFilter;
  if (technicianFilter) {
    statsWhere.technicians = { some: { id: technicianFilter } };
  }

  // Kunder og montører for filteret. Begge listene er små og avgrensede.
  const [statsCustomers, statsTechnicians, totalWorkOrders, statusGroups, customerCounts] =
    await Promise.all([
      prisma.customer.findMany({
        where: { deletedAt: null },
        orderBy: { name: "asc" },
        take: 50,
        select: { id: true, name: true },
      }),
      prisma.user.findMany({
        where: staffScopeFor(actor),
        orderBy: { name: "asc" },
        take: 200,
        select: {
          id: true,
          name: true,
          _count: { select: { workOrders: { where: statsWhere } } },
        },
      }),
      prisma.workOrder.count({ where: statsWhere }),
      prisma.workOrder.groupBy({
        by: ["status"],
        where: statsWhere,
        _count: { _all: true },
      }),
      prisma.customer.findMany({
        where: { deletedAt: null, workOrder: { some: statsWhere } },
        orderBy: { name: "asc" },
        take: 100,
        select: {
          id: true,
          name: true,
          _count: { select: { workOrder: { where: statsWhere } } },
        },
      }),
    ]);

  const byStatus = Object.fromEntries(
    statusGroups.map((group) => [group.status, group._count._all]),
  ) as Record<string, number>;

  const byTechnician: Record<string, number> = {};
  for (const technician of statsTechnicians) {
    const count = technician._count.workOrders;
    if (count > 0) byTechnician[technician.name || "Ukjent"] = count;
  }

  const byCustomer: Record<string, number> = {};
  for (const customer of customerCounts) {
    const count = customer._count.workOrder;
    if (count > 0) byCustomer[customer.name || "Uten kunde"] = count;
  }

  // Månedlig trend: seks avgrensede count-spørringer i stedet for å hente alle
  // oppdragene. Datofilteret fra skjemaet gjelder også for trenden.
  const trendAnchor = params.dateTo
    ? new Date(`${params.dateTo}T23:59:59`)
    : new Date();
  const trendMonths = Array.from({ length: 6 }, (_, index) => {
    const start = new Date(
      trendAnchor.getFullYear(),
      trendAnchor.getMonth() - 5 + index,
      1,
    );
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
    return { start, end, key };
  });
  const trendCounts = await Promise.all(
    trendMonths.map(({ start, end }) =>
      prisma.workOrder.count({
        where: { AND: [statsWhere, { scheduledFor: { gte: start, lt: end } }] },
      }),
    ),
  );
  const monthlyTrend: Record<string, number> = {};
  trendMonths.forEach(({ key }, index) => {
    monthlyTrend[key] = trendCounts[index];
  });

  return ok({
    statsCustomers,
    statsTechnicians,
    totalWorkOrders,
    byStatus,
    byTechnician,
    byCustomer,
    monthlyTrend,
  });
}

// ---------------------------------------------------------------------------
// Merkevare
// ---------------------------------------------------------------------------

export type BrandingInput = {
  companyName?: unknown;
  primaryColor?: unknown;
  logoUrl?: unknown;
  orgNumber?: unknown;
  vatRegistered?: unknown;
  address?: unknown;
  postalCode?: unknown;
  city?: unknown;
  country?: unknown;
  email?: unknown;
  phone?: unknown;
  website?: unknown;
  bankAccount?: unknown;
  iban?: unknown;
  bic?: unknown;
  invoiceFooter?: unknown;
};

function optionalBrandingText(
  value: unknown,
  maxLength: number,
  multiline = false,
): string | null | undefined {
  if (value === undefined) return undefined;
  return cleanText(value, { maxLength, multiline }) || null;
}

export async function saveBranding(
  actor: ServiceActor,
  input: BrandingInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "settings.manage")) return fail("forbidden");

  const companyName = cleanText(input.companyName, {
    maxLength: LIMITS.title,
  });
  const primaryColor = cleanColor(input.primaryColor) || "#2563eb";
  const logoUrl = cleanUrl(input.logoUrl);

  // Bare logoer som er lastet opp gjennom appen. Eksterne URL-er kan peke på
  // interne tjenere og er en SSRF-risiko i PDF- og e-postgenerering.
  if (logoUrl && !isSafeLogoUrl(logoUrl)) return fail("invalid_logo");

  // Stien alene sier ingenting om hvem som eier filen. Logoen må være lastet
  // opp som merkevare av den som nå lagrer den – ellers kunne en hvilken som
  // helst `/uploads`-fil fra et oppdrag, en kunde eller en annen bruker bli
  // vist til alle innloggede og bakt inn i PDF-er.
  if (logoUrl && !(await isBrandingLogoForActor(logoUrl, actor.id))) {
    return fail("invalid_logo");
  }

  const existing = await prisma.branding.findFirst();

  // Leverandørfelter på lovlige dokumenter (faktura, kreditnota, tilbud).
  let orgNumber: string | null | undefined;
  if (input.orgNumber !== undefined) {
    const text = cleanText(input.orgNumber, { maxLength: 30 });
    if (!text) {
      orgNumber = null;
    } else {
      const normalized = normalizeOrgNumber(text);
      if (!normalized || !isValidOrgNumber(normalized)) {
        return fail("invalid_org_number");
      }
      orgNumber = normalized;
    }
  }

  const address = optionalBrandingText(input.address, LIMITS.line);
  const postalCode = optionalBrandingText(input.postalCode, 20);
  const city = optionalBrandingText(input.city, LIMITS.short);

  let country: string | undefined;
  if (input.country !== undefined) {
    const text = cleanText(input.country, { maxLength: LIMITS.short }).toUpperCase();
    if (!text) country = "NO";
    else if (!/^[A-Z]{2}$/.test(text)) return fail("invalid");
    else country = text;
  }

  let email: string | null | undefined;
  if (input.email !== undefined) {
    const text = cleanText(input.email, { maxLength: 254 });
    if (!text) {
      email = null;
    } else {
      const cleaned = cleanEmail(text);
      if (!cleaned) return fail("invalid");
      email = cleaned;
    }
  }

  let phone: string | null | undefined;
  if (input.phone !== undefined) {
    phone = cleanPhone(input.phone) || null;
  }

  let website: string | null | undefined;
  if (input.website !== undefined) {
    const text = cleanText(input.website, { maxLength: LIMITS.line });
    if (!text) {
      website = null;
    } else {
      if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) {
        return fail("invalid");
      }
      const candidate = /^https?:\/\//i.test(text) ? text : `https://${text}`;
      const cleaned = cleanUrl(candidate);
      if (!cleaned || !/^https?:\/\//i.test(cleaned)) return fail("invalid");
      website = cleaned;
    }
  }

  let bankAccount: string | null | undefined;
  if (input.bankAccount !== undefined) {
    const digits = cleanText(input.bankAccount, { maxLength: 40 }).replace(/[\s.-]/g, "");
    if (!digits) {
      bankAccount = null;
    } else {
      if (!/^\d{11}$/.test(digits)) return fail("invalid");
      bankAccount = digits;
    }
  }

  let iban: string | null | undefined;
  if (input.iban !== undefined) {
    const cleaned = cleanText(input.iban, { maxLength: 40 })
      .replace(/\s+/g, "")
      .toUpperCase();
    if (!cleaned) {
      iban = null;
    } else {
      if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(cleaned)) return fail("invalid");
      iban = cleaned;
    }
  }

  let bic: string | null | undefined;
  if (input.bic !== undefined) {
    const cleaned = cleanText(input.bic, { maxLength: 11 })
      .replace(/\s+/g, "")
      .toUpperCase();
    if (!cleaned) {
      bic = null;
    } else {
      if (!/^[A-Z0-9]{8}(?:[A-Z0-9]{3})?$/.test(cleaned)) return fail("invalid");
      bic = cleaned;
    }
  }

  const invoiceFooter = optionalBrandingText(input.invoiceFooter, LIMITS.text, true);
  const vatRegistered =
    input.vatRegistered === undefined
      ? (existing?.vatRegistered ?? true)
      : checkboxValue(input.vatRegistered, true);

  const data = {
    companyName,
    primaryColor,
    logoUrl: logoUrl || null,
    ...(orgNumber === undefined ? {} : { orgNumber }),
    vatRegistered,
    ...(address === undefined ? {} : { address }),
    ...(postalCode === undefined ? {} : { postalCode }),
    ...(city === undefined ? {} : { city }),
    country: country ?? existing?.country ?? "NO",
    ...(email === undefined ? {} : { email }),
    ...(phone === undefined ? {} : { phone }),
    ...(website === undefined ? {} : { website }),
    ...(bankAccount === undefined ? {} : { bankAccount }),
    ...(iban === undefined ? {} : { iban }),
    ...(bic === undefined ? {} : { bic }),
    ...(invoiceFooter === undefined ? {} : { invoiceFooter }),
  };

  const branding = await prisma.$transaction(async (tx) => {
    const saved = existing
      ? await tx.branding.update({
          where: { id: existing.id },
          data,
        })
      : await tx.branding.create({
          data,
        });

    await audit(tx, {
      entityType: "Branding",
      entityId: saved.id,
      action: `Oppdaterte merkevareinnstillinger: ${companyName}`,
      actor: toAuditActor(actor),
    });

    return saved;
  });

  return ok({ id: branding.id });
}

// ---------------------------------------------------------------------------
// Sjekklistemaler
// ---------------------------------------------------------------------------

/** Avkrysningsfelt: eksplisitt «true»/«false» vinner, ellers standardverdien. */
export function checkboxValue(value: unknown, defaultValue: boolean): boolean {
  const values = Array.isArray(value) ? value : [value];
  if (values.some((item) => item === "true" || item === "on")) return true;
  if (values.some((item) => item === "false" || item === "0")) return false;
  return defaultValue;
}

export type TemplateInput = {
  title?: unknown;
  reportName?: unknown;
  description?: unknown;
  category?: unknown;
  hmsType?: unknown;
  requiresUnits?: unknown;
  fieldsJson?: unknown;
};

function templateAuditSuffix(input: {
  category: "SERVICE" | "HMS";
  hmsType: string | null;
}): string {
  return input.category === "HMS" && input.hmsType
    ? ` [HMS: ${input.hmsType}]`
    : "";
}

export async function createTemplate(
  actor: ServiceActor,
  input: TemplateInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "templates.manage")) return fail("forbidden");

  const title = cleanText(input.title, { maxLength: LIMITS.title });
  if (!title) return fail("invalid");

  const classification = resolveTemplateClassification({
    category: input.category,
    hmsType: input.hmsType,
    defaultCategory: "SERVICE",
  });
  if (!classification) return fail("invalid");

  const reportName = cleanText(input.reportName, { maxLength: LIMITS.title }) || null;
  const description =
    cleanText(input.description, { maxLength: LIMITS.text }) || null;
  const requiresUnits = checkboxValue(input.requiresUnits, true);

  const template = await prisma.$transaction(async (tx) => {
    const created = await tx.template.create({
      data: {
        title,
        reportName,
        description,
        category: classification.category,
        hmsType: classification.hmsType,
        requiresUnits,
        fieldsJson: "[]",
      },
    });
    await audit(tx, {
      entityType: "Template",
      entityId: created.id,
      action: `Opprettet sjekkliste: ${title}${
        reportName ? ` (rapportnavn: ${reportName})` : ""
      }${requiresUnits ? "" : " (uten enheter)"}${templateAuditSuffix(
        classification,
      )}`,
      actor: toAuditActor(actor),
    });
    return created;
  });

  return ok({ id: template.id });
}

/**
 * Oppdaterer en eksisterende sjekklistemal.
 *
 * Kategori og HMS-type valideres med de samme reglene som ved opprettelse.
 * Når feltene ikke sendes med, beholder malen det den hadde – en SERVICE-mal
 * blir dermed ikke til HMS bare fordi en eldre klient mangler feltet.
 */
export async function updateTemplate(
  actor: ServiceActor,
  input: TemplateInput & { id?: unknown },
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "templates.manage")) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  const title = cleanText(input.title, { maxLength: LIMITS.title });
  if (!id || !title) return fail("invalid");

  const existing = await prisma.template.findUnique({ where: { id } });
  if (!existing) return fail("not_found");

  const classification = resolveTemplateClassification({
    category: input.category,
    hmsType: input.hmsType === undefined ? existing.hmsType : input.hmsType,
    defaultCategory: existing.category,
  });
  if (!classification) return fail("invalid");

  const reportName =
    input.reportName === undefined
      ? existing.reportName
      : cleanText(input.reportName, { maxLength: LIMITS.title }) || null;
  const description =
    input.description === undefined
      ? existing.description
      : cleanText(input.description, { maxLength: LIMITS.text }) || null;
  const requiresUnits =
    input.requiresUnits === undefined
      ? existing.requiresUnits
      : checkboxValue(input.requiresUnits, existing.requiresUnits);
  const fieldsJson =
    input.fieldsJson === undefined
      ? undefined
      : cleanTemplateFieldsJson(input.fieldsJson);

  await prisma.$transaction(async (tx) => {
    await tx.template.update({
      where: { id },
      data: {
        title,
        reportName,
        description,
        category: classification.category,
        hmsType: classification.hmsType,
        requiresUnits,
        ...(fieldsJson === undefined ? {} : { fieldsJson }),
      },
    });
    const changes = [`Endret sjekkliste: ${existing.title || title} → ${title}`];
    if ((existing.reportName ?? null) !== reportName) {
      changes.push(
        `rapportnavn: ${existing.reportName || "(tomt)"} → ${reportName || "(tomt)"}`,
      );
    }
    if ((existing.description ?? null) !== description) {
      changes.push(
        `beskrivelse: ${existing.description || "(tomt)"} → ${description || "(tomt)"}`,
      );
    }
    if ((existing.requiresUnits ?? true) !== requiresUnits) {
      changes.push(
        `enheter: ${existing.requiresUnits ?? true ? "ja" : "nei"} → ${requiresUnits ? "ja" : "nei"}`,
      );
    }
    if (existing.category !== classification.category) {
      changes.push(
        `kategori: ${existing.category} → ${classification.category}`,
      );
    }
    if ((existing.hmsType ?? null) !== classification.hmsType) {
      changes.push(
        `HMS-type: ${existing.hmsType || "(ingen)"} → ${classification.hmsType || "(ingen)"}`,
      );
    }
    await audit(tx, {
      entityType: "Template",
      entityId: id,
      action: changes.join(" · "),
      actor: toAuditActor(actor),
    });
  });

  return ok({ id });
}

/**
 * Sletter en sjekklistemal.
 *
 * Malen kan være festet til oppdrag, rapporter eller aktive serviceavtaler. En
 * hard sletting ville da fjerne malen fra historikken eller bryte en aktiv
 * avtale, så sletting nektes når den er i bruk. Svaret inneholder antall
 * referanser slik at UI kan vise hva som må ryddes først. Selve slettingen
 * logges; et blokkert forsøk logges også, med bruken som stoppet det.
 */
export async function deleteTemplate(
  actor: ServiceActor,
  input: { id?: unknown },
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  if (!id) return fail("invalid");

  const template = await prisma.template.findUnique({ where: { id } });
  if (!template) return fail("not_found");

  const [reports, activeContracts, workOrders] = await Promise.all([
    prisma.report.count({ where: { templateId: id } }),
    prisma.contract.count({ where: { templateId: id, isActive: true } }),
    prisma.workOrder.count({ where: { templates: { some: { id } } } }),
  ]);

  if (reports > 0 || activeContracts > 0 || workOrders > 0) {
    const usage = { reports, activeContracts, workOrders };
    // Avvisningen skrives utenfor en forretningstransaksjon: ingenting endres,
    // men forsøket skal likevel ligge i den hash-kjedede loggen med bruken som
    // stoppet det. `auditStandalone` gir raden sin egen transaksjon.
    await auditStandalone({
      entityType: "Template",
      entityId: id,
      action: `Blokkerte sletting av sjekklisten «${template.title}» fordi den er i bruk`,
      actionCode: "settings.template.delete_blocked",
      outcome: "DENIED",
      retentionClass: "OPS_90D",
      actor: toAuditActor(actor),
      context: await auditRequestContext(),
      metadata: usage,
    });
    return fail("in_use", usage);
  }

  await prisma.$transaction(async (tx) => {
    await tx.template.delete({ where: { id } });
    await audit(tx, {
      entityType: "Template",
      entityId: id,
      action: `Slettet sjekkliste: ${template.title}`,
      actor: toAuditActor(actor),
      metadata: { reports: 0, activeContracts: 0, workOrders: 0 },
    });
  });
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Oppdrags-tags
// ---------------------------------------------------------------------------

export async function createTag(
  actor: ServiceActor,
  input: { name?: unknown; color?: unknown },
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "templates.manage")) return fail("forbidden");

  const name = cleanText(input.name, { maxLength: LIMITS.title });
  const color = cleanColor(input.color) || "#3b82f6";
  if (!name) return fail("invalid");

  const tag = await prisma.$transaction(async (tx) => {
    const created = await tx.tag.create({ data: { name, color } });
    await audit(tx, {
      entityType: "Tag",
      entityId: created.id,
      action: `Opprettet tag: ${name}`,
      actor: toAuditActor(actor),
    });
    return created;
  });
  return ok({ id: tag.id });
}

export async function updateTag(
  actor: ServiceActor,
  input: { id?: unknown; name?: unknown; color?: unknown },
): Promise<ServiceResult> {
  if (!can(actor, "templates.manage")) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  const name = cleanText(input.name, { maxLength: LIMITS.title });
  const color = cleanColor(input.color) || "#3b82f6";
  if (!id || !name) return fail("invalid");

  const existing = await prisma.tag.findUnique({ where: { id } });
  if (!existing) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.tag.update({ where: { id }, data: { name, color } });
    await audit(tx, {
      entityType: "Tag",
      entityId: id,
      action: `Oppdaterte tag: ${existing.name} -> ${name}`,
      actor: toAuditActor(actor),
    });
  });
  return ok(undefined);
}

export async function deleteTag(
  actor: ServiceActor,
  input: { id?: unknown },
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  if (!id) return fail("invalid");

  const tag = await prisma.tag.findUnique({ where: { id } });
  if (!tag) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.tag.delete({ where: { id } });
    await audit(tx, {
      entityType: "Tag",
      entityId: id,
      action: `Slettet tag: ${tag.name}`,
      actor: toAuditActor(actor),
    });
  });
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Dokument-tags
// ---------------------------------------------------------------------------

export async function createDocumentTag(
  actor: ServiceActor,
  input: { name?: unknown; color?: unknown },
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "documents.manage")) return fail("forbidden");

  const name = cleanText(input.name, { maxLength: LIMITS.title });
  const color = cleanColor(input.color) || "#3b82f6";
  if (!name) return fail("invalid");

  const tag = await prisma.$transaction(async (tx) => {
    const created = await tx.documentTag.create({ data: { name, color } });
    await audit(tx, {
      entityType: "DocumentTag",
      entityId: created.id,
      action: `Opprettet dokument-tag: ${name}`,
      actor: toAuditActor(actor),
    });
    return created;
  });
  return ok({ id: tag.id });
}

export async function updateDocumentTag(
  actor: ServiceActor,
  input: { id?: unknown; name?: unknown; color?: unknown },
): Promise<ServiceResult> {
  if (!can(actor, "documents.manage")) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  const name = cleanText(input.name, { maxLength: LIMITS.title });
  const color = cleanColor(input.color) || "#3b82f6";
  if (!id || !name) return fail("invalid");

  const existing = await prisma.documentTag.findUnique({ where: { id } });
  if (!existing) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.documentTag.update({ where: { id }, data: { name, color } });
    await audit(tx, {
      entityType: "DocumentTag",
      entityId: id,
      action: `Oppdaterte dokument-tag: ${existing.name} -> ${name}`,
      actor: toAuditActor(actor),
    });
  });
  return ok(undefined);
}

export async function deleteDocumentTag(
  actor: ServiceActor,
  input: { id?: unknown },
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  if (!id) return fail("invalid");

  const tag = await prisma.documentTag.findUnique({ where: { id } });
  if (!tag) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.documentTag.delete({ where: { id } });
    await audit(tx, {
      entityType: "DocumentTag",
      entityId: id,
      action: `Slettet dokument-tag: ${tag.name}`,
      actor: toAuditActor(actor),
    });
  });
  return ok(undefined);
}
