import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkOrderAutoCloseJobClient } from "./work-order-auto-close-job";

const mocks = vi.hoisted(() => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  closeWorkOrderState: vi.fn(async () => undefined),
  audit: vi.fn(async () => undefined),
}));

vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/lib/logger", () => ({ logger: mocks.log }));
vi.mock("@/lib/work-order-status-action", () => ({
  closeWorkOrderState: mocks.closeWorkOrderState,
}));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));

import { runWorkOrderAutoCloseJob } from "./work-order-auto-close-job";
import {
  DEFAULT_WORK_ORDER_STATUS_CONFIG,
  setWorkOrderStatusConfig,
} from "@/lib/work-order-status";

const NOW = new Date("2026-01-15T22:05:00.000Z"); // 23:05 Oslo (CET)
const FIXED_CLOSE_AT = new Date("2026-01-15T22:00:00.000Z"); // 23:00 Oslo

function department(overrides: Record<string, unknown> = {}) {
  return {
    id: "dep-1",
    name: "Hovedavdeling",
    autoCloseMode: "FIXED_TIME" as const,
    autoCloseTime: "23:00",
    autoCloseDelayMinutes: 30,
    autoCloseLastRunAt: null as Date | null,
    ...overrides,
  };
}

function workOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "wo-1",
    title: "Service – port",
    status: "IN_PROGRESS",
    visits: [
      {
        id: "visit-1",
        status: "DONE" as const,
        startsAt: new Date("2026-01-15T08:00:00.000Z"),
        doneAt: new Date("2026-01-15T14:00:00.000Z"),
        travelFromEndedAt: null,
        technicians: [{ userId: "tech-1" }],
      },
    ],
    ...overrides,
  };
}

type FakeTx = {
  workOrder: {
    updateMany: ReturnType<typeof vi.fn>;
  };
};

function makeClient(options: {
  departments?: ReturnType<typeof department>[];
  workOrders?: ReturnType<typeof workOrderRow>[];
  departmentVisits?: Array<Record<string, unknown>>;
  updateCount?: number;
  failClose?: boolean;
} = {}) {
  const tx: FakeTx = {
    workOrder: {
      updateMany: vi.fn(async () => ({ count: options.updateCount ?? 1 })),
    },
  };
  const client = {
    department: {
      findMany: vi.fn(async () => options.departments ?? [department()]),
      update: vi.fn(async () => ({})),
    },
    workOrder: {
      findMany: vi.fn(async () => options.workOrders ?? [workOrderRow()]),
    },
    visit: {
      findMany: vi.fn(async () => options.departmentVisits ?? []),
    },
    $transaction: vi.fn(
      async (callback: (tx: FakeTx) => Promise<unknown>) => callback(tx),
    ),
  };
  if (options.failClose) {
    mocks.closeWorkOrderState.mockRejectedValueOnce(new Error("lukking feilet"));
  }
  return {
    client: client as unknown as WorkOrderAutoCloseJobClient,
    raw: client,
    tx,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setWorkOrderStatusConfig(DEFAULT_WORK_ORDER_STATUS_CONFIG);
  mocks.closeWorkOrderState.mockResolvedValue(undefined);
  mocks.audit.mockResolvedValue(undefined);
});

