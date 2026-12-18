import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import { describeAuditAction } from "./audit-actions";

type Locale = keyof typeof messages;

function getMessage(locale: Locale, key: string): unknown {
  let current: unknown = messages[locale].common;
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function translatorFor(locale: Locale) {
  return (key: string, values?: Record<string, string | number>) => {
    const message = getMessage(locale, key);
    if (typeof message !== "string") {
      throw new Error(`Mangler i18n-nøkkel ${locale}:${key}`);
    }
    if (!values) return message;
    return message.replace(/\{(\w+)\}/g, (_, name: string) =>
      name in values ? String(values[name]) : `{${name}}`,
    );
  };
}

describe("masseoperasjoner i revisjonsloggen", () => {
  it("oversetter lagrede masseoperasjonshandlinger til norsk og engelsk", () => {
    const cases: Array<{ stored: string; nb: string; en: string }> = [
      {
        stored: "Masseoperasjon: arkiverte kunden «Kunde AS»",
        nb: "Masseoperasjon: arkiverte kunden «Kunde AS»",
        en: "Bulk operation: archived customer «Kunde AS»",
      },
      {
        stored: "Masseoperasjon: tildelte Kari som ansvarlig for kunden «Kunde AS»",
        nb: "Masseoperasjon: tildelte Kari som ansvarlig for kunden «Kunde AS»",
        en: "Bulk operation: assigned Kari as responsible for customer «Kunde AS»",
      },
      {
        stored:
          "Masseoperasjon: endret status på utstyret «Pumpe» til OUT_OF_SERVICE",
        nb: "Masseoperasjon: endret status på utstyret «Pumpe» til Ute av drift",
        en: "Bulk operation: changed status of equipment «Pumpe» to Out of service",
      },
      {
        stored: "Masseoperasjon: endret prioritet på utstyret «Pumpe» til 1",
        nb: "Masseoperasjon: endret prioritet på utstyret «Pumpe» til Kritisk",
        en: "Bulk operation: changed priority of equipment «Pumpe» to Critical",
      },
      {
        stored: "Masseoperasjon: tildelte Kari som montør på oppdraget «Service»",
        nb: "Masseoperasjon: tildelte Kari som montør på oppdraget «Service»",
        en: "Bulk operation: assigned Kari as technician on work order «Service»",
      },
      {
        stored:
          "Masseoperasjon: la til tags på oppdraget «Service»: service, vip",
        nb: "Masseoperasjon: la til tags på oppdraget «Service»: service, vip",
        en: "Bulk operation: added tags to work order «Service»: service, vip",
      },
      {
        stored:
          "Masseoperasjon: endret status på oppdraget «Service» til IN_PROGRESS",
        nb: "Masseoperasjon: endret status på oppdraget «Service» til Påbegynt",
        en: "Bulk operation: changed status of work order «Service» to In progress",
      },
      {
        stored:
          "Masseoperasjon avvist for oppdrag «Service»: legal_hold",
        nb: "Masseoperasjon avvist for oppdrag «Service»: bevaringsplikt",
        en: "Bulk operation denied for work order «Service»: legal hold",
      },
    ];

    for (const item of cases) {
      expect(
        describeAuditAction(item.stored, translatorFor("nb")),
        item.stored,
      ).toBe(item.nb);
      expect(
        describeAuditAction(item.stored, translatorFor("en")),
        item.stored,
      ).toBe(item.en);
    }
  });
});
