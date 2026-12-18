/**
 * Enhetstester og repokontroll for forsyningskjeden (PLAT-10).
 *
 * Kjøres med Nodes innebygde testløper:
 *   node --test scripts/tests/supply-chain.test.mjs
 *
 * Vitest-konfigurasjonen dekker bare src/**, derfor node:test her.
 */
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkCompose,
  checkComposeImageReference,
  checkDockerfile,
  checkEnvExample,
  checkPublishWorkflow,
  checkWorkflowPinning,
  verifyRepository,
} from "../verify-supply-chain.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIGEST = "sha256:" + "a".repeat(64);

test("Dockerfile: eksterne FROM må ha digest, stage-aliaser er lov", () => {
  const ok = [
    `FROM node:26-bookworm-slim@${DIGEST} AS base`,
    "FROM base AS deps",
    "FROM base AS runner",
    `ARG PRISMA_VERSION=7.10.1`,
    `ARG PRISMA_INTEGRITY=sha512-AAAA`,
    `RUN node -e 'crypto.createHash("sha512")' && echo "$PRISMA_INTEGRITY"`,
  ].join("\n");
  assert.deepEqual(checkDockerfile(ok), []);

  const bad = `FROM node:26-bookworm-slim AS base\nFROM base AS deps`;
  const errors = checkDockerfile(bad);
  assert.ok(errors.some((e) => e.includes("node:26-bookworm-slim mangler @sha256-digest")));
  assert.ok(errors.some((e) => e.includes("PRISMA_INTEGRITY")));
});

test("Dockerfile: Prisma-integrity må matche package-lock", () => {
  const dockerfile = [
    `FROM debian:bookworm-slim@${DIGEST} AS base`,
    "ARG PRISMA_VERSION=7.10.1",
    "ARG PRISMA_INTEGRITY=sha512-RIKTIG==",
    `RUN node -e 'crypto.createHash("sha512")' && echo "$PRISMA_INTEGRITY"`,
  ].join("\n");
  const lock = JSON.stringify({
    packages: {
      "node_modules/prisma": { version: "7.10.1", integrity: "sha512-RIKTIG==" },
    },
  });
  assert.deepEqual(checkDockerfile(dockerfile, { packageLock: lock }), []);

  const wrongLock = JSON.stringify({
    packages: {
      "node_modules/prisma": { version: "7.10.1", integrity: "sha512-ANNET==" },
    },
  });
  const errors = checkDockerfile(dockerfile, { packageLock: wrongLock });
  assert.ok(errors.some((e) => e.includes("PRISMA_INTEGRITY matcher ikke package-lock")));
});

test("Compose: avviser tag uten digest, godtar digest, APP_IMAGE og lokalt bygg", () => {
  assert.equal(checkComposeImageReference(`postgres:15.13@${DIGEST}`), null);
  assert.equal(checkComposeImageReference(`\${POSTGRES_IMAGE:-postgres:15.13@${DIGEST}}`), null);
  assert.equal(checkComposeImageReference("${APP_IMAGE:?Sett APP_IMAGE}"), null);
  assert.equal(
    checkComposeImageReference("fsm-platform:local", { localBuild: true }),
    null,
  );
  assert.match(checkComposeImageReference("postgres:15"), /uten @sha256-digest/);
  assert.match(
    checkComposeImageReference("${POSTGRES_IMAGE:-postgres:15.13}"),
    /uten @sha256-digest/,
  );
  assert.match(checkComposeImageReference("fsm-platform:local"), /uten @sha256-digest/);
});

test("Compose: finner upinnede image-linjer i en fil", () => {
  const content = [
    "services:",
    "  db:",
    "    image: postgres:15",
    "  app:",
    "    build: .",
    "    image: fsm-platform:local",
    `  cache:`,
    `    image: redis:7.4-alpine@${DIGEST}`,
  ].join("\n");
  const errors = checkCompose(content, { file: "test.yml" });
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes("postgres:15"));
});

test("Env-mal: *_IMAGE må ha digest, APP_IMAGE kan være release-tag", () => {
  const content = [
    "APP_IMAGE=ghcr.io/example/fsm-platform:v1.2.3",
    `CADDY_IMAGE=caddy:2.10-alpine@${DIGEST}`,
    "# POSTGRES_IMAGE=postgres:15.13",
    "REDIS_IMAGE=redis:7.4-alpine",
  ].join("\n");
  const errors = checkEnvExample(content, { file: ".env.example" });
  assert.equal(errors.length, 1);
  assert.ok(errors[0].includes("REDIS_IMAGE"));

  assert.ok(
    checkEnvExample("APP_IMAGE=ghcr.io/example/fsm-platform:latest").some((e) =>
      e.includes("ikke latest"),
    ),
  );
});

test("Workflows: actions må være SHA-pinnet", () => {
  const ok = [
    "- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7",
    "  uses: docker/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc # v7",
    "- uses: ./local-action",
  ].join("\n");
  assert.deepEqual(checkWorkflowPinning(ok), []);

  const bad = "- uses: actions/checkout@v4 # v4\n- uses: actions/upload-artifact@main";
  const errors = checkWorkflowPinning(bad, { file: "test.yml" });
  assert.equal(errors.length, 2);
});

test("Publiseringsworkflow: krever sbom, provenance og SBOM-artefakt", () => {
  const ok = [
    "- uses: docker/build-push-action@c3c9e263c25d99ce0380d002d59b67737d91b0dc # v7",
    "  with:",
    "    sbom: true",
    "    provenance: true",
    "    format: cyclonedx",
    "    output: sbom.cdx.json",
    "- uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2",
  ].join("\n");
  assert.deepEqual(checkPublishWorkflow(ok), []);

  const errors = checkPublishWorkflow("- uses: actions/upload-artifact@v4");
  assert.ok(errors.some((e) => e.includes("sbom: true")));
  assert.ok(errors.some((e) => e.includes("provenance: true")));
  assert.ok(errors.some((e) => e.includes("upload-artifact")));
  assert.ok(errors.some((e) => e.includes("sbom.cdx.json")));
});

test("Repokontroll: Dockerfile, compose, deploy og workflows følger policyen", () => {
  const errors = verifyRepository(ROOT);
  assert.deepEqual(errors, [], errors.join("\n"));
});
