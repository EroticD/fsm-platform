// i18n-ignore-file: revisjonsloggen lagrer stabile norske handlingsstrenger
// (med tittel flettet inn) og loggene er driftsdata, ikke UI-tekst.
import type { PrismaClient, WorkStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { audit } from "@/lib/audit";
import { closeWorkOrderState } from "@/lib/work-order-status-action";
import { statusKeysByCategory } from "@/lib/work-order-status";
import { dateOnlyInOslo } from "@/lib/dates";
import { workDayPeriod } from "@/lib/work-days";
import {
  decideWorkOrderAutoClose,
  departmentAutoCloseDueReason,
  departmentAutoClosePolicy,
  type AutoClosePolicy,
  type AutoCloseVisitInfo,
  type AutoCloseVisitStatus,
  type AutoCloseWorkOrderInfo,
  type DepartmentAutoCloseDueReason,
} from "@/lib/work-order-auto-close";

export type WorkOrderAutoCloseDepartmentOutcome = {
  departmentId: string;
  mode: AutoClosePolicy["mode"];
  skipped: DepartmentAutoCloseDueReason | null;
  closed: number;
  failed: number;
  error: string | null;
};

export type WorkOrderAutoCloseJobResult = {
  /** Antall aktive avdelinger som ble vurdert. */
  checked: number;
  /** Antall oppdrag som ble lukket i denne kjøringen. */
  closed: number;
  /** Antall avdelinger som ble hoppet over (off/ikke due/already ran). */
  skipped: number;
  /** Antall oppdrag som feilet og ble rullet tilbake. */
  failed: number;
  workOrderIds: string[];
  departments: WorkOrderAutoCloseDepartmentOutcome[];
  error: string | null;
};

export type WorkOrderAutoCloseJobClient = Pick<
  PrismaClient,
  "department" | "workOrder" | "visit" | "$transaction"
>;

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(
    0,
    2_000,
  );
}

function closedStatuses(): WorkStatus[] {
  const configured = statusKeysByCategory("CLOSED");
  return configured.length > 0
    ? configured
    : (["COMPLETED", "CANCELLED"] as WorkStatus[]);
}

function visitInfo(visit: {
  id: string;
  workOrderId?: string;
  status: AutoCloseVisitStatus;
  startsAt: Date;
  doneAt: Date | null;
  travelFromEndedAt?: Date | null;
  technicians: Array<{ userId: string }>;
}): AutoCloseVisitInfo {
  return {
    id: visit.id,
    workOrderId: visit.workOrderId,
    status: visit.status,
    startsAt: visit.startsAt,
    doneAt: visit.doneAt,
    travelFromEndedAt: visit.travelFromEndedAt ?? null,
    technicianIds: visit.technicians.map((technician) => technician.userId),
  };
}

/**
 * Kjører automatisk lukking av siste kjøring for alle avdelinger med en
 * aktiv auto-lukkingspolicy.
 *
 * Lukkingen gjøres i én transaksjon per oppdrag: betinget statusendring til
 * COMPLETED, `closeWorkOrderState` (som avslutter returkjøringen på `doneAt`
 * og rydder visiter, sporing og SLA) og revisjonslogg. `closeWorkOrderState`
 * gjetter derfor aldri ulønnet reise – et DONE-besøk får `travelFromEndedAt`
 * lik `doneAt` når det ikke allerede er satt.
 *
 * Idempotens: bare oppdrag som fortsatt er åpne og har alle besøk DONE er
 * kandidater, og `Department.autoCloseLastRunAt` hindrer at samme avdeling
 * kjøres på nytt for samme faste klokkeslett eller samme tidsstempel. Feil
 * isoleres per oppdrag og per avdeling; funksjonen kaster aldri videre.
 */
