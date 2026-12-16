import fs from "fs";
import os from "os";
import path from "path";
import { execFile as execFileCallback } from "child_process";
import { createRequire } from "node:module";
import { promisify } from "util";
import { getStorageDriver, uploadTempDir } from "@/lib/storage";

const execFile = promisify(execFileCallback);

/** Store PDF-er kan gi mye tekst; standardgrensen på 1 MB er for lav. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** OCR er dyrt: begrens sidetall, oppløsning og total tid. */
export const MAX_OCR_PAGES = clamp(
  positiveInt(process.env.OCR_MAX_PAGES, 40),
  1,
  200,
);
export const OCR_DPI = clamp(positiveInt(process.env.OCR_DPI, 150), 72, 300);
export const OCR_TOTAL_TIMEOUT_MS = clamp(
  positiveInt(process.env.OCR_TIMEOUT_SECONDS, 120),
  10,
  900,
) * 1_000;
export const PDFTOPPM_TIMEOUT_MS = clamp(
  positiveInt(process.env.OCR_RENDER_TIMEOUT_SECONDS, 90),
  5,
  900,
) * 1_000;

/**
 * Bare filer i opplastingsmappen skal leses. Dokumentrader kan i prinsippet
 * inneholde en hvilken som helst sti (eldre data eller en kompromittert rad),
 * så tekstuttrekket validerer på nytt før det åpner filen. Alle interne
 * kallere henter filer fra opplastingsruten, så den lokale sti-varianten er
 * ikke nødvendig.
 */
const UPLOAD_URL = /^\/uploads\/[A-Za-z0-9._-]+$/;

/**
 * Ekstraherer tekst fra en PDF-fil. Returnerer full tekst og per-side tekst.
 * Bruker pdftotext (poppler) hvis tilgjengelig, ellers pdf-parse.
 * For skannede PDF-er (lite tekst) forsøkes OCR via pdftoppm + tesseract.
 *
 * Eksterne programmer kjøres asynkront. En stor PDF kan ta flere minutter, og
 * med `execFileSync` ville hele Node-prosessen – og dermed alle brukere –
 * stått stille mens den jobbet.
 */
export async function extractPdfText(filePath: string): Promise<{ text: string; pages: { page: number; text: string }[] }> {
  if (!UPLOAD_URL.test(filePath)) {
    console.error(
      `Avviste PDF-sti utenfor opplastingsmappen: ${JSON.stringify(filePath)}`,
    );
    return { text: "", pages: [] };
  }

  const storedName = path.basename(filePath);
  const driver = getStorageDriver();
  let fullPath = driver.localPath(storedName);
  let cleanup: (() => Promise<void>) | null = null;

  if (!fullPath) {
    // S3 og andre eksterne drivere: pdftotext/tesseract trenger en lokal fil.
    try {
      const data = await driver.read(storedName);
      const temporaryDir = await fs.promises.mkdtemp(
        path.join(uploadTempDir(), "fsm-pdf-"),
      );
      fullPath = path.join(temporaryDir, "input.pdf");
      await fs.promises.writeFile(fullPath, data, { mode: 0o600 });
      cleanup = async () => {
        await fs.promises.rm(temporaryDir, { recursive: true, force: true });
      };
    } catch {
      return { text: "", pages: [] };
    }
  } else if (
    // Stien er runtime-data fra storage-driveren, allerede avgrenset av
    // UPLOAD_URL og `basename`. Uten dette hintet tror Turbopack at hele
    // prosjektet er dynamisk lest og pakker alle kildefiler i serverbundelen.
    !fs.existsSync(/* turbopackIgnore: true */ fullPath)
  ) {
    return { text: "", pages: [] };
  }

  try {
    return await extractFromFile(fullPath);
  } finally {
    if (cleanup) await cleanup().catch(() => undefined);
  }
}

async function extractFromFile(
  fullPath: string,
): Promise<{ text: string; pages: { page: number; text: string }[] }> {
  // 1. Prøv pdftotext (poppler) - mest pålitelig
  let text = "";
  let pages: { page: number; text: string }[] = [];
  try {
    const { stdout: raw } = await execFile("pdftotext", ["-layout", fullPath, "-"], {
      encoding: "utf8",
      timeout: 30000,
      killSignal: "SIGKILL",
      maxBuffer: MAX_OUTPUT_BYTES,
    });
    // pdftotext bruker form feed mellom sider
    const split = raw.split(/\f/);
    pages = split
      .map((t, i) => ({ page: i + 1, text: t.trim() }))
      .filter((p) => p.text.length > 0);
    text = pages.map((p) => p.text).join("\n\n");
  } catch (err) {
    console.error("pdftotext feilet, faller tilbake til pdf-parse:", err);
    // Fallback til pdf-parse
    try {
      const { PDFParse } = await import("pdf-parse");
      const buffer = fs.readFileSync(fullPath);
      const parser = new PDFParse({ data: buffer });
      const textResult = await parser.getText();
      await parser.destroy();
      pages = (textResult.pages || []).map((p: any) => ({
        page: p.num,
        text: (p.text || "").trim(),
      })).filter((p: any) => p.text.length > 0);
      text = textResult.text || pages.map((p: any) => p.text).join("\n\n");
    } catch (e2) {
      console.error("pdf-parse feilet også:", e2);
    }
  }

  // 2. OCR-fallback for skannede PDF-er (lite tekst ekstrahert)
  if (text.trim().length < 50) {
    try {
      const ocrPages = await ocrPdf(fullPath);
      if (ocrPages.length > 0) {
        pages = ocrPages;
        text = ocrPages.map((p) => p.text).join("\n\n");
      }
    } catch (err) {
      console.error("OCR feilet:", err);
    }
  }

  return { text: text.trim(), pages };
}

