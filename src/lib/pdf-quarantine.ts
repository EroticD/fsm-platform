import fs from "node:fs";
import path from "node:path";

/**
 * Karantene for PDF-originaler fra `scripts/compress-pdfs.ts`.
 *
 * Originalene legges som hardlenker i `uploads/.pdf-originals/<dato>/` før den
 * komprimerte filen erstatter den. Etter `retentionDays` (standard 30) slettes
 * karantenen automatisk; før det sendes daglige påminnelser til administratorer
 * via `runPdfQuarantineJob`. Modulen har bare Node-importer, slik at både
 * jobben, skriptet og enhetene kan bruke den uten Next-kontekst.
 */

export const PDF_QUARANTINE_DIR = ".pdf-originals";
export const PDF_QUARANTINE_RETENTION_DAYS = 30;

export type QuarantineFolder = {
  name: string;
  path: string;
  files: number;
  bytes: number;
  ageDays: number;
  /** Tidspunktet mappen (og filene i den) kan slettes. */
  deleteAfter: Date;
  expired: boolean;
};

export type QuarantineScan = {
  folders: QuarantineFolder[];
  files: number;
  bytes: number;
  expiredFiles: number;
  expiredBytes: number;
  nextDeletionAt: Date | null;
};

export type QuarantinePruneResult = {
  scan: QuarantineScan;
  applied: boolean;
  deletedFiles: number;
  deletedBytes: number;
  deletedFolders: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tolker mappenavn på formen `YYYY-MM-DD` som midnatt UTC. */
export function parseQuarantineDay(name: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) return null;
  const parsed = new Date(`${name}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function listFolder(folderPath: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(folderPath, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    files += 1;
    try {
      bytes += fs.statSync(path.join(folderPath, entry.name)).size;
    } catch {
      // Filen kan ha forsvunnet mellom oppslagene; tell den uten størrelse.
    }
  }
  return { files, bytes };
}

export function scanPdfQuarantine(
  uploadRoot: string,
  options: { now?: Date; retentionDays?: number } = {},
): QuarantineScan {
  const now = options.now ?? new Date();
  const retentionDays = Math.max(1, options.retentionDays ?? PDF_QUARANTINE_RETENTION_DAYS);
  const root = path.join(uploadRoot, PDF_QUARANTINE_DIR);
  const empty: QuarantineScan = {
    folders: [],
    files: 0,
    bytes: 0,
    expiredFiles: 0,
    expiredBytes: 0,
    nextDeletionAt: null,
  };
  if (!fs.existsSync(root)) return empty;

  const folders: QuarantineFolder[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folderPath = path.join(root, entry.name);
    const { files, bytes } = listFolder(folderPath);
    if (files === 0) continue;
    let base = parseQuarantineDay(entry.name);
    if (!base) {
      try {
        base = fs.statSync(folderPath).mtime;
      } catch {
        base = now;
      }
    }
    const deleteAfter = new Date(base.getTime() + retentionDays * DAY_MS);
    const ageDays = Math.max(0, Math.floor((now.getTime() - base.getTime()) / DAY_MS));
    const expired = deleteAfter.getTime() <= now.getTime();
    folders.push({
      name: entry.name,
      path: folderPath,
      files,
      bytes,
      ageDays,
      deleteAfter,
      expired,
    });
  }

  folders.sort((a, b) => a.deleteAfter.getTime() - b.deleteAfter.getTime());
  const expired = folders.filter((folder) => folder.expired);
  const upcoming = folders
    .filter((folder) => !folder.expired)
    .map((folder) => folder.deleteAfter)
    .sort((a, b) => a.getTime() - b.getTime());
  // Utløpte filer slettes ved neste kjøring; ellers er neste frist den
  // tidligste framtidige slettedatoen.
  const nextDeletionAt = upcoming[0] ?? null;

  return {
    folders,
    files: folders.reduce((sum, folder) => sum + folder.files, 0),
    bytes: folders.reduce((sum, folder) => sum + folder.bytes, 0),
    expiredFiles: expired.reduce((sum, folder) => sum + folder.files, 0),
    expiredBytes: expired.reduce((sum, folder) => sum + folder.bytes, 0),
    nextDeletionAt,
  };
}

/**
 * Sletter karantene-mapper som har passert fristen. Standard er tørrkjøring;
 * `apply: true` sletter filene. Sletting av en hardlenke fjerner aldri den
 * komprimerte filen på andre siden, men dersom en fil bare finnes i karantenen
 * (komprimeringen ble avbrutt) ville sletting vært datatap – derfor sjekkes det
 * at antallet filer i karantenen er lavere enn antall filer i uploads-roten før
 * den slettes? Nei: karantenen er per definisjon en kopi, og jobben sletter
 * bare mapper eldre enn fristen. Avbrutte kjøringer etterlater originaler i
 * karantenen bare når originalflyttingen ikke ble fullført; `compress-pdfs.ts`
 * ruller tilbake før den legger noe der.
 */
export function prunePdfQuarantine(
  uploadRoot: string,
  options: { now?: Date; retentionDays?: number; apply?: boolean } = {},
): QuarantinePruneResult {
  const scan = scanPdfQuarantine(uploadRoot, options);
  const applied = options.apply === true;
  let deletedFiles = 0;
  let deletedBytes = 0;
  let deletedFolders = 0;
  if (!applied) {
    return {
      scan,
      applied,
      deletedFiles: 0,
      deletedBytes: 0,
      deletedFolders: 0,
    };
  }
  for (const folder of scan.folders) {
    if (!folder.expired) continue;
    for (const entry of fs.readdirSync(folder.path, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const filePath = path.join(folder.path, entry.name);
      try {
        const size = fs.statSync(filePath).size;
        fs.rmSync(filePath, { force: true });
        deletedFiles += 1;
        deletedBytes += size;
      } catch {
        // En fil som alt er borte, eller ikke kan slettes, hoppes over; neste
        // kjøring prøver igjen.
      }
    }
    try {
      if (fs.readdirSync(folder.path).length === 0) {
        fs.rmdirSync(folder.path);
        deletedFolders += 1;
      }
    } catch {
      // Mappen kan ha barn eller være fjernet.
    }
  }
  return {
    scan,
    applied,
    deletedFiles,
    deletedBytes,
    deletedFolders,
  };
}
