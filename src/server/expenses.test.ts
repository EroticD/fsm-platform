import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    mileageTrip: { findMany: vi.fn() },
    expense: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
  requireModule: vi.fn(),
  loadFieldPolicyMatrix: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/modules", () => ({ requireModule: mocks.requireModule }));
vi.mock("@/server/field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));

import { listApprovalQueue, listMyExpenses } from "./expenses";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "tech-1",
    name: "Ola Montør",
    email: "ola@example.test",
    role: "TECHNICIAN",
    isActive: true,
    departmentId: "dep-a",
    permissions: [],
    permissionsCustomized: false,
    roleDefinition: null,
    ...overrides,
  };
}

const created = new Date("2026-11-02T10:00:00.000Z");

function tripRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "trip-1",
    userId: "tech-1",
    date: new Date("2026-11-02T00:00:00.000Z"),
    fromAddress: "A",
    toAddress: "B",
    km: "10.00",
    rate: "3.5000",
    amount: "35.00",
    purpose: null,
    status: "PENDING",
    workOrderId: null,
    visitId: null,
    rejectionReason: null,
    createdAt: created,
    ...overrides,
  };
}

function expenseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "expense-1",
    userId: "tech-1",
    date: new Date("2026-11-02T00:00:00.000Z"),
    category: "Parkering",
    description: null,
    amount: "100.00",
    vatAmount: "25.00",
    status: "APPROVED",
    workOrderId: null,
    receiptUrl: null,
    documentId: null,
    rejectionReason: null,
    createdAt: created,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModule.mockResolvedValue(true);
  mocks.loadFieldPolicyMatrix.mockResolvedValue(DEFAULT_FIELD_POLICY_MATRIX);
  mocks.prisma.mileageTrip.findMany.mockResolvedValue([tripRow()]);
  mocks.prisma.expense.findMany.mockResolvedValue([expenseRow()]);
  mocks.prisma.user.findMany.mockResolvedValue([
    { id: "tech-1", name: "Ola Montør", email: "ola@example.test" },
  ]);
});

describe("listMyExpenses – feltpolicy", () => {
  it("lar montør se egne beløp og egne totalsummer", async () => {
    const result = await listMyExpenses(actor());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.trips[0].amount).toBe(35);
    expect(result.data.trips[0].rate).toBe(3.5);
    expect(result.data.trips[0].redactedFields).toBeUndefined();
    expect(result.data.expenses[0].amount).toBe(100);
    expect(result.data.expenses[0].vatAmount).toBe(25);
    expect(result.data.totals).toEqual({
      pendingAmount: 35,
      approvedAmount: 100,
      tripKm: 0,
    });
  });

  it("maskerer rader og totalsummer for USER uten payrollAmounts", async () => {
    const user = actor({
      id: "user-1",
      role: "USER",
      permissions: ["workorders.view"],
      permissionsCustomized: true,
      roleDefinition: { permissions: [] },
    });
    mocks.prisma.mileageTrip.findMany.mockResolvedValue([
      tripRow({ userId: "user-1" }),
    ]);
    mocks.prisma.expense.findMany.mockResolvedValue([
      expenseRow({ userId: "user-1" }),
    ]);

    const result = await listMyExpenses(user);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.trips[0].amount).toBeNull();
    expect(result.data.trips[0].rate).toBeNull();
    expect(result.data.trips[0].redactedFields).toEqual(
      expect.arrayContaining(["amount", "rate"]),
    );
    expect(result.data.expenses[0].amount).toBeNull();
    expect(result.data.expenses[0].vatAmount).toBeNull();
    expect(result.data.expenses[0].redactedFields).toEqual(
      expect.arrayContaining(["amount", "vatAmount"]),
    );
    expect(result.data.totals.pendingAmount).toBeNull();
    expect(result.data.totals.approvedAmount).toBeNull();
    expect(result.data.totals.redactedFields).toEqual([
      "pendingAmount",
      "approvedAmount",
    ]);
  });

  it("følger redigert matrise der TECHNICIAN mangler payrollAmounts", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.payrollAmounts.TECHNICIAN = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);

    const result = await listMyExpenses(actor());

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.trips[0].amount).toBeNull();
    expect(result.data.expenses[0].vatAmount).toBeNull();
    expect(result.data.totals.pendingAmount).toBeNull();
    expect(result.data.totals.approvedAmount).toBeNull();
  });
});

describe("requirePayrollAmounts – lagret matrise", () => {
  it("avviser godkjeningskøen når OFFICE mangler payrollAmounts", async () => {
    const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    matrix.payrollAmounts.OFFICE = "none";
    mocks.loadFieldPolicyMatrix.mockResolvedValue(matrix);

    const result = await listApprovalQueue(
      actor({ id: "office-1", role: "OFFICE" }),
      { status: "PENDING" },
    );

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.mileageTrip.findMany).not.toHaveBeenCalled();
  });

  it("slipper OFFICE gjennom med standardmatrisen", async () => {
    const result = await listApprovalQueue(
      actor({ id: "office-1", role: "OFFICE" }),
      { status: "PENDING" },
    );

    expect(result.ok).toBe(true);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalled();
  });
});
