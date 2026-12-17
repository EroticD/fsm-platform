import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessUser } from "@/lib/access";

const mocks = vi.hoisted(() => ({
  prisma: {
    report: { findFirst: vi.fn() },
    reportRevision: { findMany: vi.fn(), findFirst: vi.fn() },
    workOrder: { findFirst: vi.fn() },
    user: { findMany: vi.fn() },
  },
  portalAccess: { resolve: vi.fn(), allows: vi.fn() },
  loadFieldPolicyMatrix: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("./portal-access", () => ({
  resolvePortalAccess: mocks.portalAccess.resolve,
  portalAccessAllows: mocks.portalAccess.allows,
}));
vi.mock("./field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));

import {
  getReportRevision,
  getReportRevisionForPdf,
  getWorkOrderRevisionOverview,
  listReportRevisions,
} from "./report-revisions";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

function actor(overrides: Partial<AccessUser> = {}): AccessUser {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.com",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: null,
    permissionsCustomized: false,
    roleDefinition: { permissions: ["reports.view"] },
    ...overrides,
  } as unknown as AccessUser;
}

const customer = () => actor({ role: "CUSTOMER", customerId: "cust-1" });

function reportRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rep1",
    workOrderId: "wo1",
    name: "Egen rapport",
    templateTitle: "Maltittel",
    requiresUnits: true,
    revision: 3,
    completedAt: new Date("2026-01-02T10:00:00Z"),
    isLocked: true,
    legalHold: false,
    deletedAt: null,
    workOrder: {
      id: "wo1",
      title: "Serviceoppdrag",
      orderNumber: "ORD-42",
      status: "COMPLETED",
      scheduledFor: new Date("2026-01-02T00:00:00Z"),
      customerId: "cust-1",
      departmentId: "dep-a",
      department: { isActive: true },
      deletedAt: null,
      customer: { name: "Kunde AS", deletedAt: null },
    },
    ...overrides,
  };
}

function revisionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rev1",
    reportId: "rep1",
    revision: 2,
    dataJson: JSON.stringify({ status: "AVVIK" }),
    unitsJson: JSON.stringify([
      {
        id: "u1",
        label: "Pumpe",
        serialNumber: "SN-1",
        location: "Kjeller",
        status: "AVVIK",
        answersJson: "{}",
        comment: null,
        sortOrder: 0,
      },
    ]),
    comments: null,
    templateTitle: "Maltittel",
    name: "Egen rapport",
    requiresUnits: true,
    completedAt: new Date("2026-01-02T10:00:00Z"),
    templateSnapshotJson: "[]",
    technicianSignatureUrl: "/uploads/tekniker.png",
    technicianName: "Kari",
    customerSignatureUrl: null,
    customerName: null,
    customerAcknowledgedAt: null,
    customerAcknowledgedBy: null,
    customerAcknowledgedComment: null,
    reason: "Rettet feil",
    createdById: "u2",
    createdAt: new Date("2026-01-03T10:00:00Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.reportRevision.findMany.mockResolvedValue([]);
  mocks.prisma.user.findMany.mockResolvedValue([
    { id: "u2", name: "Ola", email: "ola@example.com" },
  ]);
  mocks.loadFieldPolicyMatrix.mockResolvedValue(DEFAULT_FIELD_POLICY_MATRIX);
  mocks.portalAccess.resolve.mockResolvedValue({
    ok: true,
    data: {
      capabilities: {
        canBook: true,
        canViewDocuments: true,
        canViewContracts: true,
        canViewEquipment: true,
      },
    },
  });
  mocks.portalAccess.allows.mockReturnValue(true);
});

