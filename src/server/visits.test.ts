import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { osloDayStart } from "@/lib/dates";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    workOrder: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    visit: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      aggregate: vi.fn(),
      count: vi.fn(),
    },
    user: { findMany: vi.fn() },
    visitTechnician: {
      createMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    slaClock: { findMany: vi.fn(), update: vi.fn() },
    trackingLink: { updateMany: vi.fn() },
    visitLocationPing: { deleteMany: vi.fn() },
    visitTimePause: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    visitWorkSegment: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/access", () => ({
  staffForDepartment: vi.fn((departmentId: string | null) =>
    departmentId ? { departmentId } : { id: { in: [] } },
  ),
}));

import {
  assignVisit,
  createDefaultVisit,
  createVisit,
  ensureDailyVisits,
  finishTravelFrom,
  listVisitsForDay,
  listVisitsForWorkOrder,
  moveVisit,
  reconcileDailyVisits,
  recomputeWorkOrderSchedule,
  setVisitStatus,
  unassignVisit,
  updateVisit,
  visitRangesOverlap,
} from "./visits";

const STARTS_AT = new Date("2026-10-30T09:00:00.000Z");
const ENDS_AT = new Date("2026-10-30T11:00:00.000Z");

function actor(permissions: string[] = []): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    contactId: null,
    permissionsCustomized: true,
    permissions,
    roleDefinition: null,
  };
}

function workOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "wo-1",
    title: "Årlig service",
    departmentId: "dep-a",
    status: "OPEN",
    legalHold: false,
    ...overrides,
  };
}

function visitContext(overrides: Record<string, unknown> = {}) {
  return {
    id: "visit-1",
    workOrderId: "wo-1",
    sequence: 0,
    startsAt: STARTS_AT,
    endsAt: ENDS_AT,
    allDay: false,
    status: "PLANNED",
    notes: null,
    technicians: [{ userId: "tech-1", user: { name: "Tore Montør" } }],
    workOrder: workOrder(),
    ...overrides,
  };
}

function visitModel(overrides: Record<string, unknown> = {}) {
  return {
    id: "visit-1",
    workOrderId: "wo-1",
    sequence: 0,
    startsAt: STARTS_AT,
    endsAt: ENDS_AT,
    allDay: false,
    status: "PLANNED",
    notes: null,
    createdAt: STARTS_AT,
    updatedAt: STARTS_AT,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();

  mocks.prisma.$transaction.mockImplementation(
    async (callback: (client: typeof mocks.prisma) => unknown) =>
      callback(mocks.prisma),
  );
  mocks.prisma.workOrder.findFirst.mockResolvedValue(workOrder());
  mocks.prisma.workOrder.update.mockResolvedValue({});
  mocks.prisma.visit.findFirst.mockResolvedValue(visitContext());
  mocks.prisma.visit.findMany.mockResolvedValue([]);
  mocks.prisma.visit.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) =>
      visitModel({ ...data, id: "visit-new" }),
  );
  mocks.prisma.visit.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) =>
      visitModel({ ...data }),
  );
  mocks.prisma.visit.delete.mockResolvedValue({});
  mocks.prisma.visit.aggregate.mockResolvedValue({
    _min: { startsAt: null },
    _max: { endsAt: null },
  });
  mocks.prisma.visit.count.mockResolvedValue(0);
  mocks.prisma.user.findMany.mockImplementation(
    async ({ where }: { where: { id?: { in?: string[] } } }) =>
      (where.id?.in ?? []).map((id) => ({ id, name: `Montør ${id}` })),
  );
  mocks.audit.mockResolvedValue(undefined);
  mocks.prisma.trackingLink.updateMany.mockResolvedValue({ count: 0 });
  mocks.prisma.visitLocationPing.deleteMany.mockResolvedValue({ count: 0 });
  mocks.prisma.slaClock.findMany.mockResolvedValue([]);
  mocks.prisma.slaClock.update.mockResolvedValue({});
  mocks.prisma.visitTimePause.findFirst.mockResolvedValue(null);
  mocks.prisma.visitTimePause.create.mockResolvedValue({
    id: "pause-1",
    visitId: "visit-1",
    phase: "EN_ROUTE",
    startedAt: new Date(),
    endedAt: null,
  });
  mocks.prisma.visitTimePause.update.mockResolvedValue({});
  mocks.prisma.visitTimePause.updateMany.mockResolvedValue({ count: 0 });
  mocks.prisma.visitWorkSegment.findFirst.mockResolvedValue(null);
  mocks.prisma.visitWorkSegment.create.mockResolvedValue({
    id: "segment-1",
    visitId: "visit-1",
    startedAt: new Date(),
    endedAt: null,
    endReason: null,
  });
  mocks.prisma.visitWorkSegment.update.mockResolvedValue({});
  mocks.prisma.visitWorkSegment.updateMany.mockResolvedValue({ count: 0 });
  mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(visitModel());
});

