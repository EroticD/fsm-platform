import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  FIELD_POLICY_MATRIX,
  type FieldPolicyMatrix,
} from "@/lib/field-rbac";
import { summarizeProfitability, redactProfitability, type BiSummary } from "@/lib/bi";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    reportDefinition: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    expense: {
      count: vi.fn(),
      aggregate: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  audit: vi.fn(),
  getProfitability: vi.fn(),
  moduleEnabled: vi.fn(),
  loadFieldPolicyMatrix: vi.fn(),
  renderReportBuilderPdf: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("./bi", () => ({ getProfitability: mocks.getProfitability }));
vi.mock("./modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("./field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));
vi.mock("@/lib/report-builder-pdf", () => ({
  renderReportBuilderPdf: mocks.renderReportBuilderPdf,
}));

import {
  createReportDefinition,
  deleteReportDefinition,
  exportReportCsv,
  exportReportPdf,
  getReportDefinition,
  listReportDefinitions,
  runReport,
  runReportDefinition,
  updateReportDefinition,
} from "./report-builder";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "office-1",
    name: "Kari Kontor",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    permissions: [],
    permissionsCustomized: false,
    roleDefinition: { permissions: ["reports.view"] },
    ...overrides,
  };
}

function admin() {
  return actor({ id: "admin-1", role: "ADMIN", departmentId: null });
}

function definitionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "def-1",
    name: "Månedsrapport",
    description: "Omsetning",
    sections: ["revenue", "orders"],
    filters: {
      from: "2026-11-01",
      to: "2026-11-30",
      departmentId: null,
      customerId: null,
      technicianId: null,
    },
    allowedRoles: [],
    createdById: "office-1",
    createdAt: new Date("2026-11-01T10:00:00.000Z"),
    updatedAt: new Date("2026-11-02T10:00:00.000Z"),
    ...overrides,
  };
}

function summary(): BiSummary {
  return summarizeProfitability({
    orders: [
      {
        id: "wo-1",
        reference: "O-1",
        title: "Service",
        status: "COMPLETED",
        scheduledFor: new Date("2026-11-02T00:00:00.000Z"),
        departmentId: "dep-a",
        departmentName: "Hovedavdeling",
        customerId: "cust-1",
        customerName: "Kunde AS",
        technicians: [{ id: "tech-1", name: "Ola" }],
        visits: [
          {
            startsAt: new Date("2026-11-02T08:00:00.000Z"),
            status: "DONE",
            enRouteAt: new Date("2026-11-02T08:00:00.000Z"),
            onSiteAt: new Date("2026-11-02T08:10:00.000Z"),
            doneAt: new Date("2026-11-02T09:10:00.000Z"),
            travelFromEndedAt: new Date("2026-11-02T09:25:00.000Z"),
            technicianIds: ["tech-1"],
          },
        ],
        reportStatuses: ["GODKJENT"],
        deviationRemediation: false,
        priceItems: [{ code: "TIME", unit: "time", amount: "1000.00" }],
      },
    ],
    staff: [{ id: "tech-1", name: "Ola", departmentId: "dep-a", availability: [] }],
    capacityPlans: [],
    businessHours: [],
    filters: {
      from: "2026-11-01",
      to: "2026-11-30",
      departmentId: null,
      customerId: null,
      technicianId: null,
    },
    options: {
      departments: [{ id: "dep-a", name: "Hovedavdeling" }],
      customers: [{ id: "cust-1", name: "Kunde AS" }],
      technicians: [{ id: "tech-1", name: "Ola" }],
    },
    costRateOrePerHour: 50_000,
    invoicingEnabled: true,
    invoices: [
      {
        id: "inv-1",
        workOrderId: "wo-1",
        issueDate: new Date("2026-11-05T00:00:00.000Z"),
        subtotalOre: 150_000,
        creditedNetOre: 0,
        status: "SENT",
      },
    ],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn(mocks.prisma),
  );
  mocks.prisma.reportDefinition.findMany.mockResolvedValue([]);
  mocks.prisma.reportDefinition.findUnique.mockResolvedValue(null);
  mocks.prisma.reportDefinition.findFirst.mockResolvedValue(null);
  mocks.prisma.reportDefinition.create.mockResolvedValue(definitionRow());
  mocks.prisma.reportDefinition.update.mockResolvedValue(definitionRow());
  mocks.prisma.reportDefinition.delete.mockResolvedValue(definitionRow());
  mocks.moduleEnabled.mockResolvedValue(true);
  mocks.loadFieldPolicyMatrix.mockResolvedValue(FIELD_POLICY_MATRIX);
  mocks.getProfitability.mockResolvedValue({ ok: true, data: summary() });
  mocks.renderReportBuilderPdf.mockResolvedValue(Buffer.from("%PDF-1.4 test"));
  mocks.prisma.expense.count.mockResolvedValue(2);
  mocks.prisma.expense.aggregate.mockResolvedValue({
    _count: 2,
    _sum: { amount: "1234.50", vatAmount: "308.63" },
  });
});

