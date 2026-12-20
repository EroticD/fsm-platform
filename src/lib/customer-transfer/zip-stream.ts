// i18n-ignore-file: strømmende ZIP-bygging og verifisering er tekniske data.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createDeflateRaw } from "node:zlib";
import { isSafeZipPath } from "@/lib/zip";
import { TRANSFER_LIMITS } from "./constants";

/**
 * Strømmende, deterministisk ZIP-skriver for kundepakker.
 *
 * I motsetning til `createZip` i `src/lib/zip.ts` holder denne aldri hele
 * arkivet eller én stor fil i minnet. Hver oppføring komprimeres med en
 * `zlib`-strøm, CRC32 og SHA-256 oppdateres chunk for chunk, og dataene skrives
 * direkte til en staging-fil. Oppføringene bruker data descriptor (bit 3),
 * slik at lokal header kan skrives før innholdet er lest. Sentralkatalogen
 * skrives til slutt med endelige størrelser og CRC-er.
 */

const LOCAL_FILE_HEADER = 0x04034b50;
const CENTRAL_DIRECTORY = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const DATA_DESCRIPTOR = 0x08074b50;
const UTF8_FLAG = 0x0800;
const DATA_DESCRIPTOR_FLAG = 0x0008;
const METHOD_DEFLATE = 8;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crcUpdate(state: number, data: Uint8Array): number {
  let crc = state;
  for (let index = 0; index < data.length; index += 1) {
    crc = CRC_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }
  return crc;
}

