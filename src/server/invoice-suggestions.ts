// i18n-ignore-file: forslagslinjer er domenedata, ikke UI-tekst.
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { roundMoney } from "@/lib/billing";
import { getBillingSettings } from "./invoices";
import {
  can,
  fail,
  isAdminActor,
  ok,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

/**
 * Fakturagrunnlag fra oppdrag/rapport.
 *
 * Henter timer fra visittøkter, materialer fra lagerbevegelser, utlegg og
 * rapportavvik/kommentarer, og returnerer redigerbare forslagslinjer. Alle
 * priser starter på 0 (eller utleggets netto) slik at kontoret alltid vurderer
 * og eventuelt justerer før fakturaen opprettes.
 */

export type InvoiceSuggestionSource = "TIME" | "MATERIAL" | "EXPENSE" | "REPORT";

export type InvoiceSuggestionLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  vatRate: string;
  source: InvoiceSuggestionSource;
  sourceId?: string | null;
};

export type InvoiceSuggestions = {
  workOrder: {
    id: string;
    title: string;
    reference: string;
    status: string;
  };
  customerId: string | null;
  contactId: string | null;
  departmentId: string;
  quoteId: string | null;
  salesOrderId: string | null;
  reportId: string | null;
  currency: string;
  exchangeRate: string;
  lines: InvoiceSuggestionLine[];
  counts: {
    timeHours: string;
    materials: number;
    expenses: number;
    reportLines: number;
  };
};

function durationMs(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
  fallbackEnd?: Date | string | null,
): number {
  if (!start) return 0;
  const startMs = new Date(start).getTime();
  const endDate = end ?? fallbackEnd;
  if (!endDate) return 0;
  const endMs = new Date(endDate).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  return endMs - startMs;
}

