import { describe, expect, it } from "vitest";
import {
  BILLING_AMOUNT_FIELDS,
  CUSTOMER_CONTACT_FIELDS,
  FIELD_GROUPS,
  FIELD_PERMISSION_KEYS,
  FIELD_POLICY_MATRIX,
  PAYROLL_AMOUNT_FIELDS,
  REPORT_SIGNATURE_FIELDS,
  canSeeField,
  fieldAccess,
  maskEmail,
  maskPhone,
  redactRecord,
  redactRecords,
  type FieldAccessLevel,
  type FieldGroup,
  type FieldPolicyActor,
  type FieldPolicyMatrix,
  type FieldRole,
} from "./field-rbac";

function matrix(
  overrides: Partial<Record<FieldGroup, Partial<Record<FieldRole, FieldAccessLevel>>>> = {},
): FieldPolicyMatrix {
  const result = structuredClone(FIELD_POLICY_MATRIX) as FieldPolicyMatrix;
  for (const [group, row] of Object.entries(overrides)) {
    if (!row) continue;
    Object.assign(result[group as FieldGroup], row);
  }
  return result;
}

function actor(overrides: Partial<FieldPolicyActor> = {}): FieldPolicyActor {
  return {
    id: "u1",
    role: "TECHNICIAN",
    isActive: true,
    customerId: null,
    permissions: [],
    permissionsCustomized: false,
    ...overrides,
  };
}