function crcFinal(state: number): number {
  return (state ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const safe = Number.isNaN(date.getTime()) ? new Date(0) : date;
  const year = Math.max(1980, safe.getUTCFullYear());
  const month = safe.getUTCMonth() + 1;
  const day = safe.getUTCDate();
  const hours = safe.getUTCHours();
  const minutes = safe.getUTCMinutes();
  const seconds = Math.floor(safe.getUTCSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function writeUInt32(value: number): Buffer {
  const buffer = Buffer.allocUnsafe(4);
  buffer.writeUInt32LE(value >>> 0, 0);
  return buffer;
}

function writeUInt16(value: number): Buffer {
  const buffer = Buffer.allocUnsafe(2);
  buffer.writeUInt16LE(value & 0xffff, 0);
  return buffer;
}

export type StreamingZipEntry = {
  path: string;
  modifiedAt?: Date;
  /** Ferdig innhold i minnet. Brukes for små datafiler og manifest. */
  data?: Buffer | Uint8Array;
  /** Strømmekilde. Kalles bare når oppføringen skal skrives. */
  source?: AsyncIterable<Buffer | Uint8Array>;
};

export type StreamingZipEntryResult = {
  path: string;
  method: number;
  crc32: number;
  size: number;
  compressedSize: number;
  offset: number;
};

export type StreamingZipResult = {
  /** SHA-256 av hele arkivet, beregnet mens byte-strømmen ble skrevet. */
  checksum: string;
  size: number;
  entries: StreamingZipEntryResult[];
};

function writeChunk(
  stream: ReturnType<typeof createWriteStream>,
  chunk: Buffer,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (stream.destroyed) {
      reject(new Error("ZIP-strømmen er avbrutt"));
      return;
    }
    stream.write(chunk, (error?: Error | null) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

/**
 * Skriver et ZIP-arkiv strømmende til `destinationPath`.
 * Returerer sjekksum og størrelse for hele filen uten å lese den tilbake.
 */
export async function writeZipFile(
  destinationPath: string,
  entries: readonly StreamingZipEntry[],
): Promise<StreamingZipResult> {
  if (entries.length > TRANSFER_LIMITS.maxEntries) {
    throw new Error("For mange filer i arkivet");
  }
  const stream = createWriteStream(destinationPath, { mode: 0o600 });
  let streamError: Error | null = null;
  stream.on("error", (error) => {
    streamError = error;
  });
  const sha = createHash("sha256");
  let offset = 0;
  let totalBytes = 0;
  let failed: unknown = null;

  const write = async (chunk: Buffer) => {
    sha.update(chunk);
    offset += chunk.length;
    await writeChunk(stream, chunk);
    if (streamError) throw streamError;
  };

  const centralParts: Buffer[] = [];
  const results: StreamingZipEntryResult[] = [];
  const seen = new Set<string>();

  try {
    for (const entry of entries) {
      if (!isSafeZipPath(entry.path) || entry.path.length > TRANSFER_LIMITS.maxPathLength) {
        throw new Error(`Utrygg filbane i arkivet: ${entry.path}`);
      }
      if (seen.has(entry.path)) {
        throw new Error(`Duplikat filbane i arkivet: ${entry.path}`);
      }
      seen.add(entry.path);

      const name = Buffer.from(entry.path, "utf8");
      if (name.length > 0xffff) throw new Error("Filstien er for lang");
      const { time, date } = dosDateTime(
        entry.modifiedAt ?? new Date(Date.UTC(1980, 0, 1)),
      );
      const localOffset = offset;
      const flags = UTF8_FLAG | DATA_DESCRIPTOR_FLAG;
      const header = Buffer.concat([
        writeUInt32(LOCAL_FILE_HEADER),
        writeUInt16(20),
        writeUInt16(flags),
        writeUInt16(METHOD_DEFLATE),
        writeUInt16(time),
        writeUInt16(date),
        writeUInt32(0),
        writeUInt32(0),
        writeUInt32(0),
        writeUInt16(name.length),
        writeUInt16(0),
        name,
      ]);
      await write(header);

      let crcState = 0xffffffff;
      let size = 0;
      let compressedSize = 0;
      let inputError: unknown = null;

      // Strøm: kilde -> måler (CRC/størrelse) -> deflate -> fil. Backpressure
      // fra skrivingen stopper både komprimering og kildelesing, slik at minnet
      // holder seg til chunk- og zlib-vinduet uansett filstørrelse.
      const source =
        entry.data !== undefined
          ? Readable.from(
              entry.data.length > 0 ? [entry.data] : [],
              { objectMode: false },
            )
          : Readable.from(entry.source ?? [], { objectMode: false });
      const meter = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          try {
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            if (buffer.length === 0) {
              callback();
              return;
            }
            size += buffer.length;
            totalBytes += buffer.length;
            if (
              size > TRANSFER_LIMITS.maxFileBytes ||
              totalBytes > TRANSFER_LIMITS.maxTotalBytes
            ) {
              callback(new Error("Arkivet er for stort"));
              return;
            }
            crcState = crcUpdate(crcState, buffer);
            callback(null, buffer);
          } catch (error) {
            callback(error as Error);
          }
        },
      });
      const deflate = createDeflateRaw({ level: 9 });
      const pump = pipeline(source, meter, deflate).catch((error) => {
        inputError = error;
      });
      try {
        for await (const chunk of deflate) {
          const buffer = Buffer.from(chunk as Buffer);
          compressedSize += buffer.length;
          await write(buffer);
        }
      } finally {
        await pump;
      }
      if (inputError) throw inputError;
      if (
        size > 0 &&
        compressedSize > 0 &&
        size / compressedSize > TRANSFER_LIMITS.maxCompressionRatio
      ) {
        throw new Error(`Kompresjonsforholdet er for høyt for ${entry.path}`);
      }
      const crc = crcFinal(crcState);
      const descriptor = Buffer.concat([
        writeUInt32(DATA_DESCRIPTOR),
        writeUInt32(crc),
        writeUInt32(compressedSize),
        writeUInt32(size),
      ]);
      await write(descriptor);

      centralParts.push(
        Buffer.concat([
          writeUInt32(CENTRAL_DIRECTORY),
          writeUInt16(20),
          writeUInt16(20),
          writeUInt16(flags),
          writeUInt16(METHOD_DEFLATE),
          writeUInt16(time),
          writeUInt16(date),
          writeUInt32(crc),
          writeUInt32(compressedSize),
          writeUInt32(size),
          writeUInt16(name.length),
          writeUInt16(0),
          writeUInt16(0),
          writeUInt16(0),
          writeUInt16(0),
          writeUInt32(0),
          writeUInt32(localOffset),
          name,
        ]),
      );
      results.push({
        path: entry.path,
        method: METHOD_DEFLATE,
        crc32: crc,
        size,
        compressedSize,
        offset: localOffset,
      });
    }

    const centralOffset = offset;
    const centralDirectory = Buffer.concat(centralParts);
    await write(centralDirectory);
    const end = Buffer.concat([
      writeUInt32(END_OF_CENTRAL_DIRECTORY),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(entries.length),
      writeUInt16(entries.length),
      writeUInt32(centralDirectory.length),
      writeUInt32(centralOffset),
      writeUInt16(0),
    ]);
    await write(end);

    await new Promise<void>((resolve, reject) => {
      stream.once("error", reject);
      stream.end(() => resolve());
    });

    return {
      checksum: sha.digest("hex"),
      size: offset,
      entries: results,
    };
  } catch (error) {
    failed = error;
    stream.destroy();
    throw error;
  } finally {
    if (failed && !stream.closed) {
      await new Promise<void>((resolve) => stream.once("close", () => resolve()));
    }
  }
}

export type ZipStructureEntry = {
  path: string;
  method: number;
  crc32: number;
  compressedSize: number;
  size: number;
  offset: number;
  flags: number;
};

export type ZipStructure = {
  entries: ZipStructureEntry[];
  size: number;
  centralDirectoryOffset: number;
  centralDirectorySize: number;
};

function findEndOfCentralDirectory(tail: Buffer): number {
  const minimum = Math.max(0, tail.length - 65_557);
  for (let index = tail.length - 22; index >= minimum; index -= 1) {
    if (tail.readUInt32LE(index) === END_OF_CENTRAL_DIRECTORY) return index;
  }
  return -1;
}

function parseCentralDirectory(
  central: Buffer,
  entryCount: number,
  archiveSize: number,
): ZipStructureEntry[] {
  const entries: ZipStructureEntry[] = [];
  const seen = new Set<string>();
  let cursor = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (
      cursor + 46 > central.length ||
      central.readUInt32LE(cursor) !== CENTRAL_DIRECTORY
    ) {
      throw new Error("Ugyldig oppføring i sentralkatalogen");
    }
    const flags = central.readUInt16LE(cursor + 8);
    if ((flags & 0x0001) !== 0) {
      throw new Error("Krypterte arkiv støttes ikke");
    }
    const unixMode = (central.readUInt32LE(cursor + 38) >>> 16) & 0xffff;
    if ((unixMode & 0xf000) === 0xa000) {
      throw new Error("Symlink i arkivet støttes ikke");
    }
    const method = central.readUInt16LE(cursor + 10);
    if (method !== 0 && method !== METHOD_DEFLATE) {
      throw new Error(`Ukjent komprimeringsmetode: ${method}`);
    }
    const crc = central.readUInt32LE(cursor + 16);
    const compressedSize = central.readUInt32LE(cursor + 20);
    const size = central.readUInt32LE(cursor + 24);
    const nameLength = central.readUInt16LE(cursor + 28);
    const extraLength = central.readUInt16LE(cursor + 30);
    const commentLength = central.readUInt16LE(cursor + 32);
    const offset = central.readUInt32LE(cursor + 42);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLength;
    if (nameEnd > central.length) {
      throw new Error("Ugyldig filnavn i arkivet");
    }
    const entryPath = central.subarray(nameStart, nameEnd).toString("utf8");
    if (!isSafeZipPath(entryPath)) {
      throw new Error(`Utrygg filbane i arkivet: ${entryPath}`);
    }
    if (seen.has(entryPath)) {
      throw new Error(`Duplikat filbane i arkivet: ${entryPath}`);
    }
    seen.add(entryPath);
    if (size > TRANSFER_LIMITS.maxFileBytes || compressedSize > archiveSize) {
      throw new Error("Ugyldig størrelse i arkivet");
    }
    if (
      compressedSize > 0 &&
      size / compressedSize > TRANSFER_LIMITS.maxCompressionRatio
    ) {
      throw new Error(`Kompresjonsforholdet er for høyt for ${entryPath}`);
    }
    if (offset + 30 > archiveSize) {
      throw new Error("Ugyldig lokal header");
    }
    entries.push({
      path: entryPath,
      method,
      crc32: crc,
      compressedSize,
      size,
      offset,
      flags,
    });
    cursor = nameEnd + extraLength + commentLength;
  }
  return entries;
}

function verifyEocd(
  tail: Buffer,
  archiveSize: number,
): {
  entryCount: number;
  centralOffset: number;
  centralSize: number;
} {
  if (tail.length < 22) throw new Error("Ugyldig ZIP-arkiv");
  const endOffset = findEndOfCentralDirectory(tail);
  if (endOffset < 0) throw new Error("Fant ikke ZIP-sentralkatalogen");
  // Arkivet skal slutte nøyaktig ved EOCD.
  const absoluteEnd = archiveSize - tail.length + endOffset;
  if (absoluteEnd + 22 !== archiveSize) throw new Error("Ugyldig ZIP-arkiv");
  if (tail.readUInt16LE(endOffset + 20) !== 0) {
    throw new Error("Ugyldig ZIP-arkiv");
  }
  const entryCount = tail.readUInt16LE(endOffset + 10);
  if (entryCount > TRANSFER_LIMITS.maxEntries) {
    throw new Error("For mange filer i arkivet");
  }
  const centralSize = tail.readUInt32LE(endOffset + 12);
  const centralOffset = tail.readUInt32LE(endOffset + 16);
  if (centralOffset >= archiveSize || centralOffset + centralSize > archiveSize) {
    throw new Error("Ugyldig sentralkatalog");
  }
  if (absoluteEnd !== centralOffset + centralSize) {
    throw new Error("Ugyldig sentralkatalog");
  }
  return { entryCount, centralOffset, centralSize };
}

function verifyLocalHeaderAgainstBuffer(
  buffer: Buffer,
  entry: ZipStructureEntry,
  archiveEnd: number,
) {
  const offset = entry.offset;
  if (offset + 30 > buffer.length || buffer.readUInt32LE(offset) !== LOCAL_FILE_HEADER) {
    throw new Error(`Ugyldig lokal header for ${entry.path}`);
  }
  const localFlags = buffer.readUInt16LE(offset + 6);
  const localMethod = buffer.readUInt16LE(offset + 8);
  const localCrc = buffer.readUInt32LE(offset + 14);
  const localCompressed = buffer.readUInt32LE(offset + 18);
  const localSize = buffer.readUInt32LE(offset + 22);
  const nameLength = buffer.readUInt16LE(offset + 26);
  const extraLength = buffer.readUInt16LE(offset + 28);
  const nameStart = offset + 30;
  const nameEnd = nameStart + nameLength;
  if (nameEnd > buffer.length) throw new Error("Ugyldig lokal header");
  const localName = buffer.subarray(nameStart, nameEnd).toString("utf8");
  if (localName !== entry.path) {
    throw new Error(`Filnavnet i lokal header stemmer ikke for ${entry.path}`);
  }
  if (localMethod !== entry.method) {
    throw new Error(`Komprimeringsmetoden stemmer ikke for ${entry.path}`);
  }
  const descriptorFlag = (localFlags & DATA_DESCRIPTOR_FLAG) !== 0;
  if (!descriptorFlag) {
    if (
      localCrc !== entry.crc32 ||
      localCompressed !== entry.compressedSize ||
      localSize !== entry.size
    ) {
      throw new Error(`Størrelse eller CRC i lokal header stemmer ikke for ${entry.path}`);
    }
  }
  const dataStart = nameEnd + extraLength;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > archiveEnd) {
    throw new Error(`Fildata går utenfor arkivet for ${entry.path}`);
  }
  if (descriptorFlag) {
    const descriptorOffset = dataEnd;
    if (descriptorOffset + 16 > archiveEnd) {
      throw new Error(`Mangler data descriptor for ${entry.path}`);
    }
    if (buffer.readUInt32LE(descriptorOffset) !== DATA_DESCRIPTOR) {
      throw new Error(`Ugyldig data descriptor for ${entry.path}`);
    }
    if (
      buffer.readUInt32LE(descriptorOffset + 4) !== entry.crc32 ||
      buffer.readUInt32LE(descriptorOffset + 8) !== entry.compressedSize ||
      buffer.readUInt32LE(descriptorOffset + 12) !== entry.size
    ) {
      throw new Error(`Data descriptor stemmer ikke for ${entry.path}`);
    }
  }
}

