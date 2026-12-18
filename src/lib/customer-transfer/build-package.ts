// i18n-ignore-file: bygger tekniske filer og manifest for en kundepakke.
import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { APP_VERSION } from "@/lib/app-version";
import { createZip, sha256Hex, type ZipEntryInput } from "@/lib/zip";
import { getStorageDriver } from "@/lib/storage";
import {
  DATA_FILES,
  README_TEXT,
  REFERENCE_FILES,
  TRANSFER_FORMAT,
  TRANSFER_LIMITS,
  TRANSFER_SCHEMA_VERSION,
  type DatasetKey,
} from "./constants";
import { collectExportDataset } from "./export-data";
import {
  buildChecksumsFile,
  manifestChecksum,
  stableJson,
  type TransferManifest,
} from "./manifest";
import {
  createPackageSignatures,
  signatureFileCount,
  transferSigningConfig,
} from "./signature";
import {
  verifyZipFile,
  writeZipFile,
  type StreamingZipEntry,
  type StreamingZipEntryResult,
} from "./zip-stream";
import type {
  AuditSnapshotRow,
  ExportOptions,
  TransferDataset,
  TransferFileEntry,
} from "./types";
import type { TransferIssue } from "./constants";
import { toAuditActor, type ServiceActor } from "@/server/actor";

export type BuiltPackage = {
  buffer: Buffer;
  checksum: string;
  manifest: TransferManifest;
  counts: Record<string, number>;
  warnings: TransferIssue[];
  customerIds: string[];
};

export type BuiltPackageFile = {
  /** Lokal staging-fil med ZIP-arkivet. Kalleren eier og sletter den. */
  filePath: string;
  checksum: string;
  size: number;
  manifest: TransferManifest;
  counts: Record<string, number>;
  warnings: TransferIssue[];
  customerIds: string[];
  entries: StreamingZipEntryResult[];
};

export function instanceId(): string {
  const configured = process.env.FSM_INSTANCE_ID?.trim();
  if (configured) return configured.slice(0, 128);
  return createHash("sha256")
    .update(process.env.NEXTAUTH_URL ?? "fsm-local-installation")
    .digest("hex")
    .slice(0, 24);
}

function appVersion(): string {
  return process.env.npm_package_version ?? APP_VERSION;
}

function baseUrl(): string | undefined {
  const value = process.env.APP_URL ?? process.env.NEXTAUTH_URL;
  return value && /^https?:\/\//.test(value) ? value : undefined;
}

async function collectAuditSnapshot(
  dataset: TransferDataset,
): Promise<AuditSnapshotRow[]> {
  const ids = new Set<string>();
  const types = new Set<string>();
  for (const [key, rows] of Object.entries(dataset) as Array<
    [string, Array<Record<string, unknown>>]
  >) {
    if (key === "auditSnapshot") continue;
    for (const row of rows) {
      if (typeof row.id === "string") ids.add(row.id);
    }
  }
  types.add("Customer");
  types.add("Contact");
  types.add("CustomerSite");
  types.add("Product");
  types.add("Contract");
  types.add("ContractLine");
  types.add("WorkOrder");
  types.add("Report");
  types.add("Document");
  types.add("DocumentVersion");
  types.add("CustomerAttachment");
  types.add("Upload");
  types.add("Comment");
  types.add("MaintenancePlan");
  types.add("MeterReading");
  if (ids.size === 0) return [];

  const rows = await prisma.auditLog.findMany({
    where: {
      entityType: { in: [...types] },
      entityId: { in: [...ids] },
    },
    orderBy: { seq: "asc" },
    take: TRANSFER_LIMITS.maxAuditRows,
    select: {
      entityType: true,
      entityId: true,
      action: true,
      userName: true,
      actorId: true,
      departmentId: true,
      metadata: true,
      createdAt: true,
    },
  });
  return rows.map((row) => ({
    entityType: row.entityType,
    entityId: row.entityId,
    action: row.action,
    userName: row.userName,
    actorId: row.actorId,
    departmentId: row.departmentId,
    metadata: row.metadata,
    createdAt: row.createdAt.toISOString(),
  }));
}

