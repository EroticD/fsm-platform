import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => {
  type AuditCall = {
    entityType?: string;
    entityId?: string;
    actionCode?: string;
    outcome?: string;
    metadata?: Record<string, unknown>;
    actor?: { id?: string };
    departmentId?: string | null;
  };
  const prisma = {
    customer: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    product: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    workOrder: {
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
    tag: { findMany: vi.fn() },
    visit: { findMany: vi.fn() },
    visitTechnician: { createMany: vi.fn() },
    $transaction: vi.fn(),
  };
  return {
    prisma,
    audit: vi.fn(async (_tx: unknown, _entry: AuditCall) => {
      void _tx;
      void _entry;
      return undefined;
    }),
    auditStandalone: vi.fn(async (_entry: AuditCall) => {
      void _entry;
      return undefined;
    }),
    auditRequestContext: vi.fn(async () => ({ ip: "203.0.113.1" })),
    closeWorkOrderState: vi.fn(async () => undefined),
    notifyUser: vi.fn(async () => null),
    enqueueWorkOrderAssignedEmail: vi.fn(async () => ({
      queued: true,
      id: "mail-1",
      reason: null,
    })),
    logServerError: vi.fn(async () => undefined),
  };
});

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({
  audit: mocks.audit,
  auditStandalone: mocks.auditStandalone,
  auditRequestContext: mocks.auditRequestContext,
}));
vi.mock("@/lib/access", () => ({
  staffWhere: () => ({ isActive: true, role: { not: "CUSTOMER" } }),
}));
vi.mock("@/lib/work-order-status-action", () => ({
  closeWorkOrderState: mocks.closeWorkOrderState,
}));
vi.mock("@/server/notifications", () => ({ notifyUser: mocks.notifyUser }));
vi.mock("@/server/email-outbox", () => ({
  enqueueWorkOrderAssignedEmail: mocks.enqueueWorkOrderAssignedEmail,
}));
vi.mock("@/lib/log-context", () => ({
  logServerError: mocks.logServerError,
}));

import {
  executeBulkOperation,
  previewBulkOperation,
} from "./bulk-operations";

type CustomerRow = {
  id: string;
  name: string;
  deletedAt: Date | null;
  responsibleTechnicianId: string | null;
};

type EquipmentRow = {
  id: string;
  model: string;
  status: string;
  criticality: number;
  customer: { deletedAt: Date | null };
};

type WorkOrderRow = {
  id: string;
  title: string;
  status: string;
  deletedAt: Date | null;
  legalHold: boolean;
  departmentId: string;
  customerId: string | null;
  department: { isActive: boolean };
  tags: Array<{ name: string }>;
  technicians: Array<{ id: string }>;
  reports: Array<{ id: string }>;
};

type UserRow = {
  id: string;
  name: string | null;
  email: string | null;
  locale: string;
  departmentId: string | null;
};

let customers: CustomerRow[] = [];
let equipment: EquipmentRow[] = [];
let workOrders: WorkOrderRow[] = [];
let users: UserRow[] = [];
let tags: Array<{ id: string; name: string }> = [];
let visits: Array<{ id: string }> = [];

const admin: ServiceActor = {
  id: "admin-1",
  name: "Ada Administrator",
  email: "ada@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
  customerId: null,
  contactId: null,
  permissions: null,
  permissionsCustomized: false,
  roleDefinition: null,
};

const office: ServiceActor = {
  id: "office-1",
  name: "Ola Kontor",
  email: "ola@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-1",
  customerId: null,
  contactId: null,
  permissions: [
    "workorders.view",
    "workorders.update",
    "workorders.edit",
    "workorders.assign",
    "customers.view",
    "customers.manage",
    "equipment.view",
    "equipment.manage",
  ],
  permissionsCustomized: true,
  roleDefinition: null,
};

