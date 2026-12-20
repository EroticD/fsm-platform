// i18n-ignore-file: revisjonshandlinger lagres som stabile norske data og
// oversettes ved visning i audit-actions.ts.
import crypto from "node:crypto";
import { WorkStatus, type Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { releaseUpload } from "@/lib/upload-cleanup";
import {
  contactCreateSchema,
  contactUpdateSchema,
  customerCreateSchema,
  customerUpdateSchema,
} from "@/lib/schemas/customer";
import { unitCreateSchema, unitUpdateSchema } from "@/lib/schemas/unit";
import {
  getActiveDepartments,
  getDefaultDepartmentId,
} from "@/lib/departments";
import {
  LIMITS,
  cleanEmail,
  cleanMarkdown,
  cleanPhone,
  cleanText,
  cleanUrl,
} from "@/lib/sanitize";
import { isSafeLogoUrl } from "@/lib/logo";
import { isValidOrgNumber, normalizeOrgNumber } from "@/lib/brreg";
import { searchNormalizedIds } from "@/lib/search-sql";
import { claimUpload } from "@/lib/upload-access";
import { statUploadFile } from "@/lib/uploads";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  workOrderScopeFor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";
import { reportWorkOrderScope } from "@/lib/report-scope";
import {
  CUSTOMER_CONTACT_FIELDS,
  redactRecord,
} from "@/lib/field-rbac";
import { loadFieldPolicyMatrix } from "./field-policy";
import { contractScopeFor } from "./contracts";
import { logServerError } from "@/lib/log-context";

/** Bare filer som ligger i opplastingsmappen kan knyttes til en kunde. */
const UPLOAD_URL = /^\/uploads\/[A-Za-z0-9._-]+$/;

function attachmentKey(fileUrl: string): string | null {
  if (!UPLOAD_URL.test(fileUrl)) return null;
  return fileUrl.slice("/uploads/".length);
}

export const CUSTOMER_ACTIVE_STATUSES: WorkStatus[] = [
  WorkStatus.PLANNED,
  WorkStatus.IN_PROGRESS,
  WorkStatus.PENDING,
  WorkStatus.OPEN,
  WorkStatus.WAITING,
];

const ACTIVE_STATUSES = CUSTOMER_ACTIVE_STATUSES;

/**
 * Rapportene på kundekortet og i enhetshistorikken følger rapportomfanget:
 * bare administrator og roller med `reports.viewAllDepartments` ser rapporter
 * fra andre avdelinger. Montører skal i tillegg ikke se rapporter fra
 * kansellerte oppdrag, mens kontor og administrator beholder historikken.
 */
function reportWorkOrderScopeFor(
  actor: ServiceActor,
): Prisma.WorkOrderWhereInput {
  const scope: Prisma.WorkOrderWhereInput = {
    deletedAt: null,
    ...reportWorkOrderScope(actor),
  };
  if (actor.role !== "TECHNICIAN") return scope;
  return { AND: [scope, { status: { not: "CANCELLED" } }] };
}

/** Kundekortet viser 25 oppdrag om gangen, ikke hele historikken. */
export const CUSTOMER_ORDER_PAGE_SIZE = 25;

/** Antall rader i den sammenslåtte aktivitetsstrømmen. */
export const CUSTOMER_ACTIVITY_LIMIT = 25;

/**
 * Hvor mange oppdrag og rapporter vi henter id-er for når aktivitetsstrømmen
 * bygges. Revisjonsloggen har ingen relasjon til kunden, så vi må begrense
 * id-utvalget. Grensen holder strømmen rask også for store kunder.
 */
const CUSTOMER_ACTIVITY_ENTITY_LIMIT = 100;

export type CustomerTab =
  | "oversikt"
  | "oppdrag"
  | "utstyr"
  | "avtaler"
  | "mer";

export type CustomerTabSection =
  | "vedlegg"
  | "kontakter"
  | "portal"
  | "aktivitet"
  | null;

export type ResolvedCustomerTab = {
  tab: CustomerTab;
  section: CustomerTabSection;
};

/**
 * Nye faner har fem toppnivåer. De gamle fane-adressene beholdes som alias,
 * slik at bokmerker, varsler og handlinger som redirecter med ?tab= fortsatt
 * lander på riktig innhold.
 */
const CUSTOMER_TAB_ALIASES: Record<string, ResolvedCustomerTab> = {
  oversikt: { tab: "oversikt", section: null },
  oppdrag: { tab: "oppdrag", section: null },
  utstyr: { tab: "utstyr", section: null },
  avtaler: { tab: "avtaler", section: null },
  mer: { tab: "mer", section: null },
  // Eldre navn på Utstyr-fanen.
  enheter: { tab: "utstyr", section: null },
  // Fanene som nå bor under «Mer».
  vedlegg: { tab: "mer", section: "vedlegg" },
  dokumenter: { tab: "mer", section: "vedlegg" },
  kontakter: { tab: "mer", section: "kontakter" },
  kontakt: { tab: "mer", section: "kontakter" },
  portal: { tab: "mer", section: "portal" },
  aktivitet: { tab: "mer", section: "aktivitet" },
};

export function resolveCustomerTab(tab?: string | null): ResolvedCustomerTab {
  const key = (tab ?? "").trim().toLowerCase();
  return CUSTOMER_TAB_ALIASES[key] ?? CUSTOMER_TAB_ALIASES.oversikt;
}

export type CustomerActivityKind =
  | "customer"
  | "workOrder"
  | "report"
  | "contact";

export type CustomerActivityItem = {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  userName: string;
  createdAt: Date;
  kind: CustomerActivityKind;
  href: string | null;
};

/**
 * Valgfri avdeling og ansvarlig montør må peke på en aktiv avdeling og en
 * aktiv intern bruker. Ukjente eller slettede id-er avvises i stedet for å
 * lagres som en død referanse på kundekortet.
 */
async function validCustomerReferences(
  departmentId: string | undefined,
  responsibleTechnicianId: string | undefined,
): Promise<boolean> {
  if (departmentId) {
    const department = await prisma.department.findFirst({
      where: { id: departmentId, isActive: true },
      select: { id: true },
    });
    if (!department) return false;
  }

  if (responsibleTechnicianId) {
    const technician = await prisma.user.findFirst({
      where: {
        id: responsibleTechnicianId,
        isActive: true,
        role: { not: "CUSTOMER" },
      },
      select: { id: true },
    });
    if (!technician) return false;
  }

  return true;
}

export type CustomerDetailParams = {
  tab: string;
  orderPage: number;
  /** Fritekstsøk i Utstyr-fanen (modell, serienummer eller plassering). */
  unitQuery?: string;
  /** Fritekstsøk i Steder-fanen (navn, adresse, postnummer eller sted). */
  siteQuery?: string;
};

/** Grunndataene og de avgrensede listene kundekortet trenger. */
export async function getCustomerDetail(
  actor: ServiceActor,
  customerId: string,
  params: CustomerDetailParams,
) {
  if (!can(actor, "customers.view")) return fail("forbidden");

  const office = can(actor, "customers.manage");
  const isAdmin = isAdminActor(actor);
  const canViewReports = can(actor, "reports.view");
  const canViewEquipment = can(actor, "equipment.view");
  const canViewContracts =
    can(actor, "contracts.view") || can(actor, "contracts.manage");
  const canManageContracts = can(actor, "contracts.manage");
  const { tab: currentTab } = resolveCustomerTab(params.tab);
  const orderPage = Math.max(1, params.orderPage);
  const unitQuery = cleanText(params.unitQuery, { maxLength: LIMITS.short });
  const siteQuery = cleanText(params.siteQuery, { maxLength: LIMITS.short });
  const loadMerTab = currentTab === "mer";

  // Rapportsvarene på enhetene er bare synlige med reports.view. Uten den
  // returnerer spørringen null rader i stedet for å fjerne feltene, slik at
  // formen på kundekortet er stabil.
  const reportUnitWhere: Prisma.ReportUnitWhereInput = canViewReports
    ? {
        report: {
          deletedAt: null,
          workOrder: reportWorkOrderScopeFor(actor),
        },
      }
    : { id: { in: [] } };

  // Kunder, kontakter, enheter, avtaler, dokumenter og rapporter er felles for
  // alle avdelinger. Oppdragene på kundekortet er derimot avdelingssperret.
  // Den lagrede feltpolicyen lastes én gang per kall, parallelt med kunden.
  const [customer, matrix] = await Promise.all([
    prisma.customer.findFirst({
      where: { id: customerId, deletedAt: null },
      include: {
      department: true,
      responsibleTechnician: true,
      contacts: {
        orderBy: { name: "asc" },
        take: 100,
        include: { portalDelegation: true },
      },
      contracts: {
        // C-05: Avtaler er avdelingssperret. Uten dette filteret kunne
        // kontoret se og redigere avtaler som hører til en annen avdeling.
        where: contractScopeFor(actor),
        orderBy: { startDate: "desc" },
        take: 50,
        include: {
          department: true,
          template: true,
          slaPolicy: {
            select: {
              id: true,
              name: true,
              responseMinutes: true,
              resolutionMinutes: true,
              businessHoursOnly: true,
            },
          },
          priceList: {
            select: {
              id: true,
              name: true,
              items: { orderBy: { code: "asc" }, take: 200 },
            },
          },
          lines: {
            orderBy: { createdAt: "asc" },
            take: 200,
            include: {
              product: {
                select: {
                  id: true,
                  model: true,
                  serialNumber: true,
                  location: true,
                },
              },
            },
          },
          workOrders: {
            where: workOrderScopeFor(actor),
            orderBy: { scheduledFor: "desc" },
            take: 1,
            select: { id: true, title: true, scheduledFor: true, status: true },
          },
        },
      },
      attachments: { orderBy: { createdAt: "desc" }, take: 100 },
      _count: {
        select: {
          contacts: true,
          contracts: { where: contractScopeFor(actor) },
          products: true,
          attachments: true,
        },
      },
      },
    }),
    loadFieldPolicyMatrix(),
  ]);
  if (!customer) return fail("not_found");

  // Steder hører til kunden og lastes bare på «Mer»-fanen. Søket går mot den
  // normaliserte indeksen og er avgrenset til samme `customerId` som resten av
  // kundekortet, så en annen kundes steder verken telles eller returneres.
  let sites: Array<{
    id: string;
    name: string;
    address: string | null;
    postalCode: string | null;
    city: string | null;
    isPrimary: boolean;
    latitude: number | null;
    longitude: number | null;
  }> = [];
  let siteTotal = 0;
  if (loadMerTab) {
    const siteHits = siteQuery
      ? await searchNormalizedIds(
          "CustomerSite",
          siteQuery,
          200,
          undefined,
          false,
          { customerId },
        )
      : null;
    const siteIds = siteHits?.map((hit) => hit.id) ?? null;
    if (!siteHits || (siteIds && siteIds.length > 0)) {
      sites = await prisma.customerSite.findMany({
        where: { customerId, ...(siteIds ? { id: { in: siteIds } } : {}) },
        orderBy: [{ isPrimary: "desc" }, { name: "asc" }, { id: "asc" }],
        take: 200,
        select: {
          id: true,
          name: true,
          address: true,
          postalCode: true,
          city: true,
          isPrimary: true,
          latitude: true,
          longitude: true,
        },
      });
    }
    siteTotal = siteHits
      ? Number(siteHits[0]?.total ?? 0) || 0
      : await prisma.customerSite.count({ where: { customerId } });
  }

  const templates = office
    ? await prisma.template.findMany({ orderBy: { title: "asc" } })
    : [];
  const departments = isAdmin ? await getActiveDepartments() : [];
  const defaultDepartmentId = office ? await getDefaultDepartmentId() : null;

  // Avtaleeditoren trenger aktive SLA-policyer, prislister og kundens utstyr.
  const loadContractOptions =
    currentTab === "avtaler" && canViewContracts;
  const [slaPolicies, priceLists, contractProducts] = await Promise.all([
    loadContractOptions
      ? prisma.slaPolicy.findMany({
          where: {
            isActive: true,
            ...(isAdmin
              ? {}
              : {
                  OR: [
                    { departmentId: null },
                    { departmentId: actor.departmentId ?? "" },
                  ],
                }),
          },
          orderBy: { name: "asc" },
          take: 100,
          select: { id: true, name: true, departmentId: true },
        })
      : Promise.resolve([]),
    loadContractOptions
      ? prisma.priceList.findMany({
          where: { isActive: true },
          orderBy: { name: "asc" },
          take: 100,
          select: {
            id: true,
            name: true,
            items: { orderBy: { code: "asc" }, take: 200 },
          },
        })
      : Promise.resolve([]),
    loadContractOptions
      ? prisma.product.findMany({
          where: { customerId },
          orderBy: { model: "asc" },
          take: 300,
          select: {
            id: true,
            model: true,
            serialNumber: true,
            location: true,
          },
        })
      : Promise.resolve([]),
  ]);

  // Kansellerte oppdrag er avsluttet og skal ikke vises til montørene.
  // Kontoret ser dem fortsatt i kundekortet.
  const statusFilter: Prisma.WorkOrderWhereInput[] =
    actor.role !== "TECHNICIAN" ? [] : [{ status: { not: "CANCELLED" } }];
  const orderWhere: Prisma.WorkOrderWhereInput = {
    customerId,
    AND: [workOrderScopeFor(actor), ...statusFilter],
  };
  // Rapporter på kundekortet følger rapportomfanget, ikke oppdragslisten:
  // bare administrator og reports.viewAllDepartments ser andre avdelinger.
  const reportOrderWhere: Prisma.WorkOrderWhereInput = {
    customerId,
    ...reportWorkOrderScopeFor(actor),
  };

  // Aktivitetsstrømmen skal vise alt som faktisk har skjedd med kunden:
  // kundekortet, oppdragene, rapportene og kontaktpersonene. Revisjonsloggen
  // har ingen kunde-relasjon, så vi henter et begrenset utvalg id-er først.
  // Oppdragene er avdelingssperret, og rapportene følger rapportomfanget i
  // tillegg til reports.view. Dermed lekker ikke andre avdelingers historikk inn.
  const loadActivity = currentTab === "oversikt" || loadMerTab;
  let activityWorkOrderIds: string[] = [];
  let activityReportWorkOrders = new Map<string, string>();

  if (loadActivity) {
    const [activityWorkOrderRows, activityReportRows] = await Promise.all([
      prisma.workOrder.findMany({
        where: orderWhere,
        orderBy: { updatedAt: "desc" },
        take: CUSTOMER_ACTIVITY_ENTITY_LIMIT,
        select: { id: true },
      }),
      canViewReports
        ? prisma.report.findMany({
            where: { deletedAt: null, workOrder: reportOrderWhere },
            orderBy: { completedAt: "desc" },
            take: CUSTOMER_ACTIVITY_ENTITY_LIMIT,
            select: { id: true, workOrderId: true },
          })
        : Promise.resolve([] as Array<{ id: string; workOrderId: string }>),
    ]);

    activityWorkOrderIds = activityWorkOrderRows.map((row) => row.id);
    activityReportWorkOrders = new Map(
      activityReportRows.map((row) => [row.id, row.workOrderId]),
    );
  }

  const contactIds = customer.contacts.map((contact) => contact.id);
  const activityAuditFilters: Prisma.AuditLogWhereInput[] = [
    { entityType: "Customer", entityId: customerId },
  ];
  if (contactIds.length > 0) {
    activityAuditFilters.push({
      entityType: "Contact",
      entityId: { in: contactIds },
    });
  }
  if (activityWorkOrderIds.length > 0) {
    activityAuditFilters.push({
      entityType: "WorkOrder",
      entityId: { in: activityWorkOrderIds },
    });
  }
  if (activityReportWorkOrders.size > 0) {
    activityAuditFilters.push({
      entityType: "Report",
      entityId: { in: [...activityReportWorkOrders.keys()] },
    });
  }

  const [
    activityLogs,
    customerAuditLogs,
    customerComments,
    portalUsers,
  ] = await Promise.all([
    loadActivity
      ? prisma.auditLog.findMany({
          where: { OR: activityAuditFilters },
          orderBy: { createdAt: "desc" },
          take: CUSTOMER_ACTIVITY_LIMIT,
        })
      : Promise.resolve([]),
    // Revisjonsloggen under «Mer» viser bare kundens egne rader. Den er en
    // fallback for hendelser som ikke har en egen side å lenke til.
    loadMerTab
      ? prisma.auditLog.findMany({
          where: { entityType: "Customer", entityId: customerId },
          orderBy: { createdAt: "desc" },
          take: 50,
        })
      : Promise.resolve([]),
    loadMerTab
      ? prisma.comment.findMany({
          where: { customerId },
          orderBy: { createdAt: "desc" },
          take: 50,
        })
      : Promise.resolve([]),
    (loadMerTab || currentTab === "oversikt") && office
      ? prisma.user.findMany({
          where: { customerId, role: "CUSTOMER" },
          orderBy: { name: "asc" },
          include: { contact: true },
          take: 100,
        })
      : Promise.resolve([]),
  ]);

  const activityWorkOrderIdSet = new Set(activityWorkOrderIds);
  const activityFeed: CustomerActivityItem[] = activityLogs.flatMap((log) => {
    let kind: CustomerActivityKind;
    let href: string | null;

    switch (log.entityType) {
      case "WorkOrder":
        if (!activityWorkOrderIdSet.has(log.entityId)) return [];
        kind = "workOrder";
        href = `/oppdrag/${log.entityId}`;
        break;
      case "Report": {
        const workOrderId = activityReportWorkOrders.get(log.entityId);
        if (!workOrderId) return [];
        kind = "report";
        href = `/rapporter/${workOrderId}`;
        break;
      }
      case "Contact":
        kind = "contact";
        href = `/kunder/${customerId}?tab=mer#kontakter`;
        break;
      case "Customer":
        kind = "customer";
        href = `/kunder/${customerId}?tab=mer#aktivitet`;
        break;
      default:
        return [];
    }

    return [
      {
        id: log.id,
        entityType: log.entityType,
        entityId: log.entityId,
        action: log.action,
        userName: log.userName,
        createdAt: log.createdAt,
        kind,
        href,
      },
    ];
  });

  // Enhetsfanen lastes først når den åpnes. Servicehistorikken per enhet er
  // begrenset til de 25 nyeste kontrollene; totalen kommer fra _count.
  // Enheter og servicehistorikk krever equipment.view. Historikken er i
  // tillegg begrenset til oppdrag aktøren kan se, og til reports.view.
  //
  // Søket bruker den normaliserte indeksen og er avgrenset til kundens egne
  // enheter. Da er «å»/«a», aksenter og tegnsetting likegyldig, og en annen
  // kundes enheter kan verken telle med eller dukke opp i trefflista.
  let unitIds: string[] | null = null;
  let unitTotal = customer._count.products;
  if (currentTab === "utstyr" && canViewEquipment && unitQuery) {
    const hits = await searchNormalizedIds(
      "Product",
      unitQuery,
      100,
      undefined,
      false,
      { customerId },
    );
    unitIds = hits.map((hit) => hit.id);
    unitTotal = Number(hits[0]?.total ?? hits.length) || 0;
  }

  const products =
    currentTab === "utstyr" &&
    canViewEquipment &&
    (!unitQuery || (unitIds?.length ?? 0) > 0)
      ? await prisma.product.findMany({
          where: { customerId, ...(unitIds ? { id: { in: unitIds } } : {}) },
          orderBy: { model: "asc" },
          take: 100,
          include: {
            reportUnits: {
              where: reportUnitWhere,
              orderBy: { createdAt: "desc" },
              take: 25,
              include: {
                report: {
                  select: {
                    id: true,
                    createdAt: true,
                    workOrderId: true,
                    template: { select: { title: true, fieldsJson: true } },
                    workOrder: {
                      select: { id: true, title: true, scheduledFor: true },
                    },
                  },
                },
              },
            },
            _count: {
              select: { reportUnits: { where: reportUnitWhere } },
            },
          },
        })
      : [];

  const loadOrders =
    currentTab === "oppdrag" || currentTab === "oversikt";

  const [
    totalOrders,
    activeOrders,
    completedOrders,
    reportCount,
    nextOrder,
    orderRows,
  ] = await Promise.all([
    prisma.workOrder.count({ where: orderWhere }),
    prisma.workOrder.count({
      where: { AND: [orderWhere, { status: { in: ACTIVE_STATUSES } }] },
    }),
    prisma.workOrder.count({
      where: { AND: [orderWhere, { status: "COMPLETED" }] },
    }),
    prisma.report.count({
      where: { deletedAt: null, workOrder: reportOrderWhere },
    }),
    prisma.workOrder.findFirst({
      where: {
        AND: [
          orderWhere,
          { status: { in: ACTIVE_STATUSES } },
          { scheduledFor: { gte: new Date() } },
        ],
      },
      orderBy: { scheduledFor: "asc" },
      select: { id: true, title: true, scheduledFor: true, status: true },
    }),
    loadOrders
      ? prisma.workOrder.findMany({
          where: orderWhere,
          orderBy: { scheduledFor: "desc" },
          take:
            currentTab === "oppdrag" ? CUSTOMER_ORDER_PAGE_SIZE : 3,
          skip:
            currentTab === "oppdrag"
              ? (orderPage - 1) * CUSTOMER_ORDER_PAGE_SIZE
              : 0,
          select: {
            id: true,
            title: true,
            status: true,
            scheduledFor: true,
            description: true,
            technicians: { select: { name: true }, take: 10 },
            _count: { select: { reports: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  // Feltnivå-RBAC: kontaktinfo maskeres når den lagrede matrisen sier det;
  // navn, adresse og oppdrag forblir lesbare. Standardmatrisen gir alle full
  // tilgang til customerContact, slik at dagens tilgang er uendret.
  const safeCustomer = redactRecord(actor, customer, {
    group: "customerContact",
    fields: CUSTOMER_CONTACT_FIELDS,
    customerId: customer.id,
    matrix,
  });
  const safeContacts = customer.contacts.map((contact) =>
    redactRecord(actor, contact, {
      group: "customerContact",
      fields: CUSTOMER_CONTACT_FIELDS,
      customerId: customer.id,
      matrix,
    }),
  );
  const safePortalUsers = portalUsers.map((user) =>
    redactRecord(actor, user, {
      group: "customerContact",
      fields: CUSTOMER_CONTACT_FIELDS,
      customerId: customer.id,
      matrix,
    }),
  );

  return ok({
    customer: { ...safeCustomer, contacts: safeContacts },
    customerAuditLogs,
    customerComments,
    activityFeed,
    recentActivity: activityFeed.slice(0, 5),
    portalUsers: safePortalUsers,
    templates,
    departments,
    defaultDepartmentId,
    slaPolicies,
    priceLists,
    contractProducts,
    canManageContracts,
    products,
    unitTotal,
    unitQuery,
    sites,
    siteTotal,
    siteQuery,
    totalOrders,
    activeOrders,
    completedOrders,
    reportCount,
    nextOrder,
    visibleWorkOrders: orderRows,
    orderTotalPages: Math.max(
      1,
      Math.ceil(totalOrders / CUSTOMER_ORDER_PAGE_SIZE),
    ),
    recentOrders:
      currentTab === "oppdrag" ? [] : orderRows.slice(0, 3),
  });
}

export type CustomerDetailResult = Awaited<
  ReturnType<typeof getCustomerDetail>
>;
export type CustomerDetailData = Extract<
  CustomerDetailResult,
  { ok: true }
>["data"];

/**
 * Én enhet med kunden den hører til og den avgrensede servicehistorikken.
 * Enheter er felles for alle avdelinger, men historikken følger oppdragene
 * aktøren kan se og krever reports.view.
 */
export async function getUnitDetail(actor: ServiceActor, unitId: string) {
  if (!can(actor, "customers.view") || !can(actor, "equipment.view")) {
    return fail("forbidden");
  }

  const canViewReports = can(actor, "reports.view");
  const reportUnitWhere: Prisma.ReportUnitWhereInput = canViewReports
    ? {
        report: {
          deletedAt: null,
          workOrder: reportWorkOrderScopeFor(actor),
        },
      }
    : { id: { in: [] } };

  const id = cleanText(unitId, { maxLength: LIMITS.line });
  if (!id) return fail("not_found");

  const unit = await prisma.product.findFirst({
    where: { id, customer: { deletedAt: null } },
    include: {
      customer: { select: { id: true, name: true } },
      reportUnits: {
        where: reportUnitWhere,
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          report: {
            select: {
              id: true,
              createdAt: true,
              workOrderId: true,
              template: { select: { title: true, fieldsJson: true } },
              workOrder: {
                select: { id: true, title: true, scheduledFor: true },
              },
            },
          },
        },
      },
      _count: {
        select: { reportUnits: { where: reportUnitWhere } },
      },
    },
  });
  if (!unit) return fail("not_found");

  return ok({ unit, canViewReports });
}

export type UnitDetailResult = Awaited<ReturnType<typeof getUnitDetail>>;
export type UnitDetailData = Extract<
  UnitDetailResult,
  { ok: true }
>["data"];

/** Valgene redigeringssiden trenger, i tillegg til selve kunden. */
export async function getCustomerEditOptions(
  actor: ServiceActor,
  customerId: string,
) {
  if (!can(actor, "customers.manage")) return fail("forbidden");

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
  });
  if (!customer) return fail("not_found");

  const [departments, technicians] = await Promise.all([
    prisma.department.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["ADMIN", "OFFICE", "TECHNICIAN"] },
      },
      orderBy: { name: "asc" },
      take: 100,
    }),
  ]);

  // Den ansvarlige montøren må være med i listen selv om vedkommende faller
  // utenfor det avgrensede utvalget.
  const technicianOptions = [...technicians];
  if (
    customer.responsibleTechnicianId &&
    !technicianOptions.some(
      (technician) => technician.id === customer.responsibleTechnicianId,
    )
  ) {
    const currentTechnician = await prisma.user.findUnique({
      where: { id: customer.responsibleTechnicianId },
    });
    if (currentTechnician) technicianOptions.unshift(currentTechnician);
  }

  return ok({ customer, departments, technicianOptions });
}

export type CustomerInput = {
  name?: unknown;
  orgNumber?: unknown;
  address?: unknown;
  postalCode?: unknown;
  city?: unknown;
  phone?: unknown;
  departmentId?: unknown;
  responsibleTechnicianId?: unknown;
};

type OrgNumberCheck =
  | { valid: true; value: string | null }
  | { valid: false };

/**
 * Normaliserer og kontrollregner organisasjonsnummeret.
 *
 * Tomt felt er lov – mange kunder registreres før org.nr. er kjent. Er feltet
 * fylt ut, må det være ni siffer med riktig mod11-kontrollsiffer, ellers
 * avvises hele skjemaet i stedet for at et feilskrevet nummer lagres.
 *
 * `previous` gjør at en gammel, ugyldig verdi kan stå urørt: da skal ikke en
 * helt annen endring (telefon, notat) blokkeres fordi nummeret ble lagret før
 * valideringen fantes. Nye eller endrede verdier valideres alltid.
 */
function checkOrgNumber(raw: string, previous?: string | null): OrgNumberCheck {
  if (!raw.trim()) return { valid: true, value: null };

  const normalized = normalizeOrgNumber(raw);
  if (!normalized || !isValidOrgNumber(normalized)) {
    if (previous && raw.trim() === previous.trim()) {
      return { valid: true, value: previous.trim() };
    }
    return { valid: false };
  }

  return { valid: true, value: normalized };
}

/** Registrerer en ny kunde i katalogen. */
export async function createCustomer(
  actor: ServiceActor,
  input: CustomerInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "customers.manage")) return fail("forbidden");

  const parsed = customerCreateSchema.safeParse({
    name: cleanText(input.name, { maxLength: LIMITS.title }),
    orgNumber: cleanText(input.orgNumber, { maxLength: LIMITS.line }),
    address: cleanText(input.address, { maxLength: LIMITS.line }),
    postalCode: cleanText(input.postalCode, { maxLength: 20 }),
    city: cleanText(input.city, { maxLength: LIMITS.short }),
    phone: cleanPhone(input.phone),
    departmentId: cleanText(input.departmentId, { maxLength: LIMITS.line }),
    responsibleTechnicianId: cleanText(input.responsibleTechnicianId, {
      maxLength: LIMITS.line,
    }),
  });
  if (!parsed.success) return fail("invalid");
  const {
    name,
    orgNumber,
    address,
    postalCode,
    city,
    phone,
    departmentId,
    responsibleTechnicianId,
  } = parsed.data;

  const orgNumberCheck = checkOrgNumber(orgNumber);
  if (!orgNumberCheck.valid) return fail("invalid_org_number");
  const normalizedOrgNumber = orgNumberCheck.value;

  // Samme org.nr. på to kunder gjør katalogen, fakturaene og
  // registervakten tvetydig. Sjekken er myk sletting bevisst: en slettet
  // kunde skal ikke blokkere at nummeret tas i bruk igjen.
  if (normalizedOrgNumber) {
    const duplicate = await prisma.customer.findFirst({
      where: { orgNumber: normalizedOrgNumber, deletedAt: null },
      select: { id: true },
    });
    if (duplicate) return fail("duplicate_org_number");
  }

  if (
    !(await validCustomerReferences(departmentId, responsibleTechnicianId))
  ) {
    return fail("invalid");
  }

  try {
    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          name,
          orgNumber: normalizedOrgNumber,
          address: address || null,
          postalCode: postalCode || null,
          city: city || null,
          phone: phone || null,
          departmentId: departmentId || null,
          responsibleTechnicianId: responsibleTechnicianId || null,
        },
      });
      await audit(tx, {
        entityType: "Customer",
        entityId: created.id,
        action: `Opprettet kunde: ${name}`,
        actor: toAuditActor(actor),
      });
      return created;
    });
    return ok({ id: customer.id });
  } catch (error) {
    await logServerError("Feil ved opprettelse av kunde", error);
    return fail("error");
  }
}

