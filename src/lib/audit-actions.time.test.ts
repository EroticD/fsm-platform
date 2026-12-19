import { describe, expect, it } from "vitest";
import nb from "../../messages/fragments/visit-time-controls.nb.json";
import en from "../../messages/fragments/visit-time-controls.en.json";
import { describeAuditAction } from "./audit-actions";

const fragments = { nb, en } as const;
type Locale = keyof typeof fragments;

function getMessage(locale: Locale, key: string): unknown {
  let current: unknown = fragments[locale];
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function translatorFor(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => {
    const message = getMessage(locale, key);
    if (typeof message !== "string") throw new Error(`Mangler ${locale}:${key}`);
    if (!values) return message;
    return message.replace(/\{(\w+)\}/g, (_, name: string) =>
      name in values ? String(values[name]) : `{${name}}`,
    );
  };
}

describe("revisjonshandlinger for tidskontroll", () => {
  const cases: Array<{ stored: string; nb: string; en: string }> = [
    {
      stored: "Pauset reise: Service på pumpe",
      nb: "Pauset reise: «Service på pumpe»",
      en: "Paused travel: “Service på pumpe”",
    },
    {
      stored: "Pauset arbeid: Service på pumpe",
      nb: "Pauset arbeid: «Service på pumpe»",
      en: "Paused work: “Service på pumpe”",
    },
    {
      stored: "Fortsett reise: Service på pumpe",
      nb: "Fortsett reise: «Service på pumpe»",
      en: "Resumed travel: “Service på pumpe”",
    },
    {
      stored: "Fortsett arbeid: Service på pumpe",
      nb: "Fortsett arbeid: «Service på pumpe»",
      en: "Resumed work: “Service på pumpe”",
    },
    {
      stored: "Avbrøt kjøring: Service på pumpe",
      nb: "Avbrøt kjøring: «Service på pumpe»",
      en: "Aborted travel: “Service på pumpe”",
    },
    {
      stored: "Avbrøt tidskontroll: Service på pumpe",
      nb: "Avbrøt tidskontroll: «Service på pumpe»",
      en: "Aborted time tracking: “Service på pumpe”",
    },
    {
      stored: "Startet ny arbeidsøkt: Service på pumpe",
      nb: "Startet ny arbeidsøkt: «Service på pumpe»",
      en: "Started a new work session: “Service på pumpe”",
    },
    {
      stored: "SLA: første respons tilbakestilt",
      nb: "SLA: første respons tilbakestilt",
      en: "SLA: first response reset",
    },
  ];

  for (const c of cases) {
    it(`oversetter «${c.stored}»`, () => {
      expect(describeAuditAction(c.stored, translatorFor("nb"))).toBe(c.nb);
      expect(describeAuditAction(c.stored, translatorFor("en"))).toBe(c.en);
    });
  }

  it("faller tilbake til null for ukjente handlinger", () => {
    expect(describeAuditAction("Noe helt annet", translatorFor("nb"))).toBeNull();
  });
});
