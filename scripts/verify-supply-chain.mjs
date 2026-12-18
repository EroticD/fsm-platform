#!/usr/bin/env node
/**
 * Verifiserer forsyningskjedepolicyen i repoet:
 *
 *   - Dockerfile: alle eksterne FROM-referanser er pinnet med @sha256, og
 *     Prisma-CLI-ens versjon + sha512-integrity er låst og verifisert.
 *   - Compose-filer og deploy-maler: ingen image-referanser med bare tag.
 *   - Workflows: alle actions er pinnet til commit-SHA.
 *   - docker-publish.yml: SBOM og provenance er aktivert, og SBOM lastes opp.
 *
 * Kjøres som CLI fra repo-roten:
 *   node scripts/verify-supply-chain.mjs
 * eller importeres av enhetstestene i scripts/tests/supply-chain.test.mjs.
 */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIGEST_PATTERN = /@sha256:[0-9a-f]{64}\b/;
const SHA_PINNED_ACTION = /^[^@\s]+@[0-9a-f]{40}$/;
const INTEGRITY_PATTERN = /^sha512-[A-Za-z0-9+/]+=*$/;

function isIgnored(line) {
  return line.trimStart().startsWith("#");
}

/** Fjerner en eventuell inline-kommentar utenfor anførselstegn. */
export function stripInlineComment(value) {
  let quote = null;
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "#") {
      return value.slice(0, i).trim();
    }
  }
  return value.trim();
}

/**
 * Sjekker Dockerfile. Returnerer en liste med feilbeskrivelser (tom = ok).
 * `packageLock` er valgfri JSON-tekst for å kontrollere at Prisma-integrityen
 * matcher lockfila.
 */
