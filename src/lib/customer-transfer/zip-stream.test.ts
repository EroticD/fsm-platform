import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readZip } from "@/lib/zip";
import {
  sha256File,
  verifyZipBuffer,
  verifyZipFile,
  writeZipFile,
} from "./zip-stream";

describe("strømmende ZIP-skriver", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "fsm-zip-stream-"));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("skriver data- og strømmeoppføringer lesbare med readZip og verifiserer sentralkatalogen", async () => {
    const filePath = path.join(dir, "package.zip");
    const chunks = [Buffer.from("hello "), Buffer.from("streamed "), Buffer.from("world")];
    const asyncSource = async function* () {
      for (const chunk of chunks) yield chunk;
    };
    const result = await writeZipFile(filePath, [
      { path: "data/a.json", data: Buffer.from("[]\n") },
      { path: "files/stream.txt", source: asyncSource() },
    ]);

    expect(result.entries.map((entry) => entry.path)).toEqual([
      "data/a.json",
      "files/stream.txt",
    ]);
    expect(result.entries[1].size).toBe(20);
    const info = await fs.stat(filePath);
    expect(result.size).toBe(info.size);
    expect(result.checksum).toBe(
      createHash("sha256").update(await fs.readFile(filePath)).digest("hex"),
    );

    const verified = await verifyZipFile(filePath, {
      checksum: result.checksum,
      size: result.size,
      entries: result.entries,
    });
    expect(verified.entries).toHaveLength(2);
    expect(verified.entries[1]).toMatchObject({
      path: "files/stream.txt",
      size: 20,
      method: 8,
      crc32: result.entries[1].crc32,
    });

    const buffer = await fs.readFile(filePath);
    const entries = readZip(buffer);
    expect(entries.map((entry) => entry.path)).toEqual([
      "data/a.json",
      "files/stream.txt",
    ]);
    expect(entries[1].data.toString("utf8")).toBe("hello streamed world");
    const bufferCheck = verifyZipBuffer(buffer, {
      checksum: result.checksum,
      size: result.size,
      entries: result.entries,
    });
    expect(bufferCheck.entries).toHaveLength(2);
  });

  it("holder minnebruken avgrenset mens en stor fil strømmes", async () => {
    const filePath = path.join(dir, "large.zip");
    const chunk = randomBytes(64 * 1024);
    const totalBytes = 32 * 1024 * 1024;
    const hash = createHash("sha256");
    let peakHeap = 0;
    const source = async function* () {
      let written = 0;
      while (written < totalBytes) {
        const next = chunk.subarray(0, Math.min(chunk.length, totalBytes - written));
        hash.update(next);
        written += next.length;
        peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
        yield next;
      }
    };
    const before = process.memoryUsage().heapUsed;
    const result = await writeZipFile(filePath, [
      { path: "files/big.bin", source: source() },
    ]);
    const info = await fs.stat(filePath);
    expect(result.size).toBe(info.size);
    expect(result.entries[0].size).toBe(totalBytes);
    expect(result.entries[0].compressedSize).toBeLessThan(totalBytes * 1.01);

    const stored = await sha256File(filePath);
    expect(stored.checksum).toBe(result.checksum);
    expect(stored.size).toBe(result.size);
    // Chunkene gjenbrukes, og arkivet skrives direkte til fil. Heap-økningen
    // skal være langt mindre enn filstørrelsen (32 MiB).
    expect(peakHeap - before).toBeLessThan(16 * 1024 * 1024);
  });

  it("avviser endret tail, lokal header og feil sjekksum ved verifisering", async () => {
    const filePath = path.join(dir, "tamper.zip");
    const result = await writeZipFile(filePath, [
      { path: "data/a.json", data: Buffer.from("[1,2,3]\n") },
    ]);
    await expect(
      verifyZipFile(filePath, { checksum: "0".repeat(64) }),
    ).rejects.toThrow();

    const valid = await fs.readFile(filePath);
    const badTail = Buffer.from(valid);
    badTail[badTail.length - 1] ^= 0xff;
    const badTailPath = path.join(dir, "bad-tail.zip");
    await fs.writeFile(badTailPath, badTail);
    await expect(verifyZipFile(badTailPath)).rejects.toThrow();
    expect(() => verifyZipBuffer(badTail)).toThrow();

    const badHeader = Buffer.from(valid);
    badHeader[0] ^= 0xff;
    await expect(
      verifyZipFile(path.join(dir, "bad-header.zip")).catch(() => verifyZipFile(filePath)),
    ).resolves.toBeTruthy();
    const badHeaderPath = path.join(dir, "bad-header.zip");
    await fs.writeFile(badHeaderPath, badHeader);
    await expect(verifyZipFile(badHeaderPath)).rejects.toThrow();
    expect(result.entries).toHaveLength(1);
  });
});