describe("runWorkOrderAutoCloseJob", () => {
  it("gjør ingenting for avdelinger med OFF", async () => {
    const { client, raw } = makeClient({
      departments: [department({ autoCloseMode: "OFF" })],
    });

    const result = await runWorkOrderAutoCloseJob({ now: NOW, client });

    expect(raw.workOrder.findMany).not.toHaveBeenCalled();
    expect(mocks.closeWorkOrderState).not.toHaveBeenCalled();
    expect(raw.department.update).not.toHaveBeenCalled();
    expect(result).toMatchObject({ checked: 1, closed: 0, skipped: 1 });
    expect(result.departments[0]).toMatchObject({
      mode: "OFF",
      skipped: "off",
    });
  });

  it("venter til fast klokkeslett og lukker deretter med historisk lukketid", async () => {
    const early = makeClient();
    const before = await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T21:59:00.000Z"),
      client: early.client,
    });
    expect(before.closed).toBe(0);
    expect(before.departments[0]?.skipped).toBe("not-due");
    expect(early.raw.workOrder.findMany).not.toHaveBeenCalled();

    const due = makeClient();
    const result = await runWorkOrderAutoCloseJob({
      now: NOW,
      client: due.client,
    });

    expect(result.closed).toBe(1);
    expect(result.workOrderIds).toEqual(["wo-1"]);
    expect(due.tx.workOrder.updateMany).toHaveBeenCalledWith({
      where: { id: "wo-1", status: "IN_PROGRESS", deletedAt: null },
      data: { status: "COMPLETED", customStatusId: null },
    });
    expect(mocks.closeWorkOrderState).toHaveBeenCalledWith(due.tx, {
      workOrderId: "wo-1",
      cancelled: false,
      closedAt: FIXED_CLOSE_AT,
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      due.tx,
      expect.objectContaining({
        entityType: "WorkOrder",
        entityId: "wo-1",
        action: "Auto-lukket oppdrag: Service – port",
        actionCode: "workorder.auto_closed",
        departmentId: "dep-1",
        retentionClass: "OPS_90D",
        metadata: expect.objectContaining({
          from: "IN_PROGRESS",
          to: "COMPLETED",
          via: "auto-close",
          mode: "FIXED_TIME",
          autoClosedAt: "2026-01-15T22:00:00.000Z",
          lastDoneVisitId: "visit-1",
        }),
      }),
    );
    expect(due.raw.department.update).toHaveBeenCalledWith({
      where: { id: "dep-1" },
      data: { autoCloseLastRunAt: NOW },
    });
  });

  it("lukker N minutter etter siste fullførte besøk for AFTER_LAST_VISIT", async () => {
    const { client } = makeClient({
      departments: [
        department({
          autoCloseMode: "AFTER_LAST_VISIT",
          autoCloseDelayMinutes: 30,
        }),
      ],
    });

    const waiting = await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T14:29:00.000Z"),
      client,
    });
    expect(waiting.closed).toBe(0);
    expect(mocks.closeWorkOrderState).not.toHaveBeenCalled();

    const result = await runWorkOrderAutoCloseJob({
      now: new Date("2026-01-15T14:31:00.000Z"),
      client,
    });
    expect(result.closed).toBe(1);
    expect(mocks.closeWorkOrderState).toHaveBeenCalledWith(expect.anything(), {
      workOrderId: "wo-1",
      cancelled: false,
      closedAt: new Date("2026-01-15T14:30:00.000Z"),
    });
  });

  it("lukker ikke når neste besøk for samme montør er EN_ROUTE", async () => {
    const { client, raw } = makeClient({
      departmentVisits: [
        {
          id: "visit-next",
          workOrderId: "wo-2",
          status: "EN_ROUTE",
          startsAt: new Date("2026-01-15T15:00:00.000Z"),
          doneAt: null,
          travelFromEndedAt: null,
          technicians: [{ userId: "tech-1" }],
        },
      ],
    });

    const result = await runWorkOrderAutoCloseJob({ now: NOW, client });

    expect(result.closed).toBe(0);
    expect(mocks.closeWorkOrderState).not.toHaveBeenCalled();
    // Kjøringen er fortsatt gjennomført og markert, slik at den ikke kjører
    // på nytt for samme faste klokkeslett.
    expect(raw.department.update).toHaveBeenCalledWith({
      where: { id: "dep-1" },
      data: { autoCloseLastRunAt: NOW },
    });
  });

  it("lukker ikke besøk fra en tidligere dag (overnatting)", async () => {
    const { client } = makeClient({
      workOrders: [
        workOrderRow({
          visits: [
            {
              id: "visit-yesterday",
              status: "DONE",
              startsAt: new Date("2026-01-14T08:00:00.000Z"),
              doneAt: new Date("2026-01-14T14:00:00.000Z"),
              travelFromEndedAt: null,
              technicians: [{ userId: "tech-1" }],
            },
          ],
        }),
      ],
    });

    const result = await runWorkOrderAutoCloseJob({ now: NOW, client });
    expect(result.closed).toBe(0);
    expect(mocks.closeWorkOrderState).not.toHaveBeenCalled();
  });

  it("er idempotent via autoCloseLastRunAt for samme tidsstempel", async () => {
    const { client, raw } = makeClient({
      departments: [department({ autoCloseLastRunAt: NOW })],
    });

    const result = await runWorkOrderAutoCloseJob({ now: NOW, client });

    expect(result.closed).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.departments[0]?.skipped).toBe("already-ran");
    expect(raw.workOrder.findMany).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("ruller tilbake og prøver igjen når lukkingen feiler", async () => {
    const { client, raw } = makeClient({ failClose: true });

    const result = await runWorkOrderAutoCloseJob({ now: NOW, client });

    expect(result.closed).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.departments[0]?.error).toContain("lukking feilet");
    // Uten vellykket kjøring oppdateres ikke autoCloseLastRunAt, slik at
    // neste runde prøver på nytt.
    expect(raw.department.update).not.toHaveBeenCalled();
    expect(mocks.log.error).toHaveBeenCalled();
  });

  it("avviser samtidig statusendring uten å logge en ny lukking", async () => {
    const { client } = makeClient({ updateCount: 0 });

    const result = await runWorkOrderAutoCloseJob({ now: NOW, client });

    expect(result.closed).toBe(0);
    expect(mocks.closeWorkOrderState).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
