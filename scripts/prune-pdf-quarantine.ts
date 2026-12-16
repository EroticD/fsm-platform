#!/usr/bin/env node
/**
 * Opprydding av PDF-karantenen (`uploads/.pdf-originals/<dato>/`).
 *
 *   npm run pdfs:quarantine                      # tørrkjøring: vis plan
 *   npm run pdfs:quarantine -- --apply           # slett utløpte mapper
 *   npm run pdfs:quarantine -- --retention 30    # endre fristen (døgn)
 *
 * Den daglige jobben i appen gjør det samme (varsel til administratorer +
 * sletting). Skriptet er for manuell kontroll og for produkter uten scheduler.
 * Sletting fjerner bare karantene-kopiene; de komprimerte PDF-ene ligger i
 * `uploads/` og berøres ikke. Tørrkjøring er standard.
 */
import path from "node:path";
import {
  PDF_QUARANTINE_DIR,
  PDF_QUARANTINE_RETENTION_DAYS,
  prunePdfQuarantine,
} from "../src/lib/pdf-quarantine";
import { uploadDir } from "../src/lib/uploads";

function argValue(argv: string[], name: string): string | null {
  const index = argv.indexOf(name);
  if (index === -1) return null;
  return argv[index + 1] ?? null;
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

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const apply = argv.includes("--apply");
  const retentionRaw = argValue(argv, "--retention");
  const retentionDays = retentionRaw
    ? Number.parseInt(retentionRaw, 10)
    : PDF_QUARANTINE_RETENTION_DAYS;
  if (!Number.isFinite(retentionDays) || retentionDays < 1) {
    throw new Error("--retention må være et positivt antall døgn.");
  }
  const root = uploadDir();
  const result = prunePdfQuarantine(root, {
    retentionDays,
    apply,
  });
  const scan = result.scan;

  console.log(`Karantene: ${path.join(root, PDF_QUARANTINE_DIR)}`);
  console.log(`Frist:     ${retentionDays} døgn`);
  console.log(`Filer:     ${scan.files} (${formatBytes(scan.bytes)})`);
  console.log(`Utløpt:    ${scan.expiredFiles} filer (${formatBytes(scan.expiredBytes)})`);
  if (scan.nextDeletionAt) {
    console.log(`Neste:     ${scan.nextDeletionAt.toISOString().slice(0, 10)}`);
  }
  for (const folder of scan.folders) {
    console.log(
      `  ${folder.name}  ${folder.files} filer  ${formatBytes(folder.bytes)}  ` +
        `${folder.expired ? "slettes" : `frist ${folder.deleteAfter.toISOString().slice(0, 10)}`}`,
    );
  }
  if (apply) {
    console.log(
      `Slettet:   ${result.deletedFiles} filer (${formatBytes(result.deletedBytes)}), ` +
        `${result.deletedFolders} mapper`,
    );
  } else if (scan.expiredFiles > 0) {
    console.log("\nTørrkjøring. Kjør med --apply for å slette utløpte filer.");
  } else {
    console.log("\nIngenting er utløpt.");
  }
}

void main().catch((error) => {
  console.error(
    "Karanteneopprydding feilet:",
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
