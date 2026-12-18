import { describe, expect, it } from "vitest";
import {
  BULK_ACTION_CODES,
  bulkActionCode,
  normalizeBulkRequest,
  planBulkRow,
  type BulkPlanContext,
  type BulkRequest,
} from "./bulk-operations";

const context: BulkPlanContext = {
  isAdmin: false,
  closedStatuses: ["COMPLETED", "CANCELLED"],
  canEditWorkOrders: false,
  technician: { id: "tech-1", departmentId: "dep-1" },
};

const adminContext: BulkPlanContext = {
  ...context,
  isAdmin: true,
  canEditWorkOrders: true,
};

function request(overrides: Partial<BulkRequest>): BulkRequest {
  return {
    entity: "customer",
    action: "archive",
    ids: ["id-1"],
    value: null,
    tags: [],
    ...overrides,
  };
}

describe("normalizeBulkRequest", () => {
  it("avviser ukjent entitet, handling og ugyldig kombinasjon", () => {
    expect(normalizeBulkRequest(null)).toEqual({
      ok: false,
      code: "bulk.errors.invalidRequest",
    });
    expect(
      normalizeBulkRequest({ entity: "nope", action: "archive", ids: ["a"] }),
    ).toEqual({ ok: false, code: "bulk.errors.invalidRequest" });
    expect(
      normalizeBulkRequest({
        entity: "customer",
        action: "addTags",
        ids: ["a"],
        tags: ["x"],
      }),
    ).toEqual({ ok: false, code: "bulk.errors.unsupportedAction" });
    expect(
      normalizeBulkRequest({
        entity: "equipment",
        action: "assign",
        ids: ["a"],
        value: "u1",
      }),
    ).toEqual({ ok: false, code: "bulk.errors.unsupportedAction" });
    expect(
      normalizeBulkRequest({
        entity: "workOrder",
        action: "priority",
        ids: ["a"],
        value: "1",
      }),
    ).toEqual({ ok: false, code: "bulk.errors.unsupportedAction" });
  });

  it("renser og dedupliserer id-er og beholder rekkefølgen", () => {
    const result = normalizeBulkRequest({
      entity: "customer",
      action: "archive",
      ids: [" a ", "b", "a", "", "  "],
    });
    expect(result).toEqual({
      ok: true,
      request: {
        entity: "customer",
        action: "archive",
        ids: ["a", "b"],
        value: null,
        tags: [],
      },
    });
  });

  it("avviser tom utvalg og for mange rader", () => {
    expect(
      normalizeBulkRequest({ entity: "customer", action: "archive", ids: [] }),
    ).toEqual({ ok: false, code: "bulk.errors.invalidRequest" });
    const tooMany = Array.from({ length: 101 }, (_, index) => `id-${index}`);
    expect(
      normalizeBulkRequest({
        entity: "customer",
        action: "archive",
        ids: tooMany,
      }),
    ).toEqual({ ok: false, code: "bulk.errors.tooManyRows" });
  });

  it("validerer verdi for status, prioritet og tildeling", () => {
    expect(
      normalizeBulkRequest({
        entity: "equipment",
        action: "status",
        ids: ["a"],
        value: "BROKEN",
      }),
    ).toEqual({ ok: false, code: "bulk.errors.invalidStatus" });
    expect(
      normalizeBulkRequest({
        entity: "equipment",
        action: "status",
        ids: ["a"],
        value: "RETIRED",
      }),
    ).toMatchObject({ ok: true, request: { value: "RETIRED" } });
    expect(
      normalizeBulkRequest({
        entity: "workOrder",
        action: "status",
        ids: ["a"],
        value: "OPEN",
      }),
    ).toMatchObject({ ok: true, request: { value: "OPEN" } });
    expect(
      normalizeBulkRequest({
        entity: "equipment",
        action: "priority",
        ids: ["a"],
        value: "5",
      }),
    ).toEqual({ ok: false, code: "bulk.errors.invalidPriority" });
    expect(
      normalizeBulkRequest({
        entity: "equipment",
        action: "priority",
        ids: ["a"],
        value: "2",
      }),
    ).toMatchObject({ ok: true, request: { value: "2" } });
    expect(
      normalizeBulkRequest({
        entity: "workOrder",
        action: "assign",
        ids: ["a"],
        value: "  ",
      }),
    ).toEqual({ ok: false, code: "bulk.errors.missingValue" });
  });

  it("validerer og dedupliserer tags for oppdrag", () => {
    expect(
      normalizeBulkRequest({
        entity: "workOrder",
        action: "addTags",
        ids: ["a"],
        tags: [" "],
      }),
    ).toEqual({ ok: false, code: "bulk.errors.missingTags" });
    expect(
      normalizeBulkRequest({
        entity: "workOrder",
        action: "addTags",
        ids: ["a"],
        tags: [" service ", "service", "vip"],
      }),
    ).toMatchObject({
      ok: true,
      request: { tags: ["service", "vip"] },
    });
    const many = Array.from({ length: 21 }, (_, index) => `tag-${index}`);
    expect(
      normalizeBulkRequest({
        entity: "workOrder",
        action: "removeTags",
        ids: ["a"],
        tags: many,
      }),
    ).toEqual({ ok: false, code: "bulk.errors.tooManyTags" });
  });
});

