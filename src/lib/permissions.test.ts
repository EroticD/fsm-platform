import { describe, expect, it } from "vitest";
import {
  cleanPermissions,
  defaultPermissionsForRole,
  effectivePermissions,
  hasPermission,
  isPermission,
  PERMISSION_KEYS,
  PERMISSIONS,
  roleLabel,
  ROLE_LABEL_KEYS,
} from "@/lib/permissions";

const FIELD_PERMISSION_KEYS = [
  "fields.customerContact",
  "fields.billingAmounts",
  "fields.reportSignatures",
  "fields.payrollAmounts",
] as const;

function defaultActor(role: string) {
  return { role, isActive: true, permissions: [] };
}

describe("rettigheter", () => {
  it("gir administrator alle rettigheter, også når permissions er tom", () => {
    const admin = { role: "ADMIN", isActive: true, permissions: [] };
    expect(hasPermission(admin, "audit.view")).toBe(true);
    expect(hasPermission(admin, "settings.manage")).toBe(true);
  });

  it("gir kontor standardtilgang uten aktivitetslogg", () => {
    expect(defaultPermissionsForRole("OFFICE")).toContain("customers.manage");
    expect(defaultPermissionsForRole("OFFICE")).toContain("contracts.manage");
    expect(defaultPermissionsForRole("OFFICE")).toContain("dispatch.configure");
    expect(defaultPermissionsForRole("OFFICE")).not.toContain("sla.manage");
    expect(defaultPermissionsForRole("TECHNICIAN")).toContain("contracts.view");
    expect(defaultPermissionsForRole("TECHNICIAN")).not.toContain(
      "contracts.manage",
    );
    expect(defaultPermissionsForRole("TECHNICIAN")).not.toContain(
      "dispatch.configure",
    );
    expect(defaultPermissionsForRole("OFFICE")).not.toContain("audit.view");
  });

  it("gir ikke rapporttilgang på tvers av avdelinger som standard", () => {
    expect(defaultPermissionsForRole("OFFICE")).not.toContain(
      "reports.viewAllDepartments",
    );
    expect(defaultPermissionsForRole("TECHNICIAN")).not.toContain(
      "reports.viewAllDepartments",
    );
    expect(defaultPermissionsForRole("ADMIN")).toContain(
      "reports.viewAllDepartments",
    );
    expect(
      hasPermission(
        { role: "ADMIN", isActive: true, permissions: [] },
        "reports.viewAllDepartments",
      ),
    ).toBe(true);
  });

  it("gir montør feltrettigheter, men ikke administrasjon", () => {
    const technician = { role: "TECHNICIAN", isActive: true, permissions: [] };
    expect(hasPermission(technician, "workorders.update")).toBe(true);
    expect(hasPermission(technician, "reports.write")).toBe(true);
    expect(hasPermission(technician, "workorders.edit")).toBe(false);
    expect(hasPermission(technician, "workorders.assign")).toBe(false);
    expect(hasPermission(technician, "customers.manage")).toBe(false);
    expect(hasPermission(technician, "users.view")).toBe(false);
  });

  it("lar administrator gi enkelte ekstra rettigheter", () => {
    const technician = {
      role: "TECHNICIAN",
      isActive: true,
      permissions: ["documents.manage", "audit.view"],
    };
    expect(hasPermission(technician, "documents.manage")).toBe(true);
    expect(hasPermission(technician, "audit.view")).toBe(true);
  });

  it("bruker rettighetene som er lagret på rollen", () => {
    const custom = {
      role: "SERVICELEDER",
      isActive: true,
      permissions: [],
      roleDefinition: { permissions: ["customers.manage", "reports.view"] },
    };
    expect(hasPermission(custom, "customers.manage")).toBe(true);
    expect(hasPermission(custom, "reports.view")).toBe(true);
    expect(hasPermission(custom, "workorders.edit")).toBe(false);
  });

  it("lar en tilpasset liste overstyre rollen helt", () => {
    const customized = {
      role: "TECHNICIAN",
      isActive: true,
      permissionsCustomized: true,
      permissions: ["documents.manage"],
      roleDefinition: { permissions: ["workorders.view", "reports.write"] },
    };
    expect(hasPermission(customized, "documents.manage")).toBe(true);
    expect(hasPermission(customized, "workorders.view")).toBe(false);
    expect(hasPermission(customized, "reports.write")).toBe(false);
  });

  it("gir ingen rettigheter til inaktive brukere", () => {
    const inactive = {
      role: "ADMIN",
      isActive: false,
      permissions: ["audit.view"],
    };
    expect(hasPermission(inactive, "workorders.view")).toBe(false);
    expect(effectivePermissions(inactive).size).toBe(0);
  });

  it("fjerner ukjente og dupliserte rettigheter", () => {
    expect(
      cleanPermissions(["customers.manage", "customers.manage", "slett.alt"]),
    ).toEqual(["customers.manage"]);
  });

  it("godtar de fire feltnøklene som kjente rettigheter", () => {
    for (const key of FIELD_PERMISSION_KEYS) {
      expect(isPermission(key)).toBe(true);
      expect(PERMISSION_KEYS).toContain(key);
      const definition = PERMISSIONS.find((item) => item.key === key);
      expect(definition?.group).toBe("Feltnivå");
      expect(definition?.groupKey).toBe("settings.permissions.groups.fieldLevel");
      const messageKey = `settings.permissions.items.${key.replace(/\./g, "_")}`;
      expect(definition?.labelKey).toBe(`${messageKey}.label`);
      expect(definition?.descriptionKey).toBe(`${messageKey}.description`);
    }

    expect(
      cleanPermissions([
        ...FIELD_PERMISSION_KEYS,
        "fields.customerContact",
        "ukjent.felt",
      ]),
    ).toEqual([...FIELD_PERMISSION_KEYS]);
  });

  it("gir ikke feltnøklene som standard til andre roller enn administrator", () => {
    for (const role of ["OFFICE", "TECHNICIAN", "USER", "CUSTOMER"]) {
      const defaults = defaultPermissionsForRole(role);
      for (const key of FIELD_PERMISSION_KEYS) {
        expect(defaults).not.toContain(key);
      }
    }

    // Administrator beholder ALL_PERMISSIONS, også de nye nøklene.
    for (const key of PERMISSION_KEYS) {
      expect(defaultPermissionsForRole("ADMIN")).toContain(key);
    }
    expect(hasPermission(defaultActor("ADMIN"), "fields.billingAmounts")).toBe(
      true,
    );
    expect(hasPermission(defaultActor("OFFICE"), "fields.billingAmounts")).toBe(
      false,
    );
    expect(
      hasPermission(defaultActor("TECHNICIAN"), "fields.billingAmounts"),
    ).toBe(false);

    // En eksplisitt tildeling på brukeren godtas fortsatt.
    const granted = {
      role: "TECHNICIAN",
      isActive: true,
      permissions: ["fields.billingAmounts"],
    };
    expect(hasPermission(granted, "fields.billingAmounts")).toBe(true);
  });

  it("gir alle rettigheter i18n-nøkler for etikett og beskrivelse", () => {
    for (const permission of PERMISSIONS) {
      expect(permission.labelKey).toMatch(/^settings\.permissions\.items\./);
      expect(permission.descriptionKey).toMatch(
        /^settings\.permissions\.items\..+\.description$/,
      );
      expect(permission.groupKey).toMatch(/^settings\.permissions\.groups\./);
    }
  });

  it("oversetter innebygde roller og faller tilbake til norsk", () => {
    expect(ROLE_LABEL_KEYS.ADMIN).toBe("settings.roles.builtIn.admin");
    expect(roleLabel("ADMIN")).toBe("Administrator");
    expect(roleLabel("TECHNICIAN", (key) => `t:${key}`)).toBe(
      "t:settings.roles.builtIn.technician",
    );
    expect(roleLabel("SERVICELEDER")).toBe("SERVICELEDER");
  });
});
