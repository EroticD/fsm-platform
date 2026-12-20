#!/usr/bin/env node
/**
 * Genererer og verifiserer skjermbildemanifestet i screenshots/manifest.json.
 *
 *   node scripts/verify-screenshot-manifest.mjs            # verifiser
 *   node scripts/verify-screenshot-manifest.mjs --update   # skriv manifest på nytt
 *
 * Manifestet dekker alle PNG/JPEG/WebP-filer under screenshots/ (unntatt
 * manifestene selv) og inneholder fil, bredde, høyde, bytes, sha256, locale,
 * rolle og viewport. Dimensjoner leses direkte fra filhodet og hashen regnes
 * med node:crypto, uten nye npm-pakker eller nettleser.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const LOCALES = new Set(["nb-NO", "en-US"]);
const ROLES = new Set(["public", "admin", "technician", "customer", "unknown"]);

function toPosix(relativePath) {
  return relativePath.split(path.sep).join("/");
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${bytes} B`;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

/**
 * Leser dimensjoner direkte fra PNG-, JPEG- eller WebP-hodet.
 */
export function parseImageDimensions(buffer, label = "bildet") {
  if (buffer.length < 24) {
    throw new Error(`${label} er for kort til å være en gyldig bildefil.`);
  }

  // PNG: 8-byte signatur, deretter IHDR med bredde/høyde som uint32 BE.
  if (
    buffer.length >= 24 &&
    buffer.readUInt32BE(0) === 0x89504e47 &&
    buffer.readUInt32BE(4) === 0x0d0a1a0a
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    if (!width || !height) throw new Error(`${label} har ugyldige PNG-dimensjoner.`);
    return { format: "png", width, height };
  }

  // JPEG: skann segmenter til første SOF-markør (C0-CF unntatt C4/C8/CC).
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 1 < buffer.length) {
      while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
      if (offset >= buffer.length) break;
      const marker = buffer[offset];
      offset += 1;
      if (marker === 0xd8 || marker === 0xd9) continue;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buffer.length) break;
      const length = buffer.readUInt16BE(offset);
      if (length < 2 || offset + length > buffer.length) break;
      if (
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc
      ) {
        if (length < 7) break;
        const height = buffer.readUInt16BE(offset + 3);
        const width = buffer.readUInt16BE(offset + 5);
        if (!width || !height) {
          throw new Error(`${label} har ugyldige JPEG-dimensjoner.`);
        }
        return { format: "jpeg", width, height };
      }
      offset += length;
    }
    throw new Error(`${label} mangler SOF-markør i JPEG-hodet.`);
  }

  // WebP: RIFF....WEBP med VP8 (lossy), VP8L (lossless) eller VP8X (utvidet).
  if (
    buffer.length >= 30 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      return {
        format: "webp",
        width: buffer.readUIntLE(24, 3) + 1,
        height: buffer.readUIntLE(27, 3) + 1,
      };
    }
    if (chunk === "VP8 ") {
      return {
        format: "webp",
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }
    if (chunk === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return {
        format: "webp",
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
  }

  throw new Error(`${label} har et bildeformat som ikke støttes.`);
}

async function walkFiles(directory) {
  if (!existsSync(directory)) return [];
  const output = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) output.push(...(await walkFiles(absolute)));
    else if (entry.isFile()) output.push(absolute);
  }
  return output;
}

function isImageFile(file) {
  return IMAGE_EXTENSIONS.has(path.extname(file).toLowerCase());
}

