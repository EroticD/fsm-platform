import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  saveFieldPolicyMatrix: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock("@/server/field-policy", () => ({
  saveFieldPolicyMatrix: mocks.saveFieldPolicyMatrix,
}));
vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

import { FIELD_GROUPS, FIELD_ROLES } from "@/lib/field-rbac";
import { saveFieldPolicyAction } from "@/app/innstillinger/field-policy-actions";

const actor = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
};

function formData(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const group of FIELD_GROUPS) {
    for (const role of FIELD_ROLES) {
      form.set(
        `level.${group}.${role}`,
        overrides[`${group}.${role}`] ?? "none",
      );
    }
  }
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(actor);
  mocks.saveFieldPolicyMatrix.mockResolvedValue({ ok: true, data: undefined });
});

describe("saveFieldPolicyAction", () => {
  it("avviser en økt uten innlogget aktør uten å lagre", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    const result = await saveFieldPolicyAction({ status: "idle" }, formData());

    expect(result).toEqual({ status: "error", reason: "forbidden" });
    expect(mocks.saveFieldPolicyMatrix).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("videresender aktøren og den parsed matrisen til saveFieldPolicyMatrix", async () => {
    await saveFieldPolicyAction(
      { status: "idle" },
      formData({ "billingAmounts.TECHNICIAN": "own" }),
    );

    expect(mocks.saveFieldPolicyMatrix).toHaveBeenCalledTimes(1);
    const [receivedActor, receivedMatrix] =
      mocks.saveFieldPolicyMatrix.mock.calls[0];
    expect(receivedActor).toBe(actor);
    expect(receivedMatrix).toMatchObject({
      customerContact: { ADMIN: "none", OFFICE: "none" },
      billingAmounts: { TECHNICIAN: "own" },
    });
    expect(
      (receivedMatrix as Record<string, Record<string, string>>).payrollAmounts
        .USER,
    ).toBe("none");
  });

  it("revaliderer /innstillinger og returnerer lagret ved suksess", async () => {
    const result = await saveFieldPolicyAction({ status: "idle" }, formData());

    expect(result).toEqual({ status: "saved" });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/innstillinger");
  });

  it("returnerer feilårsaken og revaliderer ikke når tjenesten nekter", async () => {
    mocks.saveFieldPolicyMatrix.mockResolvedValue({
      ok: false,
      reason: "forbidden",
    });

    const result = await saveFieldPolicyAction({ status: "idle" }, formData());

    expect(result).toEqual({ status: "error", reason: "forbidden" });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