export type CustomerUpdateInput = {
  name?: unknown;
  customerNumber?: unknown;
  orgNumber?: unknown;
  brandColor?: unknown;
  logoUrl?: unknown;
  address?: unknown;
  postalCode?: unknown;
  city?: unknown;
  phone?: unknown;
  email?: unknown;
  notes?: unknown;
  departmentId?: unknown;
  responsibleTechnicianId?: unknown;
};

/**
 * Før/etter for kundefeltene som faktisk endret seg. Tom verdi skrives som
 * `null`, slik at «fjernet» og «uendret» ikke blandes sammen.
 */
function customerFieldChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Record<string, { from: string | null; to: string | null }> {
  const changes: Record<string, { from: string | null; to: string | null }> = {};
  for (const [field, next] of Object.entries(after)) {
    const from = (before[field] as string | null | undefined) ?? null;
    const to = (next as string | null | undefined) ?? null;
    if (from !== to) changes[field] = { from, to };
  }
  return changes;
}

/** Oppdaterer kundekortet. */
export async function updateCustomer(
  actor: ServiceActor,
  customerId: string,
  input: CustomerUpdateInput,
): Promise<ServiceResult> {
  if (!can(actor, "customers.manage")) return fail("forbidden");

  const parsed = customerUpdateSchema.safeParse({
    name: cleanText(input.name, { maxLength: LIMITS.title }),
    customerNumber: cleanText(input.customerNumber, {
      maxLength: LIMITS.line,
    }),
    orgNumber: cleanText(input.orgNumber, { maxLength: LIMITS.line }),
    brandColor: cleanText(input.brandColor, { maxLength: 20 }),
    logoUrl: cleanUrl(input.logoUrl),
    address: cleanText(input.address, { maxLength: LIMITS.line }),
    postalCode: cleanText(input.postalCode, { maxLength: 20 }),
    city: cleanText(input.city, { maxLength: LIMITS.short }),
    phone: cleanPhone(input.phone),
    email: cleanEmail(input.email),
    notes: cleanMarkdown(input.notes),
    departmentId: cleanText(input.departmentId, { maxLength: LIMITS.line }),
    responsibleTechnicianId: cleanText(input.responsibleTechnicianId, {
      maxLength: LIMITS.line,
    }),
  });
  if (!parsed.success) return fail("invalid");

  const {
    name,
    customerNumber,
    orgNumber,
    brandColor,
    logoUrl,
    address,
    postalCode,
    city,
    phone,
    email,
    notes,
    departmentId,
    responsibleTechnicianId,
  } = parsed.data;

  // Kunden selv er ikke et duplikat av seg selv; bare andre aktive kunder
  // med samme nummer blokkerer lagringen.
  const current = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { orgNumber: true },
  });
  const orgNumberCheck = checkOrgNumber(orgNumber, current?.orgNumber ?? null);
  if (!orgNumberCheck.valid) return fail("invalid_org_number");
  const normalizedOrgNumber = orgNumberCheck.value;
  if (normalizedOrgNumber) {
    const duplicate = await prisma.customer.findFirst({
      where: {
        orgNumber: normalizedOrgNumber,
        deletedAt: null,
        id: { not: customerId },
      },
      select: { id: true },
    });
    if (duplicate) return fail("duplicate_org_number");
  }

  if (
    !(await validCustomerReferences(departmentId, responsibleTechnicianId))
  ) {
    return fail("invalid");
  }

  if (logoUrl) {
    if (!isSafeLogoUrl(logoUrl)) return fail("invalid_logo");
    const storedName = logoUrl.slice("/uploads/".length);
    const owned = await prisma.upload.findFirst({
      where: {
        storedName,
        OR: [
          { ownerType: "CUSTOMER", ownerId: customerId },
          { ownerType: "BRANDING", customerId },
        ],
      },
      select: { id: true },
    });
    if (!owned) return fail("invalid_logo");
  }

  try {
    await prisma.$transaction(async (tx) => {
      // Verdiene før endringen, slik at loggen viser hva som faktisk ble
      // endret – ikke bare at noen trykket «lagre».
      const before = await tx.customer.findUnique({
        where: { id: customerId },
        select: {
          name: true,
          customerNumber: true,
          orgNumber: true,
          address: true,
          postalCode: true,
          city: true,
          email: true,
          departmentId: true,
          responsibleTechnicianId: true,
        },
      });

      await tx.customer.update({
        where: { id: customerId },
        data: {
          name,
          customerNumber: customerNumber || null,
          orgNumber: normalizedOrgNumber,
          brandColor: brandColor || "#2563eb",
          logoUrl: logoUrl || null,
          address: address || null,
          postalCode: postalCode || null,
          city: city || null,
          phone: phone || null,
          email: email || null,
          notes: notes || null,
          departmentId: departmentId || null,
          responsibleTechnicianId: responsibleTechnicianId || null,
        },
      });
      const changes = before
        ? customerFieldChanges(before as unknown as Record<string, unknown>, {
            name,
            customerNumber: customerNumber || null,
            orgNumber: normalizedOrgNumber,
            address: address || null,
            postalCode: postalCode || null,
            city: city || null,
            email: email || null,
            departmentId: departmentId || null,
            responsibleTechnicianId: responsibleTechnicianId || null,
          })
        : null;
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `Endret kundeinformasjon: ${name}`,
        actor: toAuditActor(actor),
        actionCode: "customer.updated",
        metadata: changes
          ? { changes, changedFields: Object.keys(changes) }
          : { changedFields: [] },
      });
    });
    return ok(undefined);
  } catch (error) {
    await logServerError("Feil ved oppdatering av kunde", error, { customerId });
    return fail("error");
  }
}

