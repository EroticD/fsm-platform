import { describe, expect, it } from "vitest";
import {
  extractKidFromText,
  generateKid,
  generateKidFromInvoice,
  kidCheckDigitMod10,
  kidCheckDigitMod11,
  parseOcrLines,
  validateKid,
} from "./ledger-kid";

describe("KID", () => {
  it("beregner gyldig mod10-kontrollsiffer", () => {
    const kid = generateKid("202600001", { length: 15, mod: "mod10" });
    expect(kid).toHaveLength(15);
    expect(validateKid(kid, "mod10")).toBe(true);
    expect(kidCheckDigitMod10(kid.slice(0, -1))).toBe(Number(kid.slice(-1)));
  });

  it("genererer deterministisk KID fra fakturanummer", () => {
    const a = generateKidFromInvoice("F-2026-00001");
    const b = generateKidFromInvoice("F-2026-00001");
    expect(a).toBe(b);
    expect(a).toHaveLength(15);
    expect(validateKid(a)).toBe(true);
    expect(generateKidFromInvoice("F-2026-00002")).not.toBe(a);
  });

  it("støtter mod11 og hopper over kontrollsiffer 10", () => {
    const kid = generateKid("123456789", { length: 12, mod: "mod11" });
    expect(validateKid(kid, "mod11")).toBe(true);
    expect(validateKid(kid, "mod10") && !validateKid(kid, "mod11")).toBe(false);
    expect(kidCheckDigitMod11("0")).toBe(0);
  });

  it("avviser ugyldige kontrollsiffer og ikke-sifrede verdier", () => {
    const kid = generateKidFromInvoice("F-2026-00001");
    const broken = `${kid.slice(0, -1)}${(Number(kid.slice(-1)) + 1) % 10}`;
    expect(validateKid(broken)).toBe(false);
    expect(validateKid("1234-5678")).toBe(false);
    expect(validateKid("")).toBe(false);
  });

  it("finner KID i OCR-tekst og bankbeskrivelser", () => {
    const kid = generateKidFromInvoice("F-2026-00001");
    expect(extractKidFromText(`KID: ${kid}`)).toEqual({ kid, mod: "mod10" });
    expect(extractKidFromText(`Betaling faktura, KID ${kid} kr 1250,00`)?.kid).toBe(kid);
    expect(extractKidFromText(`OCR ${kid}`)?.kid).toBe(kid);
    expect(extractKidFromText("Ingen identifikasjon her")).toBeNull();
  });

  it("parser OCR-linjer med KID og beløp", () => {
    const kid = generateKidFromInvoice("F-2026-00001");
    const lines = parseOcrLines(`KID: ${kid} Beløp: 1 250,00\nTilfeldig linje`);
    expect(lines).toHaveLength(2);
    expect(lines[0].kid).toBe(kid);
    expect(lines[0].amount).toBe("1250,00");
    expect(lines[1].kid).toBeNull();
  });
});
