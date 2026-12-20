import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  removeJobStaging: vi.fn(),
  reconcileTransferJobFiles: vi.fn(),
  moduleEnabled: vi.fn(),
  buildCustomerPackageToFile: vi.fn(),
  applyImport: vi.fn(),
  readPackage: vi.fn(),
  analysePackage: vi.fn(),
  disabledImportModules: vi.fn(),
  readStagedPackage: vi.fn(),
  writeStagedFile: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    $queryRaw: mocks.queryRaw,
    $transaction: vi.fn(),
    customerTransferJob: {
      findMany: mocks.findMany,
      updateMany: mocks.updateMany,
      findUnique: vi.fn(),
    },
    user: { findUnique: mocks.userFindUnique },
  },
}));

vi.mock("@/server/modules", () => ({
  moduleEnabled: mocks.moduleEnabled,
}));

vi.mock("./jobs", () => ({
  ENCRYPTED_PACKAGE_FILE: "package.fsmenc",
  EXPORT_PACKAGE_FILE: "package.zip",
  readStagedPackage: mocks.readStagedPackage,
  removeJobStaging: mocks.removeJobStaging,
  writeStagedFile: mocks.writeStagedFile,
}));

vi.mock("./reconcile", () => ({
  reconcileTransferJobFiles: mocks.reconcileTransferJobFiles,
}));

vi.mock("./build-package", () => ({
  buildCustomerPackageToFile: mocks.buildCustomerPackageToFile,
}));

vi.mock("./apply-import", () => ({
  applyImport: mocks.applyImport,
}));

vi.mock("./read-package", () => ({
  readPackage: mocks.readPackage,
}));

vi.mock("./analyse", () => ({
  analysePackage: mocks.analysePackage,
}));

vi.mock("./module-gate", () => ({
  disabledImportModules: mocks.disabledImportModules,
}));

import {
  claimNextTransferJob,
  processTransferJob,
  renewTransferLease,
  requeueStaleTransferJobs,
  transferLeaseMs,
  transferMaxAttempts,
} from "./worker";
import {
  EXPORT_PASSPHRASE_ENV,
  decryptPackageBuffer,
  isEncryptedPackage,
} from "./encryption";

function jobRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    actorId: "admin-1",
    kind: "EXPORT",
    status: "RUNNING",
    packageChecksum: null,
    sourceInstanceId: null,
    schemaVersion: null,
    customerIdsJson: ["c1"],
    countsJson: null,
    errorJson: null,
    resultJson: {},
    progressStage: "claimed",
    progressProcessed: 0,
    progressTotal: 0,
    previewTokenHash: null,
    previewExpiresAt: null,
    targetFingerprint: null,
    stagingPath: null,
    expiresAt: new Date(Date.now() + 60_000),
    leaseOwner: "worker-1",
    leaseExpiresAt: new Date(Date.now() + 60_000),
    attempts: 1,
    lastError: null,
    createdAt: new Date(),
    startedAt: new Date(),
    completedAt: null,
    updatedAt: new Date(),
    ...overrides,
  };
}