function countsFor(
  dataset: TransferDataset,
  fileCount: number,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of Object.keys(DATA_FILES) as DatasetKey[]) {
    counts[key] = dataset[key].length;
  }
  counts.auditRows = dataset.auditSnapshot.length;
  counts.files = fileCount;
  return counts;
}

function referenceRows(dataset: TransferDataset, key: string) {
  return (dataset as unknown as Record<string, unknown[]>)[key] ?? [];
}

/** Strømmer en fil fra lagringslaget og kontrollerer størrelse/SHA-256. */
async function* streamStoredFile(
  file: TransferFileEntry,
): AsyncGenerator<Buffer, void, unknown> {
  if (!file.storageKey) {
    throw new Error("Mangler lagringsnøkkel for fil");
  }
  const storage = getStorageDriver();
  const webStream = await storage.stream(file.storageKey);
  const reader = webStream.getReader();
  const hash = createHash("sha256");
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const chunk = Buffer.from(value);
      size += chunk.length;
      if (size > file.size) {
        throw new Error("Filen endret seg under eksporten");
      }
      hash.update(chunk);
      yield chunk;
    }
  } finally {
    reader.releaseLock();
  }
  if (size !== file.size || hash.digest("hex") !== file.sha256) {
    throw new Error("Filen endret seg under eksporten");
  }
}

type PreparedPackage = {
  entries: StreamingZipEntry[];
  manifest: TransferManifest;
  manifestJson: Buffer;
  counts: Record<string, number>;
  warnings: TransferIssue[];
  customerIds: string[];
};

/**
 * Forbereder alle oppføringer og manifestet. Selve ZIP-byggingen skjer i
 * `buildCustomerPackage` (buffer) eller `buildCustomerPackageToFile` (strøm).
 */
