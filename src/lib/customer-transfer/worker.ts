// i18n-ignore-file: workerkøen bruker stabile koder og tekniske statuser.
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { moduleEnabled } from "@/server/modules";
import type { ServiceActor } from "@/server/actor";
import { applyImport } from "./apply-import";
import { analysePackage } from "./analyse";
import { buildCustomerPackageToFile } from "./build-package";
import { readPackage } from "./read-package";
import {
  TRANSFER_ERROR,
  TRANSFER_KIND,
  TRANSFER_LIMITS,
  TRANSFER_STATUS,
  normalisePolicies,
} from "./constants";
import {
  ENCRYPTED_PACKAGE_FILE,
  EXPORT_PACKAGE_FILE,
  readStagedPackage,
  removeJobStaging,
  writeStagedFile,
} from "./jobs";
import { disabledImportModules } from "./module-gate";
import { reconcileTransferJobFiles } from "./reconcile";
import { normaliseExportOptions } from "./export-request";
import {
  encryptFileStream,
  exportEncryptionPassphrase,
} from "./encryption";
import { sha256File, verifyZipBuffer } from "./zip-stream";
import type { ExportOptions, ImportOptions } from "./types";

/**
 * Vedvarende worker for kundeoverføring (XFER-01).
 *
 * Køen er `CustomerTransferJob` selv, med DB-basert lease-lås:
 * - `claimNextTransferJob()` tar én jobb atomisk med `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED)`,
 *   setter `RUNNING`, `leaseOwner`, `leaseExpiresAt` og øker `attempts`.
 * - Mens jobben kjører fornyer workeren leasen med jevne mellomrom
 *   (`renewTransferLease`). Alle tilstandsoverganger er betinget av at
 *   workeren fortsatt eier leasen, slik at en annen worker kan overta en
 *   utløpt jobb uten at den gamle overskriver resultatet.
 * - `requeueStaleTransferJobs()` setter jobber med utløpt lease tilbake til
 *   PENDING (eksport) / QUEUED (import), eller dead-letterer dem som FAILED
 *   med stabil `errorJson` når `CUSTOMER_TRANSFER_MAX_ATTEMPTS` er nådd.
 *
 * Workeren kjører som egen prosess (`scripts/customer-transfer-worker.ts`).
 * App-prosessen starter den bare hvis `CUSTOMER_TRANSFER_IN_APP_WORKER=true`
 * er satt bevisst (bakoverkompatibel nødutgang).
 */

export type TransferJobRow = {
  id: string;
  actorId: string;
  kind: string;
  status: string;
  packageChecksum: string | null;
  sourceInstanceId: string | null;
  schemaVersion: string | null;
  customerIdsJson: unknown;
  countsJson: unknown;
  errorJson: unknown;
  resultJson: unknown;
  progressStage: string | null;
  progressProcessed: number;
  progressTotal: number;
  previewTokenHash: string | null;
  previewExpiresAt: Date | null;
  targetFingerprint: string | null;
  stagingPath: string | null;
  expiresAt: Date | null;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  updatedAt: Date;
};

export const TRANSFER_WORKER_DEFAULTS = {
  pollMs: 3_000,
  leaseMs: 5 * 60_000,
  maxAttempts: 3,
  requeueIntervalMs: 30_000,
} as const;