// ---------------------------------------------------------------------------
// Kontaktpersoner
// ---------------------------------------------------------------------------

export type ContactCreateInput = {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  role?: unknown;
};

export async function addContact(
  actor: ServiceActor,
  customerId: string,
  input: ContactCreateInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "customers.manage")) return fail("forbidden");

  const parsed = contactCreateSchema.safeParse({
    name: cleanText(input.name, { maxLength: LIMITS.title }),
    email: cleanEmail(input.email),
    phone: cleanPhone(input.phone),
    role: cleanText(input.role, { maxLength: LIMITS.short }),
  });
  if (!parsed.success) return fail("invalid");
  const { name, email, phone, role } = parsed.data;

  try {
    const contact = await prisma.$transaction(async (tx) => {
      const created = await tx.contact.create({
        data: {
          name,
          email: email || null,
          phone: phone || null,
          role: role || null,
          customerId,
        },
      });
      // Kontaktpersonen er en del av kundekortet; kundens id er stabil.
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `La til kontaktperson: ${name}`,
        actor: toAuditActor(actor),
        metadata: { contactId: created.id },
      });
      return created;
    });
    return ok({ id: contact.id });
  } catch (error) {
    await logServerError("Feil ved opprettelse av kontaktperson", error, {
      customerId,
    });
    return fail("error");
  }
}

