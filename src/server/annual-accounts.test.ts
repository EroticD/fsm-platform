import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    branding: { findFirst: vi.fn() },
    fiscalYear: { findMany: vi.fn(), findUnique: vi.fn() },
    ledgerAccount: { findMany: vi.fn() },
    journalEntryLine: { findMany: vi.fn() },
    annualReport: { upsert: vi.fn() },
    $transaction: vi.fn(),
  },
  audit: vi.fn(async () => undefined),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));

import {
  finalizeAnnualReport,
  getAnnualAccounts,
  listFiscalYears,
  saveAnnualReportNotes,
} from "./annual-accounts";

const office: ServiceActor = {
  id: "office-1",
  name: "Regnskap",
  email: "regnskap@example.test",
  role: "OFFICE",
  isActive: true,
  departmentId: "dept-1",
  permissionsCustomized: true,
  permissions: ["customers.manage"],
  roleDefinition: null,
};

const technician: ServiceActor = {
  id: "tech-1",
  name: "Montør",
  email: "montor@example.test",
  role: "TECHNICIAN",
  isActive: true,
  departmentId: "dept-1",
  permissionsCustomized: true,
  permissions: [],
  roleDefinition: null,
};

const accounts = [
  { id: "a-bank", accountNumber: "1920", name: "Bankinnskudd", type: "ASSET", sortOrder: 0 },
  { id: "a-recv", accountNumber: "1500", name: "Kundefordringer", type: "ASSET", sortOrder: 0 },
  { id: "a-vat", accountNumber: "2700", name: "Utgående mva", type: "LIABILITY", sortOrder: 0 },
  { id: "a-eq", accountNumber: "2050", name: "Egenkapital", type: "EQUITY", sortOrder: 0 },
  { id: "a-income", accountNumber: "3000", name: "Salgsinntekter", type: "INCOME", sortOrder: 0 },
  { id: "a-expense", accountNumber: "4000", name: "Varekjøp", type: "EXPENSE", sortOrder: 0 },
];

const lines = [
  { accountId: "a-bank", debit: 5000, credit: 400 },
  { accountId: "a-recv", debit: 1250, credit: 0 },
  { accountId: "a-vat", debit: 0, credit: 250 },
  { accountId: "a-eq", debit: 0, credit: 5000 },
  { accountId: "a-income", debit: 0, credit: 1000 },
  { accountId: "a-expense", debit: 400, credit: 0 },
];

function fiscalYearRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "fy-2026",
    year: 2026,
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    endDate: new Date("2026-12-31T00:00:00.000Z"),
    status: "CLOSED",
    annualReport: null,
    ...overrides,
  };
}

const notes = {
  accountingPrinciples: "Prinsipp",
  goingConcern: "Drift",
  employees: "2 ansatte",
  eventsAfterBalanceDate: "Ingen",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.branding.findFirst.mockResolvedValue({
    companyName: "Test Service AS",
  });
  mocks.prisma.fiscalYear.findMany.mockResolvedValue([
    { ...fiscalYearRow(), annualReport: { status: "DRAFT" } },
  ]);
  mocks.prisma.fiscalYear.findUnique.mockResolvedValue(
    fiscalYearRow({
      annualReport: {
        id: "report-1",
        status: "DRAFT",
        generatedAt: new Date("2027-01-01T00:00:00.000Z"),
        generatedByName: "Regnskap",
        snapshotJson: "{}",
        notesJson: JSON.stringify(notes),
      },
    }),
  );
  mocks.prisma.ledgerAccount.findMany.mockResolvedValue(accounts);
  mocks.prisma.journalEntryLine.findMany.mockResolvedValue(lines);
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        annualReport: { upsert: mocks.prisma.annualReport.upsert },
      };
      return callback(tx);
    },
  );
  mocks.prisma.annualReport.upsert.mockImplementation(
    async (args: {
      create?: Record<string, unknown>;
      update?: Record<string, unknown>;
    }) => ({
      id: "report-1",
      ...(args.create ?? {}),
      ...(args.update ?? {}),
    }),
  );
});