describe("fieldAccess – policy matrix", () => {
  it("ADMIN og OFFICE beholder full tilgang til alle feltgrupper", () => {
    for (const role of ["ADMIN", "OFFICE"]) {
      for (const group of FIELD_GROUPS) {
        expect(
          fieldAccess(actor({ role }), group, {
            ownerId: "someone-else",
            customerId: "c1",
          }),
        ).toEqual({ level: "full", masked: false, source: "role" });
      }
    }
  });

  it("montør ser kundekontakt, men ikke fakturabeløp", () => {
    // Kontaktopplysninger er intern arbeidsinformasjon: montøren trenger
    // telefon og e-post for å gjøre jobben. Fakturabeløp er fortsatt skjult.
    expect(
      fieldAccess(actor(), "customerContact", { customerId: "c1" }),
    ).toEqual({ level: "full", masked: false, source: "role" });
    expect(
      fieldAccess(actor(), "billingAmounts", { customerId: "c1" }).masked,
    ).toBe(true);
  });

  it("egendefinert rolle med kundetilgang ser kontaktinfo uten maskering", () => {
    // Produksjonsfeilen: en egendefinert rolle har base USER. Matrisen ga
    // «none», så kontoret fikk maskert telefon/e-post selv med customers.view.
    const customView = actor({
      role: "USER",
      permissionsCustomized: true,
      permissions: ["customers.view"],
    });
    expect(fieldAccess(customView, "customerContact", { customerId: "c1" })).toEqual(
      { level: "full", masked: false, source: "role" },
    );

    // Rollemalen kan også gi rettighetene uten en tilpasset liste.
    const customManage = actor({
      role: "USER",
      permissionsCustomized: false,
      permissions: [],
      roleDefinition: { permissions: ["customers.view", "customers.manage"] },
    });
    expect(
      fieldAccess(customManage, "customerContact", { customerId: "c1" }).masked,
    ).toBe(false);
  });

  it("montør ser egne lønnsbeløp, men ikke andres", () => {
    expect(
      fieldAccess(actor({ id: "u1" }), "payrollAmounts", { ownerId: "u1" }),
    ).toEqual({ level: "full", masked: false, source: "scope" });
    expect(
      fieldAccess(actor({ id: "u1" }), "payrollAmounts", { ownerId: "u2" })
        .masked,
    ).toBe(true);
  });

  it("kundeportalen ser kontaktinfo, men bare egne fakturafelt", () => {
    const customer = actor({ role: "CUSTOMER", customerId: "c1", id: "cu1" });
    expect(
      fieldAccess(customer, "customerContact", { customerId: "c1" }).masked,
    ).toBe(false);
    // Kontaktinfo er ikke feltmaskert: portalen får aldri rader fra andre
    // kunder fordi spørringene er scopet til egen customerId.
    expect(
      fieldAccess(customer, "customerContact", { customerId: "c2" }).masked,
    ).toBe(false);
    expect(
      fieldAccess(customer, "billingAmounts", { customerId: "c2" }).masked,
    ).toBe(true);
    expect(
      fieldAccess(customer, "payrollAmounts", { ownerId: "cu1" }).masked,
    ).toBe(true);
  });

  it("alle roller ser kontaktinfo uten maskering", () => {
    for (const role of ["ADMIN", "OFFICE", "TECHNICIAN", "USER", "CUSTOMER"]) {
      expect(
        fieldAccess(actor({ role }), "customerContact", { customerId: "c1" }),
      ).toEqual({ level: "full", masked: false, source: "role" });
    }
  });

  it("USER får ikke beløp, og inaktive kontoer får ingenting", () => {
    expect(fieldAccess(actor({ role: "USER" }), "billingAmounts").masked).toBe(
      true,
    );
    expect(
      fieldAccess(actor({ isActive: false }), "billingAmounts").masked,
    ).toBe(true);
    expect(
      fieldAccess(actor({ isActive: false }), "customerContact").masked,
    ).toBe(true);
  });

  it("en eksplisitt feltnøkkel utvider tilgangen uten å gi rolle", () => {
    const granted = actor({
      permissionsCustomized: true,
      permissions: [FIELD_PERMISSION_KEYS.billingAmounts],
    });
    expect(
      fieldAccess(granted, "billingAmounts", { customerId: "c1" }),
    ).toEqual({ level: "full", masked: false, source: "explicit" });
    expect(canSeeField(granted, "billingAmounts")).toBe(true);
  });

  it("bruker den lagrede matrisen når den sendes med", () => {
    // Standard: montøren ser ikke fakturabeløp, kontoret ser alt.
    expect(fieldAccess(actor(), "billingAmounts").masked).toBe(true);
    expect(fieldAccess(actor({ role: "OFFICE" }), "billingAmounts").masked).toBe(
      false,
    );

    const custom = matrix({
      billingAmounts: { TECHNICIAN: "full", OFFICE: "none" },
    });
    expect(fieldAccess(actor(), "billingAmounts", {}, custom)).toEqual({
      level: "full",
      masked: false,
      source: "role",
    });
    expect(
      fieldAccess(actor({ role: "OFFICE" }), "billingAmounts", {}, custom)
        .masked,
    ).toBe(true);
    expect(canSeeField(actor(), "billingAmounts", {}, custom)).toBe(true);
    expect(canSeeField(actor({ role: "OFFICE" }), "billingAmounts", {}, custom)).toBe(
      false,
    );

    // Den lagrede matrisen påvirker ikke standardkall uten matrise.
    expect(FIELD_POLICY_MATRIX.billingAmounts.TECHNICIAN).toBe("none");
  });

  it("matrisen respekterer egne-rader og ukjente roller", () => {
    const custom = matrix({
      reportSignatures: { CUSTOMER: "own", USER: "own" },
    });
    const customer = actor({ role: "CUSTOMER", customerId: "c1", id: "cu1" });
    expect(
      fieldAccess(customer, "reportSignatures", { customerId: "c1" }, custom),
    ).toEqual({ level: "full", masked: false, source: "scope" });
    expect(
      fieldAccess(customer, "reportSignatures", { customerId: "c2" }, custom)
        .masked,
    ).toBe(true);
    expect(
      fieldAccess(actor({ role: "UKJENT" }), "billingAmounts", {}, custom)
        .masked,
    ).toBe(true);
  });

  it("eksplisitt nøkkel vinner over matrisen, også fra «none»", () => {
    // Dokumentert unntak: nøkkelen utvider feltgruppen til «full» for én
    // aktiv bruker selv når rollen står som «none» i den lagrede matrisen.
    const custom = matrix({
      billingAmounts: { TECHNICIAN: "none" },
      reportSignatures: { USER: "none" },
    });
    const technician = actor({
      permissionsCustomized: true,
      permissions: [FIELD_PERMISSION_KEYS.billingAmounts],
    });
    expect(fieldAccess(technician, "billingAmounts", {}, custom)).toEqual({
      level: "full",
      masked: false,
      source: "explicit",
    });

    const user = actor({
      role: "USER",
      permissionsCustomized: true,
      permissions: [FIELD_PERMISSION_KEYS.reportSignatures],
    });
    expect(fieldAccess(user, "reportSignatures", {}, custom)).toEqual({
      level: "full",
      masked: false,
      source: "explicit",
    });

    // En eksplisitt nøkkel gir aldri tilgang til en inaktiv konto.
    const inactive = actor({
      isActive: false,
      permissionsCustomized: true,
      permissions: [FIELD_PERMISSION_KEYS.billingAmounts],
    });
    expect(fieldAccess(inactive, "billingAmounts", {}, custom)).toEqual({
      level: "none",
      masked: true,
      source: "denied",
    });
  });
});