export async function getInvoiceSuggestionsForWorkOrder(
  actor: ServiceActor,
  workOrderId: string,
  reportId?: string | null,
): Promise<ServiceResult<InvoiceSuggestions>> {
  if (!actor.isActive) return fail("forbidden");
  if (
    !isAdminActor(actor) &&
    !can(actor, "customers.manage") &&
    !can(actor, "customers.view") &&
    !can(actor, "workorders.view")
  ) {
    return fail("forbidden");
  }
  const cleanId = String(workOrderId ?? "").trim();
  if (!cleanId) return fail("not_found");
  const cleanReportId = String(reportId ?? "").trim() || null;

  const workOrder = await prisma.workOrder.findFirst({
    where: { id: cleanId, deletedAt: null },
    select: {
      id: true,
      title: true,
      reference: true,
      status: true,
      customerId: true,
      contactId: true,
      departmentId: true,
      department: { select: { isActive: true } },
      salesOrderId: true,
      salesOrder: { select: { id: true, currency: true, exchangeRate: true } },
      visits: {
        select: {
          startsAt: true,
          endsAt: true,
          status: true,
          workSessions: { select: { startedAt: true, endedAt: true } },
          timePauses: { select: { phase: true, startedAt: true, endedAt: true } },
        },
      },
      reports: {
        where: { deletedAt: null, ...(cleanReportId ? { id: cleanReportId } : {}) },
        orderBy: { completedAt: "desc" },
        select: {
          id: true,
          name: true,
          reportNumber: true,
          comments: true,
          units: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              label: true,
              serialNumber: true,
              location: true,
              status: true,
              comment: true,
            },
          },
        },
      },
      quotes: {
        where: { status: "ACCEPTED" },
        orderBy: { acceptedAt: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!workOrder) return fail("not_found");
  if (!isAdminActor(actor)) {
    if (
      !actor.departmentId ||
      actor.departmentId !== workOrder.departmentId ||
      workOrder.department?.isActive === false
    ) {
      return fail("not_found");
    }
  }
  if (cleanReportId && workOrder.reports.length === 0) return fail("not_found");

  const settings = await getBillingSettings().catch(() => null);
  const defaultVatRate = (Number(settings?.vatRate ?? 25) || 25).toFixed(2);
  const currency = workOrder.salesOrder?.currency || "NOK";
  const exchangeRate = Number(workOrder.salesOrder?.exchangeRate ?? 1) || 1;
  const lines: InvoiceSuggestionLine[] = [];
  const now = new Date();

  // 1) Timer: sum arbeidsøkter på alle visitter, minus arbeidspauser (ON_SITE).
  let timeMs = 0;
  for (const visit of workOrder.visits) {
    let visitMs = 0;
    if (visit.workSessions.length > 0) {
      for (const segment of visit.workSessions) {
        visitMs += durationMs(segment.startedAt, segment.endedAt, now);
      }
    } else if (visit.status === "DONE") {
      visitMs += durationMs(visit.startsAt, visit.endsAt, now);
    }
    for (const pause of visit.timePauses) {
      if (pause.phase !== "ON_SITE") continue;
      visitMs -= durationMs(pause.startedAt, pause.endedAt, now);
    }
    if (visitMs > 0) timeMs += visitMs;
  }
  const timeHours = roundMoney(new Prisma.Decimal(timeMs).div(3_600_000));
  const timeHoursNumber = Number(timeHours.toFixed(2));
  if (timeHoursNumber > 0) {
    lines.push({
      description: `Arbeidstimer – ${workOrder.title}`.slice(0, 200),
      quantity: timeHoursNumber.toFixed(2),
      unit: "time",
      unitPrice: "0.00",
      vatRate: defaultVatRate,
      source: "TIME",
    });
  }

  // 2) Materialer: uttak/forbruk registrert på oppdraget.
  const movements = await prisma.stockMovement
    .findMany({
      where: {
        workOrderId: workOrder.id,
        type: { in: ["CONSUME", "OUT"] },
      },
      orderBy: { createdAt: "asc" },
      select: {
        itemId: true,
        quantity: true,
        item: { select: { name: true, sku: true, unit: true } },
      },
    })
    .catch(() => []);
  const materialTotals = new Map<
    string,
    { name: string; sku: string; unit: string; quantity: Prisma.Decimal }
  >();
  for (const movement of movements) {
    const quantity = new Prisma.Decimal(movement.quantity).abs();
    if (quantity.lte(0)) continue;
    const current = materialTotals.get(movement.itemId) ?? {
      name: movement.item.name,
      sku: movement.item.sku,
      unit: movement.item.unit || "stk",
      quantity: new Prisma.Decimal(0),
    };
    current.quantity = current.quantity.add(quantity);
    materialTotals.set(movement.itemId, current);
  }
  for (const [itemId, material] of materialTotals) {
    lines.push({
      description: `Materiale: ${material.name} (${material.sku})`.slice(0, 200),
      quantity: Number(material.quantity.toFixed(2)).toFixed(2),
      unit: material.unit,
      unitPrice: "0.00",
      vatRate: defaultVatRate,
      source: "MATERIAL",
      sourceId: itemId,
    });
  }

  // 3) Utlegg: godkjente utlegg med MVA trekkes fra brutto til netto.
  const expenses = await prisma.expense
    .findMany({
      where: { workOrderId: workOrder.id, status: "APPROVED" },
      orderBy: { date: "asc" },
      select: {
        id: true,
        category: true,
        description: true,
        amount: true,
        vatAmount: true,
      },
    })
    .catch(() => []);
  for (const expense of expenses) {
    const gross = new Prisma.Decimal(expense.amount);
    const vat = new Prisma.Decimal(expense.vatAmount ?? 0);
    const net = gross.sub(vat).gt(0) ? gross.sub(vat) : gross;
    const rate = net.gt(0) ? vat.mul(100).div(net) : new Prisma.Decimal(0);
    lines.push({
      description: `Utlegg: ${expense.description || expense.category}`.slice(0, 200),
      quantity: "1.00",
      unit: "stk",
      unitPrice: roundMoney(net).toFixed(2),
      vatRate: rate.toDecimalPlaces(2).toFixed(2),
      source: "EXPENSE",
      sourceId: expense.id,
    });
  }

  // 4) Rapportlinjer: avvik og kommentarer fra rapporten(e) på oppdraget.
  let reportLineCount = 0;
  for (const report of workOrder.reports) {
    const reportLabel = report.reportNumber ?? report.name ?? report.id;
    for (const unit of report.units) {
      const hasComment = Boolean(unit.comment?.trim());
      if (unit.status !== "AVVIK" && !hasComment) continue;
      const details = [
        unit.serialNumber ? `serienr. ${unit.serialNumber}` : "",
        unit.location ? `sted ${unit.location}` : "",
      ]
        .filter(Boolean)
        .join(", ");
      const description = `Rapport ${reportLabel}: ${unit.label}${details ? ` (${details})` : ""}${
        hasComment ? ` – ${unit.comment}` : ""
      }`.slice(0, 200);
      lines.push({
        description,
        quantity: "1.00",
        unit: "stk",
        unitPrice: "0.00",
        vatRate: defaultVatRate,
        source: "REPORT",
        sourceId: unit.id,
      });
      reportLineCount += 1;
    }
    if (report.units.length === 0 && report.comments?.trim()) {
      lines.push({
        description: `Rapport ${reportLabel}: ${report.comments}`.slice(0, 200),
        quantity: "1.00",
        unit: "stk",
        unitPrice: "0.00",
        vatRate: defaultVatRate,
        source: "REPORT",
        sourceId: report.id,
      });
      reportLineCount += 1;
    }
  }

  return ok({
    workOrder: {
      id: workOrder.id,
      title: workOrder.title,
      reference: workOrder.reference,
      status: workOrder.status,
    },
    customerId: workOrder.customerId,
    contactId: workOrder.contactId,
    departmentId: workOrder.departmentId,
    quoteId: workOrder.quotes[0]?.id ?? null,
    salesOrderId: workOrder.salesOrderId,
    reportId: cleanReportId ?? workOrder.reports[0]?.id ?? null,
    currency,
    exchangeRate: exchangeRate.toFixed(8),
    lines: lines.slice(0, 100),
    counts: {
      timeHours: timeHoursNumber.toFixed(2),
      materials: materialTotals.size,
      expenses: expenses.length,
      reportLines: reportLineCount,
    },
  });
}
