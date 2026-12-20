#!/usr/bin/env node
/**
 * Sjekker performance-budsjettet mot et ferdig Next.js-bygg.
 *
 *   node scripts/verify-performance-budget.mjs [--dist .next]
 *
 * Måler:
 *  - største klientchunk (.next/static/**\/*.js)
 *  - total klient-JS og total CSS (.next/static)
 *  - største First Load JS per rute (fra .next/diagnostics/route-bundle-stats.json,
 *    med fallback til client-reference-manifestene og build-manifest.json)
 *
 * Alle størrelser er ukomprimerte byggfiler. Skriptet feiler med exitkode 1
 * dersom noen måling overstiger budsjettet, eller dersom bygget mangler.
 */
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");

/**
 * Budsjett i bytes (ukomprimert). Tallene er satt etter et faktisk bygg av
 * 2026-12-17 med omtrent 20 % margin. Se docs/PERFORMANCE-BUDGET.md før du
 * endrer dem.
 */
export const BUDGETS = Object.freeze({
  largestClientChunkBytes: 1_400_000,
  totalJsBytes: 5_200_000,
  totalCssBytes: 210_000,
  largestRouteFirstLoadJsBytes: 2_500_000,
});

const METRICS = [
  {
    key: "largestClientChunkBytes",
    label: "Største klientchunk",
  },
  {
    key: "totalJsBytes",
    label: "Total klient-JS",
  },
  {
    key: "totalCssBytes",
    label: "Total CSS",
  },
  {
    key: "largestRouteFirstLoadJsBytes",
    label: "Største First Load JS per rute",
  },
];