async function prepareCustomerPackage(
  options: ExportOptions,
  exportedAt: Date,
): Promise<PreparedPackage> {
  const collected = await collectExportDataset(options);
  const dataset = collected.dataset;

  if (options.includeAudit) {
    dataset.auditSnapshot = await collectAuditSnapshot(dataset);
  }

  const entries: StreamingZipEntry[] = [];
  const checksums: Record<string, string> = {};
  let dataBytes = 0;

  for (const key of Object.keys(DATA_FILES) as DatasetKey[]) {
    const json = stableJson(dataset[key]);
    const filePath = `data/${DATA_FILES[key]}.json`;
    dataBytes += json.length;
    checksums[filePath] = sha256Hex(json);
    entries.push({ path: filePath, data: json, modifiedAt: exportedAt });
  }

  for (const key of Object.keys(REFERENCE_FILES) as Array<
    keyof typeof REFERENCE_FILES
  >) {
    const json = stableJson(referenceRows(dataset, key));
    const filePath = `data/${REFERENCE_FILES[key]}.json`;
    dataBytes += json.length;
    checksums[filePath] = sha256Hex(json);
    entries.push({ path: filePath, data: json, modifiedAt: exportedAt });
  }

  // Proveniens: kildeinfo og revisjonssnapshot. Snapshotet ligger både som
  // datafil (for import) og refereres fra provenance/audit.json.
  const sourceInfo = stableJson({
    instanceId: instanceId(),
    appVersion: appVersion(),
    exportedAt: exportedAt.toISOString(),
    schemaVersion: TRANSFER_SCHEMA_VERSION,
    customerIds: [...collected.customerIds].sort(),
    scope: {
      includeFiles: options.includeFiles,
      includeDeleted: options.includeDeleted,
      includeLegalHold: options.includeLegalHold,
      includeAudit: options.includeAudit,
      includeSignatures: options.includeSignatures,
      encrypt: Boolean(options.encrypt),
    },
  });
  const sourceInfoPath = "provenance/source-info.json";
  dataBytes += sourceInfo.length;
  checksums[sourceInfoPath] = sha256Hex(sourceInfo);
  entries.push({ path: sourceInfoPath, data: sourceInfo, modifiedAt: exportedAt });

  const auditPath = "data/audit-snapshot.json";
  if (options.includeAudit) {
    const auditJson = stableJson(dataset.auditSnapshot);
    dataBytes += auditJson.length;
    checksums[auditPath] = sha256Hex(auditJson);
    entries.push({ path: auditPath, data: auditJson, modifiedAt: exportedAt });
  }
  const auditPointer = stableJson({
    snapshotPath: options.includeAudit ? auditPath : null,
    snapshotSha256: options.includeAudit ? checksums[auditPath] : null,
    count: dataset.auditSnapshot.length,
    note: "Source audit rows are provenance only; they are not copied into the target audit log.",
  });
  const auditPointerPath = "provenance/audit.json";
  dataBytes += auditPointer.length;
  checksums[auditPointerPath] = sha256Hex(auditPointer);
  entries.push({
    path: auditPointerPath,
    data: auditPointer,
    modifiedAt: exportedAt,
  });

  let fileBytes = 0;
  for (const file of collected.files) {
    fileBytes += file.size;
    checksums[file.path] = file.sha256;
    if (file.data) {
      entries.push({ path: file.path, data: file.data, modifiedAt: exportedAt });
    } else if (file.storageKey) {
      entries.push({
        path: file.path,
        modifiedAt: exportedAt,
        source: streamStoredFile(file),
      });
    } else {
      throw new Error("Eksportfil mangler innhold");
    }
  }

  const counts = countsFor(dataset, collected.files.length);
  const source = {
    instanceId: instanceId(),
    appVersion: appVersion(),
    ...(baseUrl() ? { baseUrl: baseUrl() } : {}),
    databaseLabel: process.env.NODE_ENV === "production" ? "production" : "development",
  };
  const scope = {
    customerIds: [...collected.customerIds].sort(),
    includeFiles: options.includeFiles,
    includeDeleted: options.includeDeleted,
    includeLegalHold: options.includeLegalHold,
    includeAudit: options.includeAudit,
    includeSignatures: options.includeSignatures,
  };
  // Deterministisk proveniens-ID. Den avhenger av innholdet som allerede er
  // bygget, ikke av en tilfeldig UUID, slik at to like eksporter får samme ID.
  const packageId = createHash("sha256")
    .update(
      stableJson({
        format: TRANSFER_FORMAT,
        exportedAt: exportedAt.toISOString(),
        source,
        scope,
        counts,
        checksums,
      }),
    )
    .digest("hex")
    .slice(0, 32);

  const signingConfig = transferSigningConfig();
  const signatureCount = signatureFileCount(signingConfig);
  const manifest: TransferManifest = {
    format: TRANSFER_FORMAT,
    schemaVersion: TRANSFER_SCHEMA_VERSION,
    packageId,
    exportedAt: exportedAt.toISOString(),
    source,
    scope,
    counts,
    files: collected.files.map((file) => manifestFileFor(file)),
    checksums,
    totals: {
      dataBytes,
      fileBytes,
      // manifest.json, checksums.sha256, README.txt (+ eventuelle signaturfiler)
      entries: entries.length + 3 + signatureCount,
    },
  };

  const manifestJson = stableJson(manifest);
  const checksumsFile = buildChecksumsFile(checksums);
  const signatures = createPackageSignatures(manifestJson, checksumsFile, {
    config: signingConfig,
    signedAt: exportedAt,
  });
  entries.push(
    { path: "manifest.json", data: manifestJson, modifiedAt: exportedAt },
    { path: "checksums.sha256", data: checksumsFile, modifiedAt: exportedAt },
    { path: "README.txt", data: Buffer.from(README_TEXT, "utf8"), modifiedAt: exportedAt },
  );
  for (const signature of signatures.files) {
    entries.push({
      path: signature.path,
      data: signature.data,
      modifiedAt: exportedAt,
    });
  }

  return {
    entries,
    manifest,
    manifestJson,
    counts,
    warnings: collected.warnings,
    customerIds: collected.customerIds,
  };
}