describe("visitRangesOverlap", () => {
  const baseStart = new Date("2026-10-30T09:00:00.000Z");
  const baseEnd = new Date("2026-10-30T11:00:00.000Z");

  it("oppdager overlapp i begge retninger", () => {
    expect(
      visitRangesOverlap(
        { startsAt: baseStart, endsAt: baseEnd },
        {
          startsAt: new Date("2026-10-30T10:00:00.000Z"),
          endsAt: new Date("2026-10-30T12:00:00.000Z"),
        },
      ),
    ).toBe(true);
    expect(
      visitRangesOverlap(
        {
          startsAt: new Date("2026-10-30T08:00:00.000Z"),
          endsAt: new Date("2026-10-30T10:00:00.000Z"),
        },
        { startsAt: baseStart, endsAt: baseEnd },
      ),
    ).toBe(true);
  });

  it("behandler intervaller som møtes i endepunktet som ikke-overlappende", () => {
    expect(
      visitRangesOverlap(
        { startsAt: baseStart, endsAt: baseEnd },
        {
          startsAt: baseEnd,
          endsAt: new Date("2026-10-30T13:00:00.000Z"),
        },
      ),
    ).toBe(false);
    expect(
      visitRangesOverlap(
        {
          startsAt: new Date("2026-10-30T07:00:00.000Z"),
          endsAt: baseStart,
        },
        { startsAt: baseStart, endsAt: baseEnd },
      ),
    ).toBe(false);
  });

  it("oppdager at et kort intervall ligger inne i et annet", () => {
    expect(
      visitRangesOverlap(
        { startsAt: baseStart, endsAt: baseEnd },
        {
          startsAt: new Date("2026-10-30T09:30:00.000Z"),
          endsAt: new Date("2026-10-30T10:30:00.000Z"),
        },
      ),
    ).toBe(true);
  });
});