export function verifyZipBuffer(
  buffer: Buffer,
  expected?: { checksum?: string; size?: number; entries?: readonly StreamingZipEntryResult[] },
): ZipStructure {
  if (expected?.size !== undefined && buffer.length !== expected.size) {
    throw new Error("Arkivstørrelsen stemmer ikke");
  }
  if (expected?.checksum !== undefined) {
    const actual = createHash("sha256").update(buffer).digest("hex");
    if (actual !== expected.checksum) {
      throw new Error("Arkivsjekksummen stemmer ikke");
    }
  }
  const tailStart = Math.max(0, buffer.length - 65_557);
  const tail = buffer.subarray(tailStart);
  const { entryCount, centralOffset, centralSize } = verifyEocd(
    tail,
    buffer.length,
  );
  const central = buffer.subarray(centralOffset, centralOffset + centralSize);
  const entries = parseCentralDirectory(central, entryCount, buffer.length);
  const byPath = expected?.entries
    ? new Map(expected.entries.map((entry) => [entry.path, entry]))
    : null;
  if (byPath) {
    if (entries.length !== byPath.size) throw new Error("Antall oppføringer stemmer ikke");
    for (const entry of entries) {
      const expectedEntry = byPath.get(entry.path);
      if (
        !expectedEntry ||
        expectedEntry.crc32 !== entry.crc32 ||
        expectedEntry.size !== entry.size ||
        expectedEntry.compressedSize !== entry.compressedSize ||
        expectedEntry.offset !== entry.offset
      ) {
        throw new Error(`Oppføringen ${entry.path} stemmer ikke med byggeresultatet`);
      }
    }
  }
  for (const entry of entries) {
    verifyLocalHeaderAgainstBuffer(buffer, entry, centralOffset);
  }
  return {
    entries,
    size: buffer.length,
    centralDirectoryOffset: centralOffset,
    centralDirectorySize: centralSize,
  };
}