export async function updateContact(
  actor: ServiceActor,
  customerId: string,
  input: ContactCreateInput & { id?: unknown },
): Promise<ServiceResult> {
  if (!can(actor, "customers.manage")) return fail("forbidden");

  const parsed = contactUpdateSchema.safeParse({
    id: cleanText(input.id, { maxLength: LIMITS.line }),
    name: cleanText(input.name, { maxLength: LIMITS.title }),
    email: cleanEmail(input.email),
    phone: cleanPhone(input.phone),
    role: cleanText(input.role, { maxLength: LIMITS.short }),
  });
  if (!parsed.success) return fail("invalid");
  const { id, name, email, phone, role } = parsed.data;

  const existing = await prisma.contact.findFirst({
    where: { id, customerId },
    select: { id: true },
  });
  if (!existing) return fail("not_found");

  try {
    await prisma.$transaction(async (tx) => {
      await tx.contact.update({
        where: { id },
        data: {
          name,
          email: email || null,
          phone: phone || null,
          role: role || null,
        },
      });
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `Endret kontaktperson: ${name}`,
        actor: toAuditActor(actor),
        metadata: { contactId: id },
      });
    });
    return ok(undefined);
  } catch (error) {
    await logServerError("Feil ved oppdatering av kontaktperson", error, {
      customerId,
    });
    return fail("error");
  }
}

