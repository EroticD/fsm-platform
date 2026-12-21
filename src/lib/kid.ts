import { createHash } from "node:crypto";

/**
 * KID (Kundeidentifikasjon) for norske innbetalinger.
 *
 * KID-en er en tallstreng der siste siffer er et kontrollsiffer. Norske banker
 * bruker Mod11 med vektene 2–7 fra høyre; noen banker/avtaler bruker Mod10
 * (vektene 3 og 1). Vi genererer alltid Mod11 når kroppen har et gyldig
 * Mod11-kontrollsiffer, og faller tilbake til Mod10 når Mod11 ville gitt
 * kontrollsiffer 10 (som ikke finnes som enkelt siffer).
 */

export const KID_MIN_LENGTH = 2;
export const KID_MAX_LENGTH = 25;
export const DEFAULT_KID_LENGTH = 15;

export type KidScheme = "MOD11" | "MOD10";

function mod11Weights(indexFromRight: number): number {
  // 2,3,4,5,6,7,2,3,...
  return 2 + (indexFromRight % 6);
}

function mod10Weights(indexFromRight: number): number {
  // 3,1,3,1,...
  return indexFromRight % 2 === 0 ? 3 : 1;
}

/**
 * Mod11-kontrollsiffer for KID-kroppen (uten kontrollsiffer).
 * Returnerer null når kontrollsifferet ville blitt 10 (ugyldig).
 */
export function mod11CheckDigit(body: string): number | null {
  if (!/^\d+$/.test(body)) return null;
  let sum = 0;
  for (let index = 0; index < body.length; index += 1) {
    const digit = Number(body[body.length - 1 - index]);
    sum += digit * mod11Weights(index);
  }
  const check = 11 - (sum % 11);
  if (check === 11) return 0;
  if (check === 10) return null;
  return check;
}

/** Mod10-kontrollsiffer for KID-kroppen (uten kontrollsiffer). */
export function mod10CheckDigit(body: string): number {
  if (!/^\d+$/.test(body)) return -1;
  let sum = 0;
  for (let index = 0; index < body.length; index += 1) {
    const digit = Number(body[body.length - 1 - index]);
    sum += digit * mod10Weights(index);
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * Lager en deterministisk tallkropp av ønsket lengde fra et frø.
 * Sifre i frøet brukes først; resten utledes fra SHA-256 av frøet slik at
 * samme frø alltid gir samme KID uten å måtte lagre tilfeldig tilstand.
 */
function bodyFromSeed(seed: string | number, length: number): string {
  const source = String(seed ?? "");
  const explicit = source.replace(/\D/g, "");
  if (explicit.length >= length) return explicit.slice(0, length);

  const hash = createHash("sha256").update(source).digest("hex");
  let body = explicit;
  let offset = 0;
  while (body.length < length) {
    const pair = hash.slice(offset % (hash.length - 1), (offset % (hash.length - 1)) + 2);
    const byte = Number.parseInt(pair, 16);
    body += String(Number.isFinite(byte) ? byte % 10 : 0);
    offset += 2;
  }
  return body.slice(0, length);
}

/**
 * Genererer en gyldig KID med `length` sifre inkludert kontrollsiffer.
 * Lengden må være mellom 2 og 25.
 */
export function generateKid(
  seed: string | number,
  length: number = DEFAULT_KID_LENGTH,
): string {
  if (!Number.isInteger(length) || length < KID_MIN_LENGTH || length > KID_MAX_LENGTH) {
    throw new RangeError(
      `KID length must be between ${KID_MIN_LENGTH} and ${KID_MAX_LENGTH}`,
    );
  }
  const body = bodyFromSeed(seed, length - 1);
  const mod11 = mod11CheckDigit(body);
  if (mod11 !== null) return `${body}${mod11}`;
  const mod10 = mod10CheckDigit(body);
  return `${body}${mod10}`;
}

/**
 * Validerer en KID. Uten `scheme` godtas både Mod11 og Mod10, fordi eldre
 * avtaler kan bruke Mod10. Med `scheme` kreves den angitte metoden.
 */
export function validateKid(kid: unknown, scheme?: KidScheme): boolean {
  if (typeof kid !== "string" && typeof kid !== "number") return false;
  const digits = String(kid).trim().replace(/\s+/g, "");
  if (!/^\d+$/.test(digits)) return false;
  if (digits.length < KID_MIN_LENGTH || digits.length > KID_MAX_LENGTH) return false;

  const body = digits.slice(0, -1);
  const check = Number(digits[digits.length - 1]);
  if (scheme === "MOD11") return mod11CheckDigit(body) === check;
  if (scheme === "MOD10") return mod10CheckDigit(body) === check;
  return mod11CheckDigit(body) === check || mod10CheckDigit(body) === check;
}
