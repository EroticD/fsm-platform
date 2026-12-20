import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

const mocks = vi.hoisted(() => ({
  prisma: {
    customer: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    contact: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    product: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn(),
    },
    customerSite: { findMany: vi.fn(), count: vi.fn() },
    contract: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    customerAttachment: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    auditLog: { create: vi.fn(), findMany: vi.fn() },
    comment: { findMany: vi.fn() },
    user: { findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
    template: { findMany: vi.fn(), findUnique: vi.fn() },
    department: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    workOrder: { count: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    report: { count: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
  recurring: vi.fn(async () => ({ contractId: "contract" })),
  claimUpload: vi.fn(async () => ({ claimed: true })),
  searchNormalizedIds: vi.fn(async () => [] as Array<{ id: string; score: number; total: number }>),
  statUploadFile: vi.fn(async () => ({ key: "lant.pdf", size: 4 })),
  loadFieldPolicyMatrix: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/server/field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));
vi.mock("@/lib/recurring", () => ({
  generateRecurringWorkOrderForContract: mocks.recurring,
}));
vi.mock("@/lib/departments", () => ({
  getActiveDepartments: vi.fn(async () => []),
  getDefaultDepartmentId: vi.fn(async () => "dep-a"),
}));
vi.mock("@/lib/upload-access", () => ({ claimUpload: mocks.claimUpload }));
vi.mock("@/lib/search-sql", () => ({
  searchNormalizedIds: mocks.searchNormalizedIds,
}));
vi.mock("@/lib/uploads", () => ({
  statUploadFile: mocks.statUploadFile,
}));

import {
  addCustomerAttachment,
  createCustomer,
  deleteContact,
  deleteCustomer,
  getCustomerDetail,
  getUnitDetail,
  resolveCustomerTab,
  restoreCustomer,
  toggleContract,
  updateContact,
  updateCustomer,
} from "./customers";

const officePermissions = [
  "customers.view",
  "customers.manage",
  "equipment.view",
  "equipment.manage",
  "reports.view",
  "workorders.view",
];

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "actor",
    name: "Actor",
    email: "actor@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    permissions: [],
    permissionsCustomized: false,
    roleDefinition: { permissions: officePermissions },
    ...overrides,
  };
}

const admin = () => actor({ role: "ADMIN" });
const office = () => actor();
const technician = () =>
  actor({
    role: "TECHNICIAN",
    roleDefinition: { permissions: ["customers.view", "equipment.view"] },
  });

const technicianWithReports = () =>
  actor({
    role: "TECHNICIAN",
    roleDefinition: {
      permissions: [
        "customers.view",
        "equipment.view",
        "reports.view",
        "workorders.view",
      ],
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadFieldPolicyMatrix.mockResolvedValue(
    structuredClone(DEFAULT_FIELD_POLICY_MATRIX),
  );
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.prisma) => unknown) => callback(mocks.prisma),
  );
  mocks.prisma.auditLog.create.mockResolvedValue({});
  mocks.prisma.user.updateMany.mockResolvedValue({ count: 2 });
  mocks.prisma.contact.findFirst.mockResolvedValue(null);
  mocks.prisma.customer.findFirst.mockImplementation(
    async (args: unknown) => mocks.prisma.customer.findUnique(args),
  );
  mocks.prisma.contract.findUnique.mockResolvedValue(null);
  mocks.claimUpload.mockResolvedValue({ claimed: true });
});