export async function deleteContact(
  actor: ServiceActor,
  customerId: string,
  input: { id?: unknown },
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const id = cleanText(input.id, { maxLength: LIMITS.line });
  if (!id) return fail("invalid");

  try {
    const contact = await prisma.contact.findFirst({
      where: { id, customerId },
    });
    if (!contact) return fail("not_found");

    await prisma.$transaction(async (tx) => {
      // Kontakten kan være koblet til en kundeportalbruker. Relasjonen er
      // ON DELETE SET NULL, så brukeren ville ellers beholdt både kunde- og
      // innloggingstilgang etter at kontaktpersonen er fjernet. Deaktiver
      // brukeren og ugyldiggjør øktene før kontakten slettes.
      const portalUsers = await tx.user.updateMany({
        where: { contactId: id },
        data: {
          isActive: false,
          sessionVersion: { increment: 1 },
          calendarTokenHash: null,
          calendarTokenCreatedAt: null,
          calendarTokenLastUsedAt: null,
        },
      });

      await tx.contact.delete({ where: { id } });
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `Slettet kontaktperson: ${contact.name || "Ukjent"}`,
        actor: toAuditActor(actor),
        metadata: {
          contactId: id,
          deactivatedPortalUsers: portalUsers.count,
        },
      });
    });
    return ok(undefined);
  } catch (error) {
    await logServerError("Feil ved sletting av kontaktperson", error, { customerId });
    return fail("error");
  }
}

