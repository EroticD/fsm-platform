import { describe, expect, it } from "vitest";
import {
  DEFAULT_FIELD_POLICY_MATRIX,
  hasFieldPolicyOverride,
  normalizeFieldPolicyMatrix,
} from "./field-policy";
import { FIELD_GROUPS, FIELD_POLICY_MATRIX } from "./field-rbac";

function cloneDefault() {
  return structuredClone(DEFAULT_FIELD_POLICY_MATRIX);
}

describe("DEFAULT_FIELD_POLICY_MATRIX", () => {
  it("er lik standardmatrisen i field-rbac og kan ikke deles ved mutasjon", () => {
    expect(DEFAULT_FIELD_POLICY_MATRIX).toEqual(FIELD_POLICY_MATRIX);
    const normalized = normalizeFieldPolicyMatrix(null);
    normalized.billingAmounts.TECHNICIAN = "full";
    expect(DEFAULT_FIELD_POLICY_MATRIX.billingAmounts.TECHNICIAN).toBe("none");
  });
});

describe("normalizeFieldPolicyMatrix – fallback og ukjente verdier", () => {
  it("gir standardmatrisen for tom, ugyldig eller ikke-objekt input", () => {
    for (const input of [undefined, null, "tekst", 42, true, []]) {
      expect(normalizeFieldPolicyMatrix(input)).toEqual(
        DEFAULT_FIELD_POLICY_MATRIX,
      );
    }
  });

  it("bevarer gyldige celler og faller tilbake per celle ellers", () => {
    const normalized = normalizeFieldPolicyMatrix({
      billingAmounts: {
        TECHNICIAN: "full",
        OFFICE: "ugyldig",
        ADMIN: null,
        SUPERUSER: "full",
      },
      ukjentGruppe: { ADMIN: "none" },
    });

    expect(normalized.billingAmounts).toEqual({
      ...DEFAULT_FIELD_POLICY_MATRIX.billingAmounts,
      TECHNICIAN: "full",
      OFFICE: "full",
    });
    expect(normalized.reportSignatures).toEqual(
      DEFAULT_FIELD_POLICY_MATRIX.reportSignatures,
    );
    expect(Object.keys(normalized).sort()).toEqual([...FIELD_GROUPS].sort());
    expect(normalized).not.toHaveProperty("ukjentGruppe");
    expect(normalized.billingAmounts).not.toHaveProperty("SUPERUSER");
  });

  it("avviser grupper som ikke er objekter", () => {
    const normalized = normalizeFieldPolicyMatrix({
      billingAmounts: null,
      payrollAmounts: ["full", "own", "none"],
    });
    expect(normalized).toEqual(DEFAULT_FIELD_POLICY_MATRIX);
  });
});

describe("normalizeFieldPolicyMatrix – guardrails", () => {
  it("låser ADMIN til full for alle grupper", () => {
    const input = cloneDefault();
    for (const group of FIELD_GROUPS) {
      input[group].ADMIN = "none";
    }
    const normalized = normalizeFieldPolicyMatrix(input);
    for (const group of FIELD_GROUPS) {
      expect(normalized[group].ADMIN).toBe("full");
    }
  });

  it("tillater egne verdier for OFFICE og TECHNICIAN", () => {
    const input = cloneDefault();
    input.billingAmounts.OFFICE = "none";
    input.billingAmounts.TECHNICIAN = "full";
    input.reportSignatures.TECHNICIAN = "own";
    input.payrollAmounts.OFFICE = "own";
    const normalized = normalizeFieldPolicyMatrix(input);

    expect(normalized.billingAmounts.OFFICE).toBe("none");
    expect(normalized.billingAmounts.TECHNICIAN).toBe("full");
    expect(normalized.reportSignatures.TECHNICIAN).toBe("own");
    expect(normalized.payrollAmounts.OFFICE).toBe("own");
  });

  it("begrenser CUSTOMER og USER til «own» der standarden er lavere", () => {
    const input = cloneDefault();
    input.billingAmounts.CUSTOMER = "full";
    input.reportSignatures.CUSTOMER = "full";
    input.payrollAmounts.CUSTOMER = "full";
    input.billingAmounts.USER = "full";
    input.reportSignatures.USER = "full";
    input.payrollAmounts.USER = "full";

    const normalized = normalizeFieldPolicyMatrix(input);
    expect(normalized.billingAmounts.CUSTOMER).toBe("own");
    expect(normalized.reportSignatures.CUSTOMER).toBe("own");
    expect(normalized.payrollAmounts.CUSTOMER).toBe("own");
    expect(normalized.billingAmounts.USER).toBe("own");
    expect(normalized.reportSignatures.USER).toBe("own");
    expect(normalized.payrollAmounts.USER).toBe("own");
  });

  it("bevarer «full» for customerContact, som ikke feltmaskeres i v1", () => {
    // customerContact har full som standard for alle roller fordi tilgangen
    // styres av kundescopingen. Normalisering må ikke endre den standarden.
    const normalized = normalizeFieldPolicyMatrix({
      customerContact: { CUSTOMER: "full", USER: "full" },
    });
    expect(normalized.customerContact.CUSTOMER).toBe("full");
    expect(normalized.customerContact.USER).toBe("full");

    // Lavere nivåer for CUSTOMER/USER er fortsatt lov.
    const lower = normalizeFieldPolicyMatrix({
      customerContact: { CUSTOMER: "own", USER: "none" },
    });
    expect(lower.customerContact.CUSTOMER).toBe("own");
    expect(lower.customerContact.USER).toBe("none");
  });

  it("avviser ugyldige nivåer og beholder bare full, own eller none", () => {
    const normalized = normalizeFieldPolicyMatrix({
      payrollAmounts: {
        TECHNICIAN: "admin",
        OFFICE: "egne",
      },
    });
    expect(normalized.payrollAmounts.TECHNICIAN).toBe("own");
    expect(normalized.payrollAmounts.OFFICE).toBe("full");
  });
});

describe("hasFieldPolicyOverride", () => {
  it("er false for standarden, tom input og verdier som faller tilbake", () => {
    expect(hasFieldPolicyOverride(DEFAULT_FIELD_POLICY_MATRIX)).toBe(false);
    expect(hasFieldPolicyOverride(FIELD_POLICY_MATRIX)).toBe(false);
    expect(hasFieldPolicyOverride(null)).toBe(false);
    expect(
      hasFieldPolicyOverride({
        billingAmounts: { TECHNICIAN: "ugyldig", ADMIN: "none" },
        customerContact: { CUSTOMER: "full", USER: "full" },
      }),
    ).toBe(false);
  });

  it("er true når en enkelt gyldig celle avviker fra standarden", () => {
    const input = cloneDefault();
    input.billingAmounts.TECHNICIAN = "full";
    expect(hasFieldPolicyOverride(input)).toBe(true);

    const tighter = cloneDefault();
    tighter.customerContact.OFFICE = "none";
    expect(hasFieldPolicyOverride(tighter)).toBe(true);
  });
});
