#!/usr/bin/env node
/**
 * Komprimerer opplastede PDF-er i dokumentbiblioteket med Ghostscript.
 *
 *   npm run pdfs:compress                        # tørrkjøring: list kandidater
 *   npm run pdfs:compress -- --apply             # komprimer
 *   npm run pdfs:compress -- --apply --limit 5   # prøv på fem filer først
 *   npm run pdfs:compress -- --apply --quality screen --min-bytes 100000
 *   npm run pdfs:compress -- --apply --concurrency 2 --report compress-report.json
 *
 * Tørrkjøring er standard; bare `--apply` skriver. Før en fil byttes ut, legges
 * originalen i `uploads/.pdf-originals/<dato>/` som hardlenke (eller kopi hvis
 * filsystemet ikke tillater hardlenker), slik at den kan hentes tilbake hvis
 * komprimeringen ødela noe. Mappen kan slettes når filene er kontrollert.
 *
 * Filer under `--min-bytes` hoppes over, og filer med Ghostscript/qpdf som
 * Produsent i PDF-metadataene regnes som allerede komprimert og hoppes raskt
 * over. Bare filer som faktisk blir minst 10 % mindre byttes ut, og
 * `Document.fileSize` oppdateres bare da. Før originalen erstattes kontrolleres
 * den nye filen med `qpdf --check` og likt sideantall som originalen.
 *
 * `--concurrency <1-3>` begrenser hvor mange filer som behandles samtidig
 * (standard 1). `--report <fil>` skriver en JSON-rapport fortløpende med
 * kategoriene komprimert / allerede komprimert / under --min-bytes / under
 * 10 % gevinst / feilet, slik at en lang kjøring på 600+ filer kan gjenopptas:
 * kjør samme kommando igjen, så hoppes filer som allerede er ferdigbehandlet i
 * rapporten over (samme --quality og --min-bytes).
 *
 * Rapporter genereres allerede komprimert; dette gjelder skannede dokumenter.
 * OCR-teksten ligger i `Document.pageTexts`, så søket påvirkes ikke.
 */
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import {
  compressPdfFile,
  hasGhostscript,
  isAlreadyCompressedMetadata,
  readPdfMetadata,
} from "../src/lib/pdf-compress";
import type { CompressQuality } from "../src/lib/pdf-compress";
import { parseCompressArgs } from "../src/lib/pdf-compress-cli";
import prisma from "../src/lib/prisma";
import { storageKind } from "../src/lib/storage/config";
import { uploadDir } from "../src/lib/uploads";

type ReportStatus =
  | "compressed"
  | "already_compressed"
  | "too_small"
  | "no_gain"
  | "failed";

type ReportEntry = {
  filePath: string;
  status: ReportStatus;
  bytesBefore: number;
  bytesAfter?: number;
  savedBytes?: number;
  detail?: string;
  at: string;
};

type ReportSummary = {
  total: number;
  compressed: number;
  alreadyCompressed: number;
  tooSmall: number;
  noGain: number;
  failed: number;
  savedBytes: number;
};

type StoredReport = {
  version: 1;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  options: { quality: CompressQuality; minBytes: number };
  summary: ReportSummary;
  entries: ReportEntry[];
};