// ---------------------------------------------------------------------------
// Enheter
// ---------------------------------------------------------------------------

export type UnitCreateInput = {
  customerId?: unknown;
  model?: unknown;
  serialNumber?: unknown;
  location?: unknown;
};

async function findUnitForCustomer(id: string, customerId: string) {
  if (!id || !customerId) return null;
  const unit = await prisma.product.findUnique({ where: { id } });
  if (!unit || unit.customerId !== customerId) return null;
  return unit;
}

export async function createUnit(
  actor: ServiceActor,
  input: UnitCreateInput,
): Promise<ServiceResult<{ id: string }>> {
  if (!can(actor, "equipment.manage")) return fail("forbidden");

  const parsed = unitCreateSchema.safeParse({
    customerId: cleanText(input.customerId, { maxLength: LIMITS.line }),
    model: cleanText(input.model, { maxLength: LIMITS.title }),
    serialNumber: cleanText(input.serialNumber, { maxLength: LIMITS.line }),
    location: cleanText(input.location, { maxLength: LIMITS.line }),
  });
  if (!parsed.success) return fail("invalid");
  const { customerId, model, serialNumber, location } = parsed.data;

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true },
  });
  if (!customer) return fail("not_found");

  try {
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          customerId,
          model,
          serialNumber: serialNumber || null,
          location: location || null,
          qrToken: crypto.randomUUID().replace(/-/g, ""),
        },
      });
      // Enheten er en del av kundekortet, så hendelsen følger kundens id.
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `La til enhet: ${model}${serialNumber ? ` (SN: ${serialNumber})` : ""}`,
        actor: toAuditActor(actor),
        metadata: { productId: created.id },
      });
      return created;
    });
    return ok({ id: product.id });
  } catch (error) {
    await logServerError("Feil ved opprettelse av enhet", error, { customerId });
    return fail("error");
  }
}

