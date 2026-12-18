import { afterAll, beforeAll, describe, expect, it } from "vitest";
import prisma from "@/lib/prisma";
import { integrationEnabled, unique } from "@/test/integration-helpers";
import { runWorkOrderAutoCloseJob } from "@/server/work-order-auto-close-job";
import {
  DEFAULT_WORK_ORDER_STATUS_CONFIG,
  setWorkOrderStatusConfig,
} from "@/lib/work-order-status";
import type { AutoCloseMode, VisitStatus, WorkStatus } from "@prisma/client";

const describeIntegration = integrationEnabled ? describe : describe.skip;

const DAY_START = new Date("2026-01-14T23:00:00.000Z"); // 15. jan 00:00 Oslo
const DAY_END = new Date("2026-01-15T23:00:00.000Z"); // 16. jan 00:00 Oslo

describeIntegration("FLD-02: auto-lukking av siste kjøring", () => {
  const departmentIds: string[] = [];
  const workOrderIds: string[] = [];
  const customerIds: string[] = [];
  const userIds: string[] = [];
  let technicianId = "";

  async function createDepartment(
    mode: AutoCloseMode,
    time = "23:00",
    delayMinutes = 30,
  ) {
    const department = await prisma.department.create({
      data: {
        name: unique(`IT-auto-${mode}`),
        autoCloseMode: mode,
        autoCloseTime: time,
        autoCloseDelayMinutes: delayMinutes,
      },
      select: { id: true },
    });
    departmentIds.push(department.id);
    return department.id;
  }

  async function createCustomer(departmentId: string) {
    const customer = await prisma.customer.create({
      data: { name: unique("IT-auto-kunde"), departmentId },
      select: { id: true },
    });
    customerIds.push(customer.id);
    return customer.id;
  }

  async function createWorkOrder(options: {
    departmentId: string;
    customerId: string;
    status?: WorkStatus;
    visits: Array<{
      status: VisitStatus;
      startsAt?: Date;
      endsAt?: Date;
      doneAt?: Date | null;
      travelFromEndedAt?: Date | null;
      technicianId?: string;
    }>;
  }) {
    const order = await prisma.workOrder.create({
      data: {
        reference: unique("IT-AUTO"),
        title: unique("IT-auto-oppdrag"),
        departmentId: options.departmentId,
        customerId: options.customerId,
        status: options.status ?? "IN_PROGRESS",
        visits: {
          create: options.visits.map((visit, index) => ({
            sequence: index,
            startsAt: visit.startsAt ?? DAY_START,
            endsAt: visit.endsAt ?? DAY_END,
            allDay: true,
            status: visit.status,
            doneAt: visit.doneAt ?? null,
            travelFromEndedAt: visit.travelFromEndedAt ?? null,
            technicians: visit.technicianId
              ? { create: { userId: visit.technicianId } }
              : undefined,
          })),
        },
      },
      select: { id: true, visits: { select: { id: true }, orderBy: { sequence: "asc" } } },
    });
    workOrderIds.push(order.id);
    return order;
  }

  beforeAll(async () => {
    setWorkOrderStatusConfig(DEFAULT_WORK_ORDER_STATUS_CONFIG);
    await prisma.role.upsert({
      where: { key: "TECHNICIAN" },
      update: {},
      create: {
        key: "TECHNICIAN",
        label: unique("IT-tekniker-rolle"),
        description: "Integrasjonstest",
        permissions: [],
        isSystem: true,
      },
    });
    const technician = await prisma.user.create({
      data: {
        name: unique("IT-auto-montør"),
        email: `${unique("it-auto-tech")}@example.test`,
        role: "TECHNICIAN",
        isActive: true,
      },
      select: { id: true },
    });
    technicianId = technician.id;
    userIds.push(technician.id);
  });

  afterAll(async () => {
    await prisma.workOrder.deleteMany({
      where: { id: { in: workOrderIds } },
    });
    await prisma.customer.deleteMany({
      where: { id: { in: customerIds } },
    });
    await prisma.department.deleteMany({
      where: { id: { in: departmentIds } },
    });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it("lukker DONE-oppdrag ved fast klokkeslett og reviderer med autoClosedAt", async () => {
    const departmentId = await createDepartment("FIXED_TIME", "23:00");
    const customerId = await createCustomer(departmentId);
    const doneAt = new Date("2026-01-15T14:00:00.000Z"); // 15:00 Oslo
    const order = await createWorkOrder({
      departmentId,
      customerId,
      visits: [
        {
          status: "DONE",
          doneAt,
          technicianId,
        },
      ],
    });
    const now = new Date("2026-01-15T22:05:00.000Z"); // 23:05 Oslo

    const result = await runWorkOrderAutoCloseJob({ now });
    const outcome = result.departments.find(
      (item) => item.departmentId === departmentId,
    );
    expect(outcome).toMatchObject({ mode: "FIXED_TIME", closed: 1 });

    const updated = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: {
        status: true,
        visits: {
          select: { status: true, doneAt: true, travelFromEndedAt: true },
        },
      },
    });
    expect(updated.status).toBe("COMPLETED");
    // Returkjøringen avsluttes på doneAt – ingen gjetting av ulønnet reise.
    expect(updated.visits[0]?.travelFromEndedAt).toEqual(doneAt);

    const department = await prisma.department.findUniqueOrThrow({
      where: { id: departmentId },
      select: { autoCloseLastRunAt: true },
    });
    expect(department.autoCloseLastRunAt).toEqual(now);

    const audits = await prisma.auditLog.findMany({
      where: {
        entityType: "WorkOrder",
        entityId: order.id,
        actionCode: "workorder.auto_closed",
      },
      select: { action: true, metadata: true },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.action).toMatch(/^Auto-lukket oppdrag: /);
    expect(audits[0]?.metadata).toMatchObject({
      from: "IN_PROGRESS",
      to: "COMPLETED",
      via: "auto-close",
      mode: "FIXED_TIME",
      autoClosedAt: "2026-01-15T22:00:00.000Z",
    });

    // Andre kjøring samme tidsstempel er en idempotent no-op.
    const rerun = await runWorkOrderAutoCloseJob({ now });
    expect(
      rerun.departments.find((item) => item.departmentId === departmentId)
        ?.skipped,
    ).toBe("already-ran");
    const afterRerun = await prisma.auditLog.count({
      where: {
        entityType: "WorkOrder",
        entityId: order.id,
        actionCode: "workorder.auto_closed",
      },
    });
    expect(afterRerun).toBe(1);
  });

  it("krever at alle besøk er DONE", async () => {
    const departmentId = await createDepartment("FIXED_TIME", "23:00");
    const customerId = await createCustomer(departmentId);
    const doneAt = new Date("2026-01-15T14:00:00.000Z");
    const order = await createWorkOrder({
      departmentId,
      customerId,
      visits: [
        { status: "DONE", doneAt, technicianId },
        { status: "PLANNED" },
      ],
    });

    await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T22:05:00.000Z"),
    });

    const current = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { status: true },
    });
    expect(current.status).toBe("IN_PROGRESS");
  });

  it("venter med AFTER_LAST_VISIT og lukker med doneAt + forsinkelse", async () => {
    const departmentId = await createDepartment(
      "AFTER_LAST_VISIT",
      "23:00",
      30,
    );
    const customerId = await createCustomer(departmentId);
    const doneAt = new Date("2026-01-15T12:00:00.000Z");
    const order = await createWorkOrder({
      departmentId,
      customerId,
      visits: [{ status: "DONE", doneAt, technicianId }],
    });

    await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T12:20:00.000Z"),
    });
    expect(
      (
        await prisma.workOrder.findUniqueOrThrow({
          where: { id: order.id },
          select: { status: true },
        })
      ).status,
    ).toBe("IN_PROGRESS");

    await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T12:31:00.000Z"),
    });
    const updated = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: {
        status: true,
        visits: { select: { travelFromEndedAt: true } },
      },
    });
    expect(updated.status).toBe("COMPLETED");
    expect(updated.visits[0]?.travelFromEndedAt).toEqual(doneAt);
    const audit = await prisma.auditLog.findFirst({
      where: {
        entityType: "WorkOrder",
        entityId: order.id,
        actionCode: "workorder.auto_closed",
      },
      select: { metadata: true },
    });
    expect(audit?.metadata).toMatchObject({
      mode: "AFTER_LAST_VISIT",
      autoClosedAt: "2026-01-15T12:30:00.000Z",
    });
  });

  it("lukker ikke når neste besøk for samme montør er EN_ROUTE", async () => {
    const departmentId = await createDepartment("FIXED_TIME", "23:00");
    const customerId = await createCustomer(departmentId);
    const doneAt = new Date("2026-01-15T14:00:00.000Z");
    const order = await createWorkOrder({
      departmentId,
      customerId,
      visits: [{ status: "DONE", doneAt, technicianId }],
    });
    const nextOrder = await createWorkOrder({
      departmentId,
      customerId,
      visits: [
        {
          status: "EN_ROUTE",
          startsAt: new Date("2026-01-15T15:00:00.000Z"),
          technicianId,
        },
      ],
    });

    await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T22:05:00.000Z"),
    });

    const current = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { status: true },
    });
    const next = await prisma.workOrder.findUniqueOrThrow({
      where: { id: nextOrder.id },
      select: { status: true },
    });
    expect(current.status).toBe("IN_PROGRESS");
    expect(next.status).toBe("IN_PROGRESS");
  });

  it("lukker ikke over natten når siste besøk er fra dagen før", async () => {
    const departmentId = await createDepartment("FIXED_TIME", "08:00");
    const customerId = await createCustomer(departmentId);
    const order = await createWorkOrder({
      departmentId,
      customerId,
      visits: [
        {
          status: "DONE",
          startsAt: new Date("2026-01-14T08:00:00.000Z"),
          endsAt: new Date("2026-01-14T23:00:00.000Z"),
          doneAt: new Date("2026-01-14T14:00:00.000Z"),
          technicianId,
        },
      ],
    });

    await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T07:05:00.000Z"), // 08:05 Oslo
    });

    const current = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { status: true },
    });
    expect(current.status).toBe("IN_PROGRESS");
  });

  it("avdelingspolicy OFF rører ingenting", async () => {
    const departmentId = await createDepartment("OFF");
    const customerId = await createCustomer(departmentId);
    const order = await createWorkOrder({
      departmentId,
      customerId,
      visits: [
        {
          status: "DONE",
          doneAt: new Date("2026-01-15T14:00:00.000Z"),
          technicianId,
        },
      ],
    });

    await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T22:05:00.000Z"),
    });

    const current = await prisma.workOrder.findUniqueOrThrow({
      where: { id: order.id },
      select: { status: true },
    });
    const department = await prisma.department.findUniqueOrThrow({
      where: { id: departmentId },
      select: { autoCloseLastRunAt: true },
    });
    expect(current.status).toBe("IN_PROGRESS");
    expect(department.autoCloseLastRunAt).toBeNull();
  });
});
