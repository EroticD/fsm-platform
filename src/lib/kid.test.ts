import { describe, expect, it } from "vitest";
import {
  KID_MAX_LENGTH,
  KID_MIN_LENGTH,
  generateKid,
  mod10CheckDigit,
  mod11CheckDigit,
  validateKid,
} from "./kid";

describe("KID", () => {
  it("genererer deterministisk KID med riktig lengde og bare sifre", () => {
    const first = generateKid("invoice-2026-0001", 15);
    const second = generateKid("invoice-2026-0001", 15);

    expect(first).toBe(second);
    expect(first).toMatch(/^\d{15}$/);
    expect(generateKid("kunde-42", 10)).toMatch(/^\d{10}$/);
    expect(generateKid("kunde-42", 10)).not.toBe(first.slice(0, 10));
  });

  it("genererer gyldig Mod11 når kontrollsifferet finnes", () => {
    const kid = generateKid("2026-000123", 12);
    const body = kid.slice(0, -1);
    expect(mod11CheckDigit(body)).toBe(Number(kid.slice(-1)));
    expect(validateKid(kid, "MOD11")).toBe(true);
    expect(validateKid(kid)).toBe(true);
  });

  it("faller tilbake til Mod10 når Mod11 ville gitt 10", () => {
    // Finn et frø der Mod11-kontrollsifferet er ugyldig (10).
    let seed = "fallback";
    let body = "";
    for (let attempt = 0; attempt < 10_000; attempt += 1) {
      const candidate = generateKid(`${seed}-${attempt}`, 8);
      const candidateBody = candidate.slice(0, -1);
      if (mod11CheckDigit(candidateBody) === null) {
        seed = `${seed}-${attempt}`;
        body = candidateBody;
        break;
      }
    }
    expect(body).not.toBe("");

    const kid = generateKid(seed, 8);
    expect(kid.slice(0, -1)).toBe(body);
    expect(mod11CheckDigit(kid.slice(0, -1))).toBeNull();
    expect(mod10CheckDigit(kid.slice(0, -1))).toBe(Number(kid.slice(-1)));
    expect(validateKid(kid, "MOD10")).toBe(true);
    expect(validateKid(kid)).toBe(true);
    expect(validateKid(kid, "MOD11")).toBe(false);
  });

  it("avviser ugyldige KID-er og ugyldige lengder", () => {
    expect(validateKid("")).toBe(false);
    expect(validateKid("1234abcd")).toBe(false);
    expect(validateKid("1")).toBe(false);
    expect(validateKid("12345678901234567890123456")).toBe(false);

    const kid = generateKid("abc", 11);
    const wrongCheck = kid.slice(0, -1) + String((Number(kid.slice(-1)) + 1) % 10);
    expect(validateKid(wrongCheck, "MOD11")).toBe(false);
    // Kjente ugyldige kontrollsifre for både Mod11 og Mod10.
    expect(validateKid("00000000001", "MOD11")).toBe(false);
    expect(validateKid("00000000001", "MOD10")).toBe(false);
    expect(validateKid("00000000001")).toBe(false);

    expect(() => generateKid("x", KID_MIN_LENGTH - 1)).toThrow(RangeError);
    expect(() => generateKid("x", KID_MAX_LENGTH + 1)).toThrow(RangeError);
    expect(() => generateKid("x", 2.5)).toThrow(RangeError);
  });

  it("godtar KID med mellomrom", () => {
    const kid = generateKid("med-mellomrom", 12);
    const spaced = `${kid.slice(0, 4)} ${kid.slice(4, 8)} ${kid.slice(8)}`;
    expect(validateKid(spaced)).toBe(true);
  });
});