async function readJsonIfExists(file) {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function loadContext(root) {
  const screenshotsDir = path.join(root, "screenshots");
  const manifestPath = path.join(screenshotsDir, "manifest.json");
  const pagesManifest = await readJsonIfExists(
    path.join(screenshotsDir, "pages", "manifest.json"),
  );
  const manualManifest = await readJsonIfExists(
    path.join(screenshotsDir, "manual", "manifest.json"),
  );
  const existingManifest = await readJsonIfExists(manifestPath);

  const roleByFile = new Map();
  const viewportByFile = new Map();
  const roleByLegacyBasename = new Map();

  for (const capture of pagesManifest?.captures ?? []) {
    for (const key of ["desktop", "mobile"]) {
      const record = capture?.[key];
      if (record?.file && capture.role) {
        roleByFile.set(record.file, capture.role);
        viewportByFile.set(record.file, key);
      }
      if (record?.legacy?.file && capture.role) {
        roleByLegacyBasename.set(path.posix.basename(record.legacy.file), capture.role);
      }
    }
  }

  for (const image of manualManifest?.images ?? []) {
    if (image?.file && image.role) roleByFile.set(image.file, image.role);
  }

  const existingByFile = new Map();
  for (const entry of existingManifest?.images ?? []) {
    if (typeof entry?.file === "string") existingByFile.set(entry.file, entry);
  }

  return {
    root,
    screenshotsDir,
    manifestPath,
    roleByFile,
    viewportByFile,
    roleByLegacyBasename,
    existingByFile,
  };
}

function inferLocale(relativePath) {
  const segments = relativePath.split("/");
  const withoutRoot =
    segments[0] === "screenshots" ? segments.slice(1) : segments;
  if (withoutRoot[0] === "en") return "en-US";
  if (withoutRoot[0] === "manual" && withoutRoot[1] === "en") return "en-US";
  return "nb-NO";
}

function inferRole(relativePath, context) {
  if (context.roleByFile.has(relativePath)) {
    return context.roleByFile.get(relativePath);
  }
  const basename = path.posix.basename(relativePath);
  if (context.roleByLegacyBasename.has(basename)) {
    return context.roleByLegacyBasename.get(basename);
  }
  if (basename.startsWith("dashboard-live-")) return "admin";
  if (/^\d\d-/.test(basename)) {
    if (basename.includes("mobil-oppdrag")) return "technician";
    if (basename.includes("kundeportal")) return "customer";
    return "admin";
  }
  return "unknown";
}

function inferViewport(relativePath, width, context) {
  if (context.viewportByFile.has(relativePath)) {
    return context.viewportByFile.get(relativePath);
  }
  const basename = path.posix.basename(relativePath);
  if (basename.includes("mobile") || basename.includes("mobil")) return "mobile";
  if (basename.includes("desktop")) return "desktop";
  return width <= 500 ? "mobile" : "desktop";
}

export async function buildScreenshotManifest(root = ROOT) {
  const context = await loadContext(root);
  const files = (await walkFiles(context.screenshotsDir))
    .filter(isImageFile)
    .sort((left, right) => left.localeCompare(right, "en"));

  const images = [];
  for (const absolute of files) {
    const relativePath = toPosix(path.relative(root, absolute));
    const buffer = await readFile(absolute);
    const { width, height } = parseImageDimensions(buffer, relativePath);
    const existing = context.existingByFile.get(relativePath);
    const locale =
      typeof existing?.locale === "string" && existing.locale.trim()
        ? existing.locale.trim()
        : inferLocale(relativePath);
    const role =
      typeof existing?.role === "string" && existing.role.trim()
        ? existing.role.trim()
        : inferRole(relativePath, context);
    images.push({
      file: relativePath,
      width,
      height,
      bytes: buffer.length,
      sha256: sha256(buffer),
      locale,
      role,
      viewport: inferViewport(relativePath, width, context),
    });
  }

  const counts = {
    images: images.length,
    totalBytes: images.reduce((total, image) => total + image.bytes, 0),
    locales: {},
    roles: {},
  };
  for (const image of images) {
    counts.locales[image.locale] = (counts.locales[image.locale] ?? 0) + 1;
    counts.roles[image.role] = (counts.roles[image.role] ?? 0) + 1;
  }

  return {
    version: 1,
    generatedAt: new Date().toISOString(),
    generator: "scripts/verify-screenshot-manifest.mjs --update",
    counts,
    images,
  };
}

export async function updateScreenshotManifest(root = ROOT) {
  const context = await loadContext(root);
  const manifest = await buildScreenshotManifest(root);
  await mkdir(context.screenshotsDir, { recursive: true });
  await writeFile(
    context.manifestPath,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  return manifest;
}

function validateEntryBasics(entry, index) {
  const problems = [];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    return ["Manifestoppføringen er ikke et objekt."];
  }
  if (typeof entry.file !== "string" || !entry.file.trim()) {
    problems.push(`Oppføring ${index} mangler «file».`);
  }
  if (!Number.isInteger(entry.width) || entry.width <= 0) {
    problems.push(`${entry.file ?? `Oppføring ${index}`} mangler gyldig «width».`);
  }
  if (!Number.isInteger(entry.height) || entry.height <= 0) {
    problems.push(`${entry.file ?? `Oppføring ${index}`} mangler gyldig «height».`);
  }
  if (typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(entry.sha256)) {
    problems.push(`${entry.file ?? `Oppføring ${index}`} mangler gyldig sha256.`);
  }
  if (typeof entry.locale !== "string" || !entry.locale.trim()) {
    problems.push(`${entry.file ?? `Oppføring ${index}`} mangler «locale».`);
  } else if (!LOCALES.has(entry.locale)) {
    problems.push(
      `${entry.file} har ukjent locale «${entry.locale}» (forventet ${[...LOCALES].join(" eller ")}).`,
    );
  }
  if (typeof entry.role !== "string" || !entry.role.trim()) {
    problems.push(`${entry.file ?? `Oppføring ${index}`} mangler «role».`);
  } else if (!ROLES.has(entry.role)) {
    problems.push(
      `${entry.file} har ukjent rolle «${entry.role}» (forventet ${[...ROLES].join(", ")}).`,
    );
  }
  return problems;
}

export async function verifyScreenshotManifest(root = ROOT) {
  const context = await loadContext(root);
  const failures = [];
  const warnings = [];
  const screenshotsRelative =
    toPosix(path.relative(root, context.screenshotsDir)) || "screenshots";

  if (!existsSync(context.manifestPath)) {
    return {
      failures: [
        `Mangler ${screenshotsRelative}/manifest.json. Kjør node scripts/verify-screenshot-manifest.mjs --update.`,
      ],
      warnings,
      manifest: null,
      images: [],
      context,
    };
  }

  let manifest;
  try {
    manifest = JSON.parse(await readFile(context.manifestPath, "utf8"));
  } catch (error) {
    return {
      failures: [
        `Kan ikke lese ${screenshotsRelative}/manifest.json som JSON: ${
          error instanceof Error ? error.message : error
        }`,
      ],
      warnings,
      manifest: null,
      images: [],
      context,
    };
  }

  if (!manifest || !Array.isArray(manifest.images)) {
    return {
      failures: [`${screenshotsRelative}/manifest.json mangler en «images»-liste.`],
      warnings,
      manifest,
      images: [],
      context,
    };
  }

  const actualFiles = (await walkFiles(context.screenshotsDir))
    .filter(isImageFile)
    .map((absolute) => toPosix(path.relative(root, absolute)))
    .sort();
  const actualSet = new Set(actualFiles);
  const seen = new Set();

  for (let index = 0; index < manifest.images.length; index += 1) {
    const entry = manifest.images[index];
    const basics = validateEntryBasics(entry, index);
    failures.push(...basics);
    if (typeof entry?.file !== "string" || !entry.file.trim()) continue;

    const relativeFile = toPosix(entry.file.replace(/^\.\//, ""));
    if (seen.has(relativeFile)) {
      failures.push(`Manifestet har duplikat for ${relativeFile}.`);
      continue;
    }
    seen.add(relativeFile);

    const absolute = path.resolve(root, relativeFile);
    const withinScreenshots =
      absolute === context.screenshotsDir ||
      absolute.startsWith(`${context.screenshotsDir}${path.sep}`);
    if (!withinScreenshots) {
      failures.push(`${relativeFile} ligger utenfor ${screenshotsRelative}/.`);
      continue;
    }
    if (!IMAGE_EXTENSIONS.has(path.extname(relativeFile).toLowerCase())) {
      failures.push(`${relativeFile} er ikke et støttet skjermbilderformat.`);
      continue;
    }
    if (!existsSync(absolute)) {
      failures.push(`Bildefilen finnes ikke: ${relativeFile}`);
      continue;
    }

    let buffer;
    try {
      buffer = await readFile(absolute);
    } catch (error) {
      failures.push(
        `Kan ikke lese ${relativeFile}: ${
          error instanceof Error ? error.message : error
        }`,
      );
      continue;
    }

    let dimensions;
    try {
      dimensions = parseImageDimensions(buffer, relativeFile);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
      continue;
    }

    if (dimensions.width !== entry.width || dimensions.height !== entry.height) {
      failures.push(
        `${relativeFile} har dimensjonene ${dimensions.width}×${dimensions.height}, ` +
          `men manifestet sier ${entry.width}×${entry.height}.`,
      );
    }
    const actualSha = sha256(buffer);
    if (actualSha !== entry.sha256) {
      failures.push(
        `${relativeFile} har sha256 ${actualSha.slice(0, 12)}…, ` +
          `men manifestet sier ${String(entry.sha256).slice(0, 12)}….`,
      );
    }
    if (Number.isInteger(entry.bytes) && entry.bytes !== buffer.length) {
      failures.push(
        `${relativeFile} er ${buffer.length} B, men manifestet sier ${entry.bytes} B.`,
      );
    }
    if (!actualSet.has(relativeFile)) {
      failures.push(`Manifestet peker på en fil som ikke er et skjermbilde: ${relativeFile}`);
    }
  }

  const missingFromManifest = actualFiles.filter((file) => !seen.has(file));
  for (const file of missingFromManifest) {
    failures.push(`Manifestet mangler skjermbildet ${file}.`);
  }

  return {
    failures,
    warnings,
    manifest,
    images: manifest.images,
    actualFiles,
    context,
  };
}

function printSummary(manifest, images, actualCount) {
  const locales = {};
  const roles = {};
  let totalBytes = 0;
  let png = 0;
  let jpeg = 0;
  let webp = 0;
  for (const image of images) {
    totalBytes += image.bytes ?? 0;
    locales[image.locale] = (locales[image.locale] ?? 0) + 1;
    roles[image.role] = (roles[image.role] ?? 0) + 1;
    const extension = path.extname(image.file).toLowerCase();
    if (extension === ".png") png += 1;
    else if (extension === ".jpg" || extension === ".jpeg") jpeg += 1;
    else if (extension === ".webp") webp += 1;
  }

  console.log("=== Skjermbildemanifest ===");
  console.log(`Manifest: screenshots/manifest.json (versjon ${manifest.version ?? "?"})`);
  console.log(`Skjermbilder i manifestet: ${images.length} (${actualCount} filer på disk)`);
  console.log(
    `Formater: ${jpeg} JPEG, ${png} PNG${webp ? `, ${webp} WebP` : ""}. ` +
      `Total størrelse: ${formatBytes(totalBytes)}.`,
  );
  console.log(
    `Lokaler: ${Object.entries(locales)
      .map(([key, count]) => `${key}=${count}`)
      .join(", ")}`,
  );
  console.log(
    `Roller: ${Object.entries(roles)
      .map(([key, count]) => `${key}=${count}`)
      .join(", ")}`,
  );
}

function parseArgs(argv) {
  const options = { root: ROOT, update: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--update" || argument === "--write") {
      options.update = true;
    } else if (argument === "--root") {
      const value = argv[++index];
      if (!value) throw new Error("--root mangler verdi");
      options.root = path.resolve(value);
    } else {
      throw new Error(`Ukjent argument: ${argument}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(`Bruk: node scripts/verify-screenshot-manifest.mjs [valg]

Valg:
  --update, --write  Generer/oppdater screenshots/manifest.json fra bildene
  --root <sti>       Repo-rot (standard: ${ROOT})
  -h, --help         Vis denne hjelpen

Verifisering (standard) feiler hvis et bilde mangler, har feil dimensjoner
eller sha256, eller hvis manifestet ikke dekker alle skjermbildene under
screenshots/.`);
    return;
  }

  if (options.update) {
    const manifest = await updateScreenshotManifest(options.root);
    printSummary(manifest, manifest.images, manifest.images.length);
    console.log(
      "\n✔ screenshots/manifest.json er oppdatert. Kontroller locale/rolle for nye bilder.",
    );
    return;
  }

  const result = await verifyScreenshotManifest(options.root);
  if (result.manifest && Array.isArray(result.manifest.images)) {
    printSummary(
      result.manifest,
      result.manifest.images,
      result.actualFiles?.length ?? 0,
    );
  }

  if (result.warnings.length > 0) {
    console.log("\nAdvarsler:");
    for (const warning of result.warnings) console.log(`  - ${warning}`);
  }

  if (result.failures.length > 0) {
    console.error(`\n✖ Skjermbildemanifestet feilet (${result.failures.length}):`);
    for (const failure of result.failures) console.error(`  - ${failure}`);
    process.exitCode = 1;
    return;
  }

  if (result.images.length === 0) {
    console.log("\n! Manifestet dekker ingen skjermbilder.");
    return;
  }

  console.log(
    "\n✔ Manifestet dekker alle skjermbildene, og dimensjoner og sha256 stemmer.",
  );
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((error) => {
    console.error(
      `✖ Skjermbildemanifest-sjekken feilet: ${error instanceof Error ? error.message : error}`,
    );
    process.exitCode = 1;
  });
}
