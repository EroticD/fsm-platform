import { writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Testene kjører mot en ekte temp-mappe (filbyttet er en del av kontrakten),
 * men Ghostscript/qpdf/pdfinfo er alltid mocket. Dermed krever ikke CI at
 * verktøyene er installert, og «manglende Ghostscript» kan testes deterministisk.
 */
const mocks = vi.hoisted(() => ({
  spawn: vi.fn(),
}));

vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));

import {
  compressPdfFile,
  isAlreadyCompressedMetadata,
  isAlreadyCompressedProducer,
  parsePdfInfoOutput,
} from "./pdf-compress";
import { parseCompressArgs } from "./pdf-compress-cli";

let root: string | null = null;

function dir(): string {
  if (!root) throw new Error("Testmappen er ikke satt opp");
  return root;
}

/** Gyldig nok PDF for magi- og %%EOF-kontrollen. */
function pdfBytes(size: number): Buffer {
  if (size < 20) throw new Error("For liten testfil");
  const buffer = Buffer.alloc(size, 0x20);
  buffer.write("%PDF-1.7\n", 0, "latin1");
  buffer.write("%%EOF\n", size - 6, "latin1");
  return buffer;
}

async function write(name: string, data: Buffer): Promise<string> {
  const target = path.join(dir(), name);
  await fs.writeFile(target, data);
  return target;
}

type SpawnResult =
  | number
  | { code?: number; stdout?: string; stderr?: string }
  | void;

type SpawnBehavior = (command: string, args: string[]) => SpawnResult;

type FakeStream = {
  on(event: string, listener: (...args: unknown[]) => void): FakeStream;
  emit(chunk: string | Buffer): void;
};

function makeStream(): FakeStream {
  const listeners: ((chunk: Buffer) => void)[] = [];
  const stream: FakeStream = {
    on(event, listener) {
      if (event === "data") {
        listeners.push(listener as (chunk: Buffer) => void);
      }
      return stream;
    },
    emit(chunk) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      for (const listener of listeners) listener(buffer);
    },
  };
  return stream;
}

/** Standardoppførsel for verktøy testen ikke overstyrer. */
function defaultResult(
  command: string,
  args: string[],
): { code: number; stdout?: string; stderr?: string } {
  if (command === "pdfinfo") {
    return {
      code: 0,
      stdout: "Pages:           1\nProducer:        Testverktøy\n",
    };
  }
  if (command === "qpdf" && args[0] === "--check") return { code: 0 };
  return { code: 0 };
}

/**
 * Erstatter `spawn` med en falsk prosess. Returverdien er exitkoden; kast en
 * feil med `code: "ENOENT"` inni behavior for å simulere at programmet ikke
 * finnes. En funksjon som returnerer `undefined` bruker standardoppførselen.
 */
function mockSpawn(behavior: SpawnBehavior) {
  mocks.spawn.mockImplementation(
    (
      command: string,
      args: string[],
    ) => {
      const listeners = new Map<string, ((...params: unknown[]) => void)[]>();
      const stdout = makeStream();
      const stderr = makeStream();
      const child = {
        on(event: string, listener: (...params: unknown[]) => void) {
          const list = listeners.get(event) ?? [];
          list.push(listener);
          listeners.set(event, list);
          return child;
        },
        kill: vi.fn(),
        stdout,
        stderr,
      };
      const emit = (event: string, ...params: unknown[]) => {
        for (const listener of listeners.get(event) ?? []) listener(...params);
      };

      void Promise.resolve().then(async () => {
        try {
          const raw = behavior(command, args);
          const result =
            raw === undefined
              ? defaultResult(command, args)
              : typeof raw === "number"
                ? { code: raw }
                : raw;
          if (result.stdout) stdout.emit(result.stdout);
          if (result.stderr) stderr.emit(result.stderr);
          emit("close", result.code ?? 0);
        } catch (error) {
          emit("error", error);
        }
      });

      return child;
    },
  );
}

function enoent(): never {
  throw Object.assign(new Error("spawn gs ENOENT"), { code: "ENOENT" });
}

/** Standardoppførsel: `gs --version` svarer OK. */
function gsAvailable(command: string, args: string[]): number | void {
  if (command === "gs" && args[0] === "--version") return 0;
}

function outputPath(args: string[]): string {
  const arg = args.find((value) => value.startsWith("-sOutputFile="));
  if (!arg) throw new Error("Ghostscript-kallet mangler -sOutputFile");
  return arg.slice("-sOutputFile=".length);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "fsm-pdf-compress-"));
  mocks.spawn.mockReset();
});

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = null;
});