describe("createVisit", () => {
  it("avviser aktør uten workorders.edit før databasen røres", async () => {
    const result = await createVisit(actor(["workorders.view"]), {
      workOrderId: "wo-1",
      startsAt: STARTS_AT,
      endsAt: ENDS_AT,
    });

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.workOrder.findFirst).not.toHaveBeenCalled();
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("tillater en montør som er tildelt en overlappende visitt", async () => {
    const conflictStart = new Date("2026-10-30T10:00:00.000Z");
    const conflictEnd = new Date("2026-10-30T12:00:00.000Z");
    mocks.prisma.visit.findMany.mockResolvedValue([
      {
        id: "visit-2",
        workOrderId: "wo-2",
        startsAt: conflictStart,
        endsAt: conflictEnd,
        technicians: [{ userId: "tech-1" }],
      },
    ]);

    const result = await createVisit(actor(["workorders.edit"]), {
      workOrderId: "wo-1",
      startsAt: STARTS_AT,
      endsAt: ENDS_AT,
      technicianIds: ["tech-1"],
    });

    expect(result).toMatchObject({ ok: true });
    expect(mocks.prisma.visit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        workOrderId: "wo-1",
        technicians: { create: [{ userId: "tech-1" }] },
      }),
    });
    expect(mocks.audit).toHaveBeenCalled();
  });

  it("avviser en montør utenfor oppdragets avdeling", async () => {
    mocks.prisma.user.findMany.mockResolvedValue([]);

    const result = await createVisit(actor(["workorders.edit"]), {
      workOrderId: "wo-1",
      startsAt: STARTS_AT,
      endsAt: ENDS_AT,
      technicianIds: ["tech-other"],
    });

    expect(result).toEqual({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.invalidTechnician",
        technicianIds: ["tech-other"],
      },
    });
    expect(mocks.prisma.visit.create).not.toHaveBeenCalled();
  });

  it("avviser slutttid før starttid og for lang varighet", async () => {
    await expect(
      createVisit(actor(["workorders.edit"]), {
        workOrderId: "wo-1",
        startsAt: STARTS_AT,
        endsAt: STARTS_AT,
      }),
    ).resolves.toEqual({
      ok: false,
      reason: "invalid",
      details: { code: "visits.errors.invalidTimeRange" },
    });

    await expect(
      createVisit(actor(["workorders.edit"]), {
        workOrderId: "wo-1",
        startsAt: STARTS_AT,
        endsAt: new Date(STARTS_AT.getTime() + 32 * 24 * 60 * 60 * 1000),
      }),
    ).resolves.toEqual({
      ok: false,
      reason: "invalid",
      details: { code: "visits.errors.durationTooLong" },
    });
  });
});

describe("status og sperrer", () => {
  it("bytter status etter tilstandsmaskinen og logger i transaksjonen", async () => {
    mocks.prisma.visit.update.mockResolvedValue(
      visitModel({ status: "ASSIGNED" }),
    );

    const result = await setVisitStatus(
      actor(["workorders.update"]),
      "visit-1",
      "ASSIGNED",
    );

    expect(result).toEqual({
      ok: true,
      data: expect.objectContaining({ status: "ASSIGNED" }),
    });
    expect(mocks.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: { status: "ASSIGNED" },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "Visit",
        entityId: "visit-1",
        action: "Endret visittstatus: PLANNED → ASSIGNED",
        metadata: expect.objectContaining({
          workOrderId: "wo-1",
          workOrderTitle: "Årlig service",
          from: "PLANNED",
          to: "ASSIGNED",
        }),
      }),
    );
    // Revisjonsloggen fikk transaksjonsklienten, ikke en egen tilkobling.
    expect(mocks.audit.mock.calls[0][0]).toBe(mocks.prisma);
    expect(mocks.prisma.visit.aggregate).toHaveBeenCalled();
  });

  it("setter statustidspunkt atomisk og rydder sporing ved DONE", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE" }),
    );
    mocks.prisma.visit.update.mockResolvedValue(visitModel({ status: "DONE" }));

    const result = await setVisitStatus(
      actor(["workorders.update"]),
      "visit-1",
      "DONE",
    );

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: { status: "DONE", doneAt: expect.any(Date) },
    });
    expect(mocks.prisma.trackingLink.updateMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(mocks.prisma.visitLocationPing.deleteMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1" },
    });
  });

  it("lukker returkjøringen på forrige fullførte jobb ved ny EN_ROUTE", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "PLANNED" }),
    );
    mocks.prisma.visit.findMany.mockResolvedValue([
      {
        id: "visit-prev",
        technicians: [{ userId: "tech-1" }],
      },
    ]);

    const result = await setVisitStatus(
      actor(["workorders.update"]),
      "visit-1",
      "EN_ROUTE",
    );

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "DONE",
          travelFromEndedAt: null,
          doneAt: expect.objectContaining({
            gte: expect.any(Date),
            lte: expect.any(Date),
          }),
        }),
      }),
    );
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-prev" },
      data: { travelFromEndedAt: expect.any(Date) },
    });
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: { status: "EN_ROUTE", enRouteAt: expect.any(Date) },
    });
  });

  it("avslutter returkjøringen for siste jobb og er idempotent", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({
        status: "DONE",
        doneAt: new Date("2026-10-30T11:00:00.000Z"),
        travelFromEndedAt: null,
      }),
    );
    mocks.prisma.visit.update.mockResolvedValue(
      visitModel({
        status: "DONE",
        doneAt: new Date("2026-10-30T11:00:00.000Z"),
        travelFromEndedAt: new Date("2026-10-30T11:20:00.000Z"),
      }),
    );

    const result = await finishTravelFrom(
      actor(["workorders.update"]),
      "visit-1",
    );

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: { travelFromEndedAt: expect.any(Date) },
    });

    vi.clearAllMocks();
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({
        status: "DONE",
        doneAt: new Date("2026-10-30T11:00:00.000Z"),
        travelFromEndedAt: new Date("2026-10-30T11:20:00.000Z"),
      }),
    );
    mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(
      visitModel({ status: "DONE", travelFromEndedAt: new Date() }),
    );

    const again = await finishTravelFrom(
      actor(["workorders.update"]),
      "visit-1",
    );
    expect(again.ok).toBe(true);
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
  });

  it("avviser avsluttet kjøring før dagen er fullført", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE" }),
    );

    const result = await finishTravelFrom(
      actor(["workorders.update"]),
      "visit-1",
    );

    expect(result).toEqual({
      ok: false,
      reason: "invalid",
      details: { code: "visits.errors.travelFromNotAvailable" },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
  });

  it("avviser en statusovergang som ikke finnes i flyten", async () => {
    const result = await setVisitStatus(
      actor(["workorders.update"]),
      "visit-1",
      "DONE",
    );

    expect(result).toEqual({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.statusTransition",
        from: "PLANNED",
        to: "DONE",
      },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("sperrer flytting når oppdraget har bevaringsplikt", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ workOrder: workOrder({ legalHold: true }) }),
    );

    const result = await moveVisit(actor(["workorders.assign"]), "visit-1", {
      startsAt: new Date("2026-10-31T09:00:00.000Z"),
      endsAt: new Date("2026-10-31T11:00:00.000Z"),
    });

    expect(result).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "visits.errors.legalHold" },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("sperrer endring av en avsluttet visitt", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "DONE" }),
    );

    const result = await updateVisit(actor(["workorders.edit"]), "visit-1", {
      notes: "Ny merknad",
    });

    expect(result).toEqual({
      ok: false,
      reason: "conflict",
      details: { code: "visits.errors.visitLocked" },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
  });
});