function envInt(name: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER): number {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function transferLeaseMs(): number {
  return envInt("CUSTOMER_TRANSFER_LEASE_MS", TRANSFER_WORKER_DEFAULTS.leaseMs, 5_000, 24 * 60 * 60_000);
}

export function transferMaxAttempts(): number {
  return envInt("CUSTOMER_TRANSFER_MAX_ATTEMPTS", TRANSFER_WORKER_DEFAULTS.maxAttempts, 1, 100);
}

export function transferPollMs(): number {
  return envInt("CUSTOMER_TRANSFER_WORKER_POLL_MS", TRANSFER_WORKER_DEFAULTS.pollMs, 100, 60 * 60_000);
}

export function defaultTransferWorkerId(): string {
  const configured = process.env.CUSTOMER_TRANSFER_WORKER_ID?.trim();
  if (configured) return configured.slice(0, 128);
  return `transfer-${os.hostname().slice(0, 32)}-${process.pid}-${randomUUID().slice(0, 8)}`;
}

const LEGACY_STALE_JOB_MS = Math.max(
  5 * 60_000,
  Number.parseInt(process.env.CUSTOMER_TRANSFER_STALE_JOB_MS ?? "", 10) ||
    60 * 60_000,
);

async function jobActor(actorId: string): Promise<ServiceActor> {
  const user = await prisma.user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      departmentId: true,
    },
  });
  // En slettet bruker må ikke stoppe en allerede bestilt eksport. Revisjonen
  // beholder bare id-en; vi finner ikke på navn eller e-post.
  return (
    user ?? {
      id: actorId,
      name: null,
      email: null,
      role: "ADMIN",
      isActive: false,
      departmentId: null,
    }
  );
}

function resultRecord(job: { resultJson: unknown }): Record<string, unknown> {
  return job.resultJson && typeof job.resultJson === "object"
    ? (job.resultJson as Record<string, unknown>)
    : {};
}

function exportOptionsFrom(job: TransferJobRow): ExportOptions {
  const stored = resultRecord(job).exportOptions;
  if (stored && typeof stored === "object") {
    return stored as ExportOptions;
  }
  // Eldre PENDING-jobber (før worker-flyttingen) har bare kunde-ID-ene.
  return normaliseExportOptions({
    customerIds: Array.isArray(job.customerIdsJson)
      ? (job.customerIdsJson as string[])
      : [],
  });
}

type LeaseContext = {
  leaseOwner?: string;
  leaseLost: boolean;
};

function runningWhere(job: TransferJobRow, ctx: LeaseContext) {
  return {
    id: job.id,
    status: TRANSFER_STATUS.running,
    ...(ctx.leaseOwner ? { leaseOwner: ctx.leaseOwner } : {}),
  };
}

async function updateRunning(
  job: TransferJobRow,
  ctx: LeaseContext,
  data: Record<string, unknown>,
): Promise<boolean> {
  const updated = await prisma.customerTransferJob.updateMany({
    where: runningWhere(job, ctx),
    data: { ...data, updatedAt: new Date() },
  });
  if (updated.count === 0 && ctx.leaseOwner) ctx.leaseLost = true;
  return updated.count > 0;
}

/**
 * Henter og låser neste jobb atomisk. Eksport PENDING og import QUEUED.
 * Claimen setter lease og øker `attempts` i samme UPDATE.
 */
export async function claimNextTransferJob(
  options: {
    workerId?: string;
    leaseMs?: number;
    maxAttempts?: number;
  } = {},
): Promise<TransferJobRow | null> {
  const workerId = (options.workerId ?? defaultTransferWorkerId()).slice(0, 128);
  const leaseMs = Math.max(1_000, options.leaseMs ?? transferLeaseMs());
  const maxAttempts = Math.max(1, options.maxAttempts ?? transferMaxAttempts());
  const rows = await prisma.$queryRaw<TransferJobRow[]>`
    UPDATE "CustomerTransferJob"
    SET "status" = 'RUNNING',
        "startedAt" = COALESCE("startedAt", now()),
        "progressStage" = 'claimed',
        "leaseOwner" = ${workerId},
        "leaseExpiresAt" = now() + (${leaseMs} * interval '1 millisecond'),
        "attempts" = "attempts" + 1,
        "updatedAt" = now()
    WHERE "id" = (
      SELECT "id"
      FROM "CustomerTransferJob"
      WHERE (
        ("kind" = 'EXPORT' AND "status" = 'PENDING')
        OR ("kind" = 'IMPORT' AND "status" = 'QUEUED')
      )
        AND ("expiresAt" IS NULL OR "expiresAt" > now())
        AND "attempts" < ${maxAttempts}
      ORDER BY "createdAt"
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *
  `;
  return rows[0] ?? null;
}

