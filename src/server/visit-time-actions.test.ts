import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    visit: {
      findFirst: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    visitTimePause: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    visitWorkSegment: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    visitLocationPing: { deleteMany: vi.fn() },
    slaClock: { findMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
  audit: vi.fn(),
  revokeTrackingLinks: vi.fn(),
  recompute: vi.fn(),
  markResponded: vi.fn(),
  markResolved: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/lib/access", () => ({
  staffForDepartment: vi.fn((departmentId: string | null) =>
    departmentId ? { departmentId } : { id: { in: [] } },
  ),
}));
vi.mock("./tracking", () => ({
  revokeTrackingLinksForVisit: mocks.revokeTrackingLinks,
}));
vi.mock("./sla", () => ({
  markResponded: mocks.markResponded,
  markResolved: mocks.markResolved,
}));
vi.mock("@/lib/work-order-schedule", () => ({
  recomputeWorkOrderSchedule: mocks.recompute,
}));

import {
  abortVisitTravel,
  abortVisitWork,
  pauseVisitTime,
  resumeVisitTime,
  setVisitStatus,
  startVisitWork,
} from "./visits";

const STARTS_AT = new Date("2026-10-30T09:00:00.000Z");
const ENDS_AT = new Date("2026-10-30T11:00:00.000Z");
const EN_ROUTE_AT = new Date("2026-10-30T08:50:00.000Z");
const ON_SITE_AT = new Date("2026-10-30T09:10:00.000Z");

function actor(permissions: string[] = ["workorders.update"]): ServiceActor {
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

function visitContext(overrides: Record<string, unknown> = {}) {
  return {
    id: "visit-1",
    workOrderId: "wo-1",
    sequence: 0,
    startsAt: STARTS_AT,
    endsAt: ENDS_AT,
    allDay: false,
    status: "EN_ROUTE",
    notes: null,
    enRouteAt: EN_ROUTE_AT,
    onSiteAt: null,
    doneAt: null,
    travelFromEndedAt: null,
    timePauses: [],
    workSessions: [],
    technicians: [{ userId: "tech-1", user: { name: "Tore Montør" } }],
    workOrder: {
      id: "wo-1",
      title: "Årlig service",
      departmentId: "dep-a",
      status: "OPEN",
      legalHold: false,
    },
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
    status: "EN_ROUTE",
    notes: null,
    enRouteAt: EN_ROUTE_AT,
    onSiteAt: null,
    doneAt: null,
    travelFromEndedAt: null,
    createdAt: STARTS_AT,
    updatedAt: STARTS_AT,
    ...overrides,
  };
}

function abortWorkUpdatedVisit() {
  return {
    ...visitModel({
      status: "ON_SITE",
      onSiteAt: ON_SITE_AT,
      doneAt: null,
    }),
    timePauses: [],
    workSessions: [
      {
        startedAt: new Date("2026-10-30T06:30:00.000Z"),
        endedAt: new Date("2026-10-30T07:00:00.000Z"),
        endReason: "ABORTED",
      },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (client: typeof mocks.prisma) => unknown) =>
      callback(mocks.prisma),
  );
  mocks.prisma.visit.findFirst.mockResolvedValue(visitContext());
  mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(visitModel());
  mocks.prisma.visit.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) =>
      visitModel({ ...data }),
  );
  mocks.prisma.visit.count.mockResolvedValue(0);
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
  mocks.prisma.visitWorkSegment.create.mockResolvedValue({ id: "seg-new" });
  mocks.prisma.visitWorkSegment.update.mockResolvedValue({});
  mocks.prisma.visitWorkSegment.updateMany.mockResolvedValue({ count: 0 });
  mocks.prisma.visitLocationPing.deleteMany.mockResolvedValue({ count: 0 });
  mocks.prisma.slaClock.findMany.mockResolvedValue([]);
  mocks.prisma.slaClock.update.mockResolvedValue({});
  mocks.audit.mockResolvedValue(undefined);
  mocks.revokeTrackingLinks.mockResolvedValue(1);
  mocks.recompute.mockResolvedValue(undefined);
});