export async function updateUnit(
  actor: ServiceActor,
  input: UnitCreateInput & { id?: unknown },
): Promise<ServiceResult> {
  if (!can(actor, "equipment.manage")) return fail("forbidden");

  const parsed = unitUpdateSchema.safeParse({
    customerId: cleanText(input.customerId, { maxLength: LIMITS.line }),
    id: cleanText(input.id, { maxLength: LIMITS.line }),
    model: cleanText(input.model, { maxLength: LIMITS.title }),
    serialNumber: cleanText(input.serialNumber, { maxLength: LIMITS.line }),
    location: cleanText(input.location, { maxLength: LIMITS.line }),
  });
  if (!parsed.success) return fail("invalid");
  const { customerId, id, model, serialNumber, location } = parsed.data;

  const unit = await findUnitForCustomer(id, customerId);
  if (!unit) return fail("not_found");

  try {
    await prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: {
          model,
          serialNumber: serialNumber || null,
          location: location || null,
        },
      });
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `Oppdaterte enhet: ${model}${serialNumber ? ` (SN: ${serialNumber})` : ""}`,
        actor: toAuditActor(actor),
        metadata: { productId: id },
      });
    });
    return ok(undefined);
  } catch (error) {
    await logServerError("Feil ved oppdatering av enhet", error, {
      customerId,
      equipmentId: id,
    });
    return fail("error");
  }
}

export async function deleteUnit(
  actor: ServiceActor,
  input: { customerId?: unknown; id?: unknown },
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const customerId = cleanText(input.customerId, { maxLength: LIMITS.line });
  const id = cleanText(input.id, { maxLength: LIMITS.line });
  if (!customerId || !id) return fail("invalid");

  const unit = await findUnitForCustomer(id, customerId);
  if (!unit) return fail("not_found");

  try {
    await prisma.$transaction(async (tx) => {
      await tx.product.delete({ where: { id } });
      await audit(tx, {
        entityType: "Customer",
        entityId: customerId,
        action: `Slettet enhet: ${unit.model}${unit.serialNumber ? ` (SN: ${unit.serialNumber})` : ""}`,
        actor: toAuditActor(actor),
        metadata: { productId: id },
      });
    });
    return ok(undefined);
  } catch (error) {
    await logServerError("Feil ved sletting av enhet", error, {
      customerId,
      equipmentId: id,
    });
    return fail("error");
  }
}

// ---------------------------------------------------------------------------
// Serviceavtaler
// ---------------------------------------------------------------------------
//
// Avtaleservicen bor i `src/server/contracts.ts`. Re-eksporten holder eldre
// kall og tester som importerer fra kundetjenesten kompatible.