async function recordExportAudit(
  actor: ServiceActor,
  checksum: string,
  manifest: TransferManifest,
  counts: Record<string, number>,
  warnings: number,
  customerCount: number,
): Promise<void> {
  // Selve eksporten logges i en egen transaksjon etter at pakken er bygget.
  // Metadata inneholder bare id-er, antall, sjekksum og schema – ingen navn,
  // filnavn eller innhold.
  await prisma.$transaction(async (tx) => {
    await audit(tx, {
      entityType: "CustomerTransfer",
      entityId: `export:${checksum.slice(0, 16)}`,
      action: `Eksporterte kundepakke: ${checksum.slice(0, 12)}`,
      actor: toAuditActor(actor),
      metadata: {
        kind: "EXPORT",
        checksumPrefix: checksum.slice(0, 16),
        schemaVersion: TRANSFER_SCHEMA_VERSION,
        sourceInstanceId: instanceId(),
        customerCount,
        counts,
        manifestChecksum: manifestChecksum(manifest),
        warnings,
      },
    });
  });
}

/**
 * Bygger hele ZIP-en deterministisk i minnet. Beholdt for tester og små
 * kall; workeren bruker `buildCustomerPackageToFile` som strømmer til disk.
 * `exportedAt` settes av jobben, slik at testen kan sammenligne to eksporter
 * av uendrede data ved å se bort fra tidsstempler.
 */
export async function buildCustomerPackage(
  actor: ServiceActor,
  options: ExportOptions,
  exportedAt: Date = new Date(),
): Promise<BuiltPackage> {
  const prepared = await prepareCustomerPackage(options, exportedAt);
  const entries: ZipEntryInput[] = [];
  for (const entry of prepared.entries) {
    if (entry.data !== undefined) {
      entries.push({
        path: entry.path,
        data: Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data),
        modifiedAt: entry.modifiedAt,
      });
    } else if (entry.source) {
      const chunks: Buffer[] = [];
      for await (const chunk of entry.source) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      entries.push({
        path: entry.path,
        data: Buffer.concat(chunks),
        modifiedAt: entry.modifiedAt,
      });
    } else {
      throw new Error("Eksportfil mangler innhold");
    }
  }
  const buffer = createZip(entries);
  const checksum = sha256Hex(buffer);
  await recordExportAudit(
    actor,
    checksum,
    prepared.manifest,
    prepared.counts,
    prepared.warnings.length,
    prepared.customerIds.length,
  );
  return {
    buffer,
    checksum,
    manifest: prepared.manifest,
    counts: prepared.counts,
    warnings: prepared.warnings,
    customerIds: prepared.customerIds,
  };
}

/**
 * Strømmer ZIP-en til `destinationPath`, beregner SHA-256 mens den skrives og
 * verifiserer sentralkatalog, lokal headere og data descriptors før den
 * returneres. Ingen del av arkivet holdes i minnet utover chunk-buffere.
 */
export async function buildCustomerPackageToFile(
  actor: ServiceActor,
  options: ExportOptions,
  exportedAt: Date,
  destinationPath: string,
): Promise<BuiltPackageFile> {
  const prepared = await prepareCustomerPackage(options, exportedAt);
  const written = await writeZipFile(destinationPath, prepared.entries);
  // Verifiser strukturen før jobben kan bli READY. Dette leser bare tail,
  // sentralkatalog og lokale headere, ikke hele arkivet.
  await verifyZipFile(destinationPath, {
    checksum: written.checksum,
    size: written.size,
    entries: written.entries,
  });
  await recordExportAudit(
    actor,
    written.checksum,
    prepared.manifest,
    prepared.counts,
    prepared.warnings.length,
    prepared.customerIds.length,
  );
  return {
    filePath: destinationPath,
    checksum: written.checksum,
    size: written.size,
    manifest: prepared.manifest,
    counts: prepared.counts,
    warnings: prepared.warnings,
    customerIds: prepared.customerIds,
    entries: written.entries,
  };
}

function manifestFileFor(file: TransferFileEntry) {
  return {
    path: file.path,
    sha256: file.sha256,
    size: file.size,
    mimeType: file.mimeType,
    kind: file.kind,
    ...(file.originalName ? { originalName: file.originalName } : {}),
    ...(file.sourceUrl ? { sourceUrl: file.sourceUrl } : {}),
    ...(file.sourceEntityType ? { sourceEntityType: file.sourceEntityType } : {}),
    ...(file.sourceEntityId ? { sourceEntityId: file.sourceEntityId } : {}),
    ...(file.references ? { references: file.references } : {}),
  };
}