const technician: ServiceActor = {
  id: "tech-actor",
  name: "Tore Montør",
  email: "tore@example.test",
  role: "TECHNICIAN",
  isActive: true,
  departmentId: "dep-1",
  customerId: null,
  contactId: null,
  permissions: ["workorders.view", "workorders.update"],
  permissionsCustomized: true,
  roleDefinition: null,
};

function actorWith(permissions: string[]): ServiceActor {
  return {
    ...office,
    permissions,
    permissionsCustomized: true,
  };
}

function makeCustomer(overrides: Partial<CustomerRow>): CustomerRow {
  return {
    id: "c1",
    name: "Kunde AS",
    deletedAt: null,
    responsibleTechnicianId: null,
    ...overrides,
  };
}

function makeEquipment(overrides: Partial<EquipmentRow>): EquipmentRow {
  return {
    id: "e1",
    model: "Pumpe",
    status: "ACTIVE",
    criticality: 2,
    customer: { deletedAt: null },
    ...overrides,
  };
}

function makeWorkOrder(overrides: Partial<WorkOrderRow>): WorkOrderRow {
  return {
    id: "w1",
    title: "Service",
    status: "OPEN",
    deletedAt: null,
    legalHold: false,
    departmentId: "dep-1",
    customerId: "c1",
    department: { isActive: true },
    tags: [],
    technicians: [],
    reports: [],
    ...overrides,
  };
}

function makeUser(overrides: Partial<UserRow>): UserRow {
  return {
    id: "tech-1",
    name: "Tekniker",
    email: "tekniker@example.test",
    locale: "nb",
    departmentId: "dep-1",
    ...overrides,
  };
}

function idsFrom(where: { id?: { in?: string[] } } | undefined): string[] {
  return where?.id?.in ?? [];
}

beforeEach(() => {
  vi.clearAllMocks();
  customers = [];
  equipment = [];
  workOrders = [];
  users = [];
  tags = [];
  visits = [];

  mocks.audit.mockResolvedValue(undefined);
  mocks.auditStandalone.mockResolvedValue(undefined);
  mocks.auditRequestContext.mockResolvedValue({ ip: "203.0.113.1" });
  mocks.closeWorkOrderState.mockResolvedValue(undefined);
  mocks.notifyUser.mockResolvedValue(null);
  mocks.enqueueWorkOrderAssignedEmail.mockResolvedValue({
    queued: true,
    id: "mail-1",
    reason: null,
  });
  mocks.logServerError.mockResolvedValue(undefined);

  mocks.prisma.customer.update.mockResolvedValue({});
  mocks.prisma.product.update.mockResolvedValue({});
  mocks.prisma.workOrder.update.mockResolvedValue({});
  mocks.prisma.workOrder.updateMany.mockResolvedValue({ count: 1 });
  mocks.prisma.user.updateMany.mockResolvedValue({ count: 2 });
  mocks.prisma.visitTechnician.createMany.mockResolvedValue({ count: 0 });

  mocks.prisma.customer.findMany.mockImplementation(
    async ({ where }: { where?: { id?: { in?: string[] } } }) => {
      const ids = idsFrom(where);
      return customers.filter((row) => ids.includes(row.id));
    },
  );
  mocks.prisma.product.findMany.mockImplementation(
    async ({ where }: { where?: { id?: { in?: string[] } } }) => {
      const ids = idsFrom(where);
      return equipment.filter((row) => ids.includes(row.id));
    },
  );
  mocks.prisma.workOrder.findMany.mockImplementation(
    async ({ where }: { where?: { id?: { in?: string[] } } }) => {
      const ids = idsFrom(where);
      return workOrders.filter((row) => ids.includes(row.id));
    },
  );
  mocks.prisma.user.findFirst.mockImplementation(
    async ({ where }: { where?: { id?: string } }) =>
      users.find((row) => row.id === where?.id) ?? null,
  );
  mocks.prisma.tag.findMany.mockImplementation(
    async ({ where }: { where?: { name?: { in?: string[] } } }) => {
      const names = where?.name?.in ?? [];
      return tags.filter((tag) => names.includes(tag.name));
    },
  );
  mocks.prisma.visit.findMany.mockImplementation(async () => visits);
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.prisma) => unknown) =>
      callback(mocks.prisma),
  );
});

