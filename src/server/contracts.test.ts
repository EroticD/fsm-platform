import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";

const mocks = vi.hoisted(() => ({
  prisma: {
    contract: { findFirst: vi.fn() },
  },
  loadFieldPolicyMatrix: vi.fn(),
  renderContractPdf: vi.fn(
    async (_contract: unknown, _locale?: string) => Buffer.from("%PDF-1.7"),
  ),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("./field-policy", () => ({
  loadFieldPolicyMatrix: mocks.loadFieldPolicyMatrix,
}));
vi.mock("@/lib/contract-pdf", () => ({
  renderContractPdf: mocks.renderContractPdf,
}));

import { getContract, getContractPdf } from "./contracts";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "u1",
    name: "Kari",
    email: "kari@example.test",
    role: "OFFICE",
    isActive: true,
    departmentId: "dep-a",
    customerId: null,
    permissions: null,
    permissionsCustomized: false,
    roleDefinition: { permissions: ["contracts.view"] },
    ...overrides,
  };
}

function contractRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1",
    customerId: "cust-1",
    title: "Årlig service",
    contractNumber: "A-100",
    status: "ACTIVE",
    startDate: new Date("2026-01-01T00:00:00.000Z"),
    endDate: new Date("2026-12-31T00:00:00.000Z"),
    nextServiceDate: new Date("2026-12-01T00:00:00.000Z"),
    intervalMonths: 12,
    renewalMode: "AUTO",
    noticeDays: 30,
    indexationPercent: null,
    isActive: true,
    departmentId: "dep-a",
    customer: {
      id: "cust-1",
      name: "Acme AS",
      customerNumber: "K-100",
      orgNumber: "999888777",
      address: "Gate 1",
      postalCode: "0100",
      city: "Oslo",
      phone: "12345678",
      email: "post@acme.test",
    },
    department: { id: "dep-a", name: "Øst" },
    contact: null,
    template: null,
    slaPolicy: null,
    priceList: {
      id: "pl1",
      name: "Standard",
      items: [
        {
          id: "item-1",
          code: "SVC",
          label: "Service",
          unit: "stk",
          amount: 1250,
        },
      ],
    },
    lines: [],
    workOrders: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.loadFieldPolicyMatrix.mockResolvedValue(DEFAULT_FIELD_POLICY_MATRIX);
  mocks.prisma.contract.findFirst.mockResolvedValue(contractRow());
  mocks.renderContractPdf.mockResolvedValue(Buffer.from("%PDF-1.7"));
});

describe("getContract – feltpolicy for prislistebeløp", () => {
  it("lar OFFICE se prislistebeløp med standardmatrisen", async () => {
    const result = await getContract(actor(), "c1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.contract.priceList?.items[0].amount).toBe(1250);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("fjerner priceList og markerer feltet for TECHNICIAN uten billingAmounts", async () => {
    const result = await getContract(
      actor({ role: "TECHNICIAN" }),
      "c1",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.contract.priceList).toBeNull();
    expect(
      (result.data.contract as { redactedFields?: string[] }).redactedFields,
    ).toEqual(["priceList"]);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("følger en avvikende matrise der TECHNICIAN har billingAmounts full", async () => {
    mocks.loadFieldPolicyMatrix.mockResolvedValue({
      ...DEFAULT_FIELD_POLICY_MATRIX,
      billingAmounts: {
        ...DEFAULT_FIELD_POLICY_MATRIX.billingAmounts,
        TECHNICIAN: "full",
      },
    });

    const result = await getContract(actor({ role: "TECHNICIAN" }), "c1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.contract.priceList?.items[0].amount).toBe(1250);
    expect(mocks.loadFieldPolicyMatrix).toHaveBeenCalledTimes(1);
  });

  it("følger en avvikende matrise der OFFICE er satt til ingen billingAmounts", async () => {
    mocks.loadFieldPolicyMatrix.mockResolvedValue({
      ...DEFAULT_FIELD_POLICY_MATRIX,
      billingAmounts: {
        ...DEFAULT_FIELD_POLICY_MATRIX.billingAmounts,
        OFFICE: "none",
      },
    });

    const result = await getContract(actor(), "c1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.contract.priceList).toBeNull();
    expect(
      (result.data.contract as { redactedFields?: string[] }).redactedFields,
    ).toEqual(["priceList"]);
  });

  it("lar CUSTOMER se beløp på egen avtale med standardmatrisen", async () => {
    const result = await getContract(
      actor({
        role: "CUSTOMER",
        customerId: "cust-1",
        permissionsCustomized: true,
        permissions: ["contracts.view"],
        departmentId: null,
      }),
      "c1",
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.contract.priceList?.items[0].amount).toBe(1250);
  });
});

describe("getContractPdf – maskert prisliste", () => {
  it("sender maskert avtale til PDF-rendering for TECHNICIAN", async () => {
    const result = await getContractPdf(actor({ role: "TECHNICIAN" }), "c1");

    expect(result.ok).toBe(true);
    expect(mocks.renderContractPdf).toHaveBeenCalledTimes(1);
    const rendered = mocks.renderContractPdf.mock.calls[0][0] as {
      priceList: unknown;
      redactedFields?: string[];
    };
    expect(rendered.priceList).toBeNull();
    expect(rendered.redactedFields).toEqual(["priceList"]);
  });

  it("sender full avtale med prisliste til PDF for CUSTOMER på egen avtale", async () => {
    const result = await getContractPdf(
      actor({
        role: "CUSTOMER",
        customerId: "cust-1",
        permissionsCustomized: true,
        permissions: ["contracts.view"],
        departmentId: null,
      }),
      "c1",
    );

    expect(result.ok).toBe(true);
    const rendered = mocks.renderContractPdf.mock.calls[0][0] as {
      priceList: { items: Array<{ amount: number }> } | null;
    };
    expect(rendered.priceList?.items[0].amount).toBe(1250);
  });
});
