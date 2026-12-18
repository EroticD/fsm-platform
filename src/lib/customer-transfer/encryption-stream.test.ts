import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EXPORT_PASSPHRASE_ENV,
  decryptPackageBuffer,
  encryptFileStream,
  encryptPackageBuffer,
  exportEncryptionPassphrase,
  hasExportEncryptionKey,
  isEncryptedPackage,
} from "./encryption";

const PASSPHRASE = "korrekt hest batteri stiftemaskin";

describe("strømmende eksportkryptering og nøkkelkonfig", () => {
  let dir: string;
  const previous = process.env[EXPORT_PASSPHRASE_ENV];

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "fsm-enc-stream-"));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
    if (previous === undefined) delete process.env[EXPORT_PASSPHRASE_ENV];
    else process.env[EXPORT_PASSPHRASE_ENV] = previous;
  });

  it("krypterer en fil strømmende og dekrypterer byte-identisk", async () => {
    const plain = Buffer.concat([
      Buffer.from("PK\u0003\u0004"),
      Buffer.alloc(512 * 1024, 7),
    ]);
    const sourcePath = path.join(dir, "package.zip");
    const targetPath = path.join(dir, "package.fsmenc");
    await fs.writeFile(sourcePath, plain);

    const result = await encryptFileStream(sourcePath, targetPath, PASSPHRASE);
    const envelope = await fs.readFile(targetPath);
    expect(isEncryptedPackage(envelope)).toBe(true);
    expect(result.size).toBe(envelope.length);
    expect(result.checksum).toBe(
      createHash("sha256").update(envelope).digest("hex"),
    );
    expect(envelope.includes(plain)).toBe(false);
    expect(decryptPackageBuffer(envelope, PASSPHRASE)).toEqual(plain);
    expect(() =>
      decryptPackageBuffer(envelope, "feil passfrase lang nok"),
    ).toThrow();
  });

  it("strømsresultatet kan dekrypteres av den eksisterende buffer-funksjonen og omvendt", async () => {
    const plain = Buffer.from("PK\u0003\u0004liten-pakke");
    const sourcePath = path.join(dir, "small.zip");
    const targetPath = path.join(dir, "small.fsmenc");
    await fs.writeFile(sourcePath, plain);
    await encryptFileStream(sourcePath, targetPath, PASSPHRASE);
    const fromStream = await fs.readFile(targetPath);
    expect(decryptPackageBuffer(fromStream, PASSPHRASE)).toEqual(plain);

    const fromBuffer = encryptPackageBuffer(plain, PASSPHRASE);
    expect(isEncryptedPackage(fromBuffer)).toBe(true);
    expect(decryptPackageBuffer(fromBuffer, PASSPHRASE)).toEqual(plain);
  });

  it("leser eksportnøkkelen fra konfig og avviser for kort verdi", () => {
    delete process.env[EXPORT_PASSPHRASE_ENV];
    expect(exportEncryptionPassphrase()).toBeNull();
    expect(hasExportEncryptionKey()).toBe(false);
    process.env[EXPORT_PASSPHRASE_ENV] = "for-kort";
    expect(exportEncryptionPassphrase()).toBeNull();
    process.env[EXPORT_PASSPHRASE_ENV] = `  ${PASSPHRASE}  `;
    expect(exportEncryptionPassphrase()).toBe(PASSPHRASE);
    expect(hasExportEncryptionKey()).toBe(true);
  });
});