const RESUMABLE_STATUSES = new Set<ReportStatus>([
  "compressed",
  "already_compressed",
  "too_small",
  "no_gain",
]);

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${bytes} B`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Datoen karantenen legges under. Lokal tid, så den følger driftsdøgnet. */
function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Oversetter `/uploads/<navn>` til en absolutt sti under opplastingsmappen.
 * Stier som peker utenfor roten avvises, så et skript mot databasen aldri kan
 * skrive utenfor `UPLOAD_DIR`.
 */
function resolveUploadPath(root: string, filePath: string): string | null {
  if (!filePath.startsWith("/uploads/")) return null;
  const relative = filePath.slice("/uploads/".length);
  if (!relative || relative.includes("\0")) return null;
  const absolute = path.resolve(root, relative);
  const prefix = path.resolve(root) + path.sep;
  return absolute.startsWith(prefix) ? absolute : null;
}

/**
 * Legger originalen i karantene med hardlenke (samme inode, ingen ekstra disk).
 * Faller tilbake til kopi hvis filsystemet ikke tillater hardlenker.
 */
async function quarantine(
  original: string,
  quarantineDir: string,
): Promise<string> {
  await fs.mkdir(quarantineDir, { recursive: true });
  const target = path.join(quarantineDir, path.basename(original));
  // En ny kjøring samme dag skal ikke kollidere med gårsdagens lenke.
  await fs.rm(target, { force: true });
  try {
    await fs.link(original, target);
  } catch {
    await fs.copyFile(original, target);
  }
  return target;
}

function summarize(entries: ReportEntry[]): ReportSummary {
  const summary: ReportSummary = {
    total: entries.length,
    compressed: 0,
    alreadyCompressed: 0,
    tooSmall: 0,
    noGain: 0,
    failed: 0,
    savedBytes: 0,
  };
  for (const entry of entries) {
    switch (entry.status) {
      case "compressed":
        summary.compressed += 1;
        summary.savedBytes += entry.savedBytes ?? 0;
        break;
      case "already_compressed":
        summary.alreadyCompressed += 1;
        break;
      case "too_small":
        summary.tooSmall += 1;
        break;
      case "no_gain":
        summary.noGain += 1;
        break;
      case "failed":
        summary.failed += 1;
        break;
    }
  }
  return summary;
}

const parsed = parseCompressArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(1);
}
const { apply, minBytes, quality, limit, concurrency, reportPath } =
  parsed.config;

if (storageKind() === "s3") {
  console.error(
    "PDF-komprimering krever STORAGE_DRIVER=local. Ved S3 ligger innholdet i " +
      "objektlagringen, ikke i UPLOAD_DIR, og skriptet kan ikke bytte filene " +
      "atomisk. Last ned, komprimer og last opp på nytt i så fall.",
  );
  process.exit(1);
}

const root = uploadDir();
const quarantineDir = path.join(root, ".pdf-originals", today());
const reportFile = reportPath ? path.resolve(reportPath) : undefined;

const documents = await prisma.document.findMany({
  where: {
    deletedAt: null,
    mimeType: "application/pdf",
    filePath: { startsWith: "/uploads/" },
  },
  select: { id: true, filePath: true, fileSize: true },
  // Største først: der er gevinsten størst, og `--limit` blir mest nyttig.
  orderBy: { fileSize: "desc" },
});

// Flere dokumentrader kan i teorien peke på samme fil. Da komprimeres filen
// én gang, og alle radene får ny `fileSize`.
const byPath = new Map<
  string,
  { filePath: string; ids: string[]; bytes: number }
>();
let outsideRoot = 0;
for (const document of documents) {
  const absolute = resolveUploadPath(root, document.filePath);
  if (!absolute) {
    outsideRoot += 1;
    continue;
  }
  const entry = byPath.get(absolute);
  if (entry) {
    entry.ids.push(document.id);
    entry.bytes = Math.max(entry.bytes, document.fileSize);
  } else {
    byPath.set(absolute, {
      filePath: document.filePath,
      ids: [document.id],
      bytes: document.fileSize,
    });
  }
}

const targets = [...byPath.entries()]
  .slice(0, limit ?? Number.POSITIVE_INFINITY)
  .map(([absolute, entry]) => ({ absolute, ...entry }));

const bytesBeforeTotal = documents.reduce((sum, row) => sum + row.fileSize, 0);

console.log(
  `Fant ${documents.length} PDF-dokumenter (${formatBytes(bytesBeforeTotal)}, ` +
    `${byPath.size} unike filer) i ${root}.`,
);
if (outsideRoot > 0) {
  console.log(`Hoppet over ${outsideRoot} rader med sti utenfor /uploads/.`);
}
if (targets.length < byPath.size) {
  console.log(`--limit ${limit}: behandler ${targets.length} av ${byPath.size} filer.`);
}

if (!(await hasGhostscript())) {
  console.log(
    "Ghostscript (gs) finnes ikke på PATH. Komprimering er ikke mulig her; " +
      "installer ghostscript (se Dockerfile) og kjør på nytt.",
  );
  process.exit(0);
}

if (!apply) {
  if (reportFile) {
    console.log("Merk: --report skrives bare med --apply.");
  }
  console.log("\nStørste kandidater (tørrkjøring, ingenting er skrevet):");
  for (const target of targets.slice(0, 10)) {
    console.log(`  ${target.filePath}  ${formatBytes(target.bytes)}`);
  }
  // Erfaringsintervallet for /ebook på skannede PDF-er. Faktisk gevinst
  // rapporteres først ved --apply.
  const low = Math.round(bytesBeforeTotal * 0.3);
  const high = Math.round(bytesBeforeTotal * 0.6);
  console.log(
    `\nTørrkjøring: 0 filer endret. Med --quality ${quality} gir skannede PDF-er ` +
      `typisk 30–60 % reduksjon, anslått ${formatBytes(low)}–${formatBytes(high)} ` +
      `for hele biblioteket.`,
  );
  console.log(
    `Prøv først: npm run pdfs:compress -- --apply --limit 5 (originalene havner i ` +
      `${path.relative(process.cwd(), quarantineDir)}/).`,
  );
  await prisma.$disconnect();
  process.exit(0);
}

const entriesByPath = new Map<string, ReportEntry>();
let reportStartedAt = new Date().toISOString();
let reportQueue: Promise<void> = Promise.resolve();

async function loadExistingReport(
  filePath: string,
): Promise<StoredReport | null> {
  let text: string;
  try {
    text = await fs.readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const data = JSON.parse(text) as Partial<StoredReport>;
  if (
    !data ||
    typeof data !== "object" ||
    data.version !== 1 ||
    !Array.isArray(data.entries) ||
    !data.options ||
    typeof data.options !== "object"
  ) {
    throw new Error("ugyldig rapportformat");
  }
  return data as StoredReport;
}

if (reportFile) {
  try {
    const existing = await loadExistingReport(reportFile);
    if (existing) {
      if (
        existing.options.quality === quality &&
        existing.options.minBytes === minBytes
      ) {
        for (const entry of existing.entries) {
          if (
            entry &&
            typeof entry.filePath === "string" &&
            typeof entry.status === "string"
          ) {
            entriesByPath.set(entry.filePath, entry);
          }
        }
        if (typeof existing.startedAt === "string") {
          reportStartedAt = existing.startedAt;
        }
        console.log(
          `Gjenopptar rapporten ${reportFile}: ${entriesByPath.size} filer fra ` +
            `tidligere kjøring.`,
        );
      } else {
        console.log(
          `Rapporten ${reportFile} har andre --quality/--min-bytes; starter ny ` +
            `rapport.`,
        );
      }
    }
  } catch (error) {
    console.error(
      `Kunne ikke lese rapporten ${reportFile}: ${errorMessage(error)}. ` +
        `Avbryter for ikke å overskrive den.`,
    );
    await prisma.$disconnect();
    process.exit(1);
  }
}

function buildReport(finished: boolean): StoredReport {
  const entries = [...entriesByPath.values()].sort((a, b) =>
    a.filePath.localeCompare(b.filePath),
  );
  const now = new Date().toISOString();
  return {
    version: 1,
    startedAt: reportStartedAt,
    updatedAt: now,
    ...(finished ? { finishedAt: now } : {}),
    options: { quality, minBytes },
    summary: summarize(entries),
    entries,
  };
}

function enqueueReport(finished: boolean): Promise<void> {
  const file = reportFile;
  if (!file) return Promise.resolve();
  const report = buildReport(finished);
  reportQueue = reportQueue
    .then(async () => {
      const temp = `${file}.${process.pid}.tmp`;
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(temp, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      await fs.rename(temp, file);
    })
    .catch((error) => {
      console.error(
        `Kunne ikke skrive rapporten ${file}: ${errorMessage(error)}`,
      );
    });
  return reportQueue;
}

async function recordEntry(entry: Omit<ReportEntry, "at">): Promise<void> {
  entriesByPath.set(entry.filePath, {
    ...entry,
    at: new Date().toISOString(),
  });
  if (reportFile) await enqueueReport(false);
}

const resumableCount = targets.filter((target) => {
  const entry = entriesByPath.get(target.filePath);
  return entry !== undefined && RESUMABLE_STATUSES.has(entry.status);
}).length;
if (resumableCount > 0) {
  console.log(
    `Hoppet over ${resumableCount} filer som allerede er ferdigbehandlet i ` +
      `rapporten.`,
  );
}

async function processTarget(
  target: (typeof targets)[number],
  index: number,
): Promise<void> {
  const label = `[${index}/${targets.length}] ${target.filePath}`;
  const previous = entriesByPath.get(target.filePath);
  if (previous && RESUMABLE_STATUSES.has(previous.status)) return;

  let stat;
  try {
    stat = await fs.stat(target.absolute);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      console.warn(`${label}: filen mangler på disk.`);
      await recordEntry({
        filePath: target.filePath,
        status: "failed",
        bytesBefore: target.bytes,
        detail: "missing",
      });
    } else {
      console.error(
        `${label}: kunne ikke lese filen (${errorMessage(error)}).`,
      );
      await recordEntry({
        filePath: target.filePath,
        status: "failed",
        bytesBefore: target.bytes,
        detail: "stat_failed",
      });
    }
    return;
  }
  if (!stat.isFile()) {
    console.warn(`${label}: filen mangler på disk.`);
    await recordEntry({
      filePath: target.filePath,
      status: "failed",
      bytesBefore: target.bytes,
      detail: "missing",
    });
    return;
  }
  if (stat.size < minBytes) {
    console.log(
      `${label}: hopper over (${formatBytes(stat.size)} < --min-bytes ${minBytes}).`,
    );
    await recordEntry({
      filePath: target.filePath,
      status: "too_small",
      bytesBefore: stat.size,
    });
    return;
  }

  const metadata = await readPdfMetadata(target.absolute);
  if (isAlreadyCompressedMetadata(metadata)) {
    const producer = metadata?.producer ?? metadata?.creator ?? "ukjent";
    console.log(`${label}: allerede komprimert (${producer}).`);
    await recordEntry({
      filePath: target.filePath,
      status: "already_compressed",
      bytesBefore: stat.size,
      bytesAfter: stat.size,
      detail: producer,
    });
    return;
  }

  const quarantined = await quarantine(target.absolute, quarantineDir).catch(
    (error: unknown) => {
      console.error(
        `${label}: kunne ikke legge originalen i karantene (${errorMessage(
          error,
        )}), hopper over.`,
      );
      return null;
    },
  );
  if (!quarantined) {
    await recordEntry({
      filePath: target.filePath,
      status: "failed",
      bytesBefore: stat.size,
      detail: "quarantine_failed",
    });
    return;
  }

  const result = await compressPdfFile({
    path: target.absolute,
    minBytes,
    quality,
  });

  if (result.ok) {
    // Bare radene som peker på denne filen, og bare ved faktisk bytte.
    await prisma.document.updateMany({
      where: { id: { in: target.ids } },
      data: { fileSize: result.bytesAfter },
    });
    console.log(
      `${label}: ${formatBytes(result.bytesBefore)} → ${formatBytes(
        result.bytesAfter,
      )}`,
    );
    await recordEntry({
      filePath: target.filePath,
      status: "compressed",
      bytesBefore: result.bytesBefore,
      bytesAfter: result.bytesAfter,
      savedBytes: result.bytesBefore - result.bytesAfter,
    });
    return;
  }

  // compressPdfFile bytter aldri filen før qpdf --check og sideantall-kontroll
  // er OK. Når resultatet ikke ble ok, er originalen derfor urørt, og
  // karantenelenken er bare en ekstra lenke som kan fjernes.
  await fs.rm(quarantined, { force: true }).catch(() => {});
  if (result.reason === "too_small") {
    console.log(
      `${label}: hopper over (${formatBytes(stat.size)} < --min-bytes ${minBytes}).`,
    );
    await recordEntry({
      filePath: target.filePath,
      status: "too_small",
      bytesBefore: stat.size,
    });
  } else if (result.reason === "already_compressed") {
    const producer = metadata?.producer ?? metadata?.creator ?? "ukjent";
    console.log(`${label}: allerede komprimert (${producer}).`);
    await recordEntry({
      filePath: target.filePath,
      status: "already_compressed",
      bytesBefore: stat.size,
      bytesAfter: stat.size,
      detail: producer,
    });
  } else if (result.reason === "no_gain") {
    console.log(`${label}: under 10 % gevinst, beholder originalen.`);
    await recordEntry({
      filePath: target.filePath,
      status: "no_gain",
      bytesBefore: stat.size,
    });
  } else if (result.reason === "missing") {
    console.warn(`${label}: filen mangler på disk.`);
    await recordEntry({
      filePath: target.filePath,
      status: "failed",
      bytesBefore: stat.size,
      detail: "missing",
    });
  } else {
    console.warn(`${label}: feilet (${result.reason}).`);
    await recordEntry({
      filePath: target.filePath,
      status: "failed",
      bytesBefore: stat.size,
      detail: result.reason,
    });
  }
}

let nextTarget = 0;
async function worker(): Promise<void> {
  while (nextTarget < targets.length) {
    const index = nextTarget;
    nextTarget += 1;
    await processTarget(targets[index], index + 1);
  }
}

const workerCount = Math.min(concurrency, targets.length);
await Promise.all(Array.from({ length: workerCount }, () => worker()));
await enqueueReport(true);

const allEntries = [...entriesByPath.values()];
const summary = summarize(allEntries);
const missingCount = allEntries.filter(
  (entry) => entry.detail === "missing",
).length;
console.log(
  `\nOppsummering${reportFile ? ` (rapport: ${reportFile})` : ""}:`,
);
console.log(
  `  Komprimert: ${summary.compressed} filer, spart ${formatBytes(summary.savedBytes)}`,
);
console.log(`  Allerede komprimert: ${summary.alreadyCompressed}`);
console.log(`  Under --min-bytes: ${summary.tooSmall}`);
console.log(`  Under 10 % gevinst: ${summary.noGain}`);
console.log(
  `  Feilet: ${summary.failed}${
    missingCount > 0 ? ` (hvorav ${missingCount} mangler på disk)` : ""
  }`,
);
if (summary.compressed > 0) {
  console.log(
    `Originalene ligger i ${quarantineDir}. Kontroller noen PDF-er i ` +
      `nettleseren, og slett deretter mappen for å frigjøre plassen.`,
  );
}

await prisma.$disconnect();