describe("PDF-metadata", () => {
  it("parser Produsent, Creator og sideantall fra pdfinfo", () => {
    const output = [
      "Title:           Avtale",
      "Producer:        GPL Ghostscript 10.00.0",
      "Creator:         Microsoft Word",
      "Pages:           12",
      "",
    ].join("\n");

    expect(parsePdfInfoOutput(output)).toEqual({
      producer: "GPL Ghostscript 10.00.0",
      creator: "Microsoft Word",
      pages: 12,
    });
  });

  it("gir null for felt som mangler eller ikke er tall", () => {
    expect(parsePdfInfoOutput("Producer:\nPages: ukjent\n")).toEqual({
      producer: null,
      creator: null,
      pages: null,
    });
  });

  it("gjenkjenner Ghostscript og qpdf som Produsent", () => {
    for (const producer of [
      "GPL Ghostscript 10.00.0",
      "AFPL Ghostscript 8.14",
      "qpdf 12.4.2",
      "QPDF 11",
    ]) {
      expect(isAlreadyCompressedProducer(producer)).toBe(true);
    }
    for (const producer of [
      "Microsoft® Word for Microsoft 365",
      "Adobe PDF Library 9.9",
      "",
      null,
      undefined,
    ]) {
      expect(isAlreadyCompressedProducer(producer)).toBe(false);
    }
  });

  it("sjekker både Produsent og Creator i metadataene", () => {
    expect(
      isAlreadyCompressedMetadata({
        producer: "GPL Ghostscript 10.00.0",
        creator: null,
      }),
    ).toBe(true);
    expect(
      isAlreadyCompressedMetadata({
        producer: "Microsoft Word",
        creator: "qpdf 12.4.2",
      }),
    ).toBe(true);
    expect(
      isAlreadyCompressedMetadata({
        producer: "Microsoft Word",
        creator: "Microsoft Word",
      }),
    ).toBe(false);
    expect(isAlreadyCompressedMetadata(null)).toBe(false);
  });
});

