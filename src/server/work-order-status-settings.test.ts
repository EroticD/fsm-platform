import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    workOrderCustomStatus: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/audit", () => ({ audit: mocks.audit }));

import {
  createWorkOrderCustomStatus,
  parseStatusSelection,
  resolveWorkOrderStatusSelection,
  selectableCustomStatuses,
  setWorkOrderCustomStatusActive,
  statusForCustomCategory,
  workOrderStatusDisplayLabel,
  type WorkOrderCustomStatusRow,
} from "./work-order-status-settings";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "admin-1",
    name: "Ada Admin",
    email: "ada@example.test",
    role: "ADMIN",
    isActive: true,
    departmentId: "dep-a",
    permissions: ["settings.manage"],
    permissionsCustomized: true,
    roleDefinition: null,
    ...overrides,
  };
}

function row(
  overrides: Partial<WorkOrderCustomStatusRow> = {},
): WorkOrderCustomStatusRow {
  return {
    id: "cs-1",
    label: "Venter på deler",
    category: "PLANNED",
    sortOrder: 10,
    isActive: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.prisma) => unknown) =>
      callback(mocks.prisma),
  );
  mocks.prisma.workOrderCustomStatus.findMany.mockResolvedValue([]);
  mocks.prisma.workOrderCustomStatus.findFirst.mockResolvedValue(null);
  mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue(null);
  mocks.prisma.workOrderCustomStatus.create.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: "cs-new",
      isActive: true,
      ...data,
    }),
  );
  mocks.prisma.workOrderCustomStatus.update.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: "cs-1",
      label: "Venter på deler",
      category: "PLANNED",
      sortOrder: 10,
      ...data,
    }),
  );
});

describe("parseStatusSelection", () => {
  it("leser innebygde statuser", () => {
    expect(parseStatusSelection("WAITING")).toEqual({
      kind: "builtin",
      status: "WAITING",
    });
    expect(parseStatusSelection("  PLANNED ")).toEqual({
      kind: "builtin",
      status: "PLANNED",
    });
  });

  it("leser egne statuser som custom:<id>", () => {
    expect(parseStatusSelection("custom:cs-1")).toEqual({
      kind: "custom",
      customStatusId: "cs-1",
    });
  });

  it("avviser ukjente og tomme verdier", () => {
    expect(parseStatusSelection("VENTER")).toBeNull();
    expect(parseStatusSelection("custom:")).toBeNull();
    expect(parseStatusSelection("")).toBeNull();
    expect(parseStatusSelection(null)).toBeNull();
    expect(parseStatusSelection(42)).toBeNull();
  });
});

describe("statusForCustomCategory", () => {
  it("beholder innebygd status når kategorien er den samme", () => {
    expect(statusForCustomCategory("PLANNED", "WAITING")).toBe("WAITING");
    expect(statusForCustomCategory("OPEN", "PENDING")).toBe("PENDING");
  });

  it("mapper til en representativ status når kategorien endres", () => {
    expect(statusForCustomCategory("PLANNED", "OPEN")).toBe("PLANNED");
    expect(statusForCustomCategory("OPEN", "IN_PROGRESS")).toBe("OPEN");
    expect(statusForCustomCategory("CLOSED", "WAITING")).toBe("COMPLETED");
  });
});

describe("resolveWorkOrderStatusSelection", () => {
  it("godtar en innebygd status uten å slå opp i databasen", async () => {
    const result = await resolveWorkOrderStatusSelection("OPEN", "PENDING");

    expect(result).toEqual({
      ok: true,
      status: "OPEN",
      customStatusId: null,
      customStatusLabel: null,
    });
    expect(mocks.prisma.workOrderCustomStatus.findUnique).not.toHaveBeenCalled();
  });

  it("avviser en ugyldig verdi", async () => {
    const result = await resolveWorkOrderStatusSelection("finnes-ikke", "OPEN");

    expect(result).toEqual({ ok: false, reason: "invalid" });
  });

  it("avviser en egen status som ikke finnes", async () => {
    mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue(null);

    const result = await resolveWorkOrderStatusSelection(
      "custom:cs-missing",
      "OPEN",
    );

    expect(result).toEqual({ ok: false, reason: "invalid" });
  });

  it("avviser en deaktivert egen status", async () => {
    mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue({
      id: "cs-1",
      label: "Venter på deler",
      category: "PLANNED",
      isActive: false,
    });

    const result = await resolveWorkOrderStatusSelection(
      "custom:cs-1",
      "OPEN",
    );

    expect(result).toEqual({ ok: false, reason: "inactive" });
  });

  it("utleder innebygd status fra kategorien og beholder labelen", async () => {
    mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue({
      id: "cs-1",
      label: "Venter på deler",
      category: "PLANNED",
      isActive: true,
    });

    const result = await resolveWorkOrderStatusSelection(
      "custom:cs-1",
      "IN_PROGRESS",
    );

    // IN_PROGRESS er planlagt fra før, så den presise statusen beholdes.
    expect(result).toEqual({
      ok: true,
      status: "IN_PROGRESS",
      customStatusId: "cs-1",
      customStatusLabel: "Venter på deler",
    });
  });

  it("flytter et åpent oppdrag til planlagt når kategorien krever det", async () => {
    mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue({
      id: "cs-1",
      label: "Venter på deler",
      category: "PLANNED",
      isActive: true,
    });

    const result = await resolveWorkOrderStatusSelection(
      "custom:cs-1",
      "PENDING",
    );

    expect(result.ok && result.status).toBe("PLANNED");
  });
});