describe("autorisasjon", () => {
  it("avviser manglende rettighet før datalasting og logger ingenting", async () => {
    const result = await executeBulkOperation(technician, {
      entity: "equipment",
      action: "archive",
      ids: ["e1"],
    });
    expect(result).toMatchObject({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.product.findMany).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.auditStandalone).not.toHaveBeenCalled();
  });

  it("krever administrator for kundearkiv og workorders.delete for oppdragsarkiv", async () => {
    const customerArchive = await previewBulkOperation(office, {
      entity: "customer",
      action: "archive",
      ids: ["c1"],
    });
    expect(customerArchive).toMatchObject({
      ok: false,
      reason: "forbidden",
    });

    const workOrderArchive = await previewBulkOperation(office, {
      entity: "workOrder",
      action: "archive",
      ids: ["w1"],
    });
    expect(workOrderArchive).toMatchObject({
      ok: false,
      reason: "forbidden",
    });
  });

  it("avviser inaktiv aktør", async () => {
    const result = await previewBulkOperation(
      { ...admin, isActive: false },
      { entity: "customer", action: "archive", ids: ["c1"] },
    );
    expect(result).toMatchObject({ ok: false, reason: "forbidden" });
  });

  it("krever riktig rettighet for status, tags og tildeling", async () => {
    const onlyView = actorWith(["workorders.view"]);
    for (const payload of [
      { entity: "workOrder", action: "status", ids: ["w1"], value: "WAITING" },
      {
        entity: "workOrder",
        action: "addTags",
        ids: ["w1"],
        tags: ["service"],
      },
      {
        entity: "workOrder",
        action: "assign",
        ids: ["w1"],
        value: "tech-1",
      },
    ]) {
      const result = await previewBulkOperation(onlyView, payload);
      expect(result).toMatchObject({ ok: false, reason: "forbidden" });
    }
  });
});

describe("validering", () => {
  it("returnerer presise koder for ugyldige forespørsler", async () => {
    const cases = [
      {
        input: { entity: "customer", action: "addTags", ids: ["c1"], tags: ["x"] },
        code: "bulk.errors.unsupportedAction",
      },
      {
        input: { entity: "equipment", action: "status", ids: ["e1"], value: "BROKEN" },
        code: "bulk.errors.invalidStatus",
      },
      {
        input: { entity: "equipment", action: "priority", ids: ["e1"], value: "9" },
        code: "bulk.errors.invalidPriority",
      },
      {
        input: { entity: "workOrder", action: "assign", ids: ["w1"], value: "" },
        code: "bulk.errors.missingValue",
      },
      {
        input: {
          entity: "customer",
          action: "archive",
          ids: Array.from({ length: 101 }, (_, index) => `c-${index}`),
        },
        code: "bulk.errors.tooManyRows",
      },
    ];
    for (const item of cases) {
      const result = await previewBulkOperation(admin, item.input);
      expect(result).toMatchObject({
        ok: false,
        reason: "invalid",
        details: { code: item.code },
      });
    }
  });

  it("validerer tekniker og eksisterende tags mot databasen", async () => {
    workOrders = [makeWorkOrder({})];
    tags = [{ id: "t1", name: "service" }];

    const missingTech = await previewBulkOperation(office, {
      entity: "workOrder",
      action: "assign",
      ids: ["w1"],
      value: "no-such-user",
    });
    expect(missingTech).toMatchObject({
      ok: false,
      reason: "invalid",
      details: { code: "bulk.errors.invalidTechnician" },
    });

    const unknownTag = await previewBulkOperation(office, {
      entity: "workOrder",
      action: "removeTags",
      ids: ["w1"],
      tags: ["service", "findes-ikke"],
    });
    expect(unknownTag).toMatchObject({
      ok: false,
      reason: "invalid",
      details: { code: "bulk.errors.unknownTag" },
    });
  });
});