describe("DB-kø med lease-lås", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findMany.mockResolvedValue([]);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.removeJobStaging.mockResolvedValue(undefined);
    mocks.reconcileTransferJobFiles.mockResolvedValue({
      jobs: 0,
      filesDeleted: 0,
      filesKept: 0,
      filesMissing: 0,
    });
  });

  it("claimer atomisk med leaseOwner, leaseExpiresAt og attempts", async () => {
    const claimed = jobRow();
    mocks.queryRaw.mockResolvedValue([claimed]);

    const job = await claimNextTransferJob({
      workerId: "worker-claim",
      leaseMs: 60_000,
    });

    expect(job?.id).toBe("job-1");
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1);
    const call = mocks.queryRaw.mock.calls[0];
    const sql = String(call[0]);
    expect(sql).toContain('UPDATE "CustomerTransferJob"');
    expect(sql).toContain('"leaseOwner"');
    expect(sql).toContain('"leaseExpiresAt"');
    expect(sql).toContain('"attempts" = "attempts" + 1');
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("PENDING");
    expect(sql).toContain("QUEUED");
    const params = call.slice(1);
    expect(params).toContain("worker-claim");
    expect(params).toContain(60_000);
    expect(params).toContain(transferMaxAttempts());
  });

  it("returnerer null når køen er tom", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    await expect(claimNextTransferJob({ workerId: "w" })).resolves.toBeNull();
  });

  it("fornyer bare lease når workeren fortsatt eier jobben", async () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    mocks.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(
      renewTransferLease("job-1", "worker-1", { leaseMs: 30_000, now }),
    ).resolves.toBe(true);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "job-1", status: "RUNNING", leaseOwner: "worker-1" },
      data: {
        leaseExpiresAt: new Date(now.getTime() + 30_000),
        updatedAt: now,
      },
    });

    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      renewTransferLease("job-1", "worker-2", { leaseMs: 30_000, now }),
    ).resolves.toBe(false);
  });

  it("re-køer utløpt lease, dead-letterer ved maks forsøk og rydder staging", async () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    mocks.findMany
      .mockResolvedValueOnce([]) // reconcileTransferJobFilesFromJobs
      .mockResolvedValueOnce([
        { id: "export-requeue", kind: "EXPORT", attempts: 1 },
        { id: "export-exhausted", kind: "EXPORT", attempts: 3 },
        { id: "import-exhausted", kind: "IMPORT", attempts: 3 },
        { id: "import-requeue", kind: "IMPORT", attempts: 0 },
      ]);

    const handled = await requeueStaleTransferJobs(now, { maxAttempts: 3 });

    expect(handled).toBe(4);
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "export-requeue",
          status: "RUNNING",
        }),
        data: expect.objectContaining({
          status: "PENDING",
          startedAt: null,
          leaseOwner: null,
          leaseExpiresAt: null,
          progressStage: "requeued",
        }),
      }),
    );
    expect(mocks.removeJobStaging).toHaveBeenCalledWith("export-exhausted");

    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "export-exhausted" }),
        data: expect.objectContaining({
          status: "FAILED",
          stagingPath: null,
          lastError: "customer_transfer.worker_attempts_exhausted",
        }),
      }),
    );

    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "import-exhausted" }),
        data: expect.objectContaining({
          status: "FAILED",
          progressStage: "failed",
          lastError: "customer_transfer.worker_attempts_exhausted",
          errorJson: expect.objectContaining({
            code: "customer_transfer.worker_attempts_exhausted",
            messageKey: "errors.customerTransfer.workerAttemptsExhausted",
            stage: "worker",
            attempts: 3,
          }),
          leaseOwner: null,
          leaseExpiresAt: null,
        }),
      }),
    );
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "import-requeue" }),
        data: expect.objectContaining({
          status: "QUEUED",
          startedAt: null,
          leaseOwner: null,
        }),
      }),
    );
    expect(mocks.reconcileTransferJobFiles).toHaveBeenCalledWith("import-exhausted");
    expect(mocks.reconcileTransferJobFiles).toHaveBeenCalledWith("import-requeue");
  });

  it("fanger eldre RUNNING-jobber uten lease via updatedAt-grensen", async () => {
    const now = new Date("2026-12-18T12:00:00.000Z");
    mocks.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    await requeueStaleTransferJobs(now);
    const query = mocks.findMany.mock.calls[1][0];
    expect(query.where.status).toBe("RUNNING");
    expect(query.where.OR).toEqual(
      expect.arrayContaining([
        { leaseExpiresAt: { lte: now } },
        {
          leaseExpiresAt: null,
          updatedAt: { lt: expect.any(Date) },
        },
      ]),
    );
  });

  it("leaser og maks forsøk kan konfigureres med miljøvariabler", () => {
    const previousLease = process.env.CUSTOMER_TRANSFER_LEASE_MS;
    const previousMax = process.env.CUSTOMER_TRANSFER_MAX_ATTEMPTS;
    try {
      process.env.CUSTOMER_TRANSFER_LEASE_MS = "45000";
      process.env.CUSTOMER_TRANSFER_MAX_ATTEMPTS = "7";
      expect(transferLeaseMs()).toBe(45_000);
      expect(transferMaxAttempts()).toBe(7);
      process.env.CUSTOMER_TRANSFER_LEASE_MS = "10";
      expect(transferLeaseMs()).toBe(300_000);
      process.env.CUSTOMER_TRANSFER_MAX_ATTEMPTS = "0";
      expect(transferMaxAttempts()).toBe(3);
    } finally {
      if (previousLease === undefined) delete process.env.CUSTOMER_TRANSFER_LEASE_MS;
      else process.env.CUSTOMER_TRANSFER_LEASE_MS = previousLease;
      if (previousMax === undefined) delete process.env.CUSTOMER_TRANSFER_MAX_ATTEMPTS;
      else process.env.CUSTOMER_TRANSFER_MAX_ATTEMPTS = previousMax;
    }
  });

  it("krypterer eksporten i workeren, skriver artifact-checksum og lagrer .fsmenc", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fsm-worker-enc-"));
    const previousPassphrase = process.env[EXPORT_PASSPHRASE_ENV];
    const passphrase = "worker eksport passfrase 123";
    process.env[EXPORT_PASSPHRASE_ENV] = passphrase;
    try {
      const plainZip = Buffer.from("PK\u0003\u0004zippayload-for-worker");
      mocks.userFindUnique.mockResolvedValue({
        id: "admin-1",
        name: "Admin",
        email: "a@example.test",
        role: "ADMIN",
        isActive: true,
        departmentId: null,
      });
      mocks.buildCustomerPackageToFile.mockImplementation(
        async (_actor: unknown, _options: unknown, _at: unknown, dest: string) => {
          await fs.writeFile(dest, plainZip);
          return {
            filePath: dest,
            checksum: createHash("sha256").update(plainZip).digest("hex"),
            size: plainZip.length,
            manifest: {
              source: { instanceId: "inst" },
              schemaVersion: "1.1",
              packageId: "pkg",
            },
            counts: { files: 0 },
            warnings: [],
            customerIds: ["c1"],
            entries: [],
          };
        },
      );
      let stagedContent: Buffer | null = null;
      mocks.writeStagedFile.mockImplementation(
        async (_jobId: string, sourcePath: string, name: string) => {
          expect(name).toBe("package.fsmenc");
          stagedContent = await fs.readFile(sourcePath);
          return "staging/package.fsmenc";
        },
      );
      mocks.updateMany.mockResolvedValue({ count: 1 });

      const job = jobRow({
        resultJson: {
          requestFingerprint: "fp",
          exportOptions: {
            customerIds: ["c1"],
            includeFiles: true,
            includeDeleted: false,
            includeLegalHold: false,
            includeAudit: true,
            includeSignatures: false,
            encrypt: true,
          },
        },
      });
      await processTransferJob(job, { leaseOwner: "worker-1" });

      expect(stagedContent).not.toBeNull();
      const artifact = stagedContent as unknown as Buffer;
      expect(isEncryptedPackage(artifact)).toBe(true);
      expect(decryptPackageBuffer(artifact, passphrase)).toEqual(plainZip);
      const readyCall = mocks.updateMany.mock.calls.find(
        (call) => call[0]?.data?.status === "READY",
      );
      expect(readyCall).toBeTruthy();
      const data = readyCall?.[0]?.data as Record<string, unknown>;
      expect(data.packageChecksum).toBe(
        createHash("sha256").update(plainZip).digest("hex"),
      );
      expect(data.stagingPath).toBe("staging/package.fsmenc");
      expect(data.leaseOwner).toBeNull();
      expect(data.leaseExpiresAt).toBeNull();
      expect(data.resultJson).toMatchObject({
        encrypted: true,
        archiveVerified: true,
        packageSize: plainZip.length,
        artifactChecksum: createHash("sha256").update(artifact).digest("hex"),
        artifactSize: artifact.length,
      });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
      if (previousPassphrase === undefined) delete process.env[EXPORT_PASSPHRASE_ENV];
      else process.env[EXPORT_PASSPHRASE_ENV] = previousPassphrase;
    }
  });

  it("feiler med stabil kode når kryptert eksport mangler nøkkel", async () => {
    const previousPassphrase = process.env[EXPORT_PASSPHRASE_ENV];
    delete process.env[EXPORT_PASSPHRASE_ENV];
    mocks.updateMany.mockResolvedValue({ count: 1 });
    try {
      const job = jobRow({
        resultJson: {
          exportOptions: {
            customerIds: ["c1"],
            includeFiles: true,
            includeDeleted: false,
            includeLegalHold: false,
            includeAudit: true,
            includeSignatures: false,
            encrypt: true,
          },
        },
      });
      await processTransferJob(job, { leaseOwner: "worker-1" });
      expect(mocks.buildCustomerPackageToFile).not.toHaveBeenCalled();
      expect(mocks.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: "job-1",
            status: "RUNNING",
            leaseOwner: "worker-1",
          }),
          data: expect.objectContaining({
            status: "FAILED",
            lastError: "customer_transfer.encryption_key_missing",
            errorJson: expect.objectContaining({
              code: "customer_transfer.encryption_key_missing",
              messageKey: "errors.customerTransfer.encryptionKeyMissing",
              stage: "encrypt",
            }),
          }),
        }),
      );
    } finally {
      if (previousPassphrase === undefined) delete process.env[EXPORT_PASSPHRASE_ENV];
      else process.env[EXPORT_PASSPHRASE_ENV] = previousPassphrase;
    }
  });
});
