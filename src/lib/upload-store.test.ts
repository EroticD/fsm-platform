import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  prisma: {
    upload: {
      findFirst: vi.fn(),
      count: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  quota: {
    reserve: vi.fn(),
    commit: vi.fn(),
    release: vi.fn(),
  },
  stat: vi.fn(),
  write: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));
vi.mock("@/lib/uploads", () => ({
  uploadDir: () => "/tmp/uploads",
  statUploadFile: mocks.stat,
  writeUploadFile: mocks.write,
  deleteUploadFile: mocks.remove,
}));
vi.mock("@/lib/upload-quota", () => ({
  reserveUploadQuota: mocks.quota.reserve,
  commitUploadQuota: mocks.quota.commit,
  releaseUploadQuota: mocks.quota.release,
}));

import { MAX_USER_SIGNATURE_UPLOADS, storeDataImage } from "./upload-store";

const DATA_URL = "data:image/png;base64,AAAA";
const DATA_BYTES = Buffer.from("AAAA", "base64").length;

function userContext() {
  return {
    ownerType: "USER" as const,
    ownerId: "u1",
    departmentId: "dep-a",
    customerId: null,
    uploadedById: "u1",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.upload.findFirst.mockResolvedValue(null);
  mocks.prisma.upload.count.mockResolvedValue(0);
  mocks.prisma.upload.deleteMany.mockResolvedValue({ count: 0 });
  mocks.quota.reserve.mockResolvedValue({
    allowed: true,
    reservationId: "reservation-1",
    reservedBytes: DATA_BYTES,
    expiresAt: new Date(Date.now() + 60_000),
  });
  mocks.quota.commit.mockResolvedValue({ ok: true });
  mocks.quota.release.mockResolvedValue(undefined);
  mocks.stat.mockResolvedValue({ key: "finnes.png", size: 4 });
  mocks.write.mockResolvedValue(undefined);
  mocks.remove.mockResolvedValue(undefined);
});

describe("storeDataImage – kladdesignaturer", () => {
  it("gjenbruker en identisk signatur som allerede eies av brukeren uten å reservere kvote", async () => {
    mocks.prisma.upload.findFirst.mockResolvedValue({ storedName: "finnes.png" });

    await expect(storeDataImage(DATA_URL, userContext())).resolves.toBe(
      "/uploads/finnes.png",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.quota.reserve).not.toHaveBeenCalled();
    expect(mocks.quota.commit).not.toHaveBeenCalled();
  });

  it("rydder borte metadata og lager ny fil når den gamle mangler", async () => {
    mocks.prisma.upload.findFirst.mockResolvedValue({ storedName: "borte.png" });
    mocks.stat.mockResolvedValueOnce(null);

    await expect(storeDataImage(DATA_URL, userContext())).resolves.toMatch(
      /^\/uploads\/.+\.png$/,
    );
    expect(mocks.prisma.upload.deleteMany).toHaveBeenCalledWith({
      where: { storedName: "borte.png" },
    });
    expect(mocks.quota.reserve).toHaveBeenCalledWith({
      userId: "u1",
      customerId: null,
      size: DATA_BYTES,
    });
    expect(mocks.quota.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        reservationId: "reservation-1",
        size: DATA_BYTES,
        upload: expect.objectContaining({
          storedName: expect.any(String),
          ownerType: "USER",
          uploadedById: "u1",
        }),
      }),
    );
    expect(mocks.quota.release).not.toHaveBeenCalled();
  });

  it("reserverer kvote før filen skrives", async () => {
    await storeDataImage(DATA_URL, userContext());

    expect(mocks.quota.reserve.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.write.mock.invocationCallOrder[0],
    );
    expect(mocks.write.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.quota.commit.mock.invocationCallOrder[0],
    );
  });

  it("avviser når brukeren har for mange levende kladdesignaturer", async () => {
    mocks.prisma.upload.count.mockResolvedValue(MAX_USER_SIGNATURE_UPLOADS);

    await expect(storeDataImage(DATA_URL, userContext())).rejects.toThrow(
      "For mange lagrede kladdesignaturer",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.quota.reserve).not.toHaveBeenCalled();
  });

  it("avviser når reservasjonen avvises på grunn av brukerkvoten", async () => {
    mocks.quota.reserve.mockResolvedValue({
      allowed: false,
      scope: "user",
      usedBytes: 2 * 1024 * 1024 * 1024,
      limitBytes: 2 * 1024 * 1024 * 1024,
    });

    await expect(storeDataImage(DATA_URL, userContext())).rejects.toThrow(
      "Daglig lagringskvote",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.quota.commit).not.toHaveBeenCalled();
  });

  it("avviser når reservasjonen avvises på grunn av kundekvoten", async () => {
    mocks.quota.reserve.mockResolvedValue({
      allowed: false,
      scope: "customer",
      usedBytes: 10 * 1024 * 1024 * 1024,
      limitBytes: 10 * 1024 * 1024 * 1024,
    });

    await expect(storeDataImage(DATA_URL, userContext())).rejects.toThrow(
      "Lagringskvoten for kunden",
    );
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.quota.commit).not.toHaveBeenCalled();
  });

  it("sletter filen og frigjør reservasjonen når commit avvises", async () => {
    mocks.quota.commit.mockResolvedValue({
      ok: false,
      reason: "quota",
      scope: "user",
      usedBytes: 2 * 1024 * 1024 * 1024,
      limitBytes: 2 * 1024 * 1024 * 1024,
    });

    await expect(storeDataImage(DATA_URL, userContext())).rejects.toThrow(
      "Daglig lagringskvote",
    );
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.quota.release).toHaveBeenCalledWith("reservation-1");
  });

  it("sletter filen og frigjør reservasjonen når databasen feiler", async () => {
    mocks.quota.commit.mockRejectedValue(new Error("databasen feilet"));

    await expect(storeDataImage(DATA_URL, userContext())).rejects.toThrow(
      "databasen feilet",
    );
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.quota.release).toHaveBeenCalledWith("reservation-1");
  });

  it("reserverer kvote også for signaturer knyttet til et oppdrag", async () => {
    await storeDataImage(DATA_URL, {
      ownerType: "WORK_ORDER",
      ownerId: "wo-1",
      departmentId: "dep-a",
      customerId: "cust-1",
      uploadedById: "u1",
    });

    expect(mocks.prisma.upload.count).not.toHaveBeenCalled();
    expect(mocks.quota.reserve).toHaveBeenCalledWith({
      userId: "u1",
      customerId: "cust-1",
      size: DATA_BYTES,
    });
    expect(mocks.quota.commit).toHaveBeenCalledWith(
      expect.objectContaining({
        upload: expect.objectContaining({
          ownerType: "WORK_ORDER",
          ownerId: "wo-1",
          customerId: "cust-1",
        }),
      }),
    );
  });
});
