import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERIFIER = path.resolve(
  HERE,
  "..",
  "verify-performance-budget.mjs",
);

function makeBuild({
  routeBytes = 10_000,
  chunkBytes = 1_000,
  cssBytes = 200,
  includeDiagnostics = true,
} = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "perf-budget-"));
  const dist = path.join(root, ".next");
  const chunks = path.join(dist, "static", "chunks");
  mkdirSync(chunks, { recursive: true });
  mkdirSync(path.join(dist, "server", "app"), { recursive: true });

  const jsName = "app-chunk.js";
  writeFileSync(path.join(chunks, jsName), Buffer.alloc(chunkBytes, 97));
  writeFileSync(path.join(chunks, "style.css"), Buffer.alloc(cssBytes, 98));

  writeFileSync(
    path.join(dist, "build-manifest.json"),
    JSON.stringify({
      rootMainFiles: [`static/chunks/${jsName}`],
    }),
  );
  writeFileSync(
    path.join(dist, "server", "app-paths-manifest.json"),
    JSON.stringify({ "/page": "app/page.js" }),
  );
  writeFileSync(
    path.join(dist, "server", "app", "page_client-reference-manifest.js"),
    `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\n` +
      `globalThis.__RSC_MANIFEST["/page"] = ${JSON.stringify({
        entryJSFiles: {
          "[project]/src/app/page": [`static/chunks/${jsName}`],
        },
      })};\n`,
  );

  if (includeDiagnostics) {
    mkdirSync(path.join(dist, "diagnostics"), { recursive: true });
    writeFileSync(
      path.join(dist, "diagnostics", "route-bundle-stats.json"),
      JSON.stringify([
        {
          route: "/",
          firstLoadUncompressedJsBytes: routeBytes,
          firstLoadChunkPaths: [`.next/static/chunks/${jsName}`],
        },
      ]),
    );
  }

  return { root, dist };
}

function runVerifier(dist) {
  const result = spawnSync(
    process.execPath,
    [VERIFIER, "--dist", dist],
    { encoding: "utf8" },
  );
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  };
}

test("godtar et bygg innenfor budsjettet og skriver en tydelig tabell", () => {
  const { root, dist } = makeBuild();
  try {
    const { status, output } = runVerifier(dist);
    assert.equal(status, 0, output);
    assert.match(output, /Performance-budsjett/);
    assert.match(output, /Metrikk/);
    assert.match(output, /Største klientchunk/);
    assert.match(output, /Total klient-JS/);
    assert.match(output, /Total CSS/);
    assert.match(output, /Største First Load JS per rute/);
    assert.match(output, /1 000 B/);
    assert.match(output, /10 000 B/);
    assert.match(output, /OK/);
    assert.match(output, /Alle målingene er innenfor/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("feiler når største klientchunk overstiger budsjettet", () => {
  const { root, dist } = makeBuild({ chunkBytes: 1_500_000 });
  try {
    const { status, output } = runVerifier(dist);
    assert.equal(status, 1);
    assert.match(output, /overskredet/);
    assert.match(output, /Største klientchunk: 1 500 000 B > 1 400 000 B/);
    assert.match(output, /FEIL/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("feiler når største rute overstiger budsjettet", () => {
  const { root, dist } = makeBuild({ routeBytes: 2_600_000 });
  try {
    const { status, output } = runVerifier(dist);
    assert.equal(status, 1);
    assert.match(output, /Største First Load JS per rute/);
    assert.match(output, /2 600 000 B > 2 500 000 B/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("faller tilbake til byggmanifestene når route-bundle-stats mangler", () => {
  const { root, dist } = makeBuild({ includeDiagnostics: false });
  try {
    const { status, output } = runVerifier(dist);
    assert.equal(status, 0, output);
    assert.match(output, /Ruter i statistikken: 1/);
    assert.match(output, /│ \/ /);
    assert.match(output, /1 000 B/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("feiler med tydelig melding når bygget mangler", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "perf-budget-empty-"));
  try {
    const { status, output } = runVerifier(path.join(root, "finnes-ikke"));
    assert.equal(status, 1);
    assert.match(output, /Kunne ikke måle bygget/);
    assert.match(output, /Kjør npm run build først/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