/**
 * OCR av en PDF ved å rendre sidene til bilder med pdftoppm og kjøre
 * tesseract.js på hver side.
 */
type OcrWorker = {
  recognize(image: string): Promise<{ data: { text?: string } }>;
  terminate(): Promise<unknown>;
};

/** Modulspesifikasjonen til worker-scriptet inne i tesseract.js. */
const TESSERACT_WORKER_MODULE = "tesseract.js/src/worker-script/node/index.js";

/**
 * Finner den absolutte stien til tesseract.js sitt worker-script.
 *
 * tesseract.js regner selv ut workerPath fra sin egen __dirname. Når Next
 * bundler pakken, blir den stien en virtuell "/ROOT/node_modules/..."-sti som
 * ikke finnes når serveren kjører. Vi slår derfor opp filen deterministisk:
 * først relativt til denne servermodulen, deretter fra prosjektroten, og til
 * slutt den faste plasseringen i node_modules. Første kandidat som faktisk
 * finnes på disk vinner; ellers returneres fallback-stien slik at feilen fra
 * createWorker blir tydelig.
 */
export function resolveTesseractWorkerPath(): string {
  const candidates: string[] = [];

  try {
    candidates.push(createRequire(import.meta.url).resolve(TESSERACT_WORKER_MODULE));
  } catch {
    // import.meta.url kan mangle eller peke på en virtuell sti i bundlet kode.
  }

  try {
    const fromCwd = createRequire(path.join(process.cwd(), "package.json"));
    candidates.push(fromCwd.resolve(TESSERACT_WORKER_MODULE));
  } catch {
    // Pakken kan mangle i node_modules; fallback under håndterer det.
  }

  const fallback = path.join(
    process.cwd(),
    "node_modules",
    "tesseract.js",
    "src",
    "worker-script",
    "node",
    "index.js",
  );
  candidates.push(fallback);

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

export type OcrTesseractOptions = {
  workerPath: string;
  cachePath: string;
  langPath?: string;
  gzip?: boolean;
  cacheMethod?: "none";
};

/**
 * Alternativene til createWorker. workerPath settes alltid eksplisitt (se
 * resolveTesseractWorkerPath). corePath/wasmPath er bevisst ikke satt:
 * Node-adapteren i tesseract.js bruker dem ikke, men require-er
 * tesseract.js-core direkte fra worker-scriptet. Den pakken må derfor ligge
 * i node_modules i det ferdige imaget (se Dockerfile).
 */
export function buildTesseractWorkerOptions(
  tessdataDir: string | undefined = process.env.TESSDATA_DIR,
): OcrTesseractOptions {
  const options: OcrTesseractOptions = {
    workerPath: resolveTesseractWorkerPath(),
    cachePath: os.tmpdir(),
  };

  // I Docker ligger språkdata ferdig i TESSDATA_DIR (uten nettverkstilgang).
  // Uten den henter tesseract.js dem fra nett og cacher i temp-mappen.
  if (tessdataDir) {
    options.langPath = tessdataDir;
    options.gzip = false;
    options.cacheMethod = "none";
  }

  return options;
}

async function ocrPdf(fullPath: string): Promise<{ page: number; text: string }[]> {
  // mkdtemp gir en unik, privat mappe under systemets temp-område.
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "fsm-ocr-"));
  const deadline = Date.now() + OCR_TOTAL_TIMEOUT_MS;
  let worker: OcrWorker | null = null;

  try {
    // Render sider til PNG. Dette er asynkront, slik at resten av appen kan
    // svare på forespørsler mens OCR-jobben står på. `-f`/`-l` gjør at
    // pdftoppm aldri skriver flere sider enn vi faktisk OCR-er – det holder
    // både CPU-bruk og tmpfs-forbruk nede.
    await execFile(
      "pdftoppm",
      [
        "-png",
        "-r",
        String(OCR_DPI),
        "-f",
        "1",
        "-l",
        String(MAX_OCR_PAGES),
        fullPath,
        path.join(tmpDir, "page"),
      ],
      { timeout: PDFTOPPM_TIMEOUT_MS, killSignal: "SIGKILL" },
    );

    const files = fs
      .readdirSync(tmpDir)
      .filter((f) => f.endsWith(".png"))
      .sort()
      .slice(0, MAX_OCR_PAGES);
    if (files.length === 0) return [];

    const { createWorker } = await import("tesseract.js");

    worker = await createWorker(
      "nor+eng",
      undefined,
      buildTesseractWorkerOptions(),
    );

    const results: { page: number; text: string }[] = [];
    for (let i = 0; i < files.length; i++) {
      if (Date.now() >= deadline) {
        console.warn(
          `OCR: time limit (${OCR_TOTAL_TIMEOUT_MS / 1000}s) reached after ${i} pages.`,
        );
        break;
      }
      const imgPath = path.join(tmpDir, files[i]);
      const { data } = await worker.recognize(imgPath);
      const text = (data.text || "").trim();
      if (text.length > 0) {
        results.push({ page: i + 1, text });
      }
    }
    return results;
  } finally {
    // Tesseract-workerens egne tråder og WASM-minne må alltid frigis, også når
    // en side feiler eller tidsgrensen bryter løkken.
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // Terminering er best effort; temp-mappen ryddes uansett.
      }
    }
    // Rydd opp temp-filer
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

/**
 * Finn første side som inneholder søkeordet (case-insensitive).
 */
export function findPageForTerm(pages: { page: number; text: string }[], term: string): number | null {
  const lower = term.toLowerCase();
  for (const p of pages) {
    if (p.text.toLowerCase().includes(lower)) return p.page;
  }
  return null;
}