describe("kundetjenesten – autorisasjon", () => {
  it("nekter å opprette kunde uten customers.manage", async () => {
    const result = await createCustomer(technician(), { name: "Ny kunde" });

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("nekter å oppdatere kontaktperson på en annen kunde", async () => {
    mocks.prisma.contact.findFirst.mockResolvedValue(null);
  mocks.prisma.customer.findFirst.mockImplementation(
    async (args: unknown) => mocks.prisma.customer.findUnique(args),
  );

    const result = await updateContact(office(), "kunde-1", {
      id: "kontakt-fra-kunde-2",
      name: "Kari",
    });

    expect(result).toEqual({ ok: false, reason: "not_found" });
    expect(mocks.prisma.contact.findFirst).toHaveBeenCalledWith({
      where: { id: "kontakt-fra-kunde-2", customerId: "kunde-1" },
      select: { id: true },
    });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("nekter å endre serviceavtale i en annen avdeling", async () => {
    mocks.prisma.contract.findUnique.mockResolvedValue({
      id: "avtale-1",
      customerId: "kunde-1",
      departmentId: "dep-b",
      title: "Årlig service",
    });

    const result = await toggleContract(office(), "kunde-1", {
      id: "avtale-1",
      active: "false",
    });

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("lar administrator slette kontaktperson, men ikke kontor", async () => {
    const denied = await deleteContact(office(), "kunde-1", { id: "kontakt-1" });
    expect(denied).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.contact.findFirst).not.toHaveBeenCalled();

    mocks.prisma.contact.findFirst.mockResolvedValue({
      id: "kontakt-1",
      customerId: "kunde-1",
      name: "Kari",
    });
    const allowed = await deleteContact(admin(), "kunde-1", { id: "kontakt-1" });
    expect(allowed.ok).toBe(true);
  });

  it("deaktiverer portalbrukeren som hører til kontakten før den slettes", async () => {
    mocks.prisma.contact.findFirst.mockResolvedValue({
      id: "kontakt-1",
      customerId: "kunde-1",
      name: "Kari",
    });
    mocks.prisma.user.updateMany.mockResolvedValue({ count: 1 });

    const result = await deleteContact(admin(), "kunde-1", {
      id: "kontakt-1",
    });

    expect(result.ok).toBe(true);
    expect(mocks.prisma.user.updateMany).toHaveBeenCalledWith({
      where: { contactId: "kontakt-1" },
      data: {
        isActive: false,
        sessionVersion: { increment: 1 },
        calendarTokenHash: null,
        calendarTokenCreatedAt: null,
        calendarTokenLastUsedAt: null,
      },
    });
    expect(
      mocks.prisma.user.updateMany.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.prisma.contact.delete.mock.invocationCallOrder[0]);
    expect(mocks.prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "Customer",
        entityId: "kunde-1",
        metadata: {
          contactId: "kontakt-1",
          deactivatedPortalUsers: 1,
        },
      }),
    });
  });
});

describe("kundetjenesten – revisjon og transaksjon", () => {
  it("ruller tilbake kunden når revisjonsloggen feiler", async () => {
    const committed: string[] = [];
    const auditCreate = vi.fn(async () => {
      throw new Error("revisjonsloggen feilet");
    });

    mocks.prisma.$transaction.mockImplementation(
      async (callback: (tx: unknown) => unknown) => {
        const pending: string[] = [];
        const tx = {
          customer: {
            create: vi.fn(async ({ data }: { data: { name: string } }) => {
              const row = { id: "kunde-1", ...data };
              pending.push(row.id);
              return row;
            }),
          },
          auditLog: { create: auditCreate },
        };
        const result = await callback(tx);
        committed.push(...pending);
        return result;
      },
    );

    const result = await createCustomer(admin(), { name: "Kunde AS" });

    expect(result).toEqual({ ok: false, reason: "error" });
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect(committed).toHaveLength(0);
  });
});

describe("kundetjenesten – organisasjonsnummer", () => {
  const validOrgNumber = "923609016";
  const otherValidOrgNumber = "974760673";

  it("avviser org.nr. med feil kontrollsiffer", async () => {
    const result = await createCustomer(admin(), {
      name: "Kunde AS",
      orgNumber: "123456789",
    });

    expect(result).toEqual({ ok: false, reason: "invalid_org_number" });
    expect(mocks.prisma.customer.findFirst).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("avviser org.nr. som ikke kan normaliseres til ni siffer", async () => {
    const result = await createCustomer(admin(), {
      name: "Kunde AS",
      orgNumber: "12 34",
    });

    expect(result).toEqual({ ok: false, reason: "invalid_org_number" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("lagrer normalisert org.nr. uten mellomrom, prefiks og MVA-suffiks", async () => {
    mocks.prisma.customer.findFirst.mockResolvedValue(null);
    mocks.prisma.customer.create.mockResolvedValue({ id: "kunde-1" });

    const result = await createCustomer(admin(), {
      name: "Kunde AS",
      orgNumber: "NO 923 609 016 MVA",
    });

    expect(result).toEqual({ ok: true, data: { id: "kunde-1" } });
    expect(mocks.prisma.customer.findFirst).toHaveBeenCalledWith({
      where: { orgNumber: validOrgNumber, deletedAt: null },
      select: { id: true },
    });
    expect(mocks.prisma.customer.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ orgNumber: validOrgNumber }),
    });
  });

  it("avviser ny kunde med org.nr. som allerede finnes", async () => {
    mocks.prisma.customer.findFirst.mockResolvedValue({ id: "kunde-2" });

    const result = await createCustomer(admin(), {
      name: "Kunde AS",
      orgNumber: validOrgNumber,
    });

    expect(result).toEqual({ ok: false, reason: "duplicate_org_number" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("tillater kunde uten org.nr. uten duplikatsjekk", async () => {
    mocks.prisma.customer.create.mockResolvedValue({ id: "kunde-1" });

    const result = await createCustomer(admin(), { name: "Kunde AS" });

    expect(result.ok).toBe(true);
    expect(mocks.prisma.customer.findFirst).not.toHaveBeenCalled();
  });

  it("avviser ugyldig org.nr. ved redigering", async () => {
    const result = await updateCustomer(admin(), "kunde-1", {
      name: "Kunde AS",
      orgNumber: "123456789",
    });

    expect(result).toEqual({ ok: false, reason: "invalid_org_number" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("lar en gammel, ugyldig org.nr.-verdi stå urørt ved andre endringer", async () => {
    // Kunder registrert før valideringen fantes skal fortsatt kunne redigeres.
    mocks.prisma.customer.findUnique.mockResolvedValue({ orgNumber: "123456789" });
    mocks.prisma.customer.findFirst.mockResolvedValue(null);
    mocks.prisma.customer.update.mockResolvedValue({});

    const result = await updateCustomer(admin(), "kunde-1", {
      name: "Kunde AS",
      orgNumber: "123456789",
    });

    expect(result.ok).toBe(true);
    expect(mocks.prisma.customer.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orgNumber: "123456789" }),
      }),
    );
  });

  it("ser bort fra kunden selv i duplikatsjekken ved redigering", async () => {
    mocks.prisma.customer.findFirst.mockResolvedValue(null);
    mocks.prisma.customer.findUnique.mockResolvedValue(null);
    mocks.prisma.customer.update.mockResolvedValue({});

    const result = await updateCustomer(admin(), "kunde-1", {
      name: "Kunde AS",
      orgNumber: otherValidOrgNumber,
    });

    expect(result.ok).toBe(true);
    expect(mocks.prisma.customer.findFirst).toHaveBeenCalledWith({
      where: {
        orgNumber: otherValidOrgNumber,
        deletedAt: null,
        id: { not: "kunde-1" },
      },
      select: { id: true },
    });
    expect(mocks.prisma.customer.update).toHaveBeenCalledWith({
      where: { id: "kunde-1" },
      data: expect.objectContaining({ orgNumber: otherValidOrgNumber }),
    });
  });

  it("avviser redigering som ville gitt to kunder samme org.nr.", async () => {
    mocks.prisma.customer.findFirst.mockResolvedValue({ id: "kunde-2" });

    const result = await updateCustomer(admin(), "kunde-1", {
      name: "Kunde AS",
      orgNumber: validOrgNumber,
    });

    expect(result).toEqual({ ok: false, reason: "duplicate_org_number" });
    expect(mocks.prisma.customer.update).not.toHaveBeenCalled();
  });
});

function detailCustomer() {
  return {
    id: "kunde-1",
    name: "Kunde AS",
    customerNumber: null,
    orgNumber: null,
    department: null,
    responsibleTechnician: null,
    contacts: [],
    contracts: [],
    attachments: [],
    _count: { contacts: 0, contracts: 0, products: 0, attachments: 0 },
  };
}

describe("kundetjenesten – kundekortets datatilgang", () => {
  beforeEach(() => {
    mocks.prisma.customer.findFirst.mockResolvedValue(detailCustomer());
    mocks.prisma.product.findMany.mockResolvedValue([]);
    mocks.prisma.auditLog.findMany.mockResolvedValue([]);
    mocks.prisma.comment.findMany.mockResolvedValue([]);
    mocks.prisma.user.findMany.mockResolvedValue([]);
    mocks.prisma.template.findMany.mockResolvedValue([]);
    mocks.prisma.workOrder.findMany.mockResolvedValue([]);
    mocks.prisma.workOrder.count.mockResolvedValue(0);
    mocks.prisma.workOrder.findFirst.mockResolvedValue(null);
    mocks.prisma.report.count.mockResolvedValue(0);
    mocks.prisma.report.findMany.mockResolvedValue([]);
    mocks.prisma.customerSite.findMany.mockResolvedValue([]);
    mocks.prisma.customerSite.count.mockResolvedValue(0);
    mocks.searchNormalizedIds.mockResolvedValue([]);
  });

  it("avgrenser rapportenhetene til aktørens oppdrag og krever reports.view", async () => {
    await getCustomerDetail(office(), "kunde-1", {
      tab: "enheter",
      orderPage: 1,
    });

    const args = mocks.prisma.product.findMany.mock.calls[0][0] as {
      include: {
        reportUnits: { where: { report: { workOrder: unknown } } };
      };
    };
    expect(JSON.stringify(args.include.reportUnits.where)).toContain(
      '"departmentId":"dep-a"',
    );
    expect(JSON.stringify(args.include.reportUnits.where)).toContain(
      '"deletedAt":null',
    );
  });

  it("gir ingen rapportenheter uten reports.view", async () => {
    await getCustomerDetail(technician(), "kunde-1", {
      tab: "enheter",
      orderPage: 1,
    });

    const args = mocks.prisma.product.findMany.mock.calls[0][0] as {
      include: {
        reportUnits: { where: unknown };
        _count: { select: { reportUnits: { where: unknown } } };
      };
    };
    expect(args.include.reportUnits.where).toEqual({ id: { in: [] } });
    expect(args.include._count.select.reportUnits.where).toEqual({
      id: { in: [] },
    });
  });

  it("lar reports.viewAllDepartments se rapportenheter fra alle avdelinger", async () => {
    const crossDepartment = actor({
      roleDefinition: {
        permissions: [...officePermissions, "reports.viewAllDepartments"],
      },
    });

    await getCustomerDetail(crossDepartment, "kunde-1", {
      tab: "enheter",
      orderPage: 1,
    });

    const args = mocks.prisma.product.findMany.mock.calls[0][0] as {
      include: {
        reportUnits: { where: { report: { workOrder: unknown } } };
      };
    };
    const scope = JSON.stringify(args.include.reportUnits.where);
    expect(scope).toContain('"deletedAt":null');
    expect(scope).not.toContain('"departmentId"');

    const countArgs = mocks.prisma.report.count.mock.calls[0][0] as {
      where: unknown;
    };
    const countScope = JSON.stringify(countArgs.where);
    expect(countScope).toContain('"customerId":"kunde-1"');
    expect(countScope).not.toContain('"departmentId"');
  });

  it("skjuler kansellerte oppdrag i montørens rapportenheter", async () => {
    await getCustomerDetail(technicianWithReports(), "kunde-1", {
      tab: "enheter",
      orderPage: 1,
    });

    const args = mocks.prisma.product.findMany.mock.calls[0][0] as {
      include: {
        reportUnits: {
          where: { report: { workOrder: { AND?: unknown[] } } };
        };
        _count: {
          select: {
            reportUnits: {
              where: { report: { workOrder: { AND?: unknown[] } } };
            };
          };
        };
      };
    };
    expect(
      args.include.reportUnits.where.report.workOrder.AND,
    ).toContainEqual({ status: { not: "CANCELLED" } });
    expect(
      args.include._count.select.reportUnits.where.report.workOrder.AND,
    ).toContainEqual({ status: { not: "CANCELLED" } });
  });

  it("laster ikke enheter for aktører uten equipment.view", async () => {
    const noEquipment = actor({
      roleDefinition: { permissions: ["customers.view", "reports.view"] },
    });

    await getCustomerDetail(noEquipment, "kunde-1", {
      tab: "enheter",
      orderPage: 1,
    });

    expect(mocks.prisma.product.findMany).not.toHaveBeenCalled();
  });

  it("søker i kundens steder med kunden som hardt filter", async () => {
    mocks.searchNormalizedIds.mockResolvedValue([
      { id: "site-1", score: 1, total: 1 },
    ]);
    mocks.prisma.customerSite.findMany.mockResolvedValue([
      {
        id: "site-1",
        name: "Lager sør",
        address: "Gata 1",
        postalCode: "0001",
        city: "Oslo",
        isPrimary: true,
        latitude: null,
        longitude: null,
      },
    ]);

    const result = await getCustomerDetail(office(), "kunde-1", {
      tab: "mer",
      orderPage: 1,
      siteQuery: "lager",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.searchNormalizedIds).toHaveBeenCalledWith(
      "CustomerSite",
      "lager",
      200,
      undefined,
      false,
      { customerId: "kunde-1" },
    );
    expect(mocks.prisma.customerSite.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { customerId: "kunde-1", id: { in: ["site-1"] } },
        take: 200,
      }),
    );
    expect(result.data.sites.map((site) => site.name)).toEqual(["Lager sør"]);
    expect(result.data.siteTotal).toBe(1);
  });

  it("søker i kundens enheter uten å ta med andre kunder", async () => {
    mocks.searchNormalizedIds.mockResolvedValue([
      { id: "p1", score: 1, total: 1 },
    ]);

    const result = await getCustomerDetail(office(), "kunde-1", {
      tab: "utstyr",
      orderPage: 1,
      unitQuery: "pumpe",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.searchNormalizedIds).toHaveBeenCalledWith(
      "Product",
      "pumpe",
      100,
      undefined,
      false,
      { customerId: "kunde-1" },
    );
    expect(mocks.prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { customerId: "kunde-1", id: { in: ["p1"] } },
      }),
    );
    expect(result.data.unitTotal).toBe(1);
  });

  it("viser bare kundens egne revisjonsrader – ikke oppdrag fra andre avdelinger", async () => {
    await getCustomerDetail(office(), "kunde-1", {
      tab: "aktivitet",
      orderPage: 1,
    });

    expect(mocks.prisma.auditLog.findMany).toHaveBeenCalledWith({
      where: { entityType: "Customer", entityId: "kunde-1" },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  });

  it("tar med kundens siste oppdrag og rapporter i aktiviteten", async () => {
    await getCustomerDetail(office(), "kunde-1", {
      tab: "aktivitet",
      orderPage: 1,
    });

    const orderArgs = mocks.prisma.workOrder.findMany.mock.calls[0][0] as {
      where: unknown;
      take: number;
      select: unknown;
    };
    expect(JSON.stringify(orderArgs.where)).toContain('"customerId":"kunde-1"');
    expect(JSON.stringify(orderArgs.where)).toContain('"departmentId":"dep-a"');
    expect(orderArgs.take).toBe(100);
    expect(orderArgs.select).toEqual({ id: true });

    const reportArgs = mocks.prisma.report.findMany.mock.calls[0][0] as {
      where: unknown;
      take: number;
      select: unknown;
    };
    expect(JSON.stringify(reportArgs.where)).toContain(
      '"customerId":"kunde-1"',
    );
    expect(reportArgs.take).toBe(100);
    expect(reportArgs.select).toEqual({ id: true, workOrderId: true });
  });

  it("merger kunde-, oppdrags- og rapportrevisjon til én kronologisk strøm", async () => {
    mocks.prisma.workOrder.findMany.mockResolvedValue([{ id: "wo-1" }]);
    mocks.prisma.report.findMany.mockResolvedValue([
      { id: "report-1", workOrderId: "wo-1" },
    ]);
    mocks.prisma.auditLog.findMany.mockImplementation(
      async (args: { where?: { OR?: unknown } }) => {
        if (!args.where?.OR) return [];
        return [
          {
            id: "log-1",
            entityType: "Customer",
            entityId: "kunde-1",
            action: "Endret kunde",
            userName: "Kari",
            createdAt: new Date("2026-01-03T10:00:00Z"),
          },
          {
            id: "log-2",
            entityType: "WorkOrder",
            entityId: "wo-1",
            action: "Fullførte oppdrag",
            userName: "Ola",
            createdAt: new Date("2026-01-02T10:00:00Z"),
          },
          {
            id: "log-3",
            entityType: "Report",
            entityId: "report-1",
            action: "Signerte rapport",
            userName: "Kari",
            createdAt: new Date("2026-01-01T10:00:00Z"),
          },
        ];
      },
    );

    const result = await getCustomerDetail(office(), "kunde-1", {
      tab: "mer",
      orderPage: 1,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.activityFeed.map((item) => item.href)).toEqual([
      "/kunder/kunde-1?tab=mer#aktivitet",
      "/oppdrag/wo-1",
      "/rapporter/wo-1",
    ]);
    expect(result.data.recentActivity).toHaveLength(3);

    const args = mocks.prisma.auditLog.findMany.mock.calls[0][0] as {
      where: { OR: unknown[] };
      take: number;
    };
    expect(args.take).toBe(25);
    expect(args.where.OR).toEqual(
      expect.arrayContaining([
        { entityType: "Customer", entityId: "kunde-1" },
        { entityType: "WorkOrder", entityId: { in: ["wo-1"] } },
        { entityType: "Report", entityId: { in: ["report-1"] } },
      ]),
    );
  });

  it("løser gamle faneadresser til de nye toppnivåfanene", () => {
    expect(resolveCustomerTab("vedlegg")).toEqual({
      tab: "mer",
      section: "vedlegg",
    });
    expect(resolveCustomerTab("dokumenter")).toEqual({
      tab: "mer",
      section: "vedlegg",
    });
    expect(resolveCustomerTab("kontakter")).toEqual({
      tab: "mer",
      section: "kontakter",
    });
    expect(resolveCustomerTab("portal")).toEqual({
      tab: "mer",
      section: "portal",
    });
    expect(resolveCustomerTab("aktivitet")).toEqual({
      tab: "mer",
      section: "aktivitet",
    });
    expect(resolveCustomerTab("enheter")).toEqual({
      tab: "utstyr",
      section: null,
    });
    expect(resolveCustomerTab("ukjent")).toEqual({
      tab: "oversikt",
      section: null,
    });
  });

  it("skjuler rapporter i aktiviteten uten reports.view", async () => {
    await getCustomerDetail(technician(), "kunde-1", {
      tab: "aktivitet",
      orderPage: 1,
    });

    expect(mocks.prisma.workOrder.findMany).toHaveBeenCalled();
    expect(mocks.prisma.report.findMany).not.toHaveBeenCalled();
  });

  it("beholder rå kontaktinfo med standardmatrisen", async () => {
    mocks.prisma.customer.findFirst.mockResolvedValue({
      ...detailCustomer(),
      email: "kunde@example.test",
      phone: "99887766",
      contacts: [
        {
          id: "kontakt-1",
          name: "Kari",
          email: "kari@example.test",
          phone: "91234567",
        },
      ],
    });

    const result = await getCustomerDetail(technician(), "kunde-1", {
      tab: "mer",
      orderPage: 1,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.customer.email).toBe("kunde@example.test");
    expect(result.data.customer.phone).toBe("99887766");
    expect(result.data.customer.contacts[0].email).toBe("kari@example.test");
    expect(result.data.customer.contacts[0].phone).toBe("91234567");
  });

  it("maskerer kontaktinfo når den lagrede matrisen sier «none»", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.customerContact.OFFICE = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);
    mocks.prisma.customer.findFirst.mockResolvedValue({
      ...detailCustomer(),
      email: "kunde@example.test",
      phone: "99887766",
      contacts: [
        {
          id: "kontakt-1",
          name: "Kari",
          email: "kari@example.test",
          phone: "91234567",
        },
      ],
    });

    const result = await getCustomerDetail(office(), "kunde-1", {
      tab: "mer",
      orderPage: 1,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.customer.email).toBe("k•••@•••.test");
    expect(result.data.customer.phone).toBe("•• •• •• 66");
    expect(result.data.customer.contacts[0].email).toBe("k•••@•••.test");
    expect(result.data.customer.contacts[0].phone).toBe("•• •• •• 67");
    expect(JSON.stringify(result.data.customer)).not.toContain(
      "kunde@example.test",
    );
    expect(JSON.stringify(result.data.customer)).not.toContain("91234567");
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });
});

describe("kundetjenesten – enhetsdetaljer", () => {
  beforeEach(() => {
    mocks.prisma.product.findFirst.mockResolvedValue({
      id: "enhet-1",
      model: "Port Nord",
      serialNumber: "12-3456",
      location: "Bygg A",
      customer: { id: "kunde-1", name: "Kunde AS" },
      reportUnits: [],
      _count: { reportUnits: 0 },
    });
  });

  it("avgrenser servicehistorikken til aktørens oppdrag", async () => {
    const result = await getUnitDetail(office(), "enhet-1");

    expect(result.ok).toBe(true);
    const args = mocks.prisma.product.findFirst.mock.calls[0][0] as {
      include: { reportUnits: { where: unknown; take: number } };
    };
    expect(args.include.reportUnits.take).toBe(25);
    expect(JSON.stringify(args.include.reportUnits.where)).toContain(
      '"departmentId":"dep-a"',
    );
    expect(JSON.stringify(args.include.reportUnits.where)).toContain(
      '"deletedAt":null',
    );
  });

  it("gir ingen servicehistorikk uten reports.view", async () => {
    await getUnitDetail(technician(), "enhet-1");

    const args = mocks.prisma.product.findFirst.mock.calls[0][0] as {
      include: { reportUnits: { where: unknown } };
    };
    expect(args.include.reportUnits.where).toEqual({ id: { in: [] } });
  });

  it("skjuler kansellerte oppdrag i montørens servicehistorikk", async () => {
    await getUnitDetail(technicianWithReports(), "enhet-1");

    const args = mocks.prisma.product.findFirst.mock.calls[0][0] as {
      include: {
        reportUnits: {
          where: { report: { workOrder: { AND?: unknown[] } } };
        };
        _count: {
          select: {
            reportUnits: {
              where: { report: { workOrder: { AND?: unknown[] } } };
            };
          };
        };
      };
    };
    expect(
      args.include.reportUnits.where.report.workOrder.AND,
    ).toContainEqual({ status: { not: "CANCELLED" } });
    expect(
      args.include._count.select.reportUnits.where.report.workOrder.AND,
    ).toContainEqual({ status: { not: "CANCELLED" } });
  });

  it("krever equipment.view", async () => {
    const noEquipment = actor({
      roleDefinition: { permissions: ["customers.view"] },
    });

    const result = await getUnitDetail(noEquipment, "enhet-1");

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.product.findFirst).not.toHaveBeenCalled();
  });
});

describe("kundetjenesten – validering av referanser", () => {
  it("avviser en kundeoppdatering med ukjent avdeling", async () => {
    mocks.prisma.department.findFirst.mockResolvedValue(null);

    const result = await updateCustomer(office(), "kunde-1", {
      name: "Kunde AS",
      departmentId: "finnes-ikke",
    });

    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("avviser en inaktiv eller ukjent ansvarlig montør", async () => {
    mocks.prisma.department.findFirst.mockResolvedValue({ id: "dep-a" });
    mocks.prisma.user.findFirst.mockResolvedValue(null);

    const result = await updateCustomer(office(), "kunde-1", {
      name: "Kunde AS",
      departmentId: "dep-a",
      responsibleTechnicianId: "inaktiv-bruker",
    });

    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "inaktiv-bruker",
          isActive: true,
        }),
      }),
    );
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("validerer referanser også når kunden opprettes", async () => {
    mocks.prisma.department.findFirst.mockResolvedValue(null);

    const result = await createCustomer(office(), {
      name: "Kunde AS",
      departmentId: "finnes-ikke",
    });

    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("kundetjenesten – myk sletting og gjenoppretting", () => {
  it("nekter sletting for andre enn administrator", async () => {
    const result = await deleteCustomer(office(), "kunde-1");

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.customer.update).not.toHaveBeenCalled();
  });

  it("myksletter kunden med uforanderlig aktør-id i revisjonsloggen", async () => {
    mocks.prisma.customer.findFirst.mockResolvedValue({
      id: "kunde-1",
      name: "Kunde AS",
    });

    const result = await deleteCustomer(admin(), "kunde-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.customer.update).toHaveBeenCalledWith({
      where: { id: "kunde-1" },
      data: {
        deletedAt: expect.any(Date),
        deletedBy: "Actor",
      },
    });
    // Portalbrukerne deaktiveres, øktene ugyldiggjøres og kalendertokens
    // fjernes i samme transaksjon.
    expect(mocks.prisma.user.updateMany).toHaveBeenCalledWith({
      where: { customerId: "kunde-1", role: "CUSTOMER" },
      data: {
        isActive: false,
        sessionVersion: { increment: 1 },
        calendarTokenHash: null,
        calendarTokenCreatedAt: null,
        calendarTokenLastUsedAt: null,
      },
    });
    expect(mocks.prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "Customer",
        entityId: "kunde-1",
        actorId: "actor",
        metadata: {
          softDeleted: true,
          deactivatedPortalUsers: 2,
        },
      }),
    });
  });

  it("gjenoppretter bare en kunde som faktisk er slettet", async () => {
    mocks.prisma.customer.findUnique.mockResolvedValue({
      id: "kunde-1",
      name: "Kunde AS",
      deletedAt: new Date(),
    });

    const result = await restoreCustomer(admin(), "kunde-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.customer.update).toHaveBeenCalledWith({
      where: { id: "kunde-1" },
      data: { deletedAt: null, deletedBy: null },
    });
  });

  it("nekter gjenoppretting for kontor", async () => {
    const result = await restoreCustomer(office(), "kunde-1");

    expect(result).toEqual({ ok: false, reason: "forbidden" });
  });

  it("gjenoppretter ikke kundeportalbrukere automatisk", async () => {
    mocks.prisma.customer.findUnique.mockResolvedValue({
      id: "kunde-1",
      name: "Kunde AS",
      deletedAt: new Date(),
    });

    const result = await restoreCustomer(admin(), "kunde-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.user.updateMany).not.toHaveBeenCalled();
  });
});

describe("kundetjenesten – kundeverlegg", () => {
  it("avviser vedlegget når brukeren ikke eier filen", async () => {
    mocks.claimUpload.mockResolvedValue({ claimed: false });
    mocks.prisma.customer.findUnique.mockResolvedValue({
      id: "kunde-1",
      departmentId: "dep-a",
    });
    mocks.prisma.customerAttachment.findFirst.mockResolvedValue(null);

    const result = await addCustomerAttachment(office(), {
      customerId: "kunde-1",
      fileUrl: "/uploads/lant.pdf",
      fileName: "lant.pdf",
    });

    expect(result).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.customerAttachment.create).not.toHaveBeenCalled();
    expect(mocks.prisma.auditLog.create).not.toHaveBeenCalled();
  });
});