describe("listReportRevisions – tilgang", () => {
  it("lar en kunde lese revisjonene til sin egen rapport", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
    mocks.prisma.reportRevision.findMany.mockResolvedValue([revisionRow()]);

    const result = await listReportRevisions(customer(), "rep1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      id: "rev1",
      revision: 2,
      reason: "Rettet feil",
      actorName: "Ola",
      unitCount: 1,
      deviationCount: 1,
    });
  });

  it("nekter en kunde å lese en annen kundes rapport", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: {
          ...reportRow().workOrder,
          customerId: "cust-2",
        },
      }),
    );

    const result = await listReportRevisions(customer(), "rep1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
    expect(mocks.prisma.reportRevision.findMany).not.toHaveBeenCalled();
  });

  it("nekter ansatte uten reports.view", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());

    const result = await listReportRevisions(
      actor({ roleDefinition: { permissions: [] } as never }),
      "rep1",
    );

    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("nekter montører å lese revisjoner på kansellerte oppdrag", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: { ...reportRow().workOrder, status: "CANCELLED" },
      }),
    );

    const result = await listReportRevisions(
      actor({ role: "TECHNICIAN" }),
      "rep1",
    );

    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("lar ansatte lese revisjoner i egen avdeling", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());

    const result = await listReportRevisions(actor(), "rep1");

    expect(result.ok).toBe(true);
  });

  it("nekter revisjoner fra en annen avdeling uten reports.viewAllDepartments", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: { ...reportRow().workOrder, departmentId: "dep-b" },
      }),
    );

    const result = await listReportRevisions(actor(), "rep1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
    expect(mocks.prisma.reportRevision.findMany).not.toHaveBeenCalled();
  });

  it("lar ansatte med reports.viewAllDepartments lese en annen avdeling", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: { ...reportRow().workOrder, departmentId: "dep-b" },
      }),
    );

    const result = await listReportRevisions(
      actor({
        roleDefinition: {
          permissions: ["reports.view", "reports.viewAllDepartments"],
        },
      } as never),
      "rep1",
    );

    expect(result.ok).toBe(true);
  });

  it("lar administrator lese revisjoner i en annen avdeling", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: { ...reportRow().workOrder, departmentId: "dep-b" },
      }),
    );

    const result = await listReportRevisions(
      actor({ role: "ADMIN", roleDefinition: null } as never),
      "rep1",
    );

    expect(result.ok).toBe(true);
  });

  it("nekter revisjoner i en deaktivert avdeling", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: {
          ...reportRow().workOrder,
          department: { isActive: false },
        },
      }),
    );

    const result = await listReportRevisions(actor(), "rep1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
  });
});

describe("getReportRevision – øyeblikksbilde", () => {
  it("returnerer identitet, enheter og signaturer fra revisjonen", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());

    const result = await getReportRevision(customer(), "rep1", "rev1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.workOrder.orderNumber).toBe("ORD-42");
    expect(result.data.report.id).toBe("rep1");
    expect(result.data.units[0]).toMatchObject({
      label: "Pumpe",
      status: "AVVIK",
    });
    expect(result.data.technicianSignatureUrl).toBe("/uploads/tekniker.png");
  });

  it("returnerer not_found når revisjonen ikke hører til rapporten", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(null);

    const result = await getReportRevision(customer(), "rep1", "rev-annen");

    expect(result).toEqual({ ok: false, error: "not_found" });
  });

  it("nuller ut signatur-URL-er når feltpolicyen skjuler dem for USER", async () => {
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());

    const result = await getReportRevision(
      actor({
        role: "USER",
        roleDefinition: { permissions: ["reports.view"] } as never,
      }),
      "rep1",
      "rev1",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.technicianSignatureUrl).toBeNull();
    expect(result.data.customerSignatureUrl).toBeNull();
    expect(result.data.signaturesRedacted).toBe(true);
    expect(result.data.hasTechnicianSignature).toBe(false);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("følger avvikende matrise der OFFICE ikke ser signaturer", async () => {
    mocks.loadFieldPolicyMatrix.mockResolvedValue({
      ...DEFAULT_FIELD_POLICY_MATRIX,
      reportSignatures: {
        ...DEFAULT_FIELD_POLICY_MATRIX.reportSignatures,
        OFFICE: "none",
      },
    });
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());

    const result = await getReportRevision(actor(), "rep1", "rev1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.technicianSignatureUrl).toBeNull();
    expect(result.data.signaturesRedacted).toBe(true);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });
});