export {
  createContract,
  deleteContract,
  toggleContract,
  type ContractCreateInput,
} from "./contracts";

// ---------------------------------------------------------------------------
// Kundeverlegg
// ---------------------------------------------------------------------------

export type CustomerAttachmentInput = {
  customerId?: unknown;
  fileUrl?: unknown;
  fileName?: unknown;
  attachmentId?: unknown;
};

/** Knytter en opplastet fil til kundekortet. */
export async function addCustomerAttachment(
  actor: ServiceActor,
  input: CustomerAttachmentInput,
): Promise<ServiceResult> {
  if (!can(actor, "customers.manage")) return fail("forbidden");

  const customerId = cleanText(input.customerId, { maxLength: LIMITS.line });
  const fileUrl = cleanText(input.fileUrl, { maxLength: LIMITS.line });
  const fileName = cleanText(input.fileName, { maxLength: LIMITS.title });

  if (!customerId || !fileUrl) return fail("invalid");

  const fileKey = attachmentKey(fileUrl);
  if (!fileKey) return fail("invalid");

  if (!(await statUploadFile(fileKey))) {
    return fail("file_not_found");
  }

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, deletedAt: null },
    select: { id: true, departmentId: true },
  });
  if (!customer) return fail("customer_not_found");

  const existing = await prisma.customerAttachment.findFirst({
    where: { customerId, dataUrl: fileUrl },
    select: { id: true },
  });
  if (existing) return ok(undefined);

  const displayName = fileName || "Vedlegg";

  // Eierskapet til filen, vedlegget og revisjonen avgjøres i én transaksjon.
  // En fil som allerede tilhører en annen kunde kan ikke flyttes over.
  const claimed = await prisma.$transaction(async (tx) => {
    const { claimed } = await claimUpload(tx, fileUrl, actor.id, {
      ownerType: "CUSTOMER",
      ownerId: customerId,
      departmentId: customer.departmentId,
      customerId,
    });
    if (!claimed) return false;

    const attachment = await tx.customerAttachment.create({
      data: { customerId, fileName: displayName, dataUrl: fileUrl },
    });

    await audit(tx, {
      entityType: "Customer",
      entityId: customerId,
      action: `La ved fil: ${displayName}`,
      actor: toAuditActor(actor),
      metadata: { attachmentId: attachment.id },
    });

    return true;
  });

  if (!claimed) return fail("invalid");

  return ok(undefined);
}

/** Fjerner et kundeverlegg. Sletting er forbeholdt administrator. */
export async function removeCustomerAttachment(
  actor: ServiceActor,
  input: { attachmentId?: unknown },
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const attachmentId = cleanText(input.attachmentId, {
    maxLength: LIMITS.line,
  });
  if (!attachmentId) return fail("invalid");

  const attachment = await prisma.customerAttachment.findUnique({
    where: { id: attachmentId },
  });
  if (!attachment) return fail("not_found");

  await prisma.$transaction(async (tx) => {
    await tx.customerAttachment.delete({ where: { id: attachmentId } });

    await audit(tx, {
      entityType: "Customer",
      entityId: attachment.customerId,
      action: `Slettet vedlegg: ${attachment.fileName}`,
      actor: toAuditActor(actor),
      metadata: { attachmentId },
    });
  });

  await releaseUpload(attachment.dataUrl);

  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Sletting og gjenoppretting
// ---------------------------------------------------------------------------

/**
 * Myksletter en kunde. Bare administrator kan slette. Kunden og alle
 * tilknyttede rader beholdes, slik at historikken kan gjenopprettes uten at
 * filer eller revisjoner går tapt.
 */
export async function deleteCustomer(
  actor: ServiceActor,
  customerId: string,
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const id = cleanText(customerId, { maxLength: LIMITS.line });
  if (!id) return fail("invalid");

  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!customer) return fail("not_found");

  const actorId = actor.id;

  await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id: customer.id },
      data: { deletedAt: new Date(), deletedBy: actor.name || actorId },
    });

    // En slettet kunde skal ikke lenger kunne bruke kundeportalen. Alle
    // portalbrukere knyttet til kunden deaktiveres, øktene deres ugyldiggjøres
    // og kalenderabonnementene fjernes. Gjenoppretting aktiverer dem bevisst
    // ikke igjen – en administrator må vurdere tilgangen på nytt.
    const portalUsers = await tx.user.updateMany({
      where: { customerId: customer.id, role: "CUSTOMER" },
      data: {
        isActive: false,
        sessionVersion: { increment: 1 },
        calendarTokenHash: null,
        calendarTokenCreatedAt: null,
        calendarTokenLastUsedAt: null,
      },
    });

    await audit(tx, {
      entityType: "Customer",
      entityId: customer.id,
      action: `Slettet kunden «${customer.name}» (myk sletting – kan gjenopprettes)`,
      actor: toAuditActor({ ...actor, id: actorId }),
      metadata: {
        softDeleted: true,
        deactivatedPortalUsers: portalUsers.count,
      },
    });
  });

  return ok(undefined);
}

/** Gjenoppretter en mykt slettet kunde. Bare administrator.
 *
 * Gjenopprettingen rører ikke kundeportalbrukerne: de ble deaktivert ved
 * sletting, og en administrator må aktivere hver bruker på nytt etter å ha
 * vurdert at tilgangen fortsatt er riktig. Da kan en gammel invitasjon eller
 * økt ikke gi tilbake tilgang uten en bevisst handling.
 */
export async function restoreCustomer(
  actor: ServiceActor,
  customerId: string,
): Promise<ServiceResult> {
  if (!isAdminActor(actor) || !actor.isActive) return fail("forbidden");

  const id = cleanText(customerId, { maxLength: LIMITS.line });
  if (!id) return fail("invalid");

  const customer = await prisma.customer.findUnique({
    where: { id },
    select: { id: true, name: true, deletedAt: true },
  });
  if (!customer) return fail("not_found");
  if (!customer.deletedAt) return fail("invalid");

  const actorId = actor.id;

  await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id: customer.id },
      data: { deletedAt: null, deletedBy: null },
    });
    await audit(tx, {
      entityType: "Customer",
      entityId: customer.id,
      action: `Gjenopprettet kunden «${customer.name}»`,
      actor: toAuditActor({ ...actor, id: actorId }),
    });
  });

  return ok(undefined);
}