export async function runWorkOrderAutoCloseJob(
  options: {
    now?: Date;
    client?: WorkOrderAutoCloseJobClient;
  } = {},
): Promise<WorkOrderAutoCloseJobResult> {
  const now = options.now ?? new Date();
  const client =
    options.client ?? (prisma as unknown as WorkOrderAutoCloseJobClient);

  const result: WorkOrderAutoCloseJobResult = {
    checked: 0,
    closed: 0,
    skipped: 0,
    failed: 0,
    workOrderIds: [],
    departments: [],
    error: null,
  };

  let departments: Array<{
    id: string;
    name: string;
    autoCloseMode: "OFF" | "FIXED_TIME" | "AFTER_LAST_VISIT";
    autoCloseTime: string;
    autoCloseDelayMinutes: number;
    autoCloseLastRunAt: Date | null;
  }>;
  try {
    departments = await client.department.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        autoCloseMode: true,
        autoCloseTime: true,
        autoCloseDelayMinutes: true,
        autoCloseLastRunAt: true,
      },
      orderBy: { name: "asc" },
    });
  } catch (error) {
    const message = errorText(error);
    logger.error("work-order auto-close: could not load departments", {
      error: message,
    });
    return { ...result, error: message };
  }

  for (const department of departments) {
    result.checked += 1;
    const policy = departmentAutoClosePolicy(department);
    const dueReason = departmentAutoCloseDueReason({
      policy,
      lastRunAt: department.autoCloseLastRunAt,
      now,
    });

    if (dueReason !== "due") {
      result.skipped += 1;
      result.departments.push({
        departmentId: department.id,
        mode: policy.mode,
        skipped: dueReason,
        closed: 0,
        failed: 0,
        error: null,
      });
      continue;
    }

    const outcome: WorkOrderAutoCloseDepartmentOutcome = {
      departmentId: department.id,
      mode: policy.mode,
      skipped: null,
      closed: 0,
      failed: 0,
      error: null,
    };

    try {
      const workOrders = await client.workOrder.findMany({
        where: {
          departmentId: department.id,
          deletedAt: null,
          status: { notIn: closedStatuses() },
        },
        select: {
          id: true,
          title: true,
          status: true,
          visits: {
            select: {
              id: true,
              status: true,
              startsAt: true,
              doneAt: true,
              travelFromEndedAt: true,
              technicians: { select: { userId: true } },
            },
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
          },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });

      if (workOrders.length === 0) {
        await client.department.update({
          where: { id: department.id },
          data: { autoCloseLastRunAt: now },
        });
        result.departments.push(outcome);
        continue;
      }

      // Alle ikke-kansellerte besøk samme Oslo-dag (eller aktive) i
      // avdelingen, slik at vi ser neste EN_ROUTE eller senere planlagte
      // besøk for de samme montørene.
      const period = workDayPeriod(dateOnlyInOslo(now));
      const departmentVisits = await client.visit.findMany({
        where: {
          workOrder: { departmentId: department.id },
          status: { not: "CANCELLED" },
          OR: [
            { startsAt: { gte: period.startsAt, lt: period.endsAt } },
            { status: { in: ["EN_ROUTE", "ON_SITE"] } },
          ],
        },
        select: {
          id: true,
          workOrderId: true,
          status: true,
          startsAt: true,
          doneAt: true,
          travelFromEndedAt: true,
          technicians: { select: { userId: true } },
        },
      });
      const allVisits = departmentVisits.map(visitInfo);

      for (const workOrder of workOrders) {
        const visits = workOrder.visits.map((visit) =>
          visitInfo({ ...visit, workOrderId: workOrder.id }),
        );
        const info: AutoCloseWorkOrderInfo = {
          id: workOrder.id,
          title: workOrder.title,
          status: workOrder.status as WorkStatus,
          visits,
        };
        const otherVisits = allVisits.filter(
          (visit) => visit.workOrderId !== workOrder.id,
        );

        let decision;
        try {
          decision = decideWorkOrderAutoClose({
            policy,
            now,
            workOrder: info,
            otherVisits,
          });
        } catch (error) {
          outcome.failed += 1;
          outcome.error ??= errorText(error);
          logger.error("work-order auto-close: decision failed", {
            departmentId: department.id,
            workOrderId: workOrder.id,
            error: errorText(error),
          });
          continue;
        }

        if (!decision.eligible || !decision.closeAt) continue;

        const closedAt = decision.closeAt;
        try {
          const closedNow = await client.$transaction(async (tx) => {
            const updated = await tx.workOrder.updateMany({
              where: {
                id: workOrder.id,
                status: workOrder.status,
                deletedAt: null,
              },
              data: { status: "COMPLETED", customStatusId: null },
            });
            if (updated.count === 0) return false;

            await closeWorkOrderState(tx, {
              workOrderId: workOrder.id,
              cancelled: false,
              closedAt,
            });

            await audit(tx, {
              entityType: "WorkOrder",
              entityId: workOrder.id,
              action: `Auto-lukket oppdrag: ${workOrder.title}`,
              actionCode: "workorder.auto_closed",
              actor: {
                id: "system",
                name: "System",
                email: null,
                departmentId: department.id,
              },
              departmentId: department.id,
              retentionClass: "OPS_90D",
              metadata: {
                from: workOrder.status,
                to: "COMPLETED",
                via: "auto-close",
                mode: policy.mode,
                autoClosedAt: closedAt.toISOString(),
                policy: {
                  mode: policy.mode,
                  time: policy.time,
                  delayMinutes: policy.delayMinutes,
                },
                lastDoneVisitId: decision.lastDoneVisitId,
                lastDoneAt: decision.lastDoneAt?.toISOString() ?? null,
              },
            });
            return true;
          });

          if (closedNow) {
            outcome.closed += 1;
            result.closed += 1;
            result.workOrderIds.push(workOrder.id);
            logger.info("work-order auto-close: closed work order", {
              departmentId: department.id,
              workOrderId: workOrder.id,
              mode: policy.mode,
              autoClosedAt: closedAt.toISOString(),
            });
          }
        } catch (error) {
          outcome.failed += 1;
          outcome.error ??= errorText(error);
          logger.error("work-order auto-close: close failed", {
            departmentId: department.id,
            workOrderId: workOrder.id,
            error: errorText(error),
          });
        }
      }

      // Marker kjøringen bare når avdelingen er feilfri, slik at en feilet
      // lukking prøves igjen i neste runde.
      if (outcome.failed === 0) {
        await client.department.update({
          where: { id: department.id },
          data: { autoCloseLastRunAt: now },
        });
      }
    } catch (error) {
      outcome.error = errorText(error);
      logger.error("work-order auto-close: department failed", {
        departmentId: department.id,
        error: outcome.error,
      });
    }

    result.failed += outcome.failed;
    result.departments.push(outcome);
  }

  return result;
}