function formatNumber(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatBytes(value) {
  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(2)} MiB`;
  }
  if (value >= 1024) return `${(value / 1024).toFixed(1)} kB`;
  return `${value} B`;
}

function formatCell(value, width, alignRight = false) {
  const text = String(value);
  if (text.length >= width) return text;
  const gap = " ".repeat(width - text.length);
  return alignRight ? `${gap}${text}` : `${text}${gap}`;
}

function printTable(headers, rows, rightAligned = []) {
  const widths = headers.map((header, index) => {
    const cells = [header, ...rows.map((row) => String(row[index] ?? ""))];
    return Math.max(...cells.map((cell) => cell.length));
  });
  const line = (left, middle, right) =>
    `${left}${widths.map((width) => "─".repeat(width + 2)).join(middle)}${right}`;
  console.log(line("┌", "┬", "┐"));
  console.log(
    `│ ${headers
      .map((header, index) =>
        formatCell(header, widths[index], rightAligned.includes(index)),
      )
      .join(" │ ")} │`,
  );
  console.log(line("├", "┼", "┤"));
  for (const row of rows) {
    console.log(
      `│ ${row
        .map((cell, index) =>
          formatCell(cell ?? "", widths[index], rightAligned.includes(index)),
        )
        .join(" │ ")} │`,
    );
  }
  console.log(line("└", "┴", "┘"));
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

async function collectStaticSizes(distDir) {
  const staticDir = path.join(distDir, "static");
  if (!existsSync(staticDir)) {
    throw new Error(
      `Fant ikke ${path.relative(ROOT, staticDir) || staticDir}. Kjør npm run build først.`,
    );
  }

  const files = await walkFiles(staticDir);
  let totalJsBytes = 0;
  let totalCssBytes = 0;
  let jsFiles = 0;
  let cssFiles = 0;
  let largestChunk = null;

  for (const file of files) {
    const extension = path.extname(file).toLowerCase();
    if (extension !== ".js" && extension !== ".css") continue;
    const { size } = await stat(file);
    if (extension === ".js") {
      jsFiles += 1;
      totalJsBytes += size;
      if (!largestChunk || size > largestChunk.size) {
        largestChunk = { file, size };
      }
    } else {
      cssFiles += 1;
      totalCssBytes += size;
    }
  }

  if (jsFiles === 0) {
    throw new Error(
      `Fant ingen JavaScript-filer under ${path.relative(ROOT, staticDir) || staticDir}. Kjør npm run build først.`,
    );
  }

  return {
    totalJsBytes,
    totalCssBytes,
    jsFiles,
    cssFiles,
    largestChunk: largestChunk
      ? {
          ...largestChunk,
          file: path.relative(ROOT, largestChunk.file).split(path.sep).join("/"),
        }
      : null,
  };
}

function normalizeRouteFromAppPath(appPath) {
  const withoutPage = appPath.replace(/\/page$/, "");
  return withoutPage || "/";
}

async function collectRouteStatsFallback(distDir) {
  const buildManifestPath = path.join(distDir, "build-manifest.json");
  const appPathsPath = path.join(distDir, "server", "app-paths-manifest.json");
  if (!existsSync(buildManifestPath) || !existsSync(appPathsPath)) return null;

  let buildManifest;
  let appPaths;
  try {
    buildManifest = JSON.parse(await readFile(buildManifestPath, "utf8"));
    appPaths = JSON.parse(await readFile(appPathsPath, "utf8"));
  } catch {
    return null;
  }

  const sharedJs = Array.isArray(buildManifest.rootMainFiles)
    ? buildManifest.rootMainFiles.filter((file) => file.endsWith(".js"))
    : [];
  const rows = [];

  for (const [appPath, serverFile] of Object.entries(appPaths)) {
    if (!appPath.endsWith("/page")) continue;
    if (appPath.startsWith("/_not-found") || appPath.startsWith("/_global-error")) {
      continue;
    }
    const manifestFile = path
      .join(distDir, "server", serverFile)
      .replace(/\.js$/, "_client-reference-manifest.js");
    if (!existsSync(manifestFile)) continue;

    let rscManifest;
    try {
      const code = await readFile(manifestFile, "utf8");
      const context = {};
      context.globalThis = context;
      vm.runInNewContext(code, context, { timeout: 2_000 });
      rscManifest = context.__RSC_MANIFEST;
    } catch {
      continue;
    }

    const entry = rscManifest?.[appPath];
    const entryFiles = entry?.entryJSFiles
      ? Object.values(entry.entryJSFiles).flat().filter((file) => file.endsWith(".js"))
      : [];
    const chunks = new Set([...sharedJs, ...entryFiles]);
    let total = 0;
    for (const chunk of chunks) {
      const absolute = path.join(distDir, chunk.replace(/^\.?\//, ""));
      try {
        total += (await stat(absolute)).size;
      } catch {
        // Ignorer chunker som ikke finnes i bygget.
      }
    }
    rows.push({
      route: normalizeRouteFromAppPath(appPath),
      bytes: total,
      chunks: [...chunks],
    });
  }

  if (rows.length === 0) return null;
  rows.sort((left, right) => right.bytes - left.bytes);
  return rows;
}

async function collectRouteStats(distDir) {
  const diagnosticsPath = path.join(
    distDir,
    "diagnostics",
    "route-bundle-stats.json",
  );
  if (existsSync(diagnosticsPath)) {
    try {
      const parsed = JSON.parse(await readFile(diagnosticsPath, "utf8"));
      if (Array.isArray(parsed)) {
        const rows = parsed
          .map((row) => ({
            route: String(row.route ?? ""),
            bytes: Number(row.firstLoadUncompressedJsBytes),
            chunks: Array.isArray(row.firstLoadChunkPaths)
              ? row.firstLoadChunkPaths
              : [],
          }))
          .filter((row) => row.route && Number.isFinite(row.bytes) && row.bytes > 0);
        if (rows.length > 0) {
          rows.sort((left, right) => right.bytes - left.bytes);
          return rows;
        }
      }
    } catch {
      // Prøv fallback nedenfor.
    }
  }

  const fallback = await collectRouteStatsFallback(distDir);
  if (fallback) return fallback;

  throw new Error(
    "Fant ingen rute-statistikk i bygget " +
      `(${path.relative(ROOT, diagnosticsPath) || diagnosticsPath} mangler, og fallback fra client-reference-manifestene ga ingen ruter). ` +
      "Kjør npm run build først.",
  );
}

export async function measureBuild(distDir = path.join(ROOT, ".next")) {
  const staticStats = await collectStaticSizes(distDir);
  const routes = await collectRouteStats(distDir);
  const largestRoute = routes[0];

  const measurements = {
    largestClientChunkBytes: staticStats.largestChunk?.size ?? 0,
    totalJsBytes: staticStats.totalJsBytes,
    totalCssBytes: staticStats.totalCssBytes,
    largestRouteFirstLoadJsBytes: largestRoute?.bytes ?? 0,
  };

  return {
    distDir,
    measuredAt: new Date().toISOString(),
    ...staticStats,
    routes,
    largestRoute,
    measurements,
  };
}

export function evaluateBudgets(measurements, budgets = BUDGETS) {
  const rows = METRICS.map((metric) => {
    const measured = measurements[metric.key] ?? 0;
    const budget = budgets[metric.key];
    const marginPct = budget > 0 ? ((budget - measured) / budget) * 100 : 0;
    return {
      key: metric.key,
      label: metric.label,
      measured,
      budget,
      marginPct,
      status: measured <= budget ? "OK" : "FEIL",
    };
  });
  const failures = rows.filter((row) => row.status !== "OK");
  return { rows, failures };
}

function parseArgs(argv) {
  const options = {
    distDir: path.join(ROOT, ".next"),
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (argument === "--dist") {
      const value = argv[++index];
      if (!value) throw new Error("--dist mangler verdi");
      options.distDir = path.resolve(value);
    } else {
      throw new Error(`Ukjent argument: ${argument}`);
    }
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(`Bruk: node scripts/verify-performance-budget.mjs [--dist <mappe>]

Valg:
  --dist <mappe>  Next.js-byggemappe (standard: <repo>/.next)
  -h, --help      Vis denne hjelpen

Budsjett (bytes):
${METRICS.map((metric) => `  ${metric.label}: ${formatNumber(BUDGETS[metric.key])}`).join("\n")}`);
    return;
  }

  let result;
  try {
    result = await measureBuild(options.distDir);
  } catch (error) {
    console.error("✖ Kunne ikke måle bygget:");
    console.error(`  ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }

  const { rows, failures } = evaluateBudgets(result.measurements);
  const distLabel = path.relative(ROOT, result.distDir).split(path.sep).join("/") || ".";

  console.log(`=== Performance-budsjett (${distLabel}) ===`);
  console.log(
    `Klientfiler: ${result.jsFiles} JS, ${result.cssFiles} CSS. ` +
      `Ruter i statistikken: ${result.routes.length}.`,
  );
  console.log("");

  printTable(
    ["Metrikk", "Målt", "Budsjett", "Margin", "Status"],
    rows.map((row) => [
      row.label,
      `${formatNumber(row.measured)} B (${formatBytes(row.measured)})`,
      `${formatNumber(row.budget)} B (${formatBytes(row.budget)})`,
      `${row.marginPct.toFixed(1)} %`,
      row.status,
    ]),
    [1, 2, 3],
  );

  if (result.largestChunk) {
    console.log(
      `\nStørste klientchunk: ${result.largestChunk.file} (${formatNumber(result.largestChunk.size)} B)`,
    );
  }

  const topRoutes = result.routes.slice(0, 10);
  if (topRoutes.length > 0) {
    console.log("\nRuter med høyest First Load JS (topp 10):");
    printTable(
      ["Rute", "First Load JS"],
      topRoutes.map((route) => [
        route.route,
        `${formatNumber(route.bytes)} B (${formatBytes(route.bytes)})`,
      ]),
      [1],
    );
  }

  if (failures.length > 0) {
    console.error("\n✖ Performance-budsjettet er overskredet:");
    for (const failure of failures) {
      const excess = failure.measured - failure.budget;
      console.error(
        `  - ${failure.label}: ${formatNumber(failure.measured)} B > ` +
          `${formatNumber(failure.budget)} B (+${formatNumber(excess)} B, ` +
          `${(failure.marginPct * -1).toFixed(1)} % over)`,
      );
    }
    process.exitCode = 1;
    return;
  }

  console.log("\n✔ Alle målingene er innenfor performance-budsjettet.");
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  main().catch((error) => {
    console.error(
      `✖ Performance-budsjett-sjekken feilet: ${error instanceof Error ? error.message : error}`,
    );
    process.exitCode = 1;
  });
}