describe("planBulkRow", () => {
  it("avviser ukjent rad og rad utenfor scope", () => {
    expect(
      planBulkRow(request({}), null, adminContext),
    ).toEqual({ outcome: "rejected", reason: "not_found" });
    expect(
      planBulkRow(
        request({}),
        {
          kind: "customer",
          id: "c1",
          label: "Kunde",
          inScope: false,
          deletedAt: null,
          responsibleTechnicianId: null,
        },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "forbidden" });
  });

  it("kunde: arkiver/gjenopprett er idempotent og tildeling sammenligner ansvarlig", () => {
    const active = {
      kind: "customer" as const,
      id: "c1",
      label: "Kunde AS",
      inScope: true,
      deletedAt: null,
      responsibleTechnicianId: null,
    };
    expect(planBulkRow(request({}), active, adminContext)).toEqual({
      outcome: "ok",
      changes: { archived: true },
    });
    expect(
      planBulkRow(
        request({ action: "restore" }),
        active,
        adminContext,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });

    const archived = {
      ...active,
      deletedAt: new Date("2026-01-01T00:00:00Z"),
    };
    expect(
      planBulkRow(request({ action: "restore" }), archived, adminContext),
    ).toEqual({ outcome: "ok", changes: { archived: false } });
    expect(
      planBulkRow(
        request({ action: "assign", value: "tech-1" }),
        { ...active, responsibleTechnicianId: "tech-1" },
        adminContext,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({ action: "assign", value: "tech-2" }),
        active,
        adminContext,
      ),
    ).toEqual({
      outcome: "ok",
      changes: { responsibleTechnicianId: "tech-2" },
    });
    expect(
      planBulkRow(
        request({ action: "assign", value: "tech-2" }),
        { ...active, inScope: false },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "forbidden" });
  });

  it("utstyr: arkiv, gjenoppretting, status og prioritet", () => {
    const row = {
      kind: "equipment" as const,
      id: "e1",
      label: "Pumpe",
      inScope: true,
      status: "ACTIVE",
      criticality: 2,
    };
    expect(
      planBulkRow(request({ entity: "equipment" }), row, adminContext),
    ).toEqual({ outcome: "ok", changes: { status: "RETIRED" } });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "archive" }),
        { ...row, status: "RETIRED" },
        adminContext,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "restore" }),
        { ...row, status: "RETIRED" },
        adminContext,
      ),
    ).toEqual({ outcome: "ok", changes: { status: "ACTIVE" } });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "restore" }),
        { ...row, status: "OUT_OF_SERVICE" },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "not_archived" });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "status", value: "ACTIVE" }),
        { ...row, status: "ACTIVE" },
        adminContext,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({
          entity: "equipment",
          action: "status",
          value: "OUT_OF_SERVICE",
        }),
        row,
        adminContext,
      ),
    ).toEqual({ outcome: "ok", changes: { status: "OUT_OF_SERVICE" } });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "priority", value: "1" }),
        row,
        adminContext,
      ),
    ).toEqual({ outcome: "ok", changes: { criticality: 1 } });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "priority", value: "2" }),
        row,
        adminContext,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({ entity: "equipment", action: "archive" }),
        { ...row, inScope: false },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "forbidden" });
  });

  it("oppdrag: bevaringsplikt, låst historikk og statusovergang", () => {
    const row = {
      kind: "workOrder" as const,
      id: "w1",
      label: "Service",
      inScope: true,
      status: "OPEN",
      deletedAt: null,
      legalHold: false,
      hasReportLegalHold: false,
      departmentId: "dep-1",
      customerId: "c1",
      tagNames: ["service"],
      technicianIds: [],
    };

    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "status", value: "IN_PROGRESS" }),
        row,
        context,
      ),
    ).toEqual({ outcome: "ok", changes: { status: "IN_PROGRESS" } });

    expect(
      planBulkRow(
        request({
          entity: "workOrder",
          action: "status",
          value: "IN_PROGRESS",
        }),
        { ...row, status: "IN_PROGRESS" },
        context,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });

    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "status", value: "OPEN" }),
        { ...row, status: "COMPLETED" },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "locked" });

    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "status", value: "WAITING" }),
        { ...row, legalHold: true },
        context,
      ),
    ).toEqual({ outcome: "rejected", reason: "legal_hold" });

    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "status", value: "CANCELLED" }),
        row,
        context,
      ),
    ).toEqual({ outcome: "rejected", reason: "forbidden" });

    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "status", value: "CANCELLED" }),
        row,
        { ...context, canEditWorkOrders: true },
      ),
    ).toEqual({ outcome: "ok", changes: { status: "CANCELLED" } });
  });

  it("oppdrag: arkiv respekterer bevaringsplikt og lukket status for ikke-admin", () => {
    const row = {
      kind: "workOrder" as const,
      id: "w1",
      label: "Service",
      inScope: true,
      status: "OPEN",
      deletedAt: null,
      legalHold: false,
      hasReportLegalHold: false,
      departmentId: "dep-1",
      customerId: "c1",
      tagNames: [],
      technicianIds: [],
    };
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "archive" }),
        { ...row, legalHold: true },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "legal_hold" });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "archive" }),
        { ...row, hasReportLegalHold: true },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "legal_hold" });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "archive" }),
        { ...row, status: "CANCELLED" },
        context,
      ),
    ).toEqual({ outcome: "rejected", reason: "locked" });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "archive" }),
        { ...row, status: "CANCELLED" },
        adminContext,
      ),
    ).toEqual({ outcome: "ok", changes: { archived: true } });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "archive" }),
        { ...row, deletedAt: new Date("2026-01-01T00:00:00Z") },
        adminContext,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "restore" }),
        { ...row, deletedAt: new Date("2026-01-01T00:00:00Z") },
        adminContext,
      ),
    ).toEqual({ outcome: "ok", changes: { archived: false } });
  });

  it("oppdrag: tildeling, tags og teknisk validering per rad", () => {
    const row = {
      kind: "workOrder" as const,
      id: "w1",
      label: "Service",
      inScope: true,
      status: "OPEN",
      deletedAt: null,
      legalHold: false,
      hasReportLegalHold: false,
      departmentId: "dep-1",
      customerId: "c1",
      tagNames: ["service"],
      technicianIds: [],
    };
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "assign", value: "tech-1" }),
        row,
        context,
      ),
    ).toEqual({ outcome: "ok", changes: { technicianId: "tech-1" } });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "assign", value: "tech-1" }),
        { ...row, technicianIds: ["tech-1"] },
        context,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "assign", value: "tech-1" }),
        { ...row, departmentId: "dep-2" },
        context,
      ),
    ).toEqual({ outcome: "rejected", reason: "invalid_technician" });
    expect(
      planBulkRow(
        request({ entity: "workOrder", action: "assign", value: "tech-1" }),
        row,
        { ...context, technician: null },
      ),
    ).toEqual({ outcome: "rejected", reason: "invalid_technician" });

    expect(
      planBulkRow(
        request({
          entity: "workOrder",
          action: "addTags",
          tags: ["service", "vip"],
        }),
        row,
        context,
      ),
    ).toEqual({ outcome: "ok", changes: { addTags: "vip" } });
    expect(
      planBulkRow(
        request({
          entity: "workOrder",
          action: "addTags",
          tags: ["service"],
        }),
        row,
        context,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({
          entity: "workOrder",
          action: "removeTags",
          tags: ["service", "vip"],
        }),
        row,
        context,
      ),
    ).toEqual({ outcome: "ok", changes: { removeTags: "service" } });
    expect(
      planBulkRow(
        request({
          entity: "workOrder",
          action: "removeTags",
          tags: ["vip"],
        }),
        row,
        context,
      ),
    ).toEqual({ outcome: "unchanged", changes: {} });
    expect(
      planBulkRow(
        request({
          entity: "workOrder",
          action: "addTags",
          tags: ["vip"],
        }),
        { ...row, status: "COMPLETED" },
        adminContext,
      ),
    ).toEqual({ outcome: "rejected", reason: "locked" });
  });
});

describe("bulkActionCode", () => {
  it("returnerer stabile koder for alle kombinasjoner", () => {
    expect(bulkActionCode("customer", "archive")).toBe(
      BULK_ACTION_CODES.customer.archive,
    );
    expect(bulkActionCode("equipment", "priority")).toBe(
      "bulk.equipment.priority.changed",
    );
    expect(bulkActionCode("workOrder", "removeTags")).toBe(
      "bulk.workorder.tags.removed",
    );
  });
});