describe("tilgangskontroll", () => {
  it("avviser TECHNICIAN, USER, CUSTOMER og inaktive kontobrukere", async () => {
    for (const bad of [
      actor({ role: "TECHNICIAN" }),
      actor({ role: "USER" }),
      actor({ role: "CUSTOMER" }),
      actor({ isActive: false }),
    ]) {
      expect((await listReportDefinitions(bad)).ok).toBe(false);
      const created = await createReportDefinition(bad, {
        name: "R",
        sections: ["revenue"],
      });
      expect(created).toEqual({ ok: false, reason: "forbidden" });
      const run = await runReport(bad, { sections: ["revenue"], filters: {} });
      expect(run).toEqual({ ok: false, reason: "forbidden" });
      const byId = await runReportDefinition(bad, "def-1");
      expect(byId).toEqual({ ok: false, reason: "forbidden" });
      const csv = await exportReportCsv(bad, { definitionId: "def-1" });
      expect(csv).toEqual({ ok: false, reason: "forbidden" });
    }
    expect(mocks.prisma.reportDefinition.findMany).not.toHaveBeenCalled();
    expect(mocks.prisma.reportDefinition.create).not.toHaveBeenCalled();
    expect(mocks.getProfitability).not.toHaveBeenCalled();
  });

  it("krever reports.view selv for kontor", async () => {
    const noPermission = actor({ roleDefinition: { permissions: [] } });
    expect(await listReportDefinitions(noPermission)).toEqual({
      ok: false,
      reason: "forbidden",
    });
  });

  it("avgrenser listen til egne og delte definisjoner for kontor, alt for admin", async () => {
    await listReportDefinitions(actor());
    expect(mocks.prisma.reportDefinition.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { createdById: "office-1" },
            { allowedRoles: { has: "OFFICE" } },
          ],
        },
      }),
    );

    await listReportDefinitions(admin());
    expect(mocks.prisma.reportDefinition.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });
});