describe("pauseVisitTime / resumeVisitTime", () => {
  it("pauser reisen i EN_ROUTE med revisjon og uendret status", async () => {
    const result = await pauseVisitTime(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
    expect(mocks.prisma.visitTimePause.create).toHaveBeenCalledWith({
      data: {
        visitId: "visit-1",
        phase: "EN_ROUTE",
        startedAt: expect.any(Date),
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "Visit",
        entityId: "visit-1",
        action: "Pauset reise: Årlig service",
        metadata: expect.objectContaining({
          workOrderId: "wo-1",
          workOrderTitle: "Årlig service",
          phase: "EN_ROUTE",
          startedAt: expect.any(String),
        }),
      }),
    );
  });

  it("pauser arbeidet i ON_SITE og er idempotent når pause allerede finnes", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );
    await pauseVisitTime(actor(), "visit-1");

    expect(mocks.prisma.visitTimePause.create).toHaveBeenCalledWith({
      data: {
        visitId: "visit-1",
        phase: "ON_SITE",
        startedAt: expect.any(Date),
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ action: "Pauset arbeid: Årlig service" }),
    );

    vi.clearAllMocks();
    mocks.prisma.$transaction.mockImplementation(
      async (callback: (client: typeof mocks.prisma) => unknown) =>
        callback(mocks.prisma),
    );
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );
    mocks.prisma.visitTimePause.findFirst.mockResolvedValue({
      id: "pause-active",
      phase: "ON_SITE",
    });
    mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(visitModel());

    const again = await pauseVisitTime(actor(), "visit-1");
    expect(again.ok).toBe(true);
    expect(mocks.prisma.visitTimePause.create).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("avviser pause utenfor aktiv reise eller arbeid", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "PLANNED" }),
    );

    await expect(pauseVisitTime(actor(), "visit-1")).resolves.toEqual({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.invalidInput",
        status: "PLANNED",
      },
    });
    expect(mocks.prisma.visitTimePause.create).not.toHaveBeenCalled();
  });

  it("fortsetter reisen ved å lukke aktiv pause og er idempotent uten pause", async () => {
    const startedAt = new Date("2026-10-30T08:55:00.000Z");
    mocks.prisma.visitTimePause.findFirst.mockResolvedValue({
      id: "pause-1",
      phase: "EN_ROUTE",
      startedAt,
    });

    const result = await resumeVisitTime(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitTimePause.update).toHaveBeenCalledWith({
      where: { id: "pause-1" },
      data: { endedAt: expect.any(Date) },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        action: "Fortsett reise: Årlig service",
        metadata: expect.objectContaining({
          phase: "EN_ROUTE",
          pauseId: "pause-1",
          pausedMinutes: expect.any(Number),
        }),
      }),
    );

    vi.clearAllMocks();
    mocks.prisma.$transaction.mockImplementation(
      async (callback: (client: typeof mocks.prisma) => unknown) =>
        callback(mocks.prisma),
    );
    mocks.prisma.visit.findFirst.mockResolvedValue(visitContext());
    mocks.prisma.visitTimePause.findFirst.mockResolvedValue(null);
    mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(visitModel());

    const again = await resumeVisitTime(actor(), "visit-1");
    expect(again.ok).toBe(true);
    expect(mocks.prisma.visitTimePause.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("krever workorders.update", async () => {
    await expect(pauseVisitTime(actor([]), "visit-1")).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
    await expect(resumeVisitTime(actor([]), "visit-1")).resolves.toEqual({
      ok: false,
      reason: "forbidden",
    });
  });
});