describe("parseCompressArgs", () => {
  it("bruker trygge standardverdier: tørrkjøring og concurrency 1", () => {
    const result = parseCompressArgs([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config).toEqual({
      apply: false,
      minBytes: 0,
      quality: "ebook",
      limit: undefined,
      concurrency: 1,
      reportPath: undefined,
    });
  });

  it("leser alle flaggene", () => {
    const result = parseCompressArgs([
      "--apply",
      "--min-bytes",
      "100000",
      "--quality",
      "screen",
      "--limit",
      "5",
      "--concurrency",
      "3",
      "--report",
      "compress-report.json",
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.config).toEqual({
      apply: true,
      minBytes: 100000,
      quality: "screen",
      limit: 5,
      concurrency: 3,
      reportPath: "compress-report.json",
    });
  });

  it("avviser --concurrency utenfor 1–3 og ikke-tall", () => {
    for (const value of ["0", "4", "-1", "abc", "2.5"]) {
      const result = parseCompressArgs(["--concurrency", value]);
      expect(result.ok).toBe(false);
    }
  });

  it("avviser manglende flaggverdi og ugyldig min-bytes/limit/quality", () => {
    expect(parseCompressArgs(["--min-bytes", "--apply"]).ok).toBe(false);
    expect(parseCompressArgs(["--min-bytes", "-1"]).ok).toBe(false);
    expect(parseCompressArgs(["--limit", "0"]).ok).toBe(false);
    expect(parseCompressArgs(["--limit", "abc"]).ok).toBe(false);
    expect(parseCompressArgs(["--quality", "utkast"]).ok).toBe(false);
    expect(parseCompressArgs(["--report"]).ok).toBe(false);
  });
});

describe("compressPdfFile", () => {
  it("hopper over filer under minBytes uten å kjøre Ghostscript", async () => {
    const file = await write("liten.pdf", pdfBytes(500));
    mockSpawn(gsAvailable);

    const result = await compressPdfFile({ path: file, minBytes: 1024 });

    expect(result).toEqual({ ok: false, reason: "too_small" });
    expect(mocks.spawn).not.toHaveBeenCalled();
    expect((await fs.stat(file)).size).toBe(500);
  });

  it("rapporterer manglende fil som «missing»", async () => {
    mockSpawn(gsAvailable);
    const result = await compressPdfFile({
      path: path.join(dir(), "finnes-ikke.pdf"),
    });
    expect(result).toEqual({ ok: false, reason: "missing" });
  });

  it("gir «no_ghostscript» når gs ikke finnes på PATH", async () => {
    const file = await write("skannet.pdf", pdfBytes(4096));
    mockSpawn(() => enoent());

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "no_ghostscript" });
    expect((await fs.stat(file)).size).toBe(4096);
  });

  it("hopper raskt over PDF-er som alt er komprimert av Ghostscript", async () => {
    const original = pdfBytes(10_000);
    const file = await write("allerede.pdf", original);
    mockSpawn((command) => {
      if (command === "pdfinfo") {
        return {
          code: 0,
          stdout: "Pages: 12\nProducer: GPL Ghostscript 10.00.0\n",
        };
      }
      if (command === "gs") throw new Error("gs skal ikke kjøres");
      return undefined;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "already_compressed" });
    expect(mocks.spawn.mock.calls.some(([command]) => command === "gs")).toBe(
      false,
    );
    expect(await fs.readFile(file)).toEqual(original);
    expect(await fs.readdir(dir())).toEqual(["allerede.pdf"]);
  });

  it("hopper over PDF-er laget av qpdf", async () => {
    const file = await write("qpdf.pdf", pdfBytes(8192));
    mockSpawn((command) => {
      if (command === "pdfinfo") {
        return {
          code: 0,
          stdout: "Pages: 4\nProducer: qpdf 12.4.2\n",
        };
      }
      if (command === "gs") throw new Error("gs skal ikke kjøres");
      return undefined;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "already_compressed" });
    expect(mocks.spawn.mock.calls.some(([command]) => command === "gs")).toBe(
      false,
    );
  });

  it("beholder originalen når gevinsten er under 10 prosent", async () => {
    const original = pdfBytes(4096);
    const file = await write("nesten.pdf", original);
    mockSpawn((command, args) => {
      if (command !== "gs") return undefined;
      if (args[0] === "--version") return 0;
      // 95 % av originalen: for lite til å forsvare et bytte.
      writeFileSync(outputPath(args), pdfBytes(3891));
      return 0;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "no_gain" });
    expect(await fs.readFile(file)).toEqual(original);
    // Temp-filen skal være ryddet bort.
    expect(await fs.readdir(dir())).toEqual(["nesten.pdf"]);
  });

  it("bytter filen og rapporterer bytes når komprimeringen lykkes", async () => {
    const file = await write("stor.pdf", pdfBytes(10_000));
    mockSpawn((command, args) => {
      if (command !== "gs") return undefined;
      if (args[0] === "--version") return 0;
      writeFileSync(outputPath(args), pdfBytes(3000));
      return 0;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: true, bytesBefore: 10_000, bytesAfter: 3000 });
    expect((await fs.stat(file)).size).toBe(3000);
    expect(await fs.readFile(file, "latin1")).toContain("%PDF-");
    expect(await fs.readdir(dir())).toEqual(["stor.pdf"]);
  });

  it("beholder originalen når qpdf --check feiler på resultatet", async () => {
    const original = pdfBytes(10_000);
    const file = await write("qpdf-feil.pdf", original);
    mockSpawn((command, args) => {
      if (command === "gs" && args[0] === "--version") return 0;
      if (command === "qpdf" && args[0] === "--check") return 2;
      if (command === "gs") {
        writeFileSync(outputPath(args), pdfBytes(3000));
        return 0;
      }
      return undefined;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "failed" });
    expect(await fs.readFile(file)).toEqual(original);
    expect(await fs.readdir(dir())).toEqual(["qpdf-feil.pdf"]);
  });

  it("beholder originalen når sideantallet endres", async () => {
    const original = pdfBytes(10_000);
    const file = await write("sider.pdf", original);
    mockSpawn((command, args) => {
      if (command === "gs" && args[0] === "--version") return 0;
      if (command === "pdfinfo") {
        const target = args[0];
        if (target.includes(".compressing.pdf")) {
          return {
            code: 0,
            stdout: "Pages: 2\nProducer: GPL Ghostscript 10.00.0\n",
          };
        }
        return { code: 0, stdout: "Pages: 3\nProducer: Original\n" };
      }
      if (command === "gs") {
        writeFileSync(outputPath(args), pdfBytes(3000));
        return 0;
      }
      return undefined;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "failed" });
    expect(await fs.readFile(file)).toEqual(original);
    expect(await fs.readdir(dir())).toEqual(["sider.pdf"]);
  });

  it("forkaster output som ikke er en gyldig PDF", async () => {
    const original = pdfBytes(8192);
    const file = await write("rart.pdf", original);
    mockSpawn((command, args) => {
      if (command !== "gs") return undefined;
      if (args[0] === "--version") return 0;
      writeFileSync(outputPath(args), Buffer.alloc(1024, 0x41));
      return 0;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "failed" });
    expect(await fs.readFile(file)).toEqual(original);
    expect(await fs.readdir(dir())).toEqual(["rart.pdf"]);
  });

  it("beholder originalen når Ghostscript feiler", async () => {
    const original = pdfBytes(8192);
    const file = await write("ødelagt.pdf", original);
    mockSpawn((command, args) => {
      if (command !== "gs") return undefined;
      if (args[0] === "--version") return 0;
      writeFileSync(outputPath(args), pdfBytes(1024));
      return 1;
    });

    const result = await compressPdfFile({ path: file });

    expect(result).toEqual({ ok: false, reason: "failed" });
    expect(await fs.readFile(file)).toEqual(original);
    expect(await fs.readdir(dir())).toEqual(["ødelagt.pdf"]);
  });
});
