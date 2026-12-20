import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";
import { DEFAULT_FIELD_POLICY_MATRIX } from "@/lib/field-policy";
import { FIELD_GROUPS, type FieldPolicyMatrix } from "@/lib/field-rbac";

const mocks = vi.hoisted(() => ({
  prisma: {
    fieldPolicySetting: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
  auditStandalone: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({
  auditStandalone: mocks.auditStandalone,
}));

import {
  invalidateFieldPolicyCache,
  loadFieldPolicyMatrix,
  saveFieldPolicyMatrix,
} from "./field-policy";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "admin-1",
    name: "Admin",
    email: "admin@example.test",
    role: "ADMIN",
    isActive: true,
    departmentId: "dep-a",
    permissions: [],
    permissionsCustomized: false,
    roleDefinition: { permissions: [] },
    ...overrides,
  };
}

function customMatrix(): FieldPolicyMatrix {
  const matrix = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
  matrix.billingAmounts.TECHNICIAN = "full";
  matrix.billingAmounts.OFFICE = "none";
  return matrix;
}

beforeEach(() => {
  vi.clearAllMocks();
  invalidateFieldPolicyCache();
  mocks.prisma.fieldPolicySetting.findUnique.mockResolvedValue(null);
  mocks.prisma.fieldPolicySetting.upsert.mockResolvedValue({ id: "default" });
  mocks.auditStandalone.mockResolvedValue(undefined);
});

describe("loadFieldPolicyMatrix", () => {
  it("faller tilbake til standard når raden mangler", async () => {
    const matrix = await loadFieldPolicyMatrix();
    expect(matrix).toEqual(DEFAULT_FIELD_POLICY_MATRIX);
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledWith({
      where: { id: "default" },
    });
  });

  it("normaliserer lagret matrix med guardrails", async () => {
    mocks.prisma.fieldPolicySetting.findUnique.mockResolvedValue({
      id: "default",
      matrix: {
        billingAmounts: {
          TECHNICIAN: "full",
          ADMIN: "none",
          CUSTOMER: "full",
          OFFICE: "ugyldig",
        },
        ukjentGruppe: { ADMIN: "none" },
      },
    });

    const matrix = await loadFieldPolicyMatrix();
    expect(matrix.billingAmounts.TECHNICIAN).toBe("full");
    expect(matrix.billingAmounts.ADMIN).toBe("full");
    expect(matrix.billingAmounts.CUSTOMER).toBe("own");
    expect(matrix.billingAmounts.OFFICE).toBe("full");
    expect(Object.keys(matrix).sort()).toEqual([...FIELD_GROUPS].sort());
    expect(matrix.reportSignatures).toEqual(
      DEFAULT_FIELD_POLICY_MATRIX.reportSignatures,
    );
  });

  it("faller tilbake til standard ved databasefeil uten å cache feilen", async () => {
    mocks.prisma.fieldPolicySetting.findUnique.mockRejectedValueOnce(
      new Error("db nede"),
    );
    expect(await loadFieldPolicyMatrix()).toEqual(DEFAULT_FIELD_POLICY_MATRIX);

    mocks.prisma.fieldPolicySetting.findUnique.mockResolvedValue({
      id: "default",
      matrix: customMatrix(),
    });
    const recovered = await loadFieldPolicyMatrix();
    expect(recovered.billingAmounts.TECHNICIAN).toBe("full");
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledTimes(2);
  });

  it("cacher i 30 sekunder og kan invalideres", async () => {
    mocks.prisma.fieldPolicySetting.findUnique.mockResolvedValue({
      id: "default",
      matrix: customMatrix(),
    });

    const first = await loadFieldPolicyMatrix();
    const second = await loadFieldPolicyMatrix();
    expect(first).toEqual(second);
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledTimes(1);

    // Mutasjon av svaret må ikke påvirke cachen.
    first.billingAmounts.TECHNICIAN = "none";
    expect((await loadFieldPolicyMatrix()).billingAmounts.TECHNICIAN).toBe(
      "full",
    );

    invalidateFieldPolicyCache();
    await loadFieldPolicyMatrix();
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledTimes(2);
  });
});

describe("saveFieldPolicyMatrix – tilgang", () => {
  it("avviser inaktiv, manglende aktør og roller uten settings.manage", async () => {
    for (const candidate of [
      null,
      undefined,
      actor({ role: "ADMIN", isActive: false }),
      actor({ role: "TECHNICIAN" }),
      actor({ role: "OFFICE", isActive: false }),
      actor({ role: "USER" }),
    ]) {
      const result = await saveFieldPolicyMatrix(candidate, customMatrix());
      expect(result).toEqual({ ok: false, reason: "forbidden" });
    }
    expect(mocks.prisma.fieldPolicySetting.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.fieldPolicySetting.upsert).not.toHaveBeenCalled();
    expect(mocks.auditStandalone).not.toHaveBeenCalled();
  });

  it("godtar aktiv administrator og aktiv bruker med settings.manage", async () => {
    expect(
      (await saveFieldPolicyMatrix(actor(), customMatrix())).ok,
    ).toBe(true);
    expect(
      (
        await saveFieldPolicyMatrix(
          actor({
            id: "office-1",
            role: "OFFICE",
            name: "Kontor",
            permissions: ["settings.manage"],
          }),
          customMatrix(),
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await saveFieldPolicyMatrix(
          actor({
            id: "custom-1",
            role: "USER",
            permissionsCustomized: true,
            permissions: ["settings.manage"],
          }),
          customMatrix(),
        )
      ).ok,
    ).toBe(true);
    expect(mocks.prisma.fieldPolicySetting.upsert).toHaveBeenCalledTimes(3);
  });
});

describe("saveFieldPolicyMatrix – guardrails, revisjon og cache", () => {
  it("normaliserer før upsert og tvinger guardrails", async () => {
    const input = {
      billingAmounts: {
        TECHNICIAN: "full",
        CUSTOMER: "full",
        ADMIN: "none",
      },
      reportSignatures: { USER: "full", OFFICE: "ugyldig" },
      customerContact: { CUSTOMER: "full" },
    };

    const result = await saveFieldPolicyMatrix(actor(), input);
    expect(result.ok).toBe(true);
    expect(mocks.prisma.fieldPolicySetting.upsert).toHaveBeenCalledTimes(1);

    const call = mocks.prisma.fieldPolicySetting.upsert.mock.calls[0][0];
    expect(call.where).toEqual({ id: "default" });
    expect(call.create.id).toBe("default");
    expect(call.create.updatedById).toBe("admin-1");
    expect(call.update.updatedById).toBe("admin-1");

    const stored = call.update.matrix as FieldPolicyMatrix;
    expect(stored.billingAmounts.TECHNICIAN).toBe("full");
    expect(stored.billingAmounts.CUSTOMER).toBe("own");
    expect(stored.billingAmounts.ADMIN).toBe("full");
    expect(stored.reportSignatures.USER).toBe("own");
    expect(stored.reportSignatures.OFFICE).toBe("full");
    expect(stored.customerContact.CUSTOMER).toBe("full");
    expect(stored.payrollAmounts).toEqual(
      DEFAULT_FIELD_POLICY_MATRIX.payrollAmounts,
    );
  });

  it("auditerer bare endrede grupper med før/etter og riktig aktør", async () => {
    const input = customMatrix();
    input.payrollAmounts.TECHNICIAN = "none";

    const result = await saveFieldPolicyMatrix(
      actor({ id: "admin-2", name: "Ola", email: "ola@example.test" }),
      input,
    );
    expect(result.ok).toBe(true);

    expect(mocks.auditStandalone).toHaveBeenCalledTimes(1);
    const entry = mocks.auditStandalone.mock.calls[0][0];
    expect(entry).toMatchObject({
      entityType: "FieldPolicySetting",
      entityId: "default",
      actionCode: "settings.fieldPolicy.updated",
      actor: {
        id: "admin-2",
        name: "Ola",
        email: "ola@example.test",
        departmentId: "dep-a",
      },
    });
    expect(Object.keys(entry.metadata.before).sort()).toEqual([
      "billingAmounts",
      "payrollAmounts",
    ]);
    expect(Object.keys(entry.metadata.after).sort()).toEqual([
      "billingAmounts",
      "payrollAmounts",
    ]);
    expect(entry.metadata.before.billingAmounts.TECHNICIAN).toBe("none");
    expect(entry.metadata.after.billingAmounts.TECHNICIAN).toBe("full");
    expect(entry.metadata.before.payrollAmounts.TECHNICIAN).toBe("own");
    expect(entry.metadata.after.payrollAmounts.TECHNICIAN).toBe("none");
    expect(entry.metadata.before).not.toHaveProperty("customerContact");
    expect(entry.metadata.after).not.toHaveProperty("reportSignatures");
  });

  it("lagrer også når ingenting er endret, med tom diff", async () => {
    const result = await saveFieldPolicyMatrix(actor(), DEFAULT_FIELD_POLICY_MATRIX);
    expect(result.ok).toBe(true);
    expect(mocks.prisma.fieldPolicySetting.upsert).toHaveBeenCalledTimes(1);
    const entry = mocks.auditStandalone.mock.calls[0][0];
    expect(entry.metadata).toEqual({ before: {}, after: {} });
  });

  it("sammenligner mot lagret rad og tømmer cachen etter lagring", async () => {
    const stored = customMatrix();
    mocks.prisma.fieldPolicySetting.findUnique.mockResolvedValue({
      id: "default",
      matrix: stored,
    });

    const loaded = await loadFieldPolicyMatrix();
    expect(loaded.billingAmounts.TECHNICIAN).toBe("full");
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledTimes(1);

    const next = structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
    next.billingAmounts.OFFICE = "own";
    const saved = await saveFieldPolicyMatrix(actor(), next);
    expect(saved.ok).toBe(true);
    // Lagringen leser eksisterende rad for diff.
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledTimes(2);
    const entry = mocks.auditStandalone.mock.calls[0][0];
    expect(Object.keys(entry.metadata.before)).toEqual(["billingAmounts"]);
    expect(entry.metadata.before.billingAmounts.OFFICE).toBe("none");
    expect(entry.metadata.after.billingAmounts.OFFICE).toBe("own");

    mocks.prisma.fieldPolicySetting.findUnique.mockResolvedValue({
      id: "default",
      matrix: next,
    });
    const reloaded = await loadFieldPolicyMatrix();
    expect(reloaded.billingAmounts.OFFICE).toBe("own");
    expect(mocks.prisma.fieldPolicySetting.findUnique).toHaveBeenCalledTimes(3);
  });
});