/** Fornyer lease for en jobb workeren fortsatt eier. */
export async function renewTransferLease(
  jobId: string,
  leaseOwner: string,
  options: { leaseMs?: number; now?: Date } = {},
): Promise<boolean> {
  const leaseMs = Math.max(1_000, options.leaseMs ?? transferLeaseMs());
  const now = options.now ?? new Date();
  const updated = await prisma.customerTransferJob.updateMany({
    where: {
      id: jobId,
      status: TRANSFER_STATUS.running,
      leaseOwner,
    },
    data: {
      leaseExpiresAt: new Date(now.getTime() + leaseMs),
      updatedAt: now,
    },
  });
  return updated.count > 0;
}

function expiredLeaseWhere(now: Date, legacyCutoff: Date) {
  return {
    OR: [
      { leaseExpiresAt: { lte: now } },
      { leaseExpiresAt: null, updatedAt: { lt: legacyCutoff } },
    ],
  };
}

/**
 * Setter jobber som en krasjet prosess etterlot i RUNNING tilbake i køen, og
 * dead-letterer jobber som har brukt opp forsøkene. Kalles ved workerstart
 * og med jevne mellomrom.
 */
export async function requeueStaleTransferJobs(
  now = new Date(),
  options: { maxAttempts?: number } = {},
): Promise<number> {
  // Rydd eventuelle halvskrevne sluttfiler før importen prøves på nytt.
  await reconcileTransferJobFilesFromJobs();

  const maxAttempts = Math.max(1, options.maxAttempts ?? transferMaxAttempts());
  const legacyCutoff = new Date(now.getTime() - LEGACY_STALE_JOB_MS);
  const stale = await prisma.customerTransferJob.findMany({
    where: {
      status: TRANSFER_STATUS.running,
      ...expiredLeaseWhere(now, legacyCutoff),
    },
    select: { id: true, kind: true, attempts: true },
    orderBy: { createdAt: "asc" },
    take: 200,
  });

  let handled = 0;
  let deadLettered = 0;
  let requeuedImports = 0;
  let requeuedExports = 0;

  for (const row of stale) {
    const attempts = row.attempts ?? 0;
    const leaseFilter = expiredLeaseWhere(now, legacyCutoff);
    if (attempts >= maxAttempts) {
      const code = TRANSFER_ERROR.worker_attempts_exhausted;
      const updated = await prisma.customerTransferJob.updateMany({
        where: {
          id: row.id,
          status: TRANSFER_STATUS.running,
          ...leaseFilter,
        },
        data: {
          status: TRANSFER_STATUS.failed,
          progressStage: "failed",
          errorJson: {
            code,
            messageKey: "errors.customerTransfer.workerAttemptsExhausted",
            stage: "worker",
            attempts,
          },
          lastError: code,
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: now,
          updatedAt: now,
          ...(row.kind === TRANSFER_KIND.export ? { stagingPath: null } : {}),
        },
      });
      if (updated.count === 0) continue;
      handled += 1;
      deadLettered += 1;
      if (row.kind === TRANSFER_KIND.export) {
        await removeJobStaging(row.id).catch(() => undefined);
      } else {
        await reconcileTransferJobFiles(row.id).catch(() => undefined);
      }
      continue;
    }

    const nextStatus =
      row.kind === TRANSFER_KIND.export
        ? TRANSFER_STATUS.pending
        : TRANSFER_STATUS.queued;
    const updated = await prisma.customerTransferJob.updateMany({
      where: {
        id: row.id,
        status: TRANSFER_STATUS.running,
        ...leaseFilter,
      },
      data: {
        status: nextStatus,
        startedAt: null,
        progressStage: "requeued",
        leaseOwner: null,
        leaseExpiresAt: null,
        updatedAt: now,
      },
    });
    if (updated.count === 0) continue;
    handled += 1;
    if (row.kind === TRANSFER_KIND.export) {
      requeuedExports += 1;
    } else {
      requeuedImports += 1;
      // Før en krasjet import kjøres på nytt, må filene fra det forrige
      // forsøket avstemmes mens den gamle fillisten fortsatt finnes.
      await reconcileTransferJobFiles(row.id).catch(() => undefined);
    }
  }

  if (handled > 0) {
    logger.warn("Requeued stale customer transfer jobs", {
      exports: requeuedExports,
      imports: requeuedImports,
      deadLettered,
    });
  }
  return handled;
}