describe("lagring og validering", () => {
  it("normaliserer og lagrer en gyldig definisjon med revisjonslogg", async () => {
    const result = await createReportDefinition(actor(), {
      name: "  Månedsrapport  ",
      description: "  Omsetning  ",
      sections: ["orders", "revenue"],
      filters: { from: "2026-10-01", to: "2026-10-31", departmentId: "dep-a" },
      allowedRoles: ["office"],
    });

    expect(result.ok).toBe(true);
    expect(mocks.prisma.reportDefinition.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: "Månedsrapport",
        description: "Omsetning",
        sections: ["revenue", "orders"],
        allowedRoles: ["OFFICE"],
        createdById: "office-1",
        filters: expect.objectContaining({
          from: "2026-10-01",
          to: "2026-10-31",
          departmentId: "dep-a",
        }),
      }),
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "ReportDefinition",
        entityId: "def-1",
        actionCode: "report_definition.created",
      }),
    );
  });

  it("avviser ugyldig input uten å skrive til databasen", async () => {
    for (const input of [
      { name: "", sections: ["revenue"] },
      { name: "R", sections: [] },
      { name: "R", sections: ["unknown"] },
      { name: "R", sections: ["revenue"], filters: { from: "2026-13-01" } },
      { name: "R", sections: ["revenue"], allowedRoles: ["bad role"] },
    ]) {
      expect(await createReportDefinition(actor(), input)).toEqual({
        ok: false,
        reason: "invalid",
      });
    }
    expect(mocks.prisma.reportDefinition.create).not.toHaveBeenCalled();
  });

  it("avviser duplikat navn for samme eier", async () => {
    mocks.prisma.reportDefinition.findFirst.mockResolvedValue({ id: "def-0" });
    const result = await createReportDefinition(actor(), {
      name: "Månedsrapport",
      sections: ["revenue"],
    });
    expect(result).toEqual({ ok: false, reason: "conflict" });
    expect(mocks.prisma.reportDefinition.create).not.toHaveBeenCalled();
  });

  it("bare eier eller admin kan oppdatere og slette", async () => {
    mocks.prisma.reportDefinition.findUnique.mockResolvedValue({
      id: "def-1",
      name: "Månedsrapport",
      createdById: "other-office",
    });
    const otherOffice = actor({ id: "office-2" });

    expect(
      await updateReportDefinition(otherOffice, "def-1", {
        name: "Endret",
        sections: ["revenue"],
      }),
    ).toEqual({ ok: false, reason: "forbidden" });
    expect(await deleteReportDefinition(otherOffice, "def-1")).toEqual({
      ok: false,
      reason: "forbidden",
    });

    const updated = await updateReportDefinition(admin(), "def-1", {
      name: "Endret",
      sections: ["revenue"],
    });
    expect(updated.ok).toBe(true);
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "report_definition.updated" }),
    );

    mocks.prisma.reportDefinition.findUnique.mockResolvedValue({
      id: "def-1",
      name: "Månedsrapport",
      createdById: "office-1",
    });
    const deleted = await deleteReportDefinition(actor(), "def-1");
    expect(deleted).toEqual({ ok: true, data: { id: "def-1" } });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({ actionCode: "report_definition.deleted" }),
    );
  });

  it("gir not_found for ukjent id og leser lagrede seksjoner tolerant", async () => {
    expect(await getReportDefinition(actor(), "missing")).toEqual({
      ok: false,
      reason: "not_found",
    });
    mocks.prisma.reportDefinition.findUnique.mockResolvedValue(
      definitionRow({ sections: ["revenue", "tull"], allowedRoles: ["ADMIN"] }),
    );
    const result = await getReportDefinition(actor(), "def-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.sections).toEqual(["revenue"]);
    expect(result.data.allowedRoles).toEqual(["ADMIN"]);
  });
});