describe("assignVisit / unassignVisit", () => {
  it("tildeler montører og logger navnene", async () => {
    const result = await assignVisit(actor(["workorders.assign"]), "visit-1", [
      "tech-1",
      "tech-2",
    ]);

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: {
        technicians: {
          deleteMany: {},
          create: [{ userId: "tech-1" }, { userId: "tech-2" }],
        },
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        action: "Tildelte montør: Montør tech-1, Montør tech-2",
        metadata: expect.objectContaining({
          technicianIds: {
            from: ["tech-1"],
            to: ["tech-1", "tech-2"],
          },
        }),
      }),
    );
  });

  it("fjerner bare den angitte montøren", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({
        technicians: [
          { userId: "tech-1", user: { name: "Tore" } },
          { userId: "tech-2", user: { name: "Kari" } },
        ],
      }),
    );

    await unassignVisit(actor(["workorders.assign"]), "visit-1", "tech-2");

    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: { technicians: { deleteMany: { userId: { in: ["tech-2"] } } } },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ action: "Fjernet montør: Kari" }),
    );
  });
});

describe("recomputeWorkOrderSchedule", () => {
  it("bruker Oslo-datoer og siste inkluderte dag", async () => {
    mocks.prisma.visit.aggregate.mockResolvedValue({
      _min: { startsAt: new Date("2026-10-30T23:30:00.000Z") },
      _max: { endsAt: new Date("2026-10-31T23:30:00.000Z") },
    });

    await recomputeWorkOrderSchedule(
      mocks.prisma as unknown as Prisma.TransactionClient,
      "wo-1",
    );

    expect(mocks.prisma.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo-1" },
      data: {
        scheduledFor: new Date("2026-10-31T00:00:00.000Z"),
        scheduledTo: new Date("2026-11-01T00:00:00.000Z"),
      },
    });
  });

  it("gir ikke en ekstra dag for en heldagsvisitt som slutter ved midnatt", async () => {
    mocks.prisma.visit.aggregate.mockResolvedValue({
      _min: { startsAt: new Date("2026-10-29T23:00:00.000Z") },
      _max: { endsAt: new Date("2026-10-30T23:00:00.000Z") },
    });

    await recomputeWorkOrderSchedule(
      mocks.prisma as unknown as Prisma.TransactionClient,
      "wo-1",
    );

    expect(mocks.prisma.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo-1" },
      data: {
        scheduledFor: new Date("2026-10-30T00:00:00.000Z"),
        scheduledTo: new Date("2026-10-30T00:00:00.000Z"),
      },
    });
  });

  it("tømmer datoperioden når det ikke finnes aktive visiter", async () => {
    await recomputeWorkOrderSchedule(
      mocks.prisma as unknown as Prisma.TransactionClient,
      "wo-1",
    );

    expect(mocks.prisma.workOrder.update).toHaveBeenCalledWith({
      where: { id: "wo-1" },
      data: { scheduledFor: null, scheduledTo: null },
    });
  });
});

