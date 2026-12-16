// i18n-ignore-file: jobbrunnerens logger og varseltekst er driftsdata, ikke UI-tekst.
import fs from "node:fs";
import path from "node:path";
import { auditStandalone } from "@/lib/audit";
import { logger } from "@/lib/logger";
import {
  PDF_QUARANTINE_RETENTION_DAYS,
  prunePdfQuarantine,
  type QuarantineScan,
} from "@/lib/pdf-quarantine";
import { uploadDir } from "@/lib/uploads";
import { notifyUser } from "./notifications";

export type PdfQuarantineJobResult = {
  files: number;
  bytes: number;
  expiredFiles: number;
  expiredBytes: number;
  notified: number;
  deletedFiles: number;
  deletedBytes: number;
  nextDeletionAt: string | null;
  error: string | null;
};

type NotifyFn = typeof notifyUser;

function dayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

function formatDate(date: Date): string {
  return new Intl.DateTimeFormat("nb-NO", {
    dateStyle: "long",
    timeZone: "Europe/Oslo",
  }).format(date);
}

/**
 * Daglig opprydding av PDF-karantenen (`uploads/.pdf-originals/<dato>/`).
 *
 * - Sender daglig ett varsel til aktive administratorer så lenge det finnes
 *   filer i karantenen, med antall, størrelse og når de slettes. `dedupeKey`
 *   per bruker og dato gjør at flere app-instanser ikke sender flere varsler.
 * - Sletter mapper som har passert `retentionDays` (standard 30).
 * - Skriver én revisjonsrad når filer faktisk slettes.
 */
export async function runPdfQuarantineJob(options: {
  now?: Date;
  uploadRoot?: string;
  retentionDays?: number;
  notify?: NotifyFn;
  adminIds?: string[];
} = {}): Promise<PdfQuarantineJobResult> {
  const now = options.now ?? new Date();
  const root = options.uploadRoot ?? uploadDir();
  const retentionDays = options.retentionDays ?? PDF_QUARANTINE_RETENTION_DAYS;
  const notify = options.notify ?? notifyUser;

  const result: PdfQuarantineJobResult = {
    files: 0,
    bytes: 0,
    expiredFiles: 0,
    expiredBytes: 0,
    notified: 0,
    deletedFiles: 0,
    deletedBytes: 0,
    nextDeletionAt: null,
    error: null,
  };

  let scan: QuarantineScan;
  try {
    scan = prunePdfQuarantine(root, { now, retentionDays, apply: false }).scan;
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    logger.error("pdf-quarantine: scan failed", { error: result.error });
    return result;
  }

  result.files = scan.files;
  result.bytes = scan.bytes;
  result.expiredFiles = scan.expiredFiles;
  result.expiredBytes = scan.expiredBytes;
  result.nextDeletionAt = scan.nextDeletionAt?.toISOString() ?? null;
  if (scan.files === 0) return result;

  // Daglig påminnelse mens det finnes noe i karantenen.
  const admins =
    options.adminIds ??
    (await getAdminIds().catch((error: unknown) => {
      logger.error("pdf-quarantine: admin lookup failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return [] as string[];
    }));
  const lastDeleteAt = scan.nextDeletionAt ? formatDate(scan.nextDeletionAt) : "–";
  const title = `PDF-karantene: ${scan.files} filer (${formatBytes(scan.bytes)})`;
  const body =
    scan.expiredFiles > 0
      ? `${scan.expiredFiles} filer (${formatBytes(scan.expiredBytes)}) er eldre enn ${retentionDays} døgn og slettes nå. Resten slettes innen ${lastDeleteAt}. Originalene er allerede komprimert og finnes som aktive PDF-er.`
      : `Originalene slettes automatisk ${lastDeleteAt} (${retentionDays} døgn etter komprimering). Aktive PDF-er berøres ikke.`;
  for (const userId of admins) {
    const sent = await notify({
      userId,
      type: "MESSAGE",
      title,
      body,
      href: "/dokumenter",
      sourceLabel: "Lagring",
      dedupeKey: `pdf-quarantine:${dayKey(now)}:${userId}`,
    }).catch((error) => {
      logger.error("pdf-quarantine: notification failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return null;
    });
    if (sent) result.notified += 1;
  }

  // Sletting etter at varselet er sendt.
  try {
    const pruned = prunePdfQuarantine(root, {
      now,
      retentionDays,
      apply: true,
    });
    result.deletedFiles = pruned.deletedFiles;
    result.deletedBytes = pruned.deletedBytes;
    if (pruned.deletedFiles > 0) {
      logger.info("pdf-quarantine: pruned", {
        files: pruned.deletedFiles,
        bytes: pruned.deletedBytes,
        folders: pruned.deletedFolders,
      });
      await auditStandalone({
        entityType: "Storage",
        entityId: "pdf-quarantine",
        action: "storage.pdf_quarantine.pruned",
        actionCode: "storage.pdf_quarantine.pruned",
        actor: { id: "", name: "Lagring", email: null },
        metadata: {
          files: pruned.deletedFiles,
          bytes: pruned.deletedBytes,
          folders: pruned.deletedFolders,
          retentionDays,
        },
      }).catch((error) => {
        logger.error("pdf-quarantine: audit failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    logger.error("pdf-quarantine: prune failed", { error: result.error });
  }

  return result;
}

async function getAdminIds(): Promise<string[]> {
  const { default: prisma } = await import("@/lib/prisma");
  const admins = await prisma.user.findMany({
    where: { isActive: true, role: "ADMIN" },
    select: { id: true },
  });
  return admins.map((admin) => admin.id);
}

/** True når katalogen finnes – brukes av skriptet for en tydelig melding. */
export function quarantineExists(root: string): boolean {
  return fs.existsSync(path.join(root, ".pdf-originals"));
}
