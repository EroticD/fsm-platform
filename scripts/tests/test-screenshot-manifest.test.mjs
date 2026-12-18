import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseImageDimensions } from "../verify-screenshot-manifest.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VERIFIER = path.resolve(HERE, "..", "verify-screenshot-manifest.mjs");
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG_1X1 = Buffer.from(
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==",
  "base64",
);

function pngWithSize(width, height) {
  const buffer = Buffer.from(PNG_1X1);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function makeFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), "screenshot-manifest-"));
  const screenshots = path.join(root, "screenshots");
  mkdirSync(path.join(screenshots, "en"), { recursive: true });
  mkdirSync(path.join(screenshots, "pages", "desktop"), { recursive: true });
  mkdirSync(path.join(screenshots, "manual"), { recursive: true });

  writeFileSync(
    path.join(screenshots, "01-dashbord.png"),
    pngWithSize(1440, 900),
  );
  writeFileSync(
    path.join(screenshots, "en", "14-kundeportal.png"),
    pngWithSize(1440, 1200),
  );
  writeFileSync(
    path.join(screenshots, "pages", "desktop", "logg-inn.jpg"),
    JPEG_1X1,
  );
  writeFileSync(
    path.join(screenshots, "manual", "faktura-betaling.jpg"),
    JPEG_1X1,
  );
  writeFileSync(
    path.join(screenshots, "pages", "manifest.json"),
    JSON.stringify({
      captures: [
        {
          slug: "logg-inn",
          role: "public",
          desktop: {
            file: "screenshots/pages/desktop/logg-inn.jpg",
          },
        },
      ],
    }),
  );
  writeFileSync(
    path.join(screenshots, "manual", "manifest.json"),
    JSON.stringify({
      images: [
        {
          file: "screenshots/manual/faktura-betaling.jpg",
          role: "admin",
        },
      ],
    }),
  );

  return { root, screenshots };
}

function runVerifier(root, ...args) {
  const result = spawnSync(
    process.execPath,
    [VERIFIER, "--root", root, ...args],
    { encoding: "utf8" },
  );
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
  };
}

test("leser dimensjoner fra PNG- og JPEG-hoder", () => {
  assert.deepEqual(parseImageDimensions(pngWithSize(1440, 900), "test.png"), {
    format: "png",
    width: 1440,
    height: 900,
  });
  assert.deepEqual(parseImageDimensions(JPEG_1X1, "test.jpg"), {
    format: "jpeg",
    width: 1,
    height: 1,
  });
  assert.throws(() => parseImageDimensions(Buffer.from("ikke et bilde"), "x"), {
    message: /for kort|støttes/,
  });
});

test("genererer manifest med fil, dimensjoner, sha256, locale og rolle", () => {
  const { root } = makeFixture();
  try {
    const update = runVerifier(root, "--update");
    assert.equal(update.status, 0, update.output);

    const manifest = JSON.parse(
      readFileSync(path.join(root, "screenshots", "manifest.json"), "utf8"),
    );
    assert.equal(manifest.images.length, 4);
    const byFile = Object.fromEntries(
      manifest.images.map((image) => [image.file, image]),
    );

    assert.deepEqual(byFile["screenshots/01-dashbord.png"], {
      file: "screenshots/01-dashbord.png",
      width: 1440,
      height: 900,
      bytes: pngWithSize(1440, 900).length,
      sha256: sha256(pngWithSize(1440, 900)),
      locale: "nb-NO",
      role: "admin",
      viewport: "desktop",
    });
    assert.equal(
      byFile["screenshots/en/14-kundeportal.png"].locale,
      "en-US",
    );
    assert.equal(
      byFile["screenshots/en/14-kundeportal.png"].role,
      "customer",
    );
    assert.equal(
      byFile["screenshots/pages/desktop/logg-inn.jpg"].role,
      "public",
    );
    assert.equal(
      byFile["screenshots/manual/faktura-betaling.jpg"].role,
      "admin",
    );

    const verify = runVerifier(root);
    assert.equal(verify.status, 0, verify.output);
    assert.match(verify.output, /Skjermbilder i manifestet: 4 \(4 filer på disk\)/);
    assert.match(verify.output, /Lokaler: nb-NO=3, en-US=1/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("feiler ved endret innhold, feil dimensjoner og manglende fil", () => {
  const { root, screenshots } = makeFixture();
  try {
    assert.equal(runVerifier(root, "--update").status, 0);
    const manifestPath = path.join(screenshots, "manifest.json");

    // Endret innhold: samme dimensjoner, ny hash.
    const pngPath = path.join(screenshots, "01-dashbord.png");
    writeFileSync(pngPath, Buffer.concat([pngWithSize(1440, 900), Buffer.from([0])]));
    let result = runVerifier(root);
    assert.equal(result.status, 1);
    assert.match(result.output, /01-dashbord\.png har sha256/);

    // Feil dimensjoner i manifestet.
    assert.equal(runVerifier(root, "--update").status, 0);
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.images.find((image) => image.file === "screenshots/01-dashbord.png").width = 1439;
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    result = runVerifier(root);
    assert.equal(result.status, 1);
    assert.match(result.output, /1440×900, men manifestet sier 1439×900/);

    // Manglende bildefil.
    assert.equal(runVerifier(root, "--update").status, 0);
    unlinkSync(pngPath);
    result = runVerifier(root);
    assert.equal(result.status, 1);
    assert.match(result.output, /Bildefilen finnes ikke: screenshots\/01-dashbord\.png/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("feiler når manifestet ikke dekker nye skjermbilder eller mangler", () => {
  const { root, screenshots } = makeFixture();
  try {
    assert.equal(runVerifier(root, "--update").status, 0);
    writeFileSync(path.join(screenshots, "nytt-bilde.png"), pngWithSize(390, 844));

    let result = runVerifier(root);
    assert.equal(result.status, 1);
    assert.match(result.output, /Manifestet mangler skjermbildet screenshots\/nytt-bilde\.png/);

    unlinkSync(path.join(screenshots, "manifest.json"));
    result = runVerifier(root);
    assert.equal(result.status, 1);
    assert.match(result.output, /Mangler screenshots\/manifest\.json/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("bevarer korrigert locale og rolle ved --update", () => {
  const { root, screenshots } = makeFixture();
  try {
    assert.equal(runVerifier(root, "--update").status, 0);
    const manifestPath = path.join(screenshots, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const entry = manifest.images.find(
      (image) => image.file === "screenshots/01-dashbord.png",
    );
    entry.locale = "en-US";
    entry.role = "technician";
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

    assert.equal(runVerifier(root, "--update").status, 0);
    const updated = JSON.parse(readFileSync(manifestPath, "utf8"));
    const updatedEntry = updated.images.find(
      (image) => image.file === "screenshots/01-dashbord.png",
    );
    assert.equal(updatedEntry.locale, "en-US");
    assert.equal(updatedEntry.role, "technician");
    assert.equal(runVerifier(root).status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