describe("createDefaultVisit", () => {
  it("lager én heldagsvisitt med Oslo-midnatt og montører", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(null);

    await createDefaultVisit(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        // Kalenderen sender rene datoer som UTC-midnatt, med eksklusiv slutt.
        startsAt: new Date("2026-10-30T00:00:00.000Z"),
        endsAt: new Date("2026-10-31T00:00:00.000Z"),
        technicianIds: ["tech-1"],
      },
    );

    expect(mocks.prisma.visit.create).toHaveBeenCalledWith({
      data: {
        workOrderId: "wo-1",
        sequence: 0,
        startsAt: new Date("2026-10-29T23:00:00.000Z"),
        endsAt: new Date("2026-10-30T23:00:00.000Z"),
        allDay: true,
        status: "PLANNED",
        technicians: { create: [{ userId: "tech-1" }] },
      },
      select: { id: true },
    });
    expect(mocks.prisma.visit.aggregate).toHaveBeenCalled();
  });

  it("tolker samme kalenderdato som én heldagsvisitt", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(null);

    await createDefaultVisit(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        startsAt: new Date("2026-10-30T00:00:00.000Z"),
        endsAt: new Date("2026-10-30T00:00:00.000Z"),
      },
    );

    expect(mocks.prisma.visit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        startsAt: new Date("2026-10-29T23:00:00.000Z"),
        endsAt: new Date("2026-10-30T23:00:00.000Z"),
      }),
      select: { id: true },
    });
  });

  it("lager ikke en identisk heldagsvisitt på nytt", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue({ id: "visit-existing" });

    await createDefaultVisit(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        startsAt: new Date("2026-10-30T00:00:00.000Z"),
        endsAt: new Date("2026-10-31T00:00:00.000Z"),
      },
    );

    expect(mocks.prisma.visit.create).not.toHaveBeenCalled();
    expect(mocks.prisma.workOrder.update).toHaveBeenCalled();
  });
});

