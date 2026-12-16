import type { CompressQuality } from "./pdf-compress";

/**
 * Konfigurasjonsparsing for `scripts/compress-pdfs.ts`.
 *
 * Holdt fri for Node- og databaseavhengigheter slik at reglene for flaggene
 * kan enhetstestes uten å starte skriptet eller koble til databasen.
 */
export const COMPRESS_QUALITIES: readonly CompressQuality[] = [
  "ebook",
  "screen",
  "printer",
];

export const DEFAULT_CONCURRENCY = 1;
export const MAX_CONCURRENCY = 3;

export type CompressCliConfig = {
  /** Tørrkjøring er standard; bare `--apply` skriver. */
  apply: boolean;
  minBytes: number;
  quality: CompressQuality;
  limit?: number;
  concurrency: number;
  reportPath?: string;
};

export type CompressCliParseResult =
  | { ok: true; config: CompressCliConfig }
  | { ok: false; error: string };

type FlagValue =
  | { present: false }
  | { present: true; value: string }
  | { present: true; error: string };

function readFlagValue(argv: string[], flag: string): FlagValue {
  const index = argv.indexOf(flag);
  if (index < 0) return { present: false };
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    return { present: true, error: `Mangler verdi for ${flag}.` };
  }
  return { present: true, value };
}

function parseInteger(
  raw: string,
  options: { min: number; max?: number },
): number | null {
  if (!/^-?\d+$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value)) return null;
  if (value < options.min) return null;
  if (options.max !== undefined && value > options.max) return null;
  return value;
}

/**
 * Parser kommandolinjeflaggene. Ukjente flagg ignoreres, som før, slik at
 * npm/tsx kan sende gjennom egne argumenter uten at skriptet stopper.
 */
export function parseCompressArgs(argv: string[]): CompressCliParseResult {
  const apply = argv.includes("--apply");

  const minBytesFlag = readFlagValue(argv, "--min-bytes");
  if (minBytesFlag.present && "error" in minBytesFlag) {
    return { ok: false, error: minBytesFlag.error };
  }
  let minBytes = 0;
  if (minBytesFlag.present) {
    const parsed = parseInteger(minBytesFlag.value, { min: 0 });
    if (parsed === null) {
      return {
        ok: false,
        error: "Ugyldig --min-bytes. Oppgi et ikke-negativt heltall.",
      };
    }
    minBytes = parsed;
  }

  const qualityFlag = readFlagValue(argv, "--quality");
  if (qualityFlag.present && "error" in qualityFlag) {
    return { ok: false, error: qualityFlag.error };
  }
  const quality = (
    qualityFlag.present ? qualityFlag.value : "ebook"
  ) as CompressQuality;
  if (!COMPRESS_QUALITIES.includes(quality)) {
    return {
      ok: false,
      error: `Ugyldig --quality «${quality}». Gyldige verdier: ${COMPRESS_QUALITIES.join(", ")}.`,
    };
  }

  const limitFlag = readFlagValue(argv, "--limit");
  if (limitFlag.present && "error" in limitFlag) {
    return { ok: false, error: limitFlag.error };
  }
  let limit: number | undefined;
  if (limitFlag.present) {
    const parsed = parseInteger(limitFlag.value, { min: 1 });
    if (parsed === null) {
      return {
        ok: false,
        error: "Ugyldig --limit. Oppgi et positivt heltall.",
      };
    }
    limit = parsed;
  }

  const concurrencyFlag = readFlagValue(argv, "--concurrency");
  if (concurrencyFlag.present && "error" in concurrencyFlag) {
    return { ok: false, error: concurrencyFlag.error };
  }
  let concurrency = DEFAULT_CONCURRENCY;
  if (concurrencyFlag.present) {
    const parsed = parseInteger(concurrencyFlag.value, {
      min: 1,
      max: MAX_CONCURRENCY,
    });
    if (parsed === null) {
      return {
        ok: false,
        error: `Ugyldig --concurrency. Oppgi et heltall fra 1 til ${MAX_CONCURRENCY}.`,
      };
    }
    concurrency = parsed;
  }

  const reportFlag = readFlagValue(argv, "--report");
  if (reportFlag.present && "error" in reportFlag) {
    return { ok: false, error: reportFlag.error };
  }
  let reportPath: string | undefined;
  if (reportFlag.present) {
    if (reportFlag.value.trim() === "") {
      return { ok: false, error: "Mangler verdi for --report." };
    }
    reportPath = reportFlag.value;
  }

  return {
    ok: true,
    config: {
      apply,
      minBytes,
      quality,
      limit,
      concurrency,
      reportPath,
    },
  };
}
