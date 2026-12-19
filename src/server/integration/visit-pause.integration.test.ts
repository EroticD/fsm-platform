import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import prisma from "@/lib/prisma";
import { workMinutes } from "@/lib/visit-time";
import { integrationEnabled, unique } from "@/test/integration-helpers";
import type { ServiceActor } from "@/server/actor";
import {
  abortVisitTravel,
  abortVisitWork,
  pauseVisitTime,
  resumeVisitTime,
  setVisitStatus,
  startVisitWork,
} from "@/server/visits";

const describeIntegration = integrationEnabled ? describe : describe.skip;

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "actor",
    name: "IT Aktør",
    email: "it@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: null,
    permissionsCustomized: true,
    permissions: [
      "workorders.view",
      "workorders.edit",
      "workorders.update",
      "workorders.assign",
    ],
    roleDefinition: null,
    ...overrides,
  };
}

describeIntegration("Pause og avbrudd av reise/tidskontroll", () => {
  let departmentId = "";
  let customerId = "";
  let userId = "";
  let office: ServiceActor;
  const workOrderIds: string[] = [];
  const policyIds: string[] = [];

  async function createWorkOrder(): Promise<string> {
    const order = await prisma.workOrder.create({
      data: {
        reference: unique("REF"),
        title: unique("IT-timekontroll"),
        departmentId,
        customerId,
        status: "OPEN",
      },
    });
    workOrderIds.push(order.id);
    return order.id;
  }

  async function createVisit(
    workOrderId: string,
    options: { technician?: boolean } = {},
  ) {
    const now = Date.now();
    return prisma.visit.create({
      data: {
        workOrderId,
        startsAt: new Date(now - 60 * 60_000),
        endsAt: new Date(now + 60 * 60_000),
        status: "PLANNED",
        ...(options.technician
          ? { technicians: { create: { userId } } }
          : {}),
      },
    });
  }

  beforeAll(async () => {
    const department = await prisma.department.create({
      data: { name: unique("IT-time-avd"), trackingEnabled: true },
    });
    departmentId = department.id;
    const customer = await prisma.customer.create({
      data: { name: unique("IT-time-kunde"), departmentId },
    });
    customerId = customer.id;
    const user = await prisma.user.create({
      data: {
        name: "Kari Integrasjon",
        email: `${unique("time-tech")}@example.test`,
        role: "TECHNICIAN",
        isActive: true,
        departmentId,
        permissions: ["workorders.view", "workorders.update"],
        permissionsCustomized: true,
      },
    });
    userId = user.id;
    office = actor({
      id: user.id,
      name: user.name,
      email: user.email,
      departmentId,
    });
  });

  afterAll(async () => {
    if (workOrderIds.length > 0) {
      await prisma.workOrder.deleteMany({ where: { id: { in: workOrderIds } } });
    }
    if (policyIds.length > 0) {
      await prisma.slaPolicy.deleteMany({ where: { id: { in: policyIds } } });
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
    if (customerId) {
      await prisma.customer.deleteMany({ where: { id: customerId } });
    }
    if (departmentId) {
      await prisma.department.deleteMany({ where: { id: departmentId } });
    }
  });

  it("håndterer pauser, avbrutt økt, ny økt og DONE mot ekte database", async () => {
    const workOrderId = await createWorkOrder();
    const visit = await createVisit(workOrderId);

    await expect(
      setVisitStatus(office, visit.id, "EN_ROUTE"),
    ).resolves.toMatchObject({ ok: true });

    // Pause i reisen er idempotent og lukker pause ved ny status.
    await expect(pauseVisitTime(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    await expect(pauseVisitTime(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    let pauses = await prisma.visitTimePause.findMany({
      where: { visitId: visit.id },
    });
    expect(pauses).toHaveLength(1);
    expect(pauses[0]).toMatchObject({ phase: "EN_ROUTE", endedAt: null });

    await expect(resumeVisitTime(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    pauses = await prisma.visitTimePause.findMany({
      where: { visitId: visit.id },
    });
    expect(pauses[0].endedAt).not.toBeNull();

    await expect(
      setVisitStatus(office, visit.id, "ON_SITE"),
    ).resolves.toMatchObject({ ok: true });
    let sessions = await prisma.visitWorkSegment.findMany({
      where: { visitId: visit.id },
    });
    expect(sessions).toHaveLength(1);
    expect(sessions[0].endedAt).toBeNull();

    await expect(pauseVisitTime(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    pauses = await prisma.visitTimePause.findMany({
      where: { visitId: visit.id, phase: "ON_SITE" },
    });
    expect(pauses).toHaveLength(1);
    expect(pauses[0].endedAt).toBeNull();

    // Legg økten 30 minutter tilbake i tid så delvis tid blir målbar.
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60_000);
    await prisma.visitWorkSegment.updateMany({
      where: { visitId: visit.id, endedAt: null },
      data: { startedAt: thirtyMinutesAgo },
    });

    await expect(abortVisitWork(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    let afterAbort = await prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
      include: { timePauses: true, workSessions: true },
    });
    expect(afterAbort.status).toBe("ON_SITE");
    expect(afterAbort.doneAt).toBeNull();
    expect(afterAbort.workSessions).toHaveLength(1);
    expect(afterAbort.workSessions[0].endedAt).not.toBeNull();
    expect(afterAbort.workSessions[0].endReason).toBe("ABORTED");
    expect(
      afterAbort.timePauses.every((pause) => pause.endedAt !== null),
    ).toBe(true);
    const partialMinutes =
      workMinutes({
        enRouteAt: afterAbort.enRouteAt,
        onSiteAt: afterAbort.onSiteAt,
        doneAt: afterAbort.doneAt,
        pauses: afterAbort.timePauses,
        workSessions: afterAbort.workSessions,
      }) ?? 0;
    expect(partialMinutes).toBeGreaterThanOrEqual(29);
    expect(partialMinutes).toBeLessThanOrEqual(31);

    // Ny økt kan startes på samme oppdrag, og er idempotent.
    await expect(startVisitWork(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    await expect(startVisitWork(office, visit.id)).resolves.toMatchObject({
      ok: true,
    });
    sessions = await prisma.visitWorkSegment.findMany({
      where: { visitId: visit.id },
      orderBy: { startedAt: "asc" },
    });
    expect(sessions).toHaveLength(2);
    expect(sessions[1].endedAt).toBeNull();

    await expect(
      setVisitStatus(office, visit.id, "DONE"),
    ).resolves.toMatchObject({ ok: true });
    sessions = await prisma.visitWorkSegment.findMany({
      where: { visitId: visit.id },
      orderBy: { startedAt: "asc" },
    });
    expect(sessions[1].endedAt).not.toBeNull();
    expect(sessions[1].endReason).toBe("DONE");
    afterAbort = await prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
      include: { timePauses: true, workSessions: true },
    });
    expect(afterAbort.doneAt).not.toBeNull();
    expect(afterAbort.timePauses.every((pause) => pause.endedAt !== null)).toBe(
      true,
    );
  });

  it("avbryter kjøring: PLANNED, enRouteAt null, rydder sporing og pauser", async () => {
    const workOrderId = await createWorkOrder();
    const visit = await createVisit(workOrderId, { technician: true });

    await setVisitStatus(office, visit.id, "EN_ROUTE");

    // En tidligere fullført jobb skal ikke få returkjøring av en avbrutt tur.
    const now = Date.now();
    const previous = await prisma.visit.create({
      data: {
        workOrderId,
        startsAt: new Date(now - 3 * 60 * 60_000),
        endsAt: new Date(now - 2 * 60 * 60_000),
        status: "DONE",
        enRouteAt: new Date(now - 3 * 60 * 60_000),
        onSiteAt: new Date(now - 3 * 60 * 60_000 + 10 * 60_000),
        doneAt: new Date(now - 2 * 60 * 60_000),
        travelFromEndedAt: null,
        technicians: { create: { userId } },
      },
    });

    const [link, ping] = await Promise.all([
      prisma.trackingLink.create({
        data: {
          tokenHash: `${unique("hash")}-${randomUUID()}`,
          workOrderId,
          visitId: visit.id,
          expiresAt: new Date(now + 24 * 60 * 60_000),
        },
      }),
      prisma.visitLocationPing.create({
        data: {
          visitId: visit.id,
          userId,
          latitude: 60.39,
          longitude: 5.32,
        },
      }),
    ]);
    await pauseVisitTime(office, visit.id);

    await expect(
      abortVisitTravel(office, visit.id),
    ).resolves.toMatchObject({ ok: true });

    const updated = await prisma.visit.findUniqueOrThrow({
      where: { id: visit.id },
      include: { timePauses: true },
    });
    expect(updated.status).toBe("PLANNED");
    expect(updated.enRouteAt).toBeNull();
    expect(updated.timePauses).toHaveLength(1);
    expect(updated.timePauses[0].endedAt).not.toBeNull();

    const updatedLink = await prisma.trackingLink.findUniqueOrThrow({
      where: { id: link.id },
    });
    expect(updatedLink.revokedAt).not.toBeNull();
    expect(
      await prisma.visitLocationPing.count({ where: { id: ping.id } }),
    ).toBe(0);

    const previousAfter = await prisma.visit.findUniqueOrThrow({
      where: { id: previous.id },
    });
    expect(previousAfter.travelFromEndedAt).toBeNull();

    // Avbrutt kjøring kan startes på nytt senere.
    await expect(
      setVisitStatus(office, visit.id, "EN_ROUTE"),
    ).resolves.toMatchObject({ ok: true });
  });

  it("tilbakestiller SLA-responsen når avbrutt kjøring var eneste respons", async () => {
    const workOrderId = await createWorkOrder();
    const now = Date.now();
    const policy = await prisma.slaPolicy.create({
      data: {
        name: unique("IT-SLA"),
        departmentId,
        responseMinutes: 60,
        resolutionMinutes: 120,
        businessHoursOnly: false,
      },
    });
    policyIds.push(policy.id);
    const clock = await prisma.slaClock.create({
      data: {
        workOrderId,
        policyId: policy.id,
        startedAt: new Date(now),
        respondBy: new Date(now + 60 * 60_000),
        resolveBy: new Date(now + 120 * 60_000),
      },
    });
    const visit = await createVisit(workOrderId);

    await setVisitStatus(office, visit.id, "EN_ROUTE");
    const responded = await prisma.slaClock.findUniqueOrThrow({
      where: { id: clock.id },
    });
    expect(responded.respondedAt).not.toBeNull();

    await abortVisitTravel(office, visit.id);
    const reset = await prisma.slaClock.findUniqueOrThrow({
      where: { id: clock.id },
    });
    expect(reset.respondedAt).toBeNull();
    expect(reset.state).toBe("ON_TRACK");
  });
});