describe("workOrderStatusDisplayLabel", () => {
  const translate = (status: string) => `innebygd:${status}`;

  it("viser det egendefinerte navnet når det er satt", () => {
    expect(
      workOrderStatusDisplayLabel("WAITING", { label: "  Venter på deler " }, translate),
    ).toBe("Venter på deler");
  });

  it("faller tilbake til den oversatte enum-teksten", () => {
    expect(workOrderStatusDisplayLabel("WAITING", null, translate)).toBe(
      "innebygd:WAITING",
    );
    expect(
      workOrderStatusDisplayLabel("WAITING", { label: "   " }, translate),
    ).toBe("innebygd:WAITING");
  });
});

describe("selectableCustomStatuses", () => {
  it("skjuler deaktiverte statuser", () => {
    const options = selectableCustomStatuses("OPEN", false, [
      row({ id: "a", isActive: true }),
      row({ id: "b", isActive: false }),
    ]);

    expect(options.map((option) => option.id)).toEqual(["a"]);
  });

  it("tilbyr ingen egne statuser på et lukket oppdrag for ikke-admin", () => {
    expect(
      selectableCustomStatuses("COMPLETED", false, [row()]),
    ).toEqual([]);
  });

  it("lar administrator gjenåpne med egne statuser", () => {
    expect(selectableCustomStatuses("COMPLETED", true, [row()])).toHaveLength(1);
  });
});

describe("createWorkOrderCustomStatus", () => {
  it("avviser aktører uten innstillingsrettighet", async () => {
    const result = await createWorkOrderCustomStatus(
      actor({ role: "TECHNICIAN", permissions: [] }),
      { label: "Venter på deler", category: "PLANNED", sortOrder: 1 },
    );

    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.workOrderCustomStatus.create).not.toHaveBeenCalled();
  });

  it("avviser tomme og for lange navn", async () => {
    const empty = await createWorkOrderCustomStatus(actor(), {
      label: "   ",
      category: "OPEN",
      sortOrder: 0,
    });
    const tooLong = await createWorkOrderCustomStatus(actor(), {
      label: "x".repeat(61),
      category: "OPEN",
      sortOrder: 0,
    });

    expect(empty).toEqual({ ok: false, reason: "invalid" });
    expect(tooLong).toEqual({ ok: false, reason: "invalid" });
  });

  it("avviser ukjent kategori", async () => {
    const result = await createWorkOrderCustomStatus(actor(), {
      label: "Venter på deler",
      category: "VENTER",
      sortOrder: 0,
    });

    expect(result).toEqual({ ok: false, reason: "invalid" });
  });

  it("avviser duplikat uten hensyn til store og små bokstaver", async () => {
    mocks.prisma.workOrderCustomStatus.findFirst.mockResolvedValue({
      id: "cs-1",
    });

    const result = await createWorkOrderCustomStatus(actor(), {
      label: "venter på deler",
      category: "PLANNED",
      sortOrder: 0,
    });

    expect(result).toEqual({ ok: false, reason: "conflict" });
    expect(mocks.prisma.workOrderCustomStatus.findFirst).toHaveBeenCalledWith({
      where: { label: { equals: "venter på deler", mode: "insensitive" } },
      select: { id: true },
    });
    expect(mocks.prisma.workOrderCustomStatus.create).not.toHaveBeenCalled();
  });

  it("trimmer navnet, klemmer rekkefølgen og revisjonslogger", async () => {
    const result = await createWorkOrderCustomStatus(actor(), {
      label: "  Venter på deler  ",
      category: "PLANNED",
      sortOrder: 123456,
    });

    expect(result).toEqual({
      ok: true,
      data: {
        id: "cs-new",
        label: "Venter på deler",
        category: "PLANNED",
        sortOrder: 9999,
        isActive: true,
      },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "WorkOrderCustomStatus",
        entityId: "cs-new",
        action: "Opprettet egen oppdragsstatus",
      }),
    );
  });
});

describe("setWorkOrderCustomStatusActive", () => {
  it("returnerer not_found for ukjent status", async () => {
    mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue(null);

    const result = await setWorkOrderCustomStatusActive(actor(), "cs-x", "true");

    expect(result).toEqual({ ok: false, reason: "not_found" });
  });

  it("deaktiverer og revisjonslogger uten å røre oppdragene", async () => {
    mocks.prisma.workOrderCustomStatus.findUnique.mockResolvedValue({
      id: "cs-1",
      label: "Venter på deler",
    });

    const result = await setWorkOrderCustomStatusActive(
      actor(),
      "cs-1",
      "false",
    );

    expect(result.ok && result.data.isActive).toBe(false);
    expect(mocks.prisma.workOrderCustomStatus.update).toHaveBeenCalledWith({
      where: { id: "cs-1" },
      data: { isActive: false },
    });
    expect(mocks.audit).toHaveBeenCalledWith(
      mocks.prisma,
      expect.objectContaining({
        entityType: "WorkOrderCustomStatus",
        entityId: "cs-1",
        action: "Deaktiverte egen oppdragsstatus",
      }),
    );
  });
});