describe("abortVisitTravel", () => {
  it("går tilbake til PLANNED, nullstiller enRouteAt og rydder sporing", async () => {
    mocks.prisma.slaClock.findMany.mockResolvedValue([
      {
        id: "clock-1",
        startedAt: new Date(Date.now() - 60 * 60_000),
        respondBy: new Date(Date.now() + 24 * 60 * 60_000),
        resolveBy: new Date(Date.now() + 48 * 60 * 60_000),
        respondedAt: EN_ROUTE_AT,
        resolvedAt: null,
      },
    ]);

    const result = await abortVisitTravel(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visit.update).toHaveBeenCalledWith({
      where: { id: "visit-1" },
      data: { status: "PLANNED", enRouteAt: null },
    });
    expect(mocks.prisma.visitTimePause.updateMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1", endedAt: null },
      data: { endedAt: expect.any(Date) },
    });
    expect(mocks.revokeTrackingLinks).toHaveBeenCalledWith(
      mocks.prisma,
      "visit-1",
      expect.any(Date),
    );
    expect(mocks.prisma.visitLocationPing.deleteMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1" },
    });
    // Ingen andre visiter på oppdraget har svart: SLA-responsen tilbakestilles.
    expect(mocks.prisma.visit.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          workOrderId: "wo-1",
          id: { not: "visit-1" },
        }),
      }),
    );
    expect(mocks.prisma.slaClock.update).toHaveBeenCalledWith({
      where: { id: "clock-1" },
      data: {
        respondedAt: null,
        state: expect.any(String),
        breachedAt: null,
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        action: "Avbrøt kjøring: Årlig service",
        metadata: expect.objectContaining({
          workOrderId: "wo-1",
          workOrderTitle: "Årlig service",
          previousEnRouteAt: EN_ROUTE_AT.toISOString(),
          revertedSlaClockIds: ["clock-1"],
        }),
      }),
    );
    expect(mocks.recompute).toHaveBeenCalledWith(mocks.prisma, "wo-1");
  });

  it("beholder SLA-responsen når en annen visitt på oppdraget har svart", async () => {
    mocks.prisma.visit.count.mockResolvedValue(1);
    mocks.prisma.slaClock.findMany.mockResolvedValue([
      {
        id: "clock-1",
        startedAt: new Date(Date.now() - 60 * 60_000),
        respondBy: new Date(Date.now() + 24 * 60 * 60_000),
        resolveBy: new Date(Date.now() + 48 * 60 * 60_000),
        respondedAt: EN_ROUTE_AT,
        resolvedAt: null,
      },
    ]);

    const result = await abortVisitTravel(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.slaClock.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.slaClock.update).not.toHaveBeenCalled();
  });

  it("avviser andre statuser enn EN_ROUTE", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );

    await expect(abortVisitTravel(actor(), "visit-1")).resolves.toEqual({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.invalidInput",
        status: "ON_SITE",
      },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
  });
});

describe("abortVisitWork / startVisitWork", () => {
  it("lukker aktiv økt som ABORTED og lagrer delvis tid uten å endre status", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );
    const segmentStart = new Date("2026-10-30T09:10:00.000Z");
    mocks.prisma.visitWorkSegment.findFirst.mockResolvedValue({
      id: "seg-1",
      startedAt: segmentStart,
    });
    mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(
      abortWorkUpdatedVisit(),
    );

    const result = await abortVisitWork(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitWorkSegment.update).toHaveBeenCalledWith({
      where: { id: "seg-1" },
      data: { endedAt: expect.any(Date), endReason: "ABORTED" },
    });
    expect(mocks.prisma.visitTimePause.updateMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1", endedAt: null },
      data: { endedAt: expect.any(Date) },
    });
    expect(mocks.prisma.visit.update).not.toHaveBeenCalled();
    expect(mocks.revokeTrackingLinks).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        action: "Avbrøt tidskontroll: Årlig service",
        metadata: expect.objectContaining({
          workOrderId: "wo-1",
          workOrderTitle: "Årlig service",
          segmentId: "seg-1",
          startedAt: segmentStart.toISOString(),
          endedAt: expect.any(String),
          partialMinutes: 30,
        }),
      }),
    );
  });

  it("oppretter avbrutt økt fra onSiteAt for eldre visitt uten økter", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({
        status: "ON_SITE",
        onSiteAt: ON_SITE_AT,
        workSessions: [],
      }),
    );
    mocks.prisma.visitWorkSegment.findFirst.mockResolvedValue(null);
    mocks.prisma.visitWorkSegment.create.mockResolvedValue({ id: "seg-new" });
    mocks.prisma.visit.findUniqueOrThrow.mockResolvedValue(
      abortWorkUpdatedVisit(),
    );

    const result = await abortVisitWork(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitWorkSegment.create).toHaveBeenCalledWith({
      data: {
        visitId: "visit-1",
        startedAt: ON_SITE_AT,
        endedAt: expect.any(Date),
        endReason: "ABORTED",
      },
      select: { id: true },
    });
  });

  it("er idempotent når økten allerede er avsluttet", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({
        status: "ON_SITE",
        onSiteAt: ON_SITE_AT,
        workSessions: [
          {
            startedAt: ON_SITE_AT,
            endedAt: new Date("2026-10-30T09:20:00.000Z"),
            endReason: "ABORTED",
          },
        ],
      }),
    );
    mocks.prisma.visitWorkSegment.findFirst.mockResolvedValue(null);

    const result = await abortVisitWork(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitWorkSegment.create).not.toHaveBeenCalled();
    expect(mocks.prisma.visitWorkSegment.update).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("starter ny arbeidsøkt bare når ingen aktiv økt finnes", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({
        status: "ON_SITE",
        onSiteAt: ON_SITE_AT,
        workSessions: [
          {
            startedAt: ON_SITE_AT,
            endedAt: new Date("2026-10-30T09:20:00.000Z"),
            endReason: "ABORTED",
          },
        ],
      }),
    );
    mocks.prisma.visitWorkSegment.findFirst.mockResolvedValue(null);

    const result = await startVisitWork(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitWorkSegment.create).toHaveBeenCalledWith({
      data: { visitId: "visit-1", startedAt: expect.any(Date) },
      select: { id: true },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        action: "Startet ny arbeidsøkt: Årlig service",
        metadata: expect.objectContaining({
          workOrderId: "wo-1",
          workOrderTitle: "Årlig service",
          segmentId: "seg-new",
          startedAt: expect.any(String),
        }),
      }),
    );
  });

  it("er idempotent når en aktiv økt finnes", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );
    mocks.prisma.visitWorkSegment.findFirst.mockResolvedValue({
      id: "seg-active",
    });

    const result = await startVisitWork(actor(), "visit-1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitWorkSegment.create).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("avviser start og avbrudd av arbeid utenfor ON_SITE", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(visitContext());

    await expect(startVisitWork(actor(), "visit-1")).resolves.toEqual({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.invalidInput",
        status: "EN_ROUTE",
      },
    });
    await expect(abortVisitWork(actor(), "visit-1")).resolves.toEqual({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.invalidInput",
        status: "EN_ROUTE",
      },
    });
  });
});

