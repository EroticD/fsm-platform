import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    workOrder: { findFirst: vi.fn() },
    stockMovement: { findMany: vi.fn() },
    expense: { findMany: vi.fn() },
  },
  getBillingSettings: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("./invoices", () => ({ getBillingSettings: mocks.getBillingSettings }));

import { getInvoiceSuggestionsForWorkOrder } from "./invoice-suggestions";

const office: ServiceActor = {
  id: "office-1",
  name: "Kontor",
  email: "office@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dep-a",
  permissions: ["customers.manage", "workorders.view"],
  permissionsCustomized: true,
  roleDefinition: null,
};

function dec(value: number) {
  return new Prisma.Decimal(value);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getBillingSettings.mockResolvedValue({ vatRate: dec(25) });
  mocks.prisma.stockMovement.findMany.mockResolvedValue([]);
  mocks.prisma.expense.findMany.mockResolvedValue([]);
});

describe("getInvoiceSuggestionsForWorkOrder", () => {
  it("henter timer, materialer, utlegg og rapportlinjer fra oppdraget", async () => {
    const start = new Date("2026-11-09T08:00:00Z");
    const end = new Date("2026-11-09T10:00:00Z");
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo-1",
      title: "Service",
      reference: "O-1",
      status: "COMPLETED",
      customerId: "cust-1",
      contactId: "contact-1",
      departmentId: "dep-a",
      department: { isActive: true },
      salesOrderId: "so-1",
      salesOrder: { id: "so-1", currency: "NOK", exchangeRate: dec(1) },
      visits: [
        {
          startsAt: start,
          endsAt: end,
          status: "DONE",
          workSessions: [{ startedAt: start, endedAt: end }],
          timePauses: [
            {
              phase: "ON_SITE",
              startedAt: new Date("2026-11-09T09:00:00Z"),
              endedAt: new Date("2026-11-09T09:30:00Z"),
            },
          ],
        },
      ],
      reports: [
        {
          id: "rep-1",
          name: "Sjekkliste",
          reportNumber: "R-1",
          comments: null,
          units: [
            {
              id: "unit-1",
              label: "Pumpe",
              serialNumber: "SN1",
              location: "Kjeller",
              status: "AVVIK",
              comment: "Lekkasje",
            },
            {
              id: "unit-2",
              label: "Ventil",
              serialNumber: null,
              location: null,
              status: "GODKJENT",
              comment: null,
            },
          ],
        },
      ],
      quotes: [{ id: "q-1" }],
    });
    mocks.prisma.stockMovement.findMany.mockResolvedValue([
      {
        itemId: "item-1",
        quantity: dec(2),
        item: { name: "Pakning", sku: "PK-1", unit: "stk" },
      },
    ]);
    mocks.prisma.expense.findMany.mockResolvedValue([
      {
        id: "exp-1",
        category: "Reise",
        description: "Bompenger",
        amount: dec(125),
        vatAmount: dec(25),
      },
    ]);

    const result = await getInvoiceSuggestionsForWorkOrder(office, "wo-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.customerId).toBe("cust-1");
    expect(result.data.quoteId).toBe("q-1");
    expect(result.data.salesOrderId).toBe("so-1");
    expect(result.data.counts.timeHours).toBe("1.50");
    expect(result.data.counts.materials).toBe(1);
    expect(result.data.counts.expenses).toBe(1);
    expect(result.data.counts.reportLines).toBe(1);
    const sources = result.data.lines.map((line) => line.source);
    expect(sources).toEqual(["TIME", "MATERIAL", "EXPENSE", "REPORT"]);
    const time = result.data.lines.find((line) => line.source === "TIME");
    expect(time).toMatchObject({ quantity: "1.50", unit: "time" });
    const expense = result.data.lines.find((line) => line.source === "EXPENSE");
    expect(expense).toMatchObject({ unitPrice: "100.00", vatRate: "25.00" });
    const report = result.data.lines.find((line) => line.source === "REPORT");
    expect(report?.description).toContain("Pumpe");
    expect(report?.description).toContain("Lekkasje");
  });

  it("avviser oppdrag i en annen avdeling", async () => {
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo-2",
      title: "Hemmelig",
      reference: "O-2",
      status: "COMPLETED",
      customerId: "cust-2",
      contactId: null,
      departmentId: "dep-b",
      department: { isActive: true },
      salesOrderId: null,
      salesOrder: null,
      visits: [],
      reports: [],
      quotes: [],
    });

    const result = await getInvoiceSuggestionsForWorkOrder(office, "wo-2");
    expect(result).toMatchObject({ ok: false, reason: "not_found" });
  });
});
