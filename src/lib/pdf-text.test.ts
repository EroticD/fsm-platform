import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildTesseractWorkerOptions,
  extractPdfText,
  MAX_OCR_PAGES,
  OCR_DPI,
  OCR_TOTAL_TIMEOUT_MS,
  PDFTOPPM_TIMEOUT_MS,
  resolveTesseractWorkerPath,
} from "./pdf-text";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OCR-grenser", () => {
  it("har trygge standardverdier for sider, DPI og tid", () => {
    expect(MAX_OCR_PAGES).toBeGreaterThanOrEqual(1);
    expect(MAX_OCR_PAGES).toBeLessThanOrEqual(200);
    expect(OCR_DPI).toBeGreaterThanOrEqual(72);
    expect(OCR_DPI).toBeLessThanOrEqual(300);
    expect(OCR_TOTAL_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
    expect(PDFTOPPM_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000);
  });
});

describe("extractPdfText – stivalidering", () => {
  it.each([
    "https://evil.example/ond.pdf",
    "//evil.example/ond.pdf",
    "/etc/passwd",
    "/dev/zero",
    "/uploads/../etc/passwd",
  ])("avviser stien %s uten å lese filen", async (filePath) => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await extractPdfText(filePath);

    expect(result).toEqual({ text: "", pages: [] });
    expect(error).toHaveBeenCalled();
  });

  it("godtar en vanlig sti i opplastingsmappen, men hopper over manglende fil", async () => {
    const result = await extractPdfText(
      "/uploads/finnes-ikke-123456789.pdf",
    );

    expect(result).toEqual({ text: "", pages: [] });
  });
});

describe("tesseract.js worker-oppslag", () => {
  it("finner worker-scriptet som en eksisterende absolutt fil", () => {
    const workerPath = resolveTesseractWorkerPath();

    expect(path.isAbsolute(workerPath)).toBe(true);
    expect(workerPath).not.toMatch(/^\/ROOT\//);
    expect(
      workerPath.endsWith(
        path.join(
          "node_modules",
          "tesseract.js",
          "src",
          "worker-script",
          "node",
          "index.js",
        ),
      ),
    ).toBe(true);
    expect(fs.existsSync(workerPath)).toBe(true);
  });

  it("sender workerPath eksplisitt til createWorker med TESSDATA_DIR", () => {
    const options = buildTesseractWorkerOptions("/app/tessdata");

    expect(options).toMatchObject({
      workerPath: resolveTesseractWorkerPath(),
      langPath: "/app/tessdata",
      gzip: false,
      cacheMethod: "none",
      cachePath: os.tmpdir(),
    });
  });

  it("beholder standard cache-oppførsel når TESSDATA_DIR ikke er satt", () => {
    const options = buildTesseractWorkerOptions(undefined);

    expect(options.workerPath).toBe(resolveTesseractWorkerPath());
    expect(options.cachePath).toBe(os.tmpdir());
    expect(options.langPath).toBeUndefined();
    expect(options.gzip).toBeUndefined();
    expect(options.cacheMethod).toBeUndefined();
  });
});