describe("setVisitStatus med pauser og arbeidsøkter", () => {
  it("lukker aktiv pause og oppretter første arbeidsøkt ved ON_SITE", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "EN_ROUTE", onSiteAt: null, workSessions: [] }),
    );
    mocks.prisma.visit.update.mockResolvedValue(
      visitModel({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );

    const result = await setVisitStatus(actor(), "visit-1", "ON_SITE");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.visitTimePause.updateMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1", endedAt: null },
      data: { endedAt: expect.any(Date) },
    });
    expect(mocks.prisma.visitWorkSegment.create).toHaveBeenCalledWith({
      data: { visitId: "visit-1", startedAt: expect.any(Date) },
    });
  });

  it("lukker aktiv økt med DONE og CANCELLED som årsak", async () => {
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );
    mocks.prisma.visit.update.mockResolvedValue(visitModel({ status: "DONE" }));

    await setVisitStatus(actor(), "visit-1", "DONE");
    expect(mocks.prisma.visitWorkSegment.updateMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1", endedAt: null },
      data: { endedAt: expect.any(Date), endReason: "DONE" },
    });

    vi.clearAllMocks();
    mocks.prisma.$transaction.mockImplementation(
      async (callback: (client: typeof mocks.prisma) => unknown) =>
        callback(mocks.prisma),
    );
    mocks.prisma.visit.findFirst.mockResolvedValue(
      visitContext({ status: "ON_SITE", onSiteAt: ON_SITE_AT }),
    );
    mocks.prisma.visit.update.mockResolvedValue(
      visitModel({ status: "CANCELLED" }),
    );
    mocks.prisma.visitTimePause.updateMany.mockResolvedValue({ count: 0 });
    mocks.prisma.visitWorkSegment.updateMany.mockResolvedValue({ count: 0 });
    mocks.audit.mockResolvedValue(undefined);
    mocks.revokeTrackingLinks.mockResolvedValue(0);

    await setVisitStatus(actor(), "visit-1", "CANCELLED");
    expect(mocks.prisma.visitWorkSegment.updateMany).toHaveBeenCalledWith({
      where: { visitId: "visit-1", endedAt: null },
      data: { endedAt: expect.any(Date), endReason: "CANCELLED" },
    });
  });
});