describe("maskering", () => {
  it("maskerer e-post og telefon uten å lekke hele verdien", () => {
    expect(maskEmail("kari.nordmann@example.no")).toBe("k•••@•••.no");
    expect(maskPhone("+47 912 34 567")).toBe("•• •• •• 67");
    expect(maskEmail(null)).toBeNull();
    expect(maskPhone("")).toBeNull();
  });

  it("fjerner beløp og signatur-URL-er fra en kopi", () => {
    const invoice = {
      id: "inv1",
      customerId: "c1",
      total: 12500,
      outstanding: 5000,
      currency: "NOK",
    };
    const redacted = redactRecord(actor(), invoice, {
      group: "billingAmounts",
      fields: BILLING_AMOUNT_FIELDS,
      customerId: "c1",
    });

    expect(redacted).toMatchObject({
      id: "inv1",
      currency: "NOK",
      total: null,
      outstanding: null,
      redactedFields: ["total", "outstanding"],
    });
    expect(JSON.stringify(redacted)).not.toContain("12500");
    expect(JSON.stringify(redacted)).not.toContain("5000");
  });

  it("kontaktinfo maskeres ikke for noen roller", () => {
    const contact = {
      id: "ct1",
      name: "Kari",
      email: "kari@example.no",
      phone: "91234567",
      role: "Drift",
    };
    for (const role of ["ADMIN", "OFFICE", "TECHNICIAN", "USER", "CUSTOMER"]) {
      const visible = redactRecord(
        actor({
          role,
          customerId: role === "CUSTOMER" ? "c2" : "c1",
          id: "cu1",
        }),
        contact,
        {
          group: "customerContact",
          fields: CUSTOMER_CONTACT_FIELDS,
          customerId: "c1",
        },
      );
      expect(visible).toEqual(contact);
      expect(visible.redactedFields).toBeUndefined();
    }
  });

  it("maskerer signaturer for rapporter utenfor egen kunde", () => {
    const report = {
      id: "r1",
      technicianSignatureUrl: "/uploads/signature-1.png",
      customerSignatureUrl: "/uploads/signature-2.png",
      completedAt: "2026-01-01",
    };
    const masked = redactRecord(
      actor({ role: "CUSTOMER", customerId: "c2" }),
      report,
      {
        group: "reportSignatures",
        fields: REPORT_SIGNATURE_FIELDS,
        customerId: "c1",
      },
    );
    expect(masked.technicianSignatureUrl).toBeNull();
    expect(masked.customerSignatureUrl).toBeNull();
    expect(JSON.stringify(masked)).not.toContain("signature-1");
  });

  it("beholder egne lønnsbeløp og maskerer andres", () => {
    const own = redactRecord(actor({ id: "u1" }), { userId: "u1", amount: 500 }, {
      group: "payrollAmounts",
      fields: PAYROLL_AMOUNT_FIELDS,
      ownerId: "u1",
    });
    expect(own.amount).toBe(500);

    const other = redactRecord(actor({ id: "u1" }), { userId: "u2", amount: 500 }, {
      group: "payrollAmounts",
      fields: PAYROLL_AMOUNT_FIELDS,
      ownerId: "u2",
    });
    expect(other.amount).toBeNull();
    expect(JSON.stringify(other)).not.toContain("500");
  });

  it("redactRecord og redactRecords bruker valgfri lagret matrise", () => {
    const report = {
      id: "r1",
      technicianSignatureUrl: "/uploads/signature-1.png",
      customerSignatureUrl: "/uploads/signature-2.png",
    };
    // Montøren ser signaturer som standard, men ikke med en strammere policy.
    const strict = matrix({ reportSignatures: { TECHNICIAN: "none" } });
    const masked = redactRecord(actor(), report, {
      group: "reportSignatures",
      fields: REPORT_SIGNATURE_FIELDS,
      matrix: strict,
    });
    expect(masked.technicianSignatureUrl).toBeNull();
    expect(masked.customerSignatureUrl).toBeNull();

    // Uten matrise er standarden uendret: montøren ser fortsatt signaturene.
    expect(
      redactRecord(actor(), report, {
        group: "reportSignatures",
        fields: REPORT_SIGNATURE_FIELDS,
      }),
    ).toEqual(report);

    const invoices = [
      { id: "inv1", total: 12500, outstanding: 5000 },
      { id: "inv2", total: 300, outstanding: 0 },
    ];
    const officeNone = matrix({ billingAmounts: { OFFICE: "none" } });
    const redacted = redactRecords(actor({ role: "OFFICE" }), invoices, {
      group: "billingAmounts",
      fields: BILLING_AMOUNT_FIELDS,
      matrix: officeNone,
    });
    expect(redacted).toHaveLength(2);
    expect(redacted[0]).toMatchObject({
      id: "inv1",
      total: null,
      outstanding: null,
      redactedFields: ["total", "outstanding"],
    });
    expect(JSON.stringify(redacted)).not.toContain("12500");
    expect(JSON.stringify(redacted)).not.toContain("5000");
  });
});