describe("scope per rad og delvis suksess", () => {
  it("avdeling avgjør per oppdragsrad og ukjente rader rapporteres", async () => {
    workOrders = [
      makeWorkOrder({ id: "w1", departmentId: "dep-1" }),
      makeWorkOrder({ id: "w2", departmentId: "dep-2" }),
    ];

    const preview = await previewBulkOperation(office, {
      entity: "workOrder",
      action: "status",
      ids: ["w1", "w2", "w-missing"],
      value: "IN_PROGRESS",
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) throw new Error("forventet ok");
    expect(preview.data.affected).toBe(1);
    expect(preview.data.rejected).toBe(2);
    expect(preview.data.rows).toEqual([
      expect.objectContaining({ id: "w1", outcome: "ok" }),
      expect.objectContaining({
        id: "w2",
        outcome: "rejected",
        reason: "forbidden",
      }),
      expect.objectContaining({
        id: "w-missing",
        outcome: "rejected",
        reason: "not_found",
      }),
    ]);

    const executed = await executeBulkOperation(office, {
      entity: "workOrder",
      action: "status",
      ids: ["w1", "w2", "w-missing"],
      value: "IN_PROGRESS",
    });
    expect(executed.ok).toBe(true);
    if (!executed.ok) throw new Error("forventet ok");
    expect(executed.data.succeeded).toBe(1);
    expect(executed.data.unchanged).toBe(0);
    expect(executed.data.rejected).toBe(2);

    expect(mocks.prisma.workOrder.updateMany).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.workOrder.updateMany).toHaveBeenCalledWith({
      where: { id: "w1", status: "OPEN" },
      data: { status: "IN_PROGRESS", customStatusId: null },
    });

    expect(mocks.audit).toHaveBeenCalledTimes(1);
    const entry = mocks.audit.mock.calls[0][1];
    expect(entry).toMatchObject({
      entityType: "WorkOrder",
      entityId: "w1",
      actionCode: "bulk.workorder.status.changed",
      departmentId: "dep-1",
    });
    expect(mocks.auditStandalone).toHaveBeenCalledTimes(2);
    const deniedIds = mocks.auditStandalone.mock.calls.map(
      (call) => call[0].entityId,
    );
    expect(deniedIds).toEqual(["w2", "w-missing"]);
    expect(mocks.auditStandalone.mock.calls[0][0]).toMatchObject({
      outcome: "DENIED",
      actionCode: "bulk.workorder.status.changed",
      metadata: expect.objectContaining({ reason: "forbidden" }),
    });
  });

  it("utstyr hos slettet kunde er utenfor scope", async () => {
    equipment = [
      makeEquipment({ id: "e1" }),
      makeEquipment({
        id: "e2",
        customer: { deletedAt: new Date("2026-01-01T00:00:00Z") },
      }),
    ];
    const preview = await previewBulkOperation(office, {
      entity: "equipment",
      action: "archive",
      ids: ["e1", "e2"],
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) throw new Error("forventet ok");
    expect(preview.data.affected).toBe(1);
    expect(preview.data.rows[1]).toMatchObject({
      id: "e2",
      outcome: "rejected",
      reason: "forbidden",
    });
  });

  it("delvis suksess for kundetildeling: uendret og ukjent rad endrer ikke resten", async () => {
    customers = [
      makeCustomer({ id: "c1" }),
      makeCustomer({ id: "c2", responsibleTechnicianId: "tech-1" }),
    ];
    users = [makeUser({ id: "tech-1", departmentId: null })];

    const result = await executeBulkOperation(office, {
      entity: "customer",
      action: "assign",
      ids: ["c1", "c2", "c-missing"],
      value: "tech-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("forventet ok");
    expect(result.data.succeeded).toBe(1);
    expect(result.data.unchanged).toBe(1);
    expect(result.data.rejected).toBe(1);
    expect(result.data.rows[1]).toMatchObject({
      id: "c2",
      outcome: "unchanged",
    });
    expect(result.data.rows[2]).toMatchObject({
      id: "c-missing",
      outcome: "rejected",
      reason: "not_found",
    });

    expect(mocks.prisma.customer.update).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.customer.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { responsibleTechnicianId: "tech-1" },
    });
    expect(mocks.audit).toHaveBeenCalledTimes(1);
    expect(mocks.audit.mock.calls[0][1]).toMatchObject({
      entityType: "Customer",
      entityId: "c1",
      actionCode: "bulk.customer.assigned",
      actor: expect.objectContaining({ id: "office-1" }),
      metadata: expect.objectContaining({
        bulk: true,
        action: "assign",
        changes: { responsibleTechnicianId: "tech-1" },
      }),
    });
    expect(mocks.auditStandalone).toHaveBeenCalledTimes(1);
    expect(mocks.auditStandalone.mock.calls[0][0]).toMatchObject({
      entityType: "Customer",
      entityId: "c-missing",
      outcome: "DENIED",
      actionCode: "bulk.customer.assigned",
    });
  });
});

describe("kunde og utstyr", () => {
  it("kundearkiv utfører samme portal-deaktivering som enkeltsletting og er idempotent", async () => {
    customers = [
      makeCustomer({ id: "c1" }),
      makeCustomer({ id: "c2", deletedAt: new Date("2026-01-01T00:00:00Z") }),
    ];
    const result = await executeBulkOperation(admin, {
      entity: "customer",
      action: "archive",
      ids: ["c1", "c2"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("forventet ok");
    expect(result.data.succeeded).toBe(1);
    expect(result.data.unchanged).toBe(1);

    expect(mocks.prisma.customer.update).toHaveBeenCalledTimes(1);
    const update = mocks.prisma.customer.update.mock.calls[0][0];
    expect(update.where).toEqual({ id: "c1" });
    expect(update.data.deletedAt).toBeInstanceOf(Date);
    expect(update.data.deletedBy).toBe("Ada Administrator");

    expect(mocks.prisma.user.updateMany).toHaveBeenCalledWith({
      where: { customerId: "c1", role: "CUSTOMER" },
      data: {
        isActive: false,
        sessionVersion: { increment: 1 },
        calendarTokenHash: null,
        calendarTokenCreatedAt: null,
        calendarTokenLastUsedAt: null,
      },
    });
    expect(mocks.audit).toHaveBeenCalledTimes(1);
    expect(mocks.audit.mock.calls[0][1]).toMatchObject({
      entityType: "Customer",
      entityId: "c1",
      actionCode: "bulk.customer.archived",
      metadata: expect.objectContaining({
        softDeleted: true,
        deactivatedPortalUsers: 2,
      }),
    });
  });

  it("utstyrsstatus og prioritet oppdaterer riktig felt", async () => {
    equipment = [
      makeEquipment({ id: "e1", status: "ACTIVE", criticality: 2 }),
      makeEquipment({ id: "e2", status: "ACTIVE", criticality: 2 }),
    ];
    const status = await executeBulkOperation(office, {
      entity: "equipment",
      action: "status",
      ids: ["e1"],
      value: "OUT_OF_SERVICE",
    });
    expect(status).toMatchObject({ ok: true });
    expect(mocks.prisma.product.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { status: "OUT_OF_SERVICE" },
    });

    const priority = await executeBulkOperation(office, {
      entity: "equipment",
      action: "priority",
      ids: ["e2"],
      value: "1",
    });
    expect(priority).toMatchObject({ ok: true });
    expect(mocks.prisma.product.update).toHaveBeenCalledWith({
      where: { id: "e2" },
      data: { criticality: 1 },
    });

    const auditCodes = mocks.audit.mock.calls.map(
      (call) => call[1].actionCode,
    );
    expect(auditCodes).toEqual([
      "bulk.equipment.status.changed",
      "bulk.equipment.priority.changed",
    ]);
  });

  it("forhåndsvisning skriver hverken data eller revisjonslogg", async () => {
    equipment = [makeEquipment({ id: "e1" })];
    const result = await previewBulkOperation(office, {
      entity: "equipment",
      action: "archive",
      ids: ["e1"],
    });
    expect(result.ok).toBe(true);
    expect(mocks.prisma.product.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.auditStandalone).not.toHaveBeenCalled();
  });
});

describe("oppdrag: status, tags, tildeling og arkiv", () => {
  it("lukker oppdrag med delt tilstandsmaskin og logger from/to", async () => {
    workOrders = [makeWorkOrder({ id: "w1", status: "OPEN" })];
    const result = await executeBulkOperation(office, {
      entity: "workOrder",
      action: "status",
      ids: ["w1"],
      value: "COMPLETED",
    });
    expect(result.ok).toBe(true);
    expect(mocks.closeWorkOrderState).toHaveBeenCalledWith(
      expect.anything(),
      { workOrderId: "w1", cancelled: false },
    );
    expect(mocks.audit.mock.calls[0][1]).toMatchObject({
      actionCode: "bulk.workorder.status.changed",
      metadata: expect.objectContaining({ from: "OPEN", to: "COMPLETED" }),
    });
  });

  it("avviser låst historikk og bevaringsplikt, og samme status er uendret", async () => {
    workOrders = [
      makeWorkOrder({ id: "w1", status: "COMPLETED" }),
      makeWorkOrder({ id: "w2", status: "OPEN", legalHold: true }),
      makeWorkOrder({ id: "w3", status: "WAITING" }),
    ];
    const preview = await previewBulkOperation(office, {
      entity: "workOrder",
      action: "status",
      ids: ["w1", "w2", "w3"],
      value: "WAITING",
    });
    expect(preview.ok).toBe(true);
    if (!preview.ok) throw new Error("forventet ok");
    expect(preview.data.rows).toEqual([
      expect.objectContaining({
        id: "w1",
        outcome: "rejected",
        reason: "locked",
      }),
      expect.objectContaining({
        id: "w2",
        outcome: "rejected",
        reason: "legal_hold",
      }),
      expect.objectContaining({ id: "w3", outcome: "unchanged" }),
    ]);

    const executed = await executeBulkOperation(office, {
      entity: "workOrder",
      action: "status",
      ids: ["w1", "w2", "w3"],
      value: "WAITING",
    });
    expect(executed.ok).toBe(true);
    expect(mocks.prisma.workOrder.updateMany).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.auditStandalone).toHaveBeenCalledTimes(2);
  });

  it("kansellering krever workorders.edit, ellers avvises raden", async () => {
    workOrders = [makeWorkOrder({ id: "w1", status: "OPEN" })];
    const noEdit = actorWith(["workorders.view", "workorders.update"]);
    const result = await executeBulkOperation(noEdit, {
      entity: "workOrder",
      action: "status",
      ids: ["w1"],
      value: "CANCELLED",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("forventet ok");
    expect(result.data.rejected).toBe(1);
    expect(result.data.rows[0]).toMatchObject({
      outcome: "rejected",
      reason: "forbidden",
    });
    expect(mocks.prisma.workOrder.updateMany).not.toHaveBeenCalled();
  });

  it("samtidig statusendring gir conflict og avvist revisjonsrad", async () => {
    workOrders = [makeWorkOrder({ id: "w1", status: "OPEN" })];
    mocks.prisma.workOrder.updateMany.mockResolvedValue({ count: 0 });
    const result = await executeBulkOperation(office, {
      entity: "workOrder",
      action: "status",
      ids: ["w1"],
      value: "IN_PROGRESS",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("forventet ok");
    expect(result.data.rows[0]).toMatchObject({
      outcome: "rejected",
      reason: "conflict",
    });
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.auditStandalone).toHaveBeenCalledTimes(1);
    expect(mocks.auditStandalone.mock.calls[0][0]).toMatchObject({
      outcome: "DENIED",
      metadata: expect.objectContaining({ reason: "conflict" }),
    });
  });

  it("tags legges til og fjernes per rad, med validering mot Tag-tabellen", async () => {
    tags = [
      { id: "t1", name: "service" },
      { id: "t2", name: "vip" },
    ];
    workOrders = [
      makeWorkOrder({ id: "w1", tags: [{ name: "service" }] }),
      makeWorkOrder({ id: "w2", tags: [] }),
      makeWorkOrder({ id: "w3", status: "COMPLETED", tags: [] }),
    ];
    const add = await executeBulkOperation(office, {
      entity: "workOrder",
      action: "addTags",
      ids: ["w1", "w2", "w3"],
      tags: ["service", "vip"],
    });
    expect(add.ok).toBe(true);
    if (!add.ok) throw new Error("forventet ok");
    expect(add.data.succeeded).toBe(2);
    expect(add.data.rejected).toBe(1);
    expect(mocks.prisma.workOrder.update).toHaveBeenNthCalledWith(1, {
      where: { id: "w1" },
      data: {
        tags: {
          connectOrCreate: [{ where: { name: "vip" }, create: { name: "vip" } }],
        },
      },
    });
    expect(mocks.prisma.workOrder.update).toHaveBeenNthCalledWith(2, {
      where: { id: "w2" },
      data: {
        tags: {
          connectOrCreate: [
            { where: { name: "service" }, create: { name: "service" } },
            { where: { name: "vip" }, create: { name: "vip" } },
          ],
        },
      },
    });

    mocks.prisma.workOrder.update.mockClear();
    mocks.audit.mockClear();
    const remove = await executeBulkOperation(office, {
      entity: "workOrder",
      action: "removeTags",
      ids: ["w1", "w2"],
      tags: ["service"],
    });
    expect(remove.ok).toBe(true);
    if (!remove.ok) throw new Error("forventet ok");
    expect(remove.data.succeeded).toBe(1);
    expect(remove.data.unchanged).toBe(1);
    expect(mocks.prisma.workOrder.update).toHaveBeenCalledWith({
      where: { id: "w1" },
      data: { tags: { disconnect: [{ name: "service" }] } },
    });
    expect(mocks.audit.mock.calls[0][1].actionCode).toBe(
      "bulk.workorder.tags.removed",
    );
  });

  it("tildeling kobler montør, synkroniserer visiter og varsler bare nye tildelinger", async () => {
    users = [makeUser({ id: "tech-1", departmentId: "dep-1" })];
    workOrders = [
      makeWorkOrder({ id: "w1", technicians: [] }),
      makeWorkOrder({ id: "w2", technicians: [{ id: "tech-1" }] }),
      makeWorkOrder({ id: "w3", departmentId: "dep-2", technicians: [] }),
    ];
    visits = [{ id: "v1" }, { id: "v2" }];

    const result = await executeBulkOperation(admin, {
      entity: "workOrder",
      action: "assign",
      ids: ["w1", "w2", "w3"],
      value: "tech-1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("forventet ok");
    expect(result.data.succeeded).toBe(1);
    expect(result.data.unchanged).toBe(1);
    expect(result.data.rejected).toBe(1);
    expect(result.data.rows[2]).toMatchObject({
      id: "w3",
      outcome: "rejected",
      reason: "invalid_technician",
    });

    expect(mocks.prisma.workOrder.update).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.workOrder.update).toHaveBeenCalledWith({
      where: { id: "w1" },
      data: { technicians: { connect: { id: "tech-1" } } },
    });
    expect(mocks.prisma.visitTechnician.createMany).toHaveBeenCalledWith({
      data: [
        { visitId: "v1", userId: "tech-1" },
        { visitId: "v2", userId: "tech-1" },
      ],
      skipDuplicates: true,
    });
    expect(mocks.notifyUser).toHaveBeenCalledTimes(1);
    expect(mocks.notifyUser).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "tech-1",
        type: "ASSIGNMENT",
        href: "/mine-oppdrag/w1",
      }),
    );
    expect(mocks.enqueueWorkOrderAssignedEmail).toHaveBeenCalledTimes(1);
    expect(mocks.audit.mock.calls[0][1]).toMatchObject({
      entityType: "WorkOrder",
      entityId: "w1",
      actionCode: "bulk.workorder.assigned",
      metadata: expect.objectContaining({ technicianId: "tech-1" }),
    });
  });

  it("arkiv respekterer bevaringsplikt, låst historikk for ikke-admin og gjenoppretter", async () => {
    workOrders = [
      makeWorkOrder({ id: "w1", status: "OPEN" }),
      makeWorkOrder({ id: "w2", status: "OPEN", legalHold: true }),
      makeWorkOrder({
        id: "w3",
        status: "OPEN",
        reports: [{ id: "r1" }],
      }),
      makeWorkOrder({ id: "w4", status: "COMPLETED" }),
    ];

    const adminResult = await executeBulkOperation(admin, {
      entity: "workOrder",
      action: "archive",
      ids: ["w1", "w2", "w3", "w4"],
    });
    expect(adminResult.ok).toBe(true);
    if (!adminResult.ok) throw new Error("forventet ok");
    expect(adminResult.data.succeeded).toBe(2);
    expect(adminResult.data.rejected).toBe(2);
    expect(adminResult.data.rows.map((row) => row.reason)).toEqual([
      undefined,
      "legal_hold",
      "legal_hold",
      undefined,
    ]);
    expect(mocks.prisma.workOrder.update).toHaveBeenCalledTimes(2);
    expect(mocks.audit).toHaveBeenCalledTimes(2);
    expect(mocks.audit.mock.calls[0][1].actionCode).toBe(
      "bulk.workorder.archived",
    );

    // En bruker med workorders.delete kan ikke arkivere et lukket oppdrag.
    mocks.prisma.workOrder.update.mockClear();
    mocks.audit.mockClear();
    const deleter = actorWith(["workorders.view", "workorders.delete"]);
    workOrders = [makeWorkOrder({ id: "w4", status: "COMPLETED" })];
    const denied = await executeBulkOperation(deleter, {
      entity: "workOrder",
      action: "archive",
      ids: ["w4"],
    });
    expect(denied.ok).toBe(true);
    if (!denied.ok) throw new Error("forventet ok");
    expect(denied.data.rows[0]).toMatchObject({
      outcome: "rejected",
      reason: "locked",
    });
    expect(mocks.prisma.workOrder.update).not.toHaveBeenCalled();

    // Gjenoppretting er administrator-only og nullstiller slettingen.
    mocks.audit.mockClear();
    workOrders = [
      makeWorkOrder({
        id: "w5",
        deletedAt: new Date("2026-01-01T00:00:00Z"),
      }),
    ];
    const restore = await executeBulkOperation(admin, {
      entity: "workOrder",
      action: "restore",
      ids: ["w5"],
    });
    expect(restore.ok).toBe(true);
    if (!restore.ok) throw new Error("forventet ok");
    expect(restore.data.succeeded).toBe(1);
    expect(mocks.prisma.workOrder.update).toHaveBeenCalledWith({
      where: { id: "w5" },
      data: { deletedAt: null, deletedBy: null },
    });
    expect(mocks.audit.mock.calls[0][1].actionCode).toBe(
      "bulk.workorder.restored",
    );

    const nonAdminRestore = await previewBulkOperation(office, {
      entity: "workOrder",
      action: "restore",
      ids: ["w5"],
    });
    expect(nonAdminRestore).toMatchObject({
      ok: false,
      reason: "forbidden",
    });
  });
});
