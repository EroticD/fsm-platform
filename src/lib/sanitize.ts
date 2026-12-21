/**
 * Rensing av tekst før den lagres.
 *
 * Alt som kommer fra et skjema er tekst noen har skrevet, og kan inneholde
 * HTML, kontrolltegn eller være enormt. Feltene som er Markdown får beholde
 * linjeskift og Markdown-tegn (`cleanMarkdown`), mens de øvrige feltene er
 * enkle tekstfelt (`cleanText`).
 *
 * Dette er første forsvarslinje. Den andre er at Markdown-viseren aldri tolker
 * HTML (se src/components/MarkdownView.tsx), og at e-postmaler bygger HTML med
 * `escapeHtml`.
 */

/** Lengdegrensene vi bruker, så feltene ikke kan fylles med vilkårlig mye tekst. */
export const LIMITS = {
  /** Navn på ting: enheter, roller, steder. */
  short: 120,
  /** Titler på oppdrag, kunder og maler. */
  title: 200,
  /** Adresser, telefonnumre, e-post, serienumre. */
  line: 500,
  /** Notater og kommentarer skrevet som ren tekst. */
  text: 2000,
  /** Beskrivelser og rapportnotater, som kan inneholde Markdown. */
  markdown: 20000,
} as const;

/** Kontrolltegn utenom tab, linjeskift og vognretur – og retningsstyring. */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g;

/** Fjerner HTML-kommentarer med en lineær skanning (ingen regex-backtracking). */
function stripHtmlComments(value: string): string {
  let result = value;
  let start = result.indexOf("<!--");
  while (start !== -1) {
    const end = result.indexOf("-->", start + 4);
    if (end === -1) return result.slice(0, start);
    result = result.slice(0, start) + result.slice(end + 3);
    start = result.indexOf("<!--", start);
  }
  return result;
}

/** Fjerner script/style-elementer med innhold, også nøstede varianter. */
function stripDangerousElements(value: string): string {
  let result = value;
  for (const tag of ["script", "style"]) {
    let searchFrom = 0;
    while (searchFrom < result.length) {
      const lower = result.toLowerCase();
      const start = lower.indexOf(`<${tag}`, searchFrom);
      if (start === -1) break;
      const boundary = lower[start + tag.length + 1] ?? "";
      if (boundary && !/[\s/>]/.test(boundary)) {
        searchFrom = start + 1;
        continue;
      }
      const openEnd = result.indexOf(">", start + tag.length + 1);
      if (openEnd === -1) return result.slice(0, start);
      const closeStart = lower.indexOf(`</${tag}`, openEnd + 1);
      if (closeStart === -1) return result.slice(0, start);
      const closeEnd = result.indexOf(">", closeStart + tag.length + 2);
      if (closeEnd === -1) return result.slice(0, start);
      result = result.slice(0, start) + result.slice(closeEnd + 1);
      searchFrom = start;
    }
  }
  return result;
}

/** Fjerner HTML-tagger med en enkel lineær skanning. */
function stripHtmlTags(value: string): string {
  let output = "";
  let index = 0;
  while (index < value.length) {
    if (value[index] === "<") {
      const next = value[index + 1] ?? "";
      if (next === "/" || /[a-zA-Z]/.test(next)) {
        const end = value.indexOf(">", index + 1);
        if (end !== -1) {
          index = end + 1;
          continue;
        }
      }
    }
    output += value[index];
    index += 1;
  }
  return output;
}

const asString = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
};

/** Fjerner HTML og kontrolltegn. Beholder linjeskift hvis `multiline`. */
function strip(value: unknown, multiline: boolean): string {
  // Begrens råinputen før sanitering, slik at svært store felt ikke kan bruke
  // unødvendig mye CPU. Feltene kappes uansett til LIMITS etterpå.
  const raw = asString(value).slice(0, 100000);
  let text = raw;
  let previous = "";
  do {
    previous = text;
    text = stripHtmlComments(text);
    text = stripDangerousElements(text);
    text = stripHtmlTags(text);
  } while (text !== previous);
  text = text.replace(CONTROL_CHARS, "");
  const normalized = text.replace(/\r\n?/g, "\n");
  return multiline ? normalized : normalized.replace(/\s+/g, " ");
}

