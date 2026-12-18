import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  auditStandalone: vi.fn(),
  findJobForActor: vi.fn(),
  readStagedObject: vi.fn(),
  findReusableExportJob: vi.fn(),
  claimExportJob: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  default: {
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    customerTransferJob: { update: vi.fn(), updateMany: vi.fn() },
    customer: { count: vi.fn(), findMany: vi.fn() },
  },
}));

vi.mock("@/lib/audit", () => ({
  audit: mocks.audit,
  auditStandalone: mocks.auditStandalone,
}));

vi.mock("@/lib/customer-transfer/jobs", () => ({
  abortJob: vi.fn(),
  claimExportJob: mocks.claimExportJob,
  cleanupExpiredTransfers: vi.fn(),
  createTransferJob: vi.fn(),
  ENCRYPTED_PACKAGE_FILE: "package.fsmenc",
  EXPORT_PACKAGE_FILE: "package.zip",
  findJobForActor: mocks.findJobForActor,
  findReusableExportJob: mocks.findReusableExportJob,
  isJobExpired: vi.fn(() => false),
  previewToken: vi.fn(),
  previewTokenValid: vi.fn(),
  readStagedObject: mocks.readStagedObject,
  readStagedPackage: vi.fn(),
  removeJobStaging: vi.fn(),
  writeStagedPackage: vi.fn(),
}));

vi.mock("@/lib/customer-transfer/build-package", () => ({
  buildCustomerPackage: vi.fn(),
}));

import {
  decryptPackageBuffer,
  encryptPackageBuffer,
} from "@/lib/customer-transfer/encryption";

import {
  downloadExportKey,
  downloadExportPackage,
} from "@/server/customer-transfer";

const actor = {
  id: "admin-1",
  name: "Test",
  email: "test@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
  permissions: [],
  permissionsCustomized: false,
  roleDefinition: { permissions: [] },
};

const passphrase = "eksport passfrase til admin";
const checksum = "a".repeat(64);

function readyJob(overrides: Record<string, unknown> = {}) {
  return {
    id: "job-1",
    actorId: "admin-1",
    kind: "EXPORT",
    status: "READY",
    packageChecksum: checksum,
    sourceInstanceId: "inst",
    schemaVersion: "1.1",
    customerIdsJson: ["c1"],
    countsJson: { files: 0 },
    errorJson: null,
    resultJson: {
      encrypted: true,
      packageSize: 17,
      artifactChecksum: "b".repeat(64),
      artifactSize: 100,
    },
    progressStage: "ready",
    progressProcessed: 0,
    progressTotal: 0,
    previewTokenHash: null,
    previewExpiresAt: null,
    targetFingerprint: null,
    stagingPath: "job/package.fsmenc",
    expiresAt: new Date(Date.now() + 86_400_000),
    createdAt: new Date(),
    startedAt: null,
    completedAt: new Date(),
    updatedAt: new Date(),
    leaseOwner: null,
    leaseExpiresAt: null,
    attempts: 1,
    lastError: null,
    ...overrides,
  };
}

describe("adminflyt for kryptert eksport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CUSTOMER_TRANSFER_EXPORT_PASSPHRASE = passphrase;
    mocks.auditStandalone.mockResolvedValue(undefined);
  });

  it("laster ned nøkkelfilen bare for kryptert READY-eksport og reviderer uten hemmeligheten", async () => {
    mocks.findJobForActor.mockResolvedValue(readyJob());
    const result = await downloadExportKey(actor, "job-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.content).toContain(passphrase);
    expect(result.data.fileName).toBe(`fsm-transfer-key-${checksum.slice(0, 8)}.txt`);
    expect(mocks.auditStandalone).toHaveBeenCalledTimes(1);
    const auditCall = mocks.auditStandalone.mock.calls[0][0];
    expect(auditCall.actionCode).toBe("transfer.export.key_downloaded");
    expect(JSON.stringify(auditCall)).not.toContain(passphrase);
  });

  it("avviser nøkkelnedlasting for ukryptert jobb og manglende serverkonfig", async () => {
    mocks.findJobForActor.mockResolvedValue(
      readyJob({ resultJson: { packageSize: 17 } }),
    );
    const notEncrypted = await downloadExportKey(actor, "job-1");
    expect(notEncrypted).toMatchObject({
      ok: false,
      status: 409,
      code: "customer_transfer.invalid_job_state",
    });

    mocks.findJobForActor.mockResolvedValue(readyJob());
    delete process.env.CUSTOMER_TRANSFER_EXPORT_PASSPHRASE;
    const missing = await downloadExportKey(actor, "job-1");
    expect(missing).toMatchObject({
      ok: false,
      status: 500,
      code: "customer_transfer.encryption_key_missing",
    });
  });

  it("verifiserer artifact-sjekksum før kryptert nedlasting og returnerer .fsmenc", async () => {
    const plain = Buffer.from("PK\u0003\u0004innhold-her");
    const artifact = encryptPackageBuffer(plain, passphrase);
    const job = readyJob({
      packageChecksum: "c".repeat(64),
      resultJson: {
        encrypted: true,
        packageSize: plain.length,
        artifactChecksum: (await import("node:crypto"))
          .createHash("sha256")
          .update(artifact)
          .digest("hex"),
        artifactSize: artifact.length,
      },
    });
    mocks.findJobForActor.mockResolvedValue(job);
    mocks.readStagedObject.mockResolvedValue(artifact);
    const result = await downloadExportPackage(actor, "job-1");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.contentType).toBe("application/octet-stream");
    expect(result.data.encrypted).toBe(true);
    expect(result.data.fileName.endsWith(".fsmenc")).toBe(true);
    expect(result.data.buffer).toEqual(artifact);
    expect(decryptPackageBuffer(result.data.buffer, passphrase)).toEqual(plain);

    const tampered = Buffer.from(artifact);
    tampered[tampered.length - 1] ^= 0xff;
    mocks.readStagedObject.mockResolvedValue(tampered);
    const failed = await downloadExportPackage(actor, "job-1");
    expect(failed).toMatchObject({
      ok: false,
      status: 500,
      code: "customer_transfer.verification_failed",
    });
  });
});
