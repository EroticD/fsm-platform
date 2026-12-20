/**
 * Rene hjelpefunksjoner for det engelske demo-seed-skriptet
 * (`scripts/seed-demo-en.ts`).
 *
 * Filen har ingen database- eller Prisma-avhengigheter, slik at dato-,
 * beløps- og sikkerhetslogikken kan enhetstestes uten en database.
 */

import { createHash } from "node:crypto";

export const OSLO_TIME_ZONE = "Europe/Oslo";

/**
 * Innebygde PNG-bilder (data-URL-er) til signaturer og feltbilder i
 * demorapporten. De er små nok til å ligge i scriptet og krever verken filer
 * på disk eller opplastingsrader. Både UI-et og PDF-motoren godtar
 * `data:image/png;base64,`.
 */
export const DEMO_EN_IMAGES = {
  technicianSignature:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAeAAAAB4CAIAAACl9LZYAAAE6UlEQVR42u3dS07rMBgG0ILYASOWwf4XwTIYsYbeAVJ11Udw/bb/c6agFmLn85c0TV7O5/MJgPm82gQAAhoAAQ0goAEQ0AACGgABDYCABhDQAAhoAAENgIAGQEADCGgABDSAgAZAQAMIaAAENAACGkBAAyCgAQQ0AAIaAAENIKABENAAAhoAAQ0goAEQ0AAIaAABDYCABhDQAAhoIKr3j8/3j0/b4a6X8/lsKwCj0vnRj36+v2wfAQ3MFc0yWkAD80azmBbQwCzpfEnhu78QNqN9SAiM9PP99X/+3s3isJ8iatDAsPp8UI1VaQ0amDGdVWkBDQyT0oUfZXScmBbQQO/6nH6m4uoM9bNVevUoF9DALJW5YpXeo2j7kBDo2qBLkjraVXoCmkAB4ZtpS6fzcUY3Ku9jvZk9IiBOOmSfCWUev6MW5JviGnT9FBABkw+KAVq3PieO8jbDKqClQNxxMTobBPTlXbYcRwHdIwKkwPChudr+znXslM4bc5ld5XQ+uGzTXcmHDM3dETnOa9Cgd0vn2xRwM4EZ0rnWL6M+a9Crujv/3Exg5nTWo4ccYqJBz5UCp+dvE9Pz1XYal5/vr8vGSdwmjnLUZwG9cy9In3zlB9SJrSTm/pCdCDJ6hhKDgB6ZziUTN9RXp0b1tSrHJS6HV58F9Nq9oPye5TK6USKUVGmXw6vPAnqHaVdyBcjJZQmN+1pGRnsEqvosoJc/uVHei/OqXIQ9pM+9eNIX0cgZrT4L6LXTOWP37nOmWzq3W0TjXHijPtflOuhh9SfxkT8Zb3f1jGRXpHYY5eORuv3ploNipmnQmx+yVbznS4Qe3e1GPLWifONBcXJDg167Mnd+L3tIxS356JuiGUU7wsGNuadBb9XRlJpQQ7PfuKjPGrQIUGQUTP+dgCbAemPtNC7+fgEtAtQZdh4XJzcENMrOtvV56XHRnQW0CFDW9gyF/a6MVp8FNKEDLs51KcYCAR3lCNrOY1ws8wIae5fKVpTRiw6NBiCg1efQu5DKZqUU0CjRa/y1G6+dkw+NlVJAq89KdKwD6rEZnf52Hljc2ZtNEHk1WmLvckDdIZH1Yg1afdY9HVCPL9G1XjnvZuXEatCr1MCYW6/wiDjsAXWjO5FWfE07XR/r3W70z0lW/rBtj/Vsvf97vmL/eZj+PNyKDyggUEB7iF+jLdn5EYuJ7xv21HOLjM54WjkzeOs887LnxFP7/+8vq2l9jqCzX+pgmHxm1b84E7pBXyZKYb19NMnyJqKaVviPP7vZ6z4tW4mWznt77TPbCkvW7Qy7nWSPitjBW0e+fqvdaY3jVy58jh/SWYOeoq8lFmcdbVSJLr/EImWkwgZKYYn2jRIB3XC6FC7+z2a0FCjfwhVPkoiSwuXTJhXQDSdc3UOzRpflRQ4CX+2bOaONjoBuNeHanTUzaxutnbbkPMed5rmAbjjhfKYxeUZL58lLtHQW0PUz2smH+fta9ge2WDtZKaBPPrtfKqMN0MwLp0NPAT0gC8ytyTPaAE27cBogAV155plMCyWCwZo8ow2QgCZQKNjhF8pogyWggSkWQstnBB55pYWxJOksoGWBHRvYtEHLAoBszkEDTMpTvQEENAACGkBAAyCgAQQ0AAIaAAENIKABENAAAhoAAQ2AgAYQ0AAIaAABDYCABhDQAAhoAP7wD65vsEC60LyfAAAAAElFTkSuQmCC",
  customerSignature:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAeAAAAB4CAIAAACl9LZYAAAE3klEQVR42u3dS3biMBAF0ITDDjLKMrL/RbAMRqyBHvSEEwgYWZ9S6d5pJx3skp9Lwp/P6/X6AUA8B7sAQEADIKABBDQAAhpAQAMgoAEQ0AACGgABDSCgARDQAAhoAAENgIAGENAACGgAAQ2AgAZAQAMIaAAENICABkBAAyCgAQQ0AAIaQEADIKABBDQAAhoAAQ0goAEQ0AACGgABDYCABhDQAAhoYKiv75+v7x/7obrP6/VqLwDvJvJf/3Q5n+wfAQ2ES2cxXZclDqByOm//MXTQQKtovu2U739AHy2ggTFd88P8/fXDMlpAs2K/RthCyGgB3bsvIEJpFChCLbbsf8sdArphBBhPkUujOsHTWUYL6OYRYFTFL43qhE1nGS2gO0WAURUkDixJja1I2X62Hi2gK5/PfT2lNFQMVhld7CACHh7wxtBEpXFPRCONjgL1EtAVBt/G+TXDS6M6rU+cO5NavQR0j0mWURWnNKY43YpSZVfLaAFdP1iNqsgnTlOcZBMjDdO9Jb4k3Nk+u1So24lTaVK2z1UOxjWvjj+slgIFJXTM9+mqqpRGH51vdrv9bQD5qn9QfrPpgaXZ/zWU0+dE7fO759SCF7UkOzaTL3HUvQDT5Zxhg0BpAh4vLWL0r4+UdQAcjLbh7bkgmO7/d7xU76O3/MqT38o6x/VGFbPpDHtVaWas+/ZLKrf8ZMqMTrvE0a4dMJtWGkVpPeMp/gDJxkDOgO68uCEIivee0gQ8Xmbfb5nGgCWOChNqK557skBppLMxsFAHPeqbaA8yT1AaAZ1mX+XYrpwBfTmfaj3npVbUekvIR/trbGW0vfRw6+bdrmwB3XnAtZs95QuU/lngZXq29H+7ZoljxR5NRs9YmuK7w50yEdCzDrj9Kxi53xUyqjTVT58qgoCepkerPmFMedgM36i6MZ2gKJ4CKKB1BFqbQFnwPKPfndwkK4p0FtAG3IrdTdhtKfjuSAdAfxluVEl2M8LORyTPsmnTfZLItz+4H0cHrUfT5ujUomxU2YqNpefpHJNtT5oBd3uvzYxrAll7ul/3QPW/zHbjK0hEmw5aO5N5614e5E8+T/pOLcdVg9pnHfTbo63uSyQ10e1SYPtnyxcEnUvz5G+V3XcjmnXQFY7tlXu0IZ1ai9BZ5D7p/m+H2vgXrTsL6JHHf/oxNzYIip/9tEIKdLgxamc6M7vjkNEsnffsxhbb+26fdfuvrqv96PhQHtGsgx7cnW0PdI9RnqtJ10SrCxME9M6buBYcrN7jt3hdlEZAz9oACgIRoDSkdOg8fClT/T5jEdCoNJP+CRYN6Mv5lPjhElNntAiI2ZGYcdIvoG8HmaGWeFbu3GnGyawBLQXiNNEiIH4T7aihd0ATMwtEQNhzp9IgoNeaTYuAsOdOMxsE9NLNmgjofO7cUxrnTgT0Qs2aCIg/v1EaBLQgEAGx5jfWnRDQSweBCFAaBDQRWXoOWwKlQUAv1Kl5BGDM0jT9LRKb/q3eWrMnx7kvBqNVR2l4y9EumL1Tuz/UTZznOqGCDtqRP+wttGwpjZ1A14CWBbKAl8eCcvDEURakzwVViHBSLHjrG1jiAAjKZXYAAhoAAQ0goAEQ0AACGgABDYCABhDQAAhoAAENgIAGQEADCGgABDSAgAZAQAMIaAAENAAv/APWs6u4D9HyYwAAAABJRU5ErkJggg==",
  sitePhoto:
    "data:image/png;base64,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",
} as const;