async function reconcileTransferJobFilesFromJobs(): Promise<void> {
  const jobs = await prisma.customerTransferJob.findMany({
    where: {
      kind: TRANSFER_KIND.import,
      status: {
        in: [
          TRANSFER_STATUS.failed,
          TRANSFER_STATUS.aborted,
          TRANSFER_STATUS.expired,
        ],
      },
    },
    select: { id: true },
    take: 200,
  });
  for (const job of jobs) {
    await reconcileTransferJobFiles(job.id).catch(() => undefined);
  }
}

export async function failTransferJob(
  jobId: string,
  input: {
    code: string;
    messageKey: string;
    stage: string;
    keepStaging: boolean;
  },
  leaseOwner?: string,
): Promise<boolean> {
  const updated = await prisma.customerTransferJob
    .updateMany({
      where: {
        id: jobId,
        status: TRANSFER_STATUS.running,
        ...(leaseOwner ? { leaseOwner } : {}),
      },
      data: {
        status: TRANSFER_STATUS.failed,
        errorJson: {
          code: input.code,
          messageKey: input.messageKey,
          stage: input.stage,
        },
        lastError: input.code,
        progressStage: input.stage,
        completedAt: new Date(),
        previewTokenHash: null,
        previewExpiresAt: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        ...(input.keepStaging ? {} : { stagingPath: null }),
      },
    })
    .catch(() => ({ count: 0 }));
  // Mistet lease: en annen worker kan eie jobben og stagingen nå. Rør ingenting.
  if (updated.count === 0 && leaseOwner) return false;
  if (!input.keepStaging) {
    await removeJobStaging(jobId);
  } else {
    await reconcileTransferJobFiles(jobId).catch(() => undefined);
  }
  return updated.count > 0;
}

