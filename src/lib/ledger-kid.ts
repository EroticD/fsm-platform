/**
 * KID (kundeidentifikasjon) for norske fakturaer og bankavstemming.
 *
 * Selve kontrollsifferberegningen ligger i `src/lib/kid.ts` (norsk Mod11 med
 * vekter 2–7 og Mod10 med vekter 3/1). Denne filen er regnskapsmodulens
 * tynne lag oppå den: deterministisk KID fra fakturanummer og uttrekk av KID
 * fra OCR-linjer og bankbeskrivelser.
 */
import { mod10CheckDigit, mod11CheckDigit } from "@/lib/kid";

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Kontrollsiffer etter norsk mod10 (vekter 3/1 fra høyre). */
export function kidCheckDigitMod10(dataDigits: string): number {
  const digits = onlyDigits(dataDigits);
  if (!digits) return 0;
  const check = mod10CheckDigit(digits);
  return check < 0 ? 0 : check;
}

/**
 * Kontrollsiffer etter norsk mod11 med vekter 2,3,4,5,6,7 syklisk fra høyre.
 * Returnerer `null` når resten blir 1 (kontrollsiffer 10 finnes ikke).
 */
export function kidCheckDigitMod11(dataDigits: string): number | null {
  const digits = onlyDigits(dataDigits);
  if (!digits) return 0;
  return mod11CheckDigit(digits);
}

export type KidMod = "mod10" | "mod11";

function buildKidFromData(data: string, mod: KidMod): string | null {
  if (mod === "mod10") return `${data}${kidCheckDigitMod10(data)}`;
  const check = kidCheckDigitMod11(data);
  return check === null ? null : `${data}${check}`;
}

/**
 * Lager en KID med fast totallengde (standard 15 siffer for mod10). Grunnlaget
 * hentes fra `seed` (f.eks. fakturanummer) og fylles med nuller foran.
 */
export function generateKid(
  seed: string,
  options: { length?: number; mod?: KidMod } = {},
): string {
  const mod = options.mod ?? "mod10";
  const totalLength = Math.max(4, Math.min(25, options.length ?? 15));
  const dataLength = totalLength - 1;
  let data = onlyDigits(seed);
  if (!data) data = "0";
  data = data.slice(-dataLength).padStart(dataLength, "0");

  const direct = buildKidFromData(data, mod);
  if (direct) return direct;

  // Mod11 kan gi kontrollsiffer 10. Øk grunnlaget til neste gyldige verdi.
  let numeric = BigInt(data);
  const one = BigInt(1);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    numeric += one;
    const next = numeric.toString().slice(-dataLength).padStart(dataLength, "0");
    const kid = buildKidFromData(next, mod);
    if (kid) return kid;
  }
  return buildKidFromData(data, "mod10")!;
}

export function generateKidFromInvoice(invoiceNumber: string, length = 15): string {
  return generateKid(invoiceNumber, { length, mod: "mod10" });
}

export function validateKid(kid: string, mod: KidMod = "mod10"): boolean {
  const digits = onlyDigits(kid);
  if (digits.length < 2 || digits !== kid.trim()) return false;
  const data = digits.slice(0, -1);
  const check = Number(digits.slice(-1));
  if (mod === "mod10") return kidCheckDigitMod10(data) === check;
  const expected = kidCheckDigitMod11(data);
  return expected !== null && expected === check;
}

export type ExtractedKid = {
  kid: string;
  mod: KidMod | null;
};

/**
 * Finner KID i en OCR-linje eller bankbeskrivelse. Eksplisitt «KID» har
 * prioritet; ellers godtas et langt, gyldig sifferløp (mod10 eller mod11).
 */
export function extractKidFromText(text: string | null | undefined): ExtractedKid | null {
  if (!text) return null;
  const value = String(text);

  const explicit = /KID[:\s\-]*([0-9][0-9 .\-]{2,40})/i.exec(value);
  if (explicit) {
    const digits = onlyDigits(explicit[1]);
    if (digits.length >= 4 && digits.length <= 25) {
      const mod: KidMod | null = validateKid(digits, "mod10")
        ? "mod10"
        : validateKid(digits, "mod11")
          ? "mod11"
          : null;
      return { kid: digits, mod };
    }
  }

  const candidates = value.match(/\d{8,25}/g) ?? [];
  for (const candidate of candidates) {
    if (validateKid(candidate, "mod10")) return { kid: candidate, mod: "mod10" };
    if (validateKid(candidate, "mod11")) return { kid: candidate, mod: "mod11" };
  }
  return null;
}

export function kidFromText(text: string | null | undefined): string | null {
  return extractKidFromText(text)?.kid ?? null;
}

/** OCR-linje med KID, beløp og tekst (for enkel OCR-import). */
export type OcrLine = {
  kid: string | null;
  amount: string | null;
  text: string;
};

/**
 * Tolker enkle OCR-linjer. Formatet er løst: KID hentes ut uansett, og et
 * beløp med «kr»/«beløp» eller et desimaltall med to siffer tas med når det
 * finnes. Linjer uten KID eller beløp hoppes over av bankimporten.
 */
export function parseOcrLines(text: string): OcrLine[] {
  const lines: OcrLine[] = [];
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const kid = kidFromText(line);
    const amountMatch =
      /(?:beløp|amount|sum|kr)\s*[:=]?\s*(-?\d{1,3}(?:[ .]\d{3})*(?:,\d{2})|-?\d+(?:[.,]\d{2})?)/i.exec(
        line,
      ) ?? /(-?\d{1,3}(?:\.\d{3})*,\d{2})/.exec(line);
    lines.push({
      kid,
      amount: amountMatch ? amountMatch[1].replace(/\s/g, "") : null,
      text: line,
    });
  }
  return lines;
}