describe("dagøkter", () => {
  function dayRow(overrides: Record<string, unknown> = {}) {
    return {
      id: "visit-1",
      startsAt: osloDayStart("2026-10-19"),
      endsAt: osloDayStart("2026-10-20"),
      allDay: true,
      status: "PLANNED",
      sequence: 0,
      enRouteAt: null,
      onSiteAt: null,
      doneAt: null,
      ...overrides,
    };
  }

  it("oppretter én heldagsøkt per dag med sekvens og montører", async () => {
    const result = await ensureDailyVisits(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        scheduledFor: new Date("2026-10-19T00:00:00.000Z"),
        scheduledTo: new Date("2026-10-21T00:00:00.000Z"),
        technicianIds: ["tech-1"],
      },
    );

    expect(result).toEqual({
      created: 3,
      removed: 0,
      preserved: 0,
      dates: ["2026-10-19", "2026-10-20", "2026-10-21"],
    });
    expect(mocks.prisma.visit.create).toHaveBeenCalledTimes(3);
    expect(mocks.prisma.visit.create).toHaveBeenNthCalledWith(1, {
      data: {
        workOrderId: "wo-1",
        sequence: 0,
        startsAt: osloDayStart("2026-10-19"),
        endsAt: osloDayStart("2026-10-20"),
        allDay: true,
        status: "PLANNED",
        technicians: { create: [{ userId: "tech-1" }] },
      },
      select: { id: true },
    });
    expect(mocks.prisma.visit.create).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        data: expect.objectContaining({ sequence: 2 }),
      }),
    );
  });

  it("er idempotent og oppretter bare manglende dager", async () => {
    mocks.prisma.visit.findMany.mockResolvedValue([
      dayRow({ startsAt: osloDayStart("2026-10-19") }),
    ]);

    const result = await ensureDailyVisits(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        scheduledFor: new Date("2026-10-19T00:00:00.000Z"),
        scheduledTo: new Date("2026-10-21T00:00:00.000Z"),
      },
    );

    expect(result).toMatchObject({ created: 2, preserved: 1 });
    expect(mocks.prisma.visit.create).toHaveBeenCalledTimes(2);
  });

  it("legger til dager og fjerner bare rene planlagte dager fram i tid", async () => {
    mocks.prisma.visit.findMany.mockResolvedValue([
      dayRow({ id: "visit-old", startsAt: osloDayStart("2026-10-19") }),
      dayRow({
        id: "visit-keep",
        startsAt: osloDayStart("2026-10-20"),
        sequence: 1,
      }),
    ]);

    const result = await reconcileDailyVisits(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        scheduledFor: new Date("2026-10-20T00:00:00.000Z"),
        scheduledTo: new Date("2026-10-21T00:00:00.000Z"),
        now: new Date("2026-10-01T12:00:00.000Z"),
      },
    );

    expect(result).toMatchObject({ created: 1, removed: 1, preserved: 1 });
    expect(mocks.prisma.visit.delete).toHaveBeenCalledWith({
      where: { id: "visit-old" },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
  });

  it("avviser fjerning av en dag med tidsregistrering", async () => {
    mocks.prisma.visit.findMany.mockResolvedValue([
      dayRow({
        id: "visit-logged",
        startsAt: osloDayStart("2026-10-19"),
        status: "DONE",
        enRouteAt: new Date("2026-10-19T06:00:00.000Z"),
        onSiteAt: new Date("2026-10-19T06:30:00.000Z"),
        doneAt: new Date("2026-10-19T09:00:00.000Z"),
      }),
    ]);

    await expect(
      reconcileDailyVisits(
        mocks.prisma as unknown as Prisma.TransactionClient,
        {
          workOrderId: "wo-1",
          scheduledFor: new Date("2026-10-20T00:00:00.000Z"),
          now: new Date("2026-10-01T12:00:00.000Z"),
        },
      ),
    ).rejects.toMatchObject({
      name: "DailyVisitConflictError",
      detail: "visits.errors.loggedDayConflict",
      date: "2026-10-19",
    });
    expect(mocks.prisma.visit.delete).not.toHaveBeenCalled();
  });

  it("avviser fjerning av en pågående dag", async () => {
    mocks.prisma.visit.findMany.mockResolvedValue([
      dayRow({
        startsAt: osloDayStart("2026-10-19"),
        status: "ON_SITE",
        onSiteAt: new Date("2026-10-19T06:30:00.000Z"),
      }),
    ]);

    await expect(
      reconcileDailyVisits(
        mocks.prisma as unknown as Prisma.TransactionClient,
        {
          workOrderId: "wo-1",
          scheduledFor: new Date("2026-10-20T00:00:00.000Z"),
          now: new Date("2026-10-01T12:00:00.000Z"),
        },
      ),
    ).rejects.toMatchObject({
      detail: "visits.errors.visitInProgress",
    });
  });

  it("fjerner en planlagt dag i fortiden når perioden endres", async () => {
    // Et forfalt oppdrag må kunne flyttes. Dager med tidsregistrering eller
    // pågående status er fortsatt beskyttet (testene over).
    mocks.prisma.visit.findMany.mockResolvedValue([
      dayRow({ startsAt: osloDayStart("2026-09-01") }),
    ]);

    const result = await reconcileDailyVisits(
      mocks.prisma as unknown as Prisma.TransactionClient,
      {
        workOrderId: "wo-1",
        scheduledFor: new Date("2026-10-20T00:00:00.000Z"),
        now: new Date("2026-10-01T12:00:00.000Z"),
      },
    );

    expect(result.removed).toBe(1);
  });
});

