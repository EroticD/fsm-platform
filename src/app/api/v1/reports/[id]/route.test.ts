import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "@/server/actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

const mocks = vi.hoisted(() => ({
  authenticate: vi.fn(),
  loadFieldPolicyMatrix: vi.fn(),
  prisma: {
    report: {
      findFirst: vi.fn(),
    },
  },
}));

vi.mock("@/lib/api-auth", () => ({
  authenticateApiRequest: mocks.authenticate,
}));
vi.mock("@/server/field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));
vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));

import { GET } from "./route";

function actor(overrides: Record<string, unknown> = {}): ServiceActor {
  return {
    id: "user-1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: ["reports.view"],
    permissionsCustomized: true,
    roleDefinition: { permissions: ["reports.view"] },
    ...overrides,
  } as ServiceActor;
}

function reportRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rep-1",
    name: "Sjekkliste",
    reportNumber: "R-100",
    templateTitle: "Service",
    templateCategory: null,
    hmsType: null,
    requiresUnits: false,
    comments: null,
    completedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    isLocked: false,
    lockedAt: null,
    lockedByName: null,
    revision: 1,
    legalHold: false,
    technicianSignatureUrl: "/uploads/tech-sig.png",
    customerSignatureUrl: "/uploads/customer-sig.png",
    technicianName: "Ola",
    customerName: "Kunde",
    customerAcknowledgedAt: null,
    customerAcknowledgedBy: null,
    customerAcknowledgedComment: null,
    dataJson: {},
    workOrder: {
      id: "wo-1",
      title: "Service",
      orderNumber: "O-1",
      status: "COMPLETED",
      customerId: "cust-1",
      departmentId: "dep-a",
      customer: { id: "cust-1", name: "Acme AS" },
      department: { id: "dep-a", name: "Øst" },
    },
    units: [],
    ...overrides,
  };
}

function request() {
  return new Request("http://localhost/api/v1/reports/rep-1");
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authenticate.mockResolvedValue({
    ok: true as const,
    actor: actor(),
    apiKeyId: "key-1",
  });
  mocks.loadFieldPolicyMatrix.mockResolvedValue(
    structuredClone(DEFAULT_FIELD_POLICY_MATRIX),
  );
  mocks.prisma.report.findFirst.mockResolvedValue(reportRow());
});

describe("GET /api/v1/reports/[id]", () => {
  it("viser signaturlenkene med standardmatrisen", async () => {
    const response = await GET(request(), params("rep-1"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.signatures.technician.url).toBe("/uploads/tech-sig.png");
    expect(body.data.signatures.customer.url).toBe(
      "/uploads/customer-sig.png",
    );
  });

  it("skjuler signaturlenkene når den lagrede matrisen sier «none»", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.reportSignatures.OFFICE = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);

    const response = await GET(request(), params("rep-1"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data.signatures.technician.url).toBeNull();
    expect(body.data.signatures.customer.url).toBeNull();
    expect(body.data.redactedFields).toEqual([
      "signatures.technician.url",
      "signatures.customer.url",
    ]);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });
});
