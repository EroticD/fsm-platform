import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import { describeAuditAction } from "./audit-actions";

const translate = (key: string, values?: Record<string, string | number>) =>
  values ? `${key}:${JSON.stringify(values)}` : key;

type Locale = keyof typeof messages;

function getMessage(locale: Locale, key: string): unknown {
  let current: unknown = messages[locale].common;
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Speiler next-intl for enkle `{param}`-nøkler, slik at testen ser faktisk tekst. */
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

describe("describeAuditAction", () => {
  it("oversetter lagrede oppdragshendelser via stabile nøkler", () => {
    expect(
      describeAuditAction(
        "Kontoret opprettet nytt oppdrag: Service",
        translate,
      ),
    ).toBe(
      'auditActions.workOrder.created:{"title":"Service"}',
    );
  });

  it("oversetter nye bruker- og dokumenthendelser", () => {
    expect(
      describeAuditAction("Opprettet bruker: Kari (Montør)", translate),
    ).toBe(
      'auditActions.users.created:{"name":"Kari","role":"Montør"}',
    );
    expect(
      describeAuditAction(
        "Flyttet dokumentet «Manual» til mappen Drift",
        translate,
      ),
    ).toBe(
      'auditActions.documents.movedToFolder:{"title":"Manual","folder":"Drift"}',
    );
  });

  it("oversetter 2FA-hendelser", () => {
    expect(
      describeAuditAction("Slå på to-trinns verifisering", translate),
    ).toBe("auditActions.security.twoFactorEnabled");
  });

  it("returnerer null for ukjente, eldre handlinger", () => {
    expect(describeAuditAction("En helt egen handling", translate)).toBeNull();
    expect(describeAuditAction("", translate)).toBeNull();
  });
});

describe("describeAuditAction – eksporter", () => {
  const cases = [
    {
      stored: "Eksporterte 3 fakturaer som CSV",
      nb: "Eksporterte 3 fakturaer som CSV",
      en: "Exported 3 invoices as CSV",
    },
    {
      stored: "Eksporterte egne oppdrag (12 rader) etter innsynsrett",
      nb: "Eksporterte egne oppdrag (12 rader) etter innsynsrett",
      en: "Exported own work orders (12 rows) under the right of access",
    },
    {
      stored:
        "Eksporterte bevispakke for oppdraget «Service» (4 filer, 2 manglende)",
      nb: "Eksporterte bevispakke for oppdraget «Service» (4 filer, 2 manglende)",
      en: "Exported evidence package for the work order «Service» (4 files, 2 missing)",
    },
    {
      stored: "Eksporterte 5 revisjonslogger som ZIP-arkiv",
      nb: "Eksporterte 5 revisjonslogger som ZIP-arkiv",
      en: "Exported 5 audit log entries as a ZIP archive",
    },
    {
      stored: "Eksporterte lønnsomhetsrapport for 2026-01-01–2026-01-31",
      nb: "Eksporterte lønnsomhetsrapport for 2026-01-01–2026-01-31",
      en: "Exported profitability report for 2026-01-01–2026-01-31",
    },
    {
      stored: "Eksporterte lønnsgrunnlag 2026-01-01–2026-01-31",
      nb: "Eksporterte lønnsgrunnlag 2026-01-01–2026-01-31",
      en: "Exported payroll basis 2026-01-01–2026-01-31",
    },
  ] as const;

  it("oversetter eksporthandlinger på norsk og engelsk", () => {
    for (const locale of ["nb", "en"] as const) {
      const t = translatorFor(locale);
      for (const testCase of cases) {
        expect(
          describeAuditAction(testCase.stored, t),
          `${locale}: ${testCase.stored}`,
        ).toBe(testCase[locale]);
      }
    }
  });

  it("beholder kundepakke-eksporten som egen regel", () => {
    expect(
      describeAuditAction(
        "Eksporterte kundepakke: abc123def456",
        translatorFor("en"),
      ),
    ).toBe("Exported customer package abc123def456");
  });

  it("lar ukjente eksporthandlinger falle tilbake til lagret tekst", () => {
    const stored = "Eksporterte 3 fakturaer som PDF";
    expect(describeAuditAction(stored, translatorFor("en"))).toBeNull();
    expect(describeAuditAction(stored, translatorFor("en")) ?? stored).toBe(
      stored,
    );
  });
});