async function readExact(
  handle: FileHandle,
  buffer: Buffer,
  offset: number,
): Promise<void> {
  let read = 0;
  while (read < buffer.length) {
    const result = await handle.read(buffer, read, buffer.length - read, offset + read);
    if (result.bytesRead === 0) throw new Error("Uventet slutt på filen");
    read += result.bytesRead;
  }
}

/**
 * Verifiserer et ZIP-arkiv på disk uten å laste hele filen i minnet.
 * Kontrollerer EOCD, sentralkatalog, lokal headere, data descriptors,
 * sikre baner og (valgfritt) SHA-256 og størrelse.
 */
export async function verifyZipFile(
  filePath: string,
  expected?: { checksum?: string; size?: number; entries?: readonly StreamingZipEntryResult[] },
): Promise<ZipStructure> {
  const info = await fs.stat(filePath);
  if (expected?.size !== undefined && info.size !== expected.size) {
    throw new Error("Arkivstørrelsen stemmer ikke");
  }
  const handle = await fs.open(filePath, "r");
  try {
    if (expected?.checksum !== undefined) {
      const hash = createHash("sha256");
      const chunk = Buffer.allocUnsafe(64 * 1024);
      let position = 0;
      for (;;) {
        const result = await handle.read(chunk, 0, chunk.length, position);
        if (result.bytesRead === 0) break;
        hash.update(chunk.subarray(0, result.bytesRead));
        position += result.bytesRead;
      }
      if (hash.digest("hex") !== expected.checksum) {
        throw new Error("Arkivsjekksummen stemmer ikke");
      }
    }

    const tailLength = Math.min(info.size, 65_557);
    const tail = Buffer.allocUnsafe(tailLength);
    await readExact(handle, tail, info.size - tailLength);
    const { entryCount, centralOffset, centralSize } = verifyEocd(
      tail,
      info.size,
    );

    const central = Buffer.allocUnsafe(centralSize);
    await readExact(handle, central, centralOffset);
    const entries = parseCentralDirectory(central, entryCount, info.size);
    const byPath = expected?.entries
      ? new Map(expected.entries.map((entry) => [entry.path, entry]))
      : null;
    if (byPath) {
      if (entries.length !== byPath.size) {
        throw new Error("Antall oppføringer stemmer ikke");
      }
      for (const entry of entries) {
        const expectedEntry = byPath.get(entry.path);
        if (
          !expectedEntry ||
          expectedEntry.crc32 !== entry.crc32 ||
          expectedEntry.size !== entry.size ||
          expectedEntry.compressedSize !== entry.compressedSize ||
          expectedEntry.offset !== entry.offset
        ) {
          throw new Error(
            `Oppføringen ${entry.path} stemmer ikke med byggeresultatet`,
          );
        }
      }
    }

    const header = Buffer.allocUnsafe(30);
    const descriptor = Buffer.allocUnsafe(16);
    for (const entry of entries) {
      await readExact(handle, header, entry.offset);
      if (header.readUInt32LE(0) !== LOCAL_FILE_HEADER) {
        throw new Error(`Ugyldig lokal header for ${entry.path}`);
      }
      const localFlags = header.readUInt16LE(6);
      const localMethod = header.readUInt16LE(8);
      const localCrc = header.readUInt32LE(14);
      const localCompressed = header.readUInt32LE(18);
      const localSize = header.readUInt32LE(22);
      const nameLength = header.readUInt16LE(26);
      const extraLength = header.readUInt16LE(28);
      const name = Buffer.allocUnsafe(nameLength);
      await readExact(handle, name, entry.offset + 30);
      if (name.toString("utf8") !== entry.path) {
        throw new Error(`Filnavnet i lokal header stemmer ikke for ${entry.path}`);
      }
      if (localMethod !== entry.method) {
        throw new Error(`Komprimeringsmetoden stemmer ikke for ${entry.path}`);
      }
      const descriptorFlag = (localFlags & DATA_DESCRIPTOR_FLAG) !== 0;
      if (!descriptorFlag) {
        if (
          localCrc !== entry.crc32 ||
          localCompressed !== entry.compressedSize ||
          localSize !== entry.size
        ) {
          throw new Error(
            `Størrelse eller CRC i lokal header stemmer ikke for ${entry.path}`,
          );
        }
      }
      const dataEnd = entry.offset + 30 + nameLength + extraLength + entry.compressedSize;
      if (dataEnd > centralOffset) {
        throw new Error(`Fildata går utenfor arkivet for ${entry.path}`);
      }
      if (descriptorFlag) {
        if (dataEnd + 16 > centralOffset) {
          throw new Error(`Mangler data descriptor for ${entry.path}`);
        }
        await readExact(handle, descriptor, dataEnd);
        if (descriptor.readUInt32LE(0) !== DATA_DESCRIPTOR) {
          throw new Error(`Ugyldig data descriptor for ${entry.path}`);
        }
        if (
          descriptor.readUInt32LE(4) !== entry.crc32 ||
          descriptor.readUInt32LE(8) !== entry.compressedSize ||
          descriptor.readUInt32LE(12) !== entry.size
        ) {
          throw new Error(`Data descriptor stemmer ikke for ${entry.path}`);
        }
      }
    }

    return {
      entries,
      size: info.size,
      centralDirectoryOffset: centralOffset,
      centralDirectorySize: centralSize,
    };
  } finally {
    await handle.close();
  }
}

/** Strømmer en fil gjennom SHA-256 uten å laste den i minnet. */
export async function sha256File(filePath: string): Promise<{
  checksum: string;
  size: number;
}> {
  const hash = createHash("sha256");
  let size = 0;
  const stream = createWriteStream; // keep tree-shaking honest; not used
  void stream;
  const handle = await fs.open(filePath, "r");
  try {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    let position = 0;
    for (;;) {
      const result = await handle.read(chunk, 0, chunk.length, position);
      if (result.bytesRead === 0) break;
      hash.update(chunk.subarray(0, result.bytesRead));
      size += result.bytesRead;
      position += result.bytesRead;
    }
  } finally {
    await handle.close();
  }
  return { checksum: hash.digest("hex"), size };
}
