import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  prisma: {
    invoice: { findMany: vi.fn() },
    dunningEvent: { create: vi.fn() },
    auditLog: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})) },
    $transaction: vi.fn(),
  },
  moduleEnabled: vi.fn(),
  getBillingSettings: vi.fn(),
  enqueueDunningEmail: vi.fn(),
  resolveEmailRecipient: vi.fn(),
  enqueueSms: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("./modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("./invoices", () => ({ getBillingSettings: mocks.getBillingSettings }));
vi.mock("./email-outbox", () => ({
  enqueueDunningEmail: mocks.enqueueDunningEmail,
  resolveEmailRecipient: mocks.resolveEmailRecipient,
}));
vi.mock("./sms", () => ({ enqueueSms: mocks.enqueueSms }));

import { runDunningSweep } from "./dunning";

function dec(value: number) {
  return new Prisma.Decimal(value);
}

function settings(overrides: Record<string, unknown> = {}) {
  return {
    dunningEnabled: true,
    firstReminderDays: 3,
    secondReminderDays: 10,
    collectionNoticeDays: 14,
    reminderFee: dec(50),
    lateInterestRate: dec(10),
    ...overrides,
  };
}

function candidate(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  const due = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 5));
  return {
    id: "inv-1",
    invoiceNumber: "F-2026-00001",
    status: "SENT",
    total: dec(125),
    paidTotal: dec(0),
    creditedTotal: dec(0),
    dueDate: due,
    issueDate: due,
    currency: "NOK",
    departmentId: "dep-a",
    customerId: "cust-1",
    contactId: "contact-1",
    customer: { name: "Kunde AS", email: "kunde@example.test", phone: null },
    contact: { id: "contact-1", name: "Kari", email: "kari@example.test", phone: null, locale: "nb" },
    dunningEvents: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.moduleEnabled.mockResolvedValue(true);
  mocks.getBillingSettings.mockResolvedValue(settings());
  mocks.prisma.$transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback(mocks.prisma),
  );
  mocks.prisma.auditLog.findFirst.mockResolvedValue(null);
  mocks.prisma.auditLog.create.mockResolvedValue({});
  mocks.prisma.dunningEvent.create.mockResolvedValue({});
  mocks.resolveEmailRecipient.mockResolvedValue({ email: "kunde@example.test", locale: "nb" });
  mocks.enqueueDunningEmail.mockResolvedValue({ queued: true, id: "em-1", reason: "queued" });
  mocks.audit.mockResolvedValue(undefined);
});

describe("runDunningSweep", () => {
  it("sender første purring med gebyr og rente og logger hendelsen", async () => {
    mocks.prisma.invoice.findMany.mockResolvedValue([candidate()]);

    const result = await runDunningSweep();

    expect(result.reminders).toBe(1);
    expect(result.collectionNotices).toBe(0);
    expect(mocks.enqueueDunningEmail).toHaveBeenCalledWith(
      expect.objectContaining({ type: "invoiceReminder", level: 1 }),
    );
    const event = mocks.prisma.dunningEvent.create.mock.calls[0][0].data;
    expect(event.type).toBe("REMINDER");
    expect(event.channel).toBe("EMAIL");
    expect(event.level).toBe(1);
    expect(event.fee.toFixed(2)).toBe("50.00");
    expect(event.interest.gt(0)).toBe(true);
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ retentionClass: "ACCOUNTING_5Y" }),
    );
  });

  it("sender inkassovarsel med minst 14 dagers frist", async () => {
    const now = new Date();
    const due = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 20));
    mocks.prisma.invoice.findMany.mockResolvedValue([candidate({ dueDate: due })]);

    const result = await runDunningSweep();

    expect(result.collectionNotices).toBe(1);
    const event = mocks.prisma.dunningEvent.create.mock.calls[0][0].data;
    expect(event.type).toBe("COLLECTION_NOTICE");
    const sentDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    expect(event.dueDate.getTime()).toBe(sentDay + 14 * 86_400_000);
    expect(event.body).toContain("14 dager");
    expect(event.fee.toFixed(2)).toBe("0.00");
  });

  it("sender ikke samme nivå på nytt når hendelsen finnes", async () => {
    mocks.prisma.invoice.findMany.mockResolvedValue([
      candidate({ dunningEvents: [{ type: "REMINDER", level: 1 }] }),
    ]);

    const result = await runDunningSweep();

    expect(result.reminders).toBe(0);
    expect(mocks.enqueueDunningEmail).not.toHaveBeenCalled();
    expect(mocks.prisma.dunningEvent.create).not.toHaveBeenCalled();
  });

  it("er en trygg no-op når purring er slått av", async () => {
    mocks.getBillingSettings.mockResolvedValue(settings({ dunningEnabled: false }));
    const result = await runDunningSweep();
    expect(result.skipped).toBe("disabled");
    expect(mocks.prisma.invoice.findMany).not.toHaveBeenCalled();
  });

  it("er en trygg no-op når modulen er av", async () => {
    mocks.moduleEnabled.mockResolvedValue(false);
    const result = await runDunningSweep();
    expect(result.skipped).toBe("moduleDisabled");
  });
});