/** Antall minutter Oslo ligger foran UTC på et gitt tidspunkt. */
export function osloOffsetMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OSLO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour"),
    value("minute"),
    value("second"),
  );
  return (asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000;
}

/**
 * Dagens Oslo-dato som UTC-midnatt, med valgfritt antall dager forskyvning.
 * Kalenderdatoer i databasen er `date`, altså UTC-midnatt for riktig dag.
 */
export function osloDateOnly(offsetDays = 0, now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OSLO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return new Date(
    Date.UTC(
      value("year"),
      value("month") - 1,
      value("day") + offsetDays,
    ),
  );
}

export function addDaysUtc(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Første UTC-tidspunkt for en Oslo-dag, gitt en UTC-midnatt-dato. */
export function osloDayStart(date: Date): Date {
  const utcMidnight = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  let instant = new Date(utcMidnight);
  // To iterasjoner håndterer sommertidsovergangene.
  for (let i = 0; i < 2; i += 1) {
    instant = new Date(utcMidnight - osloOffsetMinutes(instant) * 60_000);
  }
  return instant;
}

/** Absolutt tidspunkt for en Oslo-kalenderdag og et klokkeslett. */
export function osloDateTime(
  offsetDays: number,
  hour: number,
  minute = 0,
  now = new Date(),
): Date {
  const date = osloDateOnly(offsetDays, now);
  return new Date(
    osloDayStart(date).getTime() + (hour * 60 + minute) * 60_000,
  );
}

/** `YYYY-MM-DD` for en UTC-midnatt-dato. */
export function dateOnlyString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `YYMMDD` slik referanse- og dokumentnumrene i appen bruker. */
export function compactDate(date: Date): string {
  return dateOnlyString(date).slice(2).replace(/-/g, "");
}

export function roundOre(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Avrundet linje- og dokumenttotal, som `calculateDocument` i src/lib/billing. */
export function lineAmounts(quantity: number, unitPrice: number, vatRate: number) {
  const lineTotal = roundOre(quantity * unitPrice);
  const lineVat = roundOre((lineTotal * vatRate) / 100);
  return {
    lineTotal: lineTotal.toFixed(2),
    lineVat: lineVat.toFixed(2),
  };
}

export function sumLineAmounts(
  lines: ReadonlyArray<{ lineTotal: string; lineVat: string }>,
) {
  const subtotal = lines.reduce((sum, line) => sum + Number(line.lineTotal), 0);
  const vatTotal = lines.reduce((sum, line) => sum + Number(line.lineVat), 0);
  const total = subtotal + vatTotal;
  return {
    subtotal: subtotal.toFixed(2),
    vatTotal: vatTotal.toFixed(2),
    total: total.toFixed(2),
  };
}

/** Bygger en liten, gyldig PDF med én side og ett tekstfelt. */
export function buildSimplePdf(text: string): Buffer {
  const ascii = text
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "-")
    .replace(/[\\()]/g, "\\$&");
  const stream = `BT /F1 12 Tf 72 760 Td (${ascii}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

/** Databasenavnet fra en postgres-URL, eller tom streng når URL-en er ugyldig. */
export function demoDatabaseName(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    return decodeURIComponent(url.pathname.replace(/^\//, ""));
  } catch {
    return "";
  }
}

/**
 * Bekreftelsen som kreves før demodata skrives. Enten `DEMO_MODE=true`
 * (brukt av demomiljøet) eller en eksplisitt `SEED_DEMO_CONFIRM`-verdi.
 */
export function seedConfirmationOk(
  env: Record<string, string | undefined>,
): boolean {
  const mode = (env.DEMO_MODE ?? "").trim().toLowerCase();
  if (mode === "true" || mode === "1") return true;
  const confirm = (env.SEED_DEMO_CONFIRM ?? "").trim().toLowerCase();
  return confirm.length > 0 && !["0", "false", "no", "nei"].includes(confirm);
}

/**
 * Demoseeden kan bare skrive mot demobasen `fsm_demo`, med mindre
 * `ALLOW_DEMO_SEED=1` er satt bevisst.
 */
export function databaseTargetAllowed(
  connectionString: string,
  allowAnyDatabase: boolean,
): boolean {
  if (allowAnyDatabase) return true;
  return demoDatabaseName(connectionString) === "fsm_demo";
}


/**
 * Hash-kjede for de seedede revisjonsradene.
 *
 * Samme kanoniske format som `src/lib/audit-chain.ts` (versjon 1, sorterte
 * JSON-nøkler, SHA-256). Funksjonen ligger her fordi runtime-imaget ikke har
 * `src/` tilgjengelig når seed-skriptet kjører; en paritetstest sammenligner
 * mot den ekte implementasjonen.
 */
export type SeedAuditHashFields = {
  entityType: string;
  entityId: string;
  action: string;
  userName: string;
  actorId: string | null;
  departmentId: string | null;
  metadata: unknown;
  createdAt: Date | string;
};

function canonicalValue(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const child = (value as Record<string, unknown>)[key];
      if (child !== undefined) result[key] = canonicalValue(child);
    }
    return result;
  }
  return value;
}

export function seedAuditHash(
  entry: SeedAuditHashFields,
  prevHash: string | null,
): string {
  const date = entry.createdAt instanceof Date ? entry.createdAt : new Date(entry.createdAt);
  const canonical = {
    version: 1,
    entityType: entry.entityType,
    entityId: entry.entityId,
    action: entry.action,
    userName: entry.userName,
    actorId: entry.actorId ?? null,
    departmentId: entry.departmentId ?? null,
    metadata: canonicalValue(entry.metadata ?? null),
    createdAt: date.toISOString(),
    prevHash,
  };
  return createHash("sha256")
    .update(JSON.stringify(canonicalValue(canonical)))
    .digest("hex");
}
