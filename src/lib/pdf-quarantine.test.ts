import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  PDF_QUARANTINE_DIR,
  parseQuarantineDay,
  prunePdfQuarantine,
  scanPdfQuarantine,
} from "./pdf-quarantine";

let root = "";

function writeQuarantineDay(day: string, files: Record<string, number>): void {
  const dir = path.join(root, PDF_QUARANTINE_DIR, day);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), Buffer.alloc(bytes, 1));
  }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "fsm-quarantine-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("parseQuarantineDay", () => {
  it("tolker YYYY-MM-DD som midnatt UTC og avviser annet", () => {
    expect(parseQuarantineDay("2026-11-13")?.toISOString()).toBe("2026-11-13T00:00:00.000Z");
    expect(parseQuarantineDay("ikke-en-dato")).toBeNull();
    expect(parseQuarantineDay("2026-13-40")).toBeNull();
  });
});

describe("scanPdfQuarantine", () => {
  it("gir tomt treff når karantenen ikke finnes", () => {
    const scan = scanPdfQuarantine(root, { now: new Date("2026-12-16T12:00:00Z") });
    expect(scan).toMatchObject({ folders: [], files: 0, bytes: 0, expiredFiles: 0 });
  });

  it("skiller utløpte mapper fra kommende og beregner neste sletting", () => {
    writeQuarantineDay("2026-10-01", { "a.pdf": 100, "b.pdf": 50 });
    writeQuarantineDay("2026-12-01", { "c.pdf": 30 });
    const now = new Date("2026-12-16T12:00:00Z");
    const scan = scanPdfQuarantine(root, { now, retentionDays: 30 });
    expect(scan.files).toBe(3);
    expect(scan.bytes).toBe(180);
    expect(scan.expiredFiles).toBe(2);
    expect(scan.expiredBytes).toBe(150);
    expect(scan.folders[0].name).toBe("2026-10-01");
    expect(scan.folders[0].expired).toBe(true);
    expect(scan.folders[1].expired).toBe(false);
    // 2026-12-01 + 30 døgn = 2026-12-31.
    expect(scan.nextDeletionAt?.toISOString().slice(0, 10)).toBe("2026-12-31");
  });

  it("tar med dato-baserte mapper som er nøyaktig på fristen", () => {
    writeQuarantineDay("2026-11-16", { "a.pdf": 10 });
    const now = new Date("2026-12-16T00:00:00Z");
    const scan = scanPdfQuarantine(root, { now, retentionDays: 30 });
    expect(scan.expiredFiles).toBe(1);
  });
});

describe("prunePdfQuarantine", () => {
  it("tørrkjøres som standard og sletter bare utløpte ved apply", () => {
    writeQuarantineDay("2026-10-01", { "a.pdf": 100 });
    writeQuarantineDay("2026-12-10", { "b.pdf": 20 });
    const now = new Date("2026-12-16T12:00:00Z");

    const dry = prunePdfQuarantine(root, { now, retentionDays: 30 });
    expect(dry.applied).toBe(false);
    expect(dry.deletedFiles).toBe(0);
    expect(fs.existsSync(path.join(root, PDF_QUARANTINE_DIR, "2026-10-01", "a.pdf"))).toBe(true);

    const applied = prunePdfQuarantine(root, { now, retentionDays: 30, apply: true });
    expect(applied.deletedFiles).toBe(1);
    expect(applied.deletedBytes).toBe(100);
    expect(applied.deletedFolders).toBe(1);
    expect(fs.existsSync(path.join(root, PDF_QUARANTINE_DIR, "2026-10-01"))).toBe(false);
    expect(fs.existsSync(path.join(root, PDF_QUARANTINE_DIR, "2026-12-10", "b.pdf"))).toBe(true);
  });
});