const cut = (value: string, maxLength: number) => (value.length > maxLength ? value.slice(0, maxLength).trim() : value);

/**
 * Ren tekst: HTML og kontrolltegn fjernes, og alt avsluttes med `trim`.
 * Standard er én linje – sett `multiline: true` for felt med linjeskift.
 */
export function cleanText(
  value: unknown,
  options: { maxLength?: number; multiline?: boolean } = {},
): string {
  const maxLength = options.maxLength ?? LIMITS.text;
  return cut(strip(value, options.multiline ?? false).trim(), maxLength);
}

/**
 * Markdown: beholder linjeskift og formatering, men fjerner rå HTML – viseren
 * tolker ikke HTML uansett, og da er det greiere å ikke lagre den.
 */
export function cleanMarkdown(value: unknown, options: { maxLength?: number } = {}): string {
  const maxLength = options.maxLength ?? LIMITS.markdown;
  return cut(
    strip(value, true)
      // Unødvendig mange tomme linjer gjør rapporten uleselig.
      .replace(/\n{4,}/g, "\n\n\n")
      .trim(),
    maxLength,
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** E-post: små bokstaver, uten mellomrom. Ugyldig adresse blir tom tekst. */
export function cleanEmail(value: unknown): string {
  const email = strip(value, false).trim().toLowerCase().replace(/\s/g, "");
  if (email.length === 0) return "";
  return EMAIL.test(email) ? cut(email, 254) : "";
}

/** Telefonnummer: beholder sifre og vanlige skilletegn. */
export function cleanPhone(value: unknown): string {
  const phone = strip(value, false)
    .replace(/[^\d+\s().-]/g, "")
    .trim();
  return cut(phone, 40);
}

/**
 * Lenke: bare http(s) eller en sti i appen. Alt annet (som `javascript:`)
 * blir tom tekst.
 */
export function cleanUrl(value: unknown): string {
  const url = strip(value, false).trim();
  if (url.length === 0) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("/")) return cut(url, LIMITS.line);
  return "";
}

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Fargekode for kundens profil (`brandColor`, `primaryColor`). Ugyldig verdi
 * blir tom, og kalleren bruker da standardfargen.
 */
export function cleanColor(value: unknown, fallback = ""): string {
  const color = strip(value, false).trim();
  return HEX_COLOR.test(color) ? color.toLowerCase() : fallback;
}

/** Statusene et oppdrag kan ha (samme som WorkStatus i schema.prisma). */
export const WORK_STATUSES = [
  "PLANNED",
  "IN_PROGRESS",
  "WAITING",
  "COMPLETED",
  "PENDING",
  "CANCELLED",
  "OPEN",
] as const;

/** Oppdragsstatus fra et skjema. Ukjent status blir tom tekst. */
export function cleanStatus(value: unknown): (typeof WORK_STATUSES)[number] | "" {
  const status = strip(value, false).trim().toUpperCase();
  return (WORK_STATUSES as readonly string[]).includes(status)
    ? (status as (typeof WORK_STATUSES)[number])
    : "";
}

/** Sikker visning av tekst i HTML vi bygger selv (e-postmaler). */
export function escapeHtml(value: unknown): string {
  return asString(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const DATA_IMAGE = /^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z\d+/=\s]+$/i;
/**
 * Signaturer tegnes på skjermen og lagres som et bilde i teksten
 * (`data:image/png;base64,…`). Her godtar vi bare ekte bildedata, og bare opp
 * til en størrelse som er rimelig for en underskrift.
 */
export function cleanDataImage(value: unknown, maxLength = 3_000_000): string {
  const url = asString(value).trim();
  if (url.length === 0 || url.length > maxLength) return "";
  return DATA_IMAGE.test(url) ? url : "";
}