describe("getReportRevisionForPdf", () => {
  it("slår opp direkte på revisjons-id og respekterer kundetilknytningen", async () => {
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());

    const result = await getReportRevisionForPdf(customer(), "rev1");

    expect(result.ok).toBe(true);
    expect(mocks.prisma.report.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "rep1" }),
      }),
    );
  });

  it("avviser en annen kunde", async () => {
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: { ...reportRow().workOrder, customerId: "cust-2" },
      }),
    );

    const result = await getReportRevisionForPdf(customer(), "rev1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("avviser en mykt slettet kunde", async () => {
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());
    mocks.prisma.report.findFirst.mockResolvedValue(
      reportRow({
        workOrder: {
          ...reportRow().workOrder,
          customer: { name: "Kunde AS", deletedAt: new Date() },
        },
      }),
    );

    const result = await getReportRevisionForPdf(customer(), "rev1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("avviser revisjons-PDF når delegasjonen mangler dokumenttilgang", async () => {
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
    mocks.portalAccess.allows.mockReturnValue(false);

    const result = await getReportRevisionForPdf(customer(), "rev1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("maskerer signatur-URL-er for en viewer uten reportSignatures", async () => {
    mocks.loadFieldPolicyMatrix.mockResolvedValue({
      ...DEFAULT_FIELD_POLICY_MATRIX,
      reportSignatures: {
        ...DEFAULT_FIELD_POLICY_MATRIX.reportSignatures,
        CUSTOMER: "none",
      },
    });
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());

    const result = await getReportRevisionForPdf(customer(), "rev1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.technicianSignatureUrl).toBeNull();
    expect(result.data.customerSignatureUrl).toBeNull();
    expect(result.data.signaturesRedacted).toBe(true);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("lar CUSTOMER se signaturer på egen kunde med standardmatrisen", async () => {
    mocks.prisma.reportRevision.findFirst.mockResolvedValue(revisionRow());
    mocks.prisma.report.findFirst.mockResolvedValue(reportRow());

    const result = await getReportRevisionForPdf(customer(), "rev1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.technicianSignatureUrl).toBe("/uploads/tekniker.png");
    expect(result.data.signaturesRedacted).toBe(false);
  });
});

describe("getWorkOrderRevisionOverview", () => {
  it("grupperer alle rapporter på oppdraget med revisjonene sine", async () => {
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      title: "Serviceoppdrag",
      orderNumber: "ORD-42",
      status: "COMPLETED",
      scheduledFor: new Date("2026-01-02T00:00:00Z"),
      customerId: "cust-1",
      customer: { name: "Kunde AS", deletedAt: null },
      reports: [
        {
          ...reportRow(),
          id: "rep1",
          revisions: undefined,
        },
        {
          ...reportRow(),
          id: "rep2",
          name: "Andre rapport",
          revision: 0,
        },
      ],
    });
    mocks.prisma.reportRevision.findMany.mockResolvedValue([
      revisionRow(),
      revisionRow({ id: "rev2", reportId: "rep2", revision: 0 }),
    ]);

    const result = await getWorkOrderRevisionOverview(customer(), "wo1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.workOrder.orderNumber).toBe("ORD-42");
    expect(result.data.reports).toHaveLength(2);
    expect(result.data.reports[0].revisions[0].id).toBe("rev1");
  });

  it("nekter tilgang før noen rapporter leses", async () => {
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      title: "Serviceoppdrag",
      orderNumber: null,
      status: "COMPLETED",
      scheduledFor: null,
      customerId: "cust-2",
      customer: { name: "Annen kunde", deletedAt: null },
      reports: [],
    });

    const result = await getWorkOrderRevisionOverview(customer(), "wo1");

    expect(result).toEqual({ ok: false, error: "forbidden" });
    expect(mocks.prisma.reportRevision.findMany).not.toHaveBeenCalled();
  });

  it("skjuler signaturflagg i oversikten for en viewer uten reportSignatures", async () => {
    mocks.loadFieldPolicyMatrix.mockResolvedValue({
      ...DEFAULT_FIELD_POLICY_MATRIX,
      reportSignatures: {
        ...DEFAULT_FIELD_POLICY_MATRIX.reportSignatures,
        OFFICE: "none",
      },
    });
    mocks.prisma.workOrder.findFirst.mockResolvedValue({
      id: "wo1",
      title: "Serviceoppdrag",
      orderNumber: "ORD-42",
      status: "COMPLETED",
      scheduledFor: new Date("2026-01-02T00:00:00Z"),
      customerId: "cust-1",
      departmentId: "dep-a",
      department: { isActive: true },
      customer: { name: "Kunde AS", deletedAt: null },
      reports: [{ ...reportRow(), id: "rep1" }],
    });
    mocks.prisma.reportRevision.findMany.mockResolvedValue([revisionRow()]);

    const result = await getWorkOrderRevisionOverview(actor(), "wo1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.reports[0].revisions[0].hasTechnicianSignature).toBe(
      false,
    );
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });
});
