import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auditMock = vi.hoisted(() => vi.fn(async (_entry: unknown) => {}));
vi.mock("@/lib/audit", () => ({ auditStandalone: auditMock }));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/uploads", () => ({ uploadDir: () => "" }));

import { PDF_QUARANTINE_DIR } from "@/lib/pdf-quarantine";
import { runPdfQuarantineJob } from "./pdf-quarantine-job";

let root = "";

function seed(day: string, files: Record<string, number>): void {
  const dir = path.join(root, PDF_QUARANTINE_DIR, day);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), Buffer.alloc(bytes, 2));
  }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "fsm-quarantine-job-"));
  auditMock.mockClear();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("runPdfQuarantineJob", () => {
  it("gjør ingenting når karantenen er tom", async () => {
    const notify = vi.fn();
    const result = await runPdfQuarantineJob({
      uploadRoot: root,
      now: new Date("2026-12-16T12:00:00Z"),
      notify,
      adminIds: ["a1"],
    });
    expect(result).toMatchObject({ files: 0, notified: 0, deletedFiles: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(auditMock).not.toHaveBeenCalled();
  });

  it("varsler daglig med dedupeKey per bruker og dato og sletter utløpte filer", async () => {
    seed("2026-10-01", { "gammel.pdf": 100 });
    seed("2026-12-10", { "ny.pdf": 50 });
    const notify = vi.fn(async (input: unknown) => {
      void input;
      return { id: "n1" };
    });
    const result = await runPdfQuarantineJob({
      uploadRoot: root,
      now: new Date("2026-12-16T12:00:00Z"),
      notify: notify as never,
      adminIds: ["a1", "a2"],
    });
    expect(result.files).toBe(2);
    expect(result.expiredFiles).toBe(1);
    expect(result.notified).toBe(2);
    expect(result.deletedFiles).toBe(1);
    expect(result.deletedBytes).toBe(100);
    const firstCall = notify.mock.calls[0]?.[0] as { dedupeKey: string; title: string };
    expect(firstCall.dedupeKey).toBe("pdf-quarantine:2026-12-16:a1");
    expect(firstCall.title).toContain("2 filer");
    expect(fs.existsSync(path.join(root, PDF_QUARANTINE_DIR, "2026-10-01"))).toBe(false);
    expect(fs.existsSync(path.join(root, PDF_QUARANTINE_DIR, "2026-12-10", "ny.pdf"))).toBe(true);
    expect(auditMock).toHaveBeenCalledTimes(1);
    expect(auditMock.mock.calls[0]?.[0]).toMatchObject({
      actionCode: "storage.pdf_quarantine.pruned",
      metadata: { files: 1, bytes: 100 },
    });
  });

  it("sender ikke revisjonsrad når ingenting slettes", async () => {
    seed("2026-12-10", { "ny.pdf": 50 });
    const notify = vi.fn(async () => null);
    const result = await runPdfQuarantineJob({
      uploadRoot: root,
      now: new Date("2026-12-16T12:00:00Z"),
      notify: notify as never,
      adminIds: ["a1"],
    });
    expect(result.deletedFiles).toBe(0);
    expect(auditMock).not.toHaveBeenCalled();
  });
});