async function processExportJob(
  job: TransferJobRow,
  ctx: LeaseContext,
): Promise<void> {
  const options = exportOptionsFrom(job);
  const exportedAt = new Date();

  if (options.encrypt && !exportEncryptionPassphrase()) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.encryption_key_missing,
        messageKey: "errors.customerTransfer.encryptionKeyMissing",
        stage: "encrypt",
        keepStaging: false,
      },
      ctx.leaseOwner,
    );
    return;
  }

  await removeJobStaging(job.id);
  if (!(await updateRunning(job, ctx, { progressStage: "build" }))) return;

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "fsm-transfer-export-"));
  const zipPath = path.join(tempDir, EXPORT_PACKAGE_FILE);
  const encryptedPath = path.join(tempDir, ENCRYPTED_PACKAGE_FILE);
  try {
    const actor = await jobActor(job.actorId);
    const built = await buildCustomerPackageToFile(
      actor,
      options,
      exportedAt,
      zipPath,
    );
    if (built.customerIds.length === 0) {
      await failTransferJob(
        job.id,
        {
          code: TRANSFER_ERROR.not_found,
          messageKey: "errors.customerTransfer.customerNotFound",
          stage: "build",
          keepStaging: false,
        },
        ctx.leaseOwner,
      );
      return;
    }

    let stagingSource = zipPath;
    let stagingName = EXPORT_PACKAGE_FILE;
    let artifactChecksum = built.checksum;
    let artifactSize = built.size;

    if (options.encrypt) {
      if (!(await updateRunning(job, ctx, { progressStage: "encrypt" }))) return;
      const passphrase = exportEncryptionPassphrase();
      if (!passphrase) {
        await failTransferJob(
          job.id,
          {
            code: TRANSFER_ERROR.encryption_key_missing,
            messageKey: "errors.customerTransfer.encryptionKeyMissing",
            stage: "encrypt",
            keepStaging: false,
          },
          ctx.leaseOwner,
        );
        return;
      }
      const encrypted = await encryptFileStream(
        zipPath,
        encryptedPath,
        passphrase,
      );
      const check = await sha256File(encryptedPath);
      if (check.checksum !== encrypted.checksum || check.size !== encrypted.size) {
        await failTransferJob(
          job.id,
          {
            code: TRANSFER_ERROR.verification_failed,
            messageKey: "errors.customerTransfer.verificationFailed",
            stage: "encrypt",
            keepStaging: false,
          },
          ctx.leaseOwner,
        );
        return;
      }
      stagingSource = encryptedPath;
      stagingName = ENCRYPTED_PACKAGE_FILE;
      artifactChecksum = encrypted.checksum;
      artifactSize = encrypted.size;
    }

    if (artifactSize > TRANSFER_LIMITS.maxPackageBytes) {
      await failTransferJob(
        job.id,
        {
          code: TRANSFER_ERROR.package_too_large,
          messageKey: "errors.customerTransfer.packageTooLarge",
          stage: "stage",
          keepStaging: false,
        },
        ctx.leaseOwner,
      );
      return;
    }

    if (!(await updateRunning(job, ctx, { progressStage: "stage" }))) return;
    const stagingPath = await writeStagedFile(job.id, stagingSource, stagingName);
    const expiresAt = new Date(Date.now() + TRANSFER_LIMITS.exportTtlMs);
    const previous = resultRecord(job);

    const updated = await prisma.customerTransferJob.updateMany({
      where: runningWhere(job, ctx),
      data: {
        status: TRANSFER_STATUS.ready,
        packageChecksum: built.checksum,
        sourceInstanceId: built.manifest.source.instanceId,
        schemaVersion: built.manifest.schemaVersion,
        countsJson: built.counts,
        resultJson: {
          ...previous,
          warnings: built.warnings.length,
          customerCount: built.customerIds.length,
          packageId: built.manifest.packageId,
          packageChecksum: built.checksum,
          packageSize: built.size,
          artifactChecksum,
          artifactSize,
          encrypted: Boolean(options.encrypt),
          archiveVerified: true,
          archiveEntries: built.entries.length,
        },
        stagingPath,
        expiresAt,
        progressStage: "ready",
        progressProcessed: built.counts.files ?? 0,
        progressTotal: built.counts.files ?? 0,
        completedAt: new Date(),
        leaseOwner: null,
        leaseExpiresAt: null,
        lastError: null,
      },
    });
    // Jobben kan ha blitt avbrutt eller fått ny eier mens pakken ble bygget.
    // Da skal den ikke gjenoppstå som READY eller legge igjen en nedlastbar fil.
    if (updated.count === 0) {
      await removeJobStaging(job.id);
    }
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function processImportJob(
  job: TransferJobRow,
  ctx: LeaseContext,
): Promise<void> {
  const stored = resultRecord(job);
  const confirm =
    stored.confirm && typeof stored.confirm === "object"
      ? (stored.confirm as Record<string, unknown>)
      : null;
  if (!confirm) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.invalid_job_state,
        messageKey: "errors.customerTransfer.invalidJobState",
        stage: "confirm",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }

  const buffer = await readStagedPackage(job.id);
  if (!buffer) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.job_expired,
        messageKey: "errors.customerTransfer.jobExpired",
        stage: "read",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }

  if (!(await updateRunning(job, ctx, { progressStage: "validate" }))) return;

  try {
    verifyZipBuffer(buffer, {
      ...(job.packageChecksum ? { checksum: job.packageChecksum } : {}),
      ...(typeof stored.size === "number" ? { size: stored.size } : {}),
    });
  } catch {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.verification_failed,
        messageKey: "errors.customerTransfer.verificationFailed",
        stage: "validate",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }

  const read = readPackage(buffer);
  if (!read.ok) {
    await failTransferJob(
      job.id,
      {
        code: read.errors[0]?.code ?? TRANSFER_ERROR.invalid_manifest,
        messageKey:
          read.errors[0]?.messageKey ??
          "errors.customerTransfer.invalidManifest",
        stage: "validate",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }
  if (read.result.checksum !== job.packageChecksum) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.checksum_mismatch,
        messageKey: "errors.customerTransfer.checksumMismatch",
        stage: "validate",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }

  const options: ImportOptions = {
    createMissingReferences: confirm.createMissingReferences === true,
    restoreDeleted: false,
  };
  const policies = normalisePolicies(confirm.policies);
  const analysis = await analysePackage(read.result, policies, options);
  const disabled = await disabledImportModules(analysis.entities);
  if (disabled.length > 0) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.module_disabled,
        messageKey: "errors.customerTransfer.moduleDisabled",
        stage: "validate",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }
  if (job.targetFingerprint && analysis.fingerprint !== job.targetFingerprint) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.preview_stale,
        messageKey: "errors.customerTransfer.previewStale",
        stage: "validate",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }
  if (!analysis.canImport) {
    await failTransferJob(
      job.id,
      {
        code: TRANSFER_ERROR.conflict,
        messageKey: "errors.customerTransfer.conflict",
        stage: "validate",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }

  if (ctx.leaseLost) throw new Error("transfer_lease_lost");
  if (!(await updateRunning(job, ctx, { progressStage: "apply" }))) return;

  const applied = await applyImport({
    actor: await jobActor(job.actorId),
    jobId: job.id,
    read: read.result,
    policies,
    options,
    expectedStatuses: [TRANSFER_STATUS.running],
    ...(ctx.leaseOwner ? { expectedLeaseOwner: ctx.leaseOwner } : {}),
  });
  if (!applied.ok) {
    await failTransferJob(
      job.id,
      {
        code: applied.errors[0]?.code ?? TRANSFER_ERROR.import_failed,
        messageKey:
          applied.errors[0]?.messageKey ??
          "errors.customerTransfer.importFailed",
        stage: "apply",
        keepStaging: true,
      },
      ctx.leaseOwner,
    );
    return;
  }

  await removeJobStaging(job.id);
  await prisma.customerTransferJob.updateMany({
    where: { id: job.id, status: TRANSFER_STATUS.completed },
    data: { stagingPath: null },
  });
}

/** Kjører én hentet jobb. Feil oversettes til en stabil FAILED-tilstand. */
export async function processTransferJob(
  job: TransferJobRow,
  options: { leaseOwner?: string } = {},
): Promise<void> {
  const owner = options.leaseOwner ?? job.leaseOwner ?? undefined;
  const ctx: LeaseContext = { leaseOwner: owner, leaseLost: false };
  let heartbeat: NodeJS.Timeout | undefined;
  if (owner) {
    const intervalMs = Math.max(1_000, Math.floor(transferLeaseMs() / 3));
    heartbeat = setInterval(() => {
      void renewTransferLease(job.id, owner)
        .then((ok) => {
          if (!ok) ctx.leaseLost = true;
        })
        .catch(() => undefined);
    }, intervalMs);
    heartbeat.unref?.();
  }

  try {
    if (job.kind === TRANSFER_KIND.export) {
      await processExportJob(job, ctx);
    } else if (job.kind === TRANSFER_KIND.import) {
      await processImportJob(job, ctx);
    } else {
      await failTransferJob(
        job.id,
        {
          code: TRANSFER_ERROR.invalid_job_state,
          messageKey: "errors.customerTransfer.invalidJobState",
          stage: "claim",
          keepStaging: false,
        },
        ctx.leaseOwner,
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message === "transfer_lease_lost") {
      logger.warn("Customer transfer worker lost its lease", {
        jobId: job.id,
        kind: job.kind,
      });
      return;
    }
    logger.error("Customer transfer job failed", {
      jobId: job.id,
      kind: job.kind,
      error: error instanceof Error ? error.message.slice(0, 500) : "unknown",
    });
    await failTransferJob(
      job.id,
      {
        code:
          job.kind === TRANSFER_KIND.export
            ? TRANSFER_ERROR.export_failed
            : TRANSFER_ERROR.import_failed,
        messageKey:
          job.kind === TRANSFER_KIND.export
            ? "errors.customerTransfer.exportFailed"
            : "errors.customerTransfer.importFailed",
        stage: "worker",
        keepStaging: job.kind === TRANSFER_KIND.import,
      },
      ctx.leaseOwner,
    );
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
}

/** Tømmer køen én gang. Brukes av workeren og av integrasjonstester. */
export async function runTransferQueueOnce(
  limit = 20,
  options: { workerId?: string; leaseMs?: number } = {},
): Promise<number> {
  const workerId = options.workerId ?? defaultTransferWorkerId();
  let processed = 0;
  while (processed < limit) {
    const job = await claimNextTransferJob({ workerId, leaseMs: options.leaseMs });
    if (!job) break;
    await processTransferJob(job, { leaseOwner: workerId });
    processed += 1;
  }
  return processed;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type TransferWorkerOptions = {
  workerId?: string;
  pollMs?: number;
  leaseMs?: number;
  maxAttempts?: number;
  limit?: number;
  once?: boolean;
  signal?: AbortSignal;
};

export type TransferWorkerRunResult = {
  workerId: string;
  processed: number;
  requeued: number;
};

/**
 * Én runde: re-køer utløpte leases og tømmer køen til den er tom (eller
 * `limit` er nådd). Returnerer antall prosesserte jobber.
 */
export async function runTransferWorkerOnce(
  options: TransferWorkerOptions = {},
): Promise<TransferWorkerRunResult> {
  const workerId = (options.workerId ?? defaultTransferWorkerId()).slice(0, 128);
  const leaseMs = options.leaseMs ?? transferLeaseMs();
  const requeued = await requeueStaleTransferJobs(new Date(), {
    ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
  });
  const processed = await runTransferQueueOnce(options.limit ?? 1000, {
    workerId,
    leaseMs,
  });
  return { workerId, processed, requeued };
}

/**
 * Langvarig worker-løkke for den separate prosessen. Poller DB-køen, fornyer
 * leases via `processTransferJob` og re-køer utløpte leases med jevne
 * mellomrom. Avslutter ryddig på `signal`.
 */
export async function runTransferWorker(
  options: TransferWorkerOptions = {},
): Promise<TransferWorkerRunResult> {
  if (options.once) return runTransferWorkerOnce(options);
  const workerId = (options.workerId ?? defaultTransferWorkerId()).slice(0, 128);
  const leaseMs = options.leaseMs ?? transferLeaseMs();
  const pollMs = options.pollMs ?? transferPollMs();
  const requeueEvery = Math.max(
    TRANSFER_WORKER_DEFAULTS.requeueIntervalMs,
    Math.floor(leaseMs / 3),
  );
  let processed = 0;
  let requeued = 0;
  let lastRequeue = 0;

  while (!options.signal?.aborted) {
    try {
      if (Date.now() - lastRequeue >= requeueEvery) {
        requeued += await requeueStaleTransferJobs(new Date(), {
          ...(options.maxAttempts ? { maxAttempts: options.maxAttempts } : {}),
        });
        lastRequeue = Date.now();
      }
      if (!(await moduleEnabled("transfer"))) {
        await sleep(pollMs, options.signal);
        continue;
      }
      const job = await claimNextTransferJob({ workerId, leaseMs });
      if (!job) {
        await sleep(pollMs, options.signal);
        continue;
      }
      await processTransferJob(job, { leaseOwner: workerId });
      processed += 1;
    } catch (error) {
      logger.error("Customer transfer worker loop failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      await sleep(Math.max(pollMs, 5_000), options.signal);
    }
  }
  return { workerId, processed, requeued };
}

type WorkerGlobal = typeof globalThis & {
  __fsmTransferWorkerStarted?: boolean;
};

export function resetTransferWorkerForTests(): void {
  (globalThis as WorkerGlobal).__fsmTransferWorkerStarted = false;
}

/**
 * Bakoverkompatibel in-app worker. Som standard gjør denne ingenting:
 * XFER-01 flyttet køen til den separate prosessen
 * `scripts/customer-transfer-worker.ts`. Sett
 * `CUSTOMER_TRANSFER_IN_APP_WORKER=true` bare som bevisst nødutgang.
 */
export function startTransferWorker(): void {
  if (process.env.CUSTOMER_TRANSFER_IN_APP_WORKER !== "true") return;
  const scope = globalThis as WorkerGlobal;
  if (scope.__fsmTransferWorkerStarted) return;
  scope.__fsmTransferWorkerStarted = true;

  void runTransferWorker().catch((error) => {
    logger.error("Customer transfer in-app worker stopped", {
      error: error instanceof Error ? error.message : String(error),
    });
  });
}