describe("årsregnskapstjenesten", () => {
  it("avviser tekniker og slipper inn regnskapsansvarlig", async () => {
    await expect(listFiscalYears(technician)).resolves.toMatchObject({
      ok: false,
      reason: "forbidden",
    });
    await expect(getAnnualAccounts(technician, "fy-2026")).resolves.toMatchObject({
      ok: false,
      reason: "forbidden",
    });
    await expect(finalizeAnnualReport(technician, "fy-2026")).resolves.toMatchObject({
      ok: false,
      reason: "forbidden",
    });

    const list = await listFiscalYears(office);
    expect(list).toMatchObject({ ok: true });
    if (list.ok) {
      expect(list.data.fiscalYears[0]).toMatchObject({
        id: "fy-2026",
        year: 2026,
        reportStatus: "DRAFT",
      });
    }
  });

  it("beregner utkast fra hovedboken for et lukket regnskapsår", async () => {
    const result = await getAnnualAccounts(office, "fy-2026");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.finalized).toBe(false);
    expect(result.data.editable).toBe(true);
    expect(result.data.snapshot.incomeStatement.result).toBe(600);
    expect(result.data.snapshot.balanceSheet.balanced).toBe(true);
    expect(result.data.snapshot.notes).toEqual(notes);
    expect(mocks.prisma.journalEntryLine.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { entry: { fiscalYearId: "fy-2026", status: "POSTED" } },
      }),
    );
  });

  it("lagrer noter som utkast også når regnskapsåret er lukket", async () => {
    const result = await saveAnnualReportNotes(office, "fy-2026", notes);
    expect(result).toMatchObject({ ok: true, data: { notes } });
    expect(mocks.prisma.annualReport.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { fiscalYearId: "fy-2026" },
        create: expect.objectContaining({ status: "DRAFT" }),
      }),
    );
    expect(mocks.audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ entityType: "AnnualReport" }),
    );
  });

  it("finaliserer med uforanderlig snapshot og avviser senere endringer", async () => {
    const result = await finalizeAnnualReport(office, "fy-2026");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.status).toBe("FINALIZED");
    expect(result.data.snapshot.balanceSheet.balanced).toBe(true);

    const upsert = mocks.prisma.annualReport.upsert.mock.calls[0][0];
    expect(upsert.create.status).toBe("FINALIZED");
    expect(JSON.parse(upsert.create.snapshotJson)).toMatchObject({
      year: 2026,
      incomeStatement: { result: 600 },
    });

    const stored = JSON.parse(upsert.create.snapshotJson);
    mocks.prisma.fiscalYear.findUnique.mockResolvedValue(
      fiscalYearRow({
        annualReport: {
          id: "report-1",
          status: "FINALIZED",
          generatedAt: new Date("2027-01-01T00:00:00.000Z"),
          generatedByName: "Regnskap",
          snapshotJson: JSON.stringify(stored),
          notesJson: JSON.stringify(notes),
        },
      }),
    );

    const view = await getAnnualAccounts(office, "fy-2026");
    expect(view.ok).toBe(true);
    if (view.ok) {
      expect(view.data.finalized).toBe(true);
      expect(view.data.editable).toBe(false);
      expect(view.data.snapshot.incomeStatement.result).toBe(600);
    }

    mocks.prisma.ledgerAccount.findMany.mockClear();
    await expect(
      saveAnnualReportNotes(office, "fy-2026", { ...notes, employees: "9" }),
    ).resolves.toMatchObject({ ok: false, reason: "conflict" });
    await expect(finalizeAnnualReport(office, "fy-2026")).resolves.toMatchObject({
      ok: false,
      reason: "conflict",
    });
    expect(mocks.prisma.annualReport.upsert).toHaveBeenCalledTimes(1);
  });

  it("neglater å finalisere når balansen ikke balanserer", async () => {
    mocks.prisma.journalEntryLine.findMany.mockResolvedValue(
      lines.filter((line) => line.accountId !== "a-vat"),
    );
    await expect(finalizeAnnualReport(office, "fy-2026")).resolves.toMatchObject({
      ok: false,
      reason: "conflict",
      details: { unbalanced: true, difference: 250 },
    });
    expect(mocks.prisma.annualReport.upsert).not.toHaveBeenCalled();
  });

  it("avviser ukjent regnskapsår", async () => {
    mocks.prisma.fiscalYear.findUnique.mockResolvedValue(null);
    await expect(getAnnualAccounts(office, "missing")).resolves.toMatchObject({
      ok: false,
      reason: "not_found",
    });
  });
});