describe("kjøring og allowedRoles", () => {
  it("sender normaliserte filtere til BI og bygger rapporten", async () => {
    const result = await runReport(actor(), {
      sections: ["revenue", "hours"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.getProfitability).toHaveBeenCalledWith(
      actor(),
      expect.objectContaining({
        from: "2026-11-01",
        to: "2026-11-30",
        departmentId: "",
        customerId: "",
        technicianId: "",
      }),
    );
    expect(result.data.sections).toEqual(["revenue", "hours"]);
    expect(result.data.metrics.find((m) => m.id === "revenue.estimated")?.value).toBe(
      100_000,
    );
    expect(result.data.metrics.some((m) => m.section === "orders")).toBe(false);
  });

  it("avviser ugyldig seksjon og annen avdeling for kontor", async () => {
    expect(
      await runReport(actor(), { sections: ["nope"], filters: {} }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(
      await runReport(actor(), {
        sections: ["revenue"],
        filters: { departmentId: "dep-b" },
      }),
    ).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.getProfitability).not.toHaveBeenCalled();
  });

  it("håndhever allowedRoles server-side med 403", async () => {
    mocks.prisma.reportDefinition.findUnique.mockResolvedValue(
      definitionRow({ allowedRoles: ["ADMIN"] }),
    );
    expect(await runReportDefinition(actor(), "def-1")).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(mocks.getProfitability).not.toHaveBeenCalled();

    expect(await exportReportCsv(actor(), { definitionId: "def-1" })).toEqual({
      ok: false,
      reason: "forbidden",
    });
    expect(await exportReportPdf(actor(), { definitionId: "def-1" })).toEqual({
      ok: false,
      reason: "forbidden",
    });
  });

  it("slipper gjennom roller som står i allowedRoles, og tom liste", async () => {
    mocks.prisma.reportDefinition.findUnique.mockResolvedValue(
      definitionRow({ allowedRoles: ["OFFICE"] }),
    );
    const allowed = await runReportDefinition(actor(), "def-1");
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.data.sections).toEqual(["revenue", "orders"]);
      expect(allowed.data.name).toBe("Månedsrapport");
    }

    mocks.prisma.reportDefinition.findUnique.mockResolvedValue(
      definitionRow({ allowedRoles: [] }),
    );
    expect((await runReportDefinition(actor(), "def-1")).ok).toBe(true);
  });
});

describe("utlegg og felt-RBAC", () => {
  it("henter utleggssum for valgt seksjon innenfor avdelingsomfanget", async () => {
    const result = await runReport(actor(), {
      sections: ["expenses"],
      filters: { from: "2026-11-01", to: "2026-11-30", technicianId: "tech-1" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.prisma.expense.aggregate).toHaveBeenCalledWith({
      where: expect.objectContaining({
        departmentId: "dep-a",
        userId: "tech-1",
        status: { in: ["PENDING", "APPROVED"] },
      }),
      _count: true,
      _sum: { amount: true, vatAmount: true },
    });
    const amount = result.data.metrics.find((m) => m.id === "expenses.amount");
    expect(amount).toMatchObject({ masked: false, value: 123_450 });
  });

  it("maskerer utleggsbeløp når payrollAmounts er skjult og henter aldri summen", async () => {
    const matrix: FieldPolicyMatrix = {
      ...FIELD_POLICY_MATRIX,
      payrollAmounts: { ...FIELD_POLICY_MATRIX.payrollAmounts, OFFICE: "none" },
    };
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);

    const result = await runReport(actor(), {
      sections: ["expenses", "orders"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.prisma.expense.aggregate).not.toHaveBeenCalled();
    expect(mocks.prisma.expense.count).toHaveBeenCalled();
    const amount = result.data.metrics.find((m) => m.id === "expenses.amount");
    expect(amount).toEqual({
      id: "expenses.amount",
      section: "expenses",
      value: null,
      unit: "money",
      masked: true,
    });
    expect(JSON.stringify(result.data.metrics)).not.toContain("1234");
  });

  it("markerer utlegg utilgjengelig når fieldExpenses-modulen er av", async () => {
    mocks.moduleEnabled.mockResolvedValue(false);
    const result = await runReport(actor(), {
      sections: ["expenses"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.prisma.expense.aggregate).not.toHaveBeenCalled();
    expect(
      result.data.metrics.find((m) => m.id === "expenses.available")?.value,
    ).toBe(0);
  });
});

describe("eksport", () => {
  it("eksporterer CSV med sjekksum og revisjonslogg", async () => {
    const first = await exportReportCsv(actor(), {
      sections: ["revenue"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
      name: "Månedsrapport",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.fileName).toBe(
      "rapportbygger-Manedsrapport-2026-11-01-2026-11-30.csv",
    );
    expect(first.data.csv).toContain("1000.00");
    expect(first.data.rowCount).toBe(3);
    expect(first.data.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        actionCode: "report_definition.exported",
        metadata: expect.objectContaining({ format: "csv", rowCount: 3 }),
      }),
    );

    const second = await exportReportCsv(actor(), {
      sections: ["revenue"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
      name: "Månedsrapport",
    });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.data.checksum).toBe(first.data.checksum);
  });

  it("CSV-eksport lekker aldri maskerte beløp", async () => {
    const masked = redactProfitability(
      { id: "tech-1", role: "TECHNICIAN", isActive: true },
      summary(),
      {},
      FIELD_POLICY_MATRIX,
    );
    mocks.getProfitability.mockResolvedValue({ ok: true, data: masked });

    const result = await exportReportCsv(actor(), {
      sections: ["revenue", "costs", "margin"],
      filters: { from: "2026-11-01", to: "2026-11-30" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.csv).toContain("••••");
    expect(result.data.csv).not.toContain("1000.00");
    expect(result.data.csv).not.toContain("1500.00");
  });

  it("eksporterer PDF via react-pdf og logger formatet", async () => {
    mocks.prisma.reportDefinition.findUnique.mockResolvedValue(definitionRow());
    const result = await exportReportPdf(actor(), {
      definitionId: "def-1",
      locale: "en",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(mocks.prisma.reportDefinition.findUnique).toHaveBeenCalledWith({
      where: { id: "def-1" },
    });
    expect(mocks.renderReportBuilderPdf).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Månedsrapport" }),
      { locale: "en" },
    );
    expect(result.data.buffer.toString()).toBe("%PDF-1.4 test");
    expect(result.data.fileName).toMatch(/\.pdf$/);
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        actionCode: "report_definition.exported",
        metadata: expect.objectContaining({ format: "pdf", definitionId: "def-1" }),
      }),
    );
  });
});