export function checkDockerfile(content, { packageLock } = {}) {
  const errors = [];
  const stages = new Set();
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    if (isIgnored(rawLine)) continue;
    const line = rawLine.trim();
    const fromMatch = /^FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (!fromMatch) continue;
    const reference = fromMatch[1];
    const alias = fromMatch[2];
    const isStageReference = stages.has(reference.toLowerCase());
    if (!isStageReference && !DIGEST_PATTERN.test(reference)) {
      errors.push(`Dockerfile: FROM ${reference} mangler @sha256-digest`);
    }
    if (alias) stages.add(alias.toLowerCase());
  }

  const versionMatch = /^ARG\s+PRISMA_VERSION=(\S+)\s*$/m.exec(content);
  const integrityMatch = /^ARG\s+PRISMA_INTEGRITY=(\S+)\s*$/m.exec(content);
  if (!versionMatch) {
    errors.push("Dockerfile: ARG PRISMA_VERSION mangler");
  }
  if (!integrityMatch) {
    errors.push("Dockerfile: ARG PRISMA_INTEGRITY mangler");
  } else if (!INTEGRITY_PATTERN.test(integrityMatch[1])) {
    errors.push("Dockerfile: PRISMA_INTEGRITY er ikke en sha512-SRI-verdi");
  }
  if (!/PRISMA_INTEGRITY/.test(content.replace(/^ARG\s+PRISMA_INTEGRITY=.*$/m, ""))) {
    errors.push("Dockerfile: PRISMA_INTEGRITY brukes ikke til verifisering");
  }
  if (!/createHash\(["']sha512["']\)/.test(content)) {
    errors.push("Dockerfile: mangler sha512-verifisering av Prisma-tarballen");
  }

  if (packageLock) {
    let lock;
    try {
      lock = JSON.parse(packageLock);
    } catch {
      errors.push("package-lock.json kunne ikke parses");
    }
    const entry = lock?.packages?.["node_modules/prisma"];
    if (!entry) {
      errors.push("package-lock.json: node_modules/prisma mangler");
    } else {
      if (versionMatch && entry.version !== versionMatch[1]) {
        errors.push(
          `Dockerfile: PRISMA_VERSION ${versionMatch[1]} matcher ikke package-lock (${entry.version})`,
        );
      }
      if (integrityMatch && entry.integrity !== integrityMatch[1]) {
        errors.push(
          `Dockerfile: PRISMA_INTEGRITY matcher ikke package-lock for prisma@${entry.version}`,
        );
      }
    }
  }

  return errors;
}

/**
 * Vurderer én image-referanse fra en compose-fil.
 * Returnerer null når referansen er ok, ellers en feilmelding.
 */
export function checkComposeImageReference(reference, { file = "compose", localBuild = false } = {}) {
  const value = stripInlineComment(reference).replace(/^["']|["']$/g, "");
  if (!value) return `${file}: tom image-referanse`;
  if (DIGEST_PATTERN.test(value)) return null;

  // APP_IMAGE og lignende påkrevde variabler settes av operatøren ved deploy.
  if (/^\$\{[A-Z0-9_]+:\?/.test(value)) return null;
  // Lokalt byggede image med `build:` i samme fil.
  if (localBuild && value === "fsm-platform:local") return null;

  return `${file}: image-referanse uten @sha256-digest: ${value}`;
}

/** Sjekker alle `image:`-linjer i en compose-fil. */
export function checkCompose(content, { file = "compose" } = {}) {
  const errors = [];
  const localBuild = /^\s*build:/m.test(content);
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    if (isIgnored(rawLine)) continue;
    const match = /^\s*image:\s*(.+)$/.exec(rawLine);
    if (!match) continue;
    const error = checkComposeImageReference(match[1], { file, localBuild });
    if (error) errors.push(error);
  }
  return errors;
}

/** Sjekker aktive `*_IMAGE=`-linjer i en env-mal. APP_IMAGE er release-tag/digest. */
export function checkEnvExample(content, { file = "env" } = {}) {
  const errors = [];
  for (const rawLine of content.split(/\r?\n/)) {
    if (isIgnored(rawLine)) continue;
    const match = /^([A-Z0-9_]+_IMAGE)=(.*)$/.exec(rawLine.trim());
    if (!match) continue;
    const [, name, value] = match;
    if (name === "APP_IMAGE") {
      if (!value || value === "latest" || /:latest$/.test(value)) {
        errors.push(`${file}: APP_IMAGE må være en release-tag eller digest, ikke latest`);
      }
      continue;
    }
    if (!value) continue;
    if (!DIGEST_PATTERN.test(value)) {
      errors.push(`${file}: ${name}=${value} mangler @sha256-digest`);
    }
  }
  return errors;
}

/** Alle `uses:`-linjer må peke på en 40-tegns commit-SHA (lokale actions unntatt). */
export function checkWorkflowPinning(content, { file = "workflow" } = {}) {
  const errors = [];
  for (const rawLine of content.split(/\r?\n/)) {
    if (isIgnored(rawLine)) continue;
    const match = /^\s*-?\s*uses:\s*(\S+)(?:\s+#.*)?\s*$/.exec(rawLine);
    if (!match) continue;
    const action = match[1].replace(/^["']|["']$/g, "");
    if (action.startsWith("./")) continue;
    if (!SHA_PINNED_ACTION.test(action)) {
      errors.push(`${file}: action uten SHA-pinning: ${action}`);
    }
  }
  return errors;
}

/** Sjekker at publiseringsworkflowen har SBOM, provenance og SBOM-artefakt. */
export function checkPublishWorkflow(content, { file = "docker-publish.yml" } = {}) {
  const errors = [];
  if (!/^\s*sbom:\s*true\s*$/m.test(content)) {
    errors.push(`${file}: mangler sbom: true i build-push-action`);
  }
  if (!/^\s*provenance:\s*true\s*$/m.test(content)) {
    errors.push(`${file}: mangler provenance: true i build-push-action`);
  }
  if (!/uses:\s*actions\/upload-artifact@[0-9a-f]{40}/.test(content)) {
    errors.push(`${file}: SBOM-artefaktet lastes ikke opp med SHA-pinnet upload-artifact`);
  }
  if (!/sbom\.cdx\.json/.test(content)) {
    errors.push(`${file}: finner ikke SBOM-filen (sbom.cdx.json)`);
  }
  return errors;
}

function walkComposeFiles(root) {
  const files = [];
  const skip = new Set(["node_modules", ".git", ".next", "coverage", "test-results", "uploads"]);
  const visit = (relativeDir) => {
    const absoluteDir = path.join(root, relativeDir);
    for (const entry of readdirSync(absoluteDir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") && entry.name !== ".github") continue;
      if (skip.has(entry.name)) continue;
      const relative = relativeDir ? path.join(relativeDir, entry.name) : entry.name;
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        visit(relative);
      } else if (entry.isFile() && /^docker-compose.*\.ya?ml$/.test(entry.name)) {
        files.push(relative.split(path.sep).join("/"));
      }
    }
  };
  visit("");
  return files.sort();
}

function walkEnvExamples(root) {
  const files = [];
  const visit = (relativeDir) => {
    const absoluteDir = path.join(root, relativeDir);
    for (const entry of readdirSync(absoluteDir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const relative = path.join(relativeDir, entry.name);
      if (entry.isDirectory()) visit(relative);
      else if (entry.isFile() && entry.name.endsWith(".env.example")) {
        files.push(relative.split(path.sep).join("/"));
      }
    }
  };
  visit("deploy");
  return files.sort();
}

/** Kjører alle sjekker mot et repository og returnerer feilliste. */
export function verifyRepository(root) {
  const errors = [];
  const read = (relative) => readFileSync(path.join(root, relative), "utf8");

  errors.push(
    ...checkDockerfile(read("Dockerfile"), { packageLock: read("package-lock.json") }),
  );

  for (const file of walkComposeFiles(root)) {
    errors.push(...checkCompose(read(file), { file }));
  }
  for (const file of walkEnvExamples(root)) {
    errors.push(...checkEnvExample(read(file), { file }));
  }

  const workflowDir = path.join(root, ".github", "workflows");
  for (const name of readdirSync(workflowDir).sort()) {
    if (!/\.ya?ml$/.test(name)) continue;
    const file = `.github/workflows/${name}`;
    const content = read(file);
    errors.push(...checkWorkflowPinning(content, { file }));
    if (name === "docker-publish.yml") {
      errors.push(...checkPublishWorkflow(content, { file }));
    }
  }

  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const errors = verifyRepository(root);
  if (errors.length > 0) {
    console.error("✖ Forsyningskjeden har avvik:");
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }
  console.log("✔ Forsyningskjede: base images, Prisma CLI, actions, SBOM og provenance er pinnet/aktivert.");
}