describe("dispatch-tildeling av én dag", () => {
  it("speiler montørlisten til øvrige planlagte dager", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "PLANNED" }),
    );
    mocks.prisma.visit.findMany.mockResolvedValue([
      { id: "visit-2" },
      { id: "visit-3" },
    ]);

    const result = await assignVisit(
      actor(["workorders.assign"]),
      "visit-1",
      ["tech-2"],
    );

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitTechnician.deleteMany).toHaveBeenCalledWith({
      where: { visitId: { in: ["visit-2", "visit-3"] } },
    });
    expect(mocks.prisma.visitTechnician.createMany).toHaveBeenCalledWith({
      data: [
        { visitId: "visit-2", userId: "tech-2" },
        { visitId: "visit-3", userId: "tech-2" },
      ],
      skipDuplicates: true,
    });
  });

  it("fjerner montøren fra øvrige planlagte dager", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "PLANNED" }),
    );
    mocks.prisma.visit.findMany.mockResolvedValue([{ id: "visit-2" }]);

    const result = await unassignVisit(
      actor(["workorders.assign"]),
      "visit-1",
      "tech-1",
    );

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitTechnician.deleteMany).toHaveBeenCalledWith({
      where: {
        visitId: { in: ["visit-2"] },
        userId: { in: ["tech-1"] },
      },
    });
  });
});

describe("listefunksjoner", () => {
  it("henter oppdragets visiter med avgrenset take og avdelingsscope", async () => {
    mocks.prisma.workOrder.findFirst.mockResolvedValue({ id: "wo-1" });

    const result = await listVisitsForWorkOrder(
      actor(["workorders.view"]),
      "wo-1",
    );

    expect(result).toEqual({ ok: true, data: [] });
    expect(mocks.prisma.visit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { startsAt: "asc" },
        take: 100,
        where: {
          workOrderId: "wo-1",
          workOrder: {
            AND: [
              {
                departmentId: "dep-a",
                department: { isActive: true },
                deletedAt: null,
              },
            ],
          },
        },
      }),
    );
  });

  it("henter dagen med halvåpent intervall og take 500", async () => {
    const from = new Date("2026-10-30T00:00:00.000Z");
    const to = new Date("2026-10-31T00:00:00.000Z");

    const result = await listVisitsForDay(
      actor(["workorders.view"]),
      from,
      to,
    );

    expect(result).toEqual({ ok: true, data: [] });
    expect(mocks.prisma.visit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { startsAt: "asc" },
        take: 500,
        where: expect.objectContaining({
          startsAt: { lt: to },
          endsAt: { gt: from },
          workOrder: { AND: [expect.objectContaining({ departmentId: "dep-a" })] },
        }),
      }),
    );
  });

  it("avviser lesing uten workorders.view", async () => {
    const result = await listVisitsForDay(
      actor([]),
      new Date("2026-10-30T00:00:00.000Z"),
      new Date("2026-10-31T00:00:00.000Z"),
    );

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.visit.findMany).not.toHaveBeenCalled();
  });
});
