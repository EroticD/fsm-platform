import { describe, expect, it } from "vitest";
import nb from "../../messages/fragments/audit-p2.nb.json";
import en from "../../messages/fragments/audit-p2.en.json";
import pl from "../../messages/fragments/audit-p2.pl.json";
import de from "../../messages/fragments/audit-p2.de.json";
import { describeAuditAction } from "./audit-actions";

const fragments = { nb, en, pl, de } as const;
type Locale = keyof typeof fragments;

function getMessage(locale: Locale, key: string): unknown {
  let current: unknown = fragments[locale];
  for (const part of key.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Speiler next-intl for enkle `{param}`-nøkler i audit-p2-fragmentene. */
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

function keyPaths(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([key, child]) =>
      keyPaths(child, prefix ? `${prefix}.${key}` : key),
    )
    .sort();
}

describe("revisjonshandlinger del 2 (audit-p2)", () => {
  const cases: Array<{ stored: string; nb: string; en: string }> = [
    // FLD-02
    {
      stored: "Auto-lukket oppdrag: Service VVS",
      nb: "Auto-lukket oppdrag: Service VVS",
      en: "Auto-closed work order: Service VVS",
    },
    // BI-01
    {
      stored: "Opprettet rapportdefinisjon «Månedsrapport»",
      nb: "Opprettet rapportdefinisjon «Månedsrapport»",
      en: "Created report definition «Månedsrapport»",
    },
    {
      stored: "Oppdaterte rapportdefinisjon «Månedsrapport»",
      nb: "Oppdaterte rapportdefinisjon «Månedsrapport»",
      en: "Updated report definition «Månedsrapport»",
    },
    {
      stored: "Slettet rapportdefinisjon «Månedsrapport»",
      nb: "Slettet rapportdefinisjon «Månedsrapport»",
      en: "Deleted report definition «Månedsrapport»",
    },
    {
      stored:
        "Eksporterte rapport «Månedsrapport» som PDF for 2026-01-01–2026-01-31",
      nb: "Eksporterte rapport «Månedsrapport» som PDF for 2026-01-01–2026-01-31",
      en: "Exported report «Månedsrapport» as PDF for 2026-01-01–2026-01-31",
    },
    {
      stored: "Eksporterte rapport «Uten navn» som CSV for 2026-01-01–2026-01-31",
      nb: "Eksporterte rapport «Uten navn» som CSV for 2026-01-01–2026-01-31",
      en: "Exported report «Untitled» as CSV for 2026-01-01–2026-01-31",
    },
    // REV-03
    {
      stored: "Opprettet prisbok: Prisbok 2026",
      nb: "Opprettet prisbok: Prisbok 2026",
      en: "Created price book: Prisbok 2026",
    },
    {
      stored: "Oppdaterte prisbok: Prisbok 2026",
      nb: "Oppdaterte prisbok: Prisbok 2026",
      en: "Updated price book: Prisbok 2026",
    },
    {
      stored: "Publiserte prisbok: Prisbok 2026",
      nb: "Publiserte prisbok: Prisbok 2026",
      en: "Published price book: Prisbok 2026",
    },
    {
      stored: "Avpubliserte prisbok: Prisbok 2026",
      nb: "Avpubliserte prisbok: Prisbok 2026",
      en: "Unpublished price book: Prisbok 2026",
    },
    {
      stored: "Slettet prisbok: Prisbok 2026",
      nb: "Slettet prisbok: Prisbok 2026",
      en: "Deleted price book: Prisbok 2026",
    },
    {
      stored: "La til prisboklinje Varmepumpe (GOOD) i Prisbok 2026",
      nb: "La til prisboklinje Varmepumpe (GOOD) i Prisbok 2026",
      en: "Added price book item Varmepumpe (GOOD) to Prisbok 2026",
    },
    {
      stored: "Oppdaterte prisboklinje Varmepumpe (BETTER) i Prisbok 2026",
      nb: "Oppdaterte prisboklinje Varmepumpe (BETTER) i Prisbok 2026",
      en: "Updated price book item Varmepumpe (BETTER) in Prisbok 2026",
    },
    {
      stored: "Fjernet prisboklinje Varmepumpe (BEST) fra Prisbok 2026",
      nb: "Fjernet prisboklinje Varmepumpe (BEST) fra Prisbok 2026",
      en: "Removed price book item Varmepumpe (BEST) from Prisbok 2026",
    },
    {
      stored: "La til prisbok Prisbok 2026 (BEST) i tilbudet Tilbud 1",
      nb: "La til prisbok Prisbok 2026 (BEST) i tilbudet Tilbud 1",
      en: "Added price book Prisbok 2026 (BEST) to quote Tilbud 1",
    },
    {
      stored: "La til prisbok Prisbok 2026 i tilbudet Tilbud 1",
      nb: "La til prisbok Prisbok 2026 i tilbudet Tilbud 1",
      en: "Added price book Prisbok 2026 to quote Tilbud 1",
    },
    // INV-01
    {
      stored: "Opprettet leverandørfaktura 2026-001",
      nb: "Opprettet leverandørfaktura 2026-001",
      en: "Created supplier invoice 2026-001",
    },
    {
      stored: "Endret leverandørfaktura 2026-001",
      nb: "Endret leverandørfaktura 2026-001",
      en: "Updated supplier invoice 2026-001",
    },
    {
      stored: "Matchet leverandørfaktura 2026-001: MATCHED",
      nb: "Matchet leverandørfaktura 2026-001: Matchet",
      en: "Matched supplier invoice 2026-001: Matched",
    },
    {
      stored: "Matchet leverandørfaktura 2026-001: DISPUTED",
      nb: "Matchet leverandørfaktura 2026-001: Omstridt",
      en: "Matched supplier invoice 2026-001: Disputed",
    },
    {
      stored: "Endret status på leverandørfaktura 2026-001 til APPROVED",
      nb: "Endret status på leverandørfaktura 2026-001 til Godkjent",
      en: "Changed status of supplier invoice 2026-001 to Approved",
    },
    {
      stored: "Krediterte leverandørfaktura 2026-001 via retur R-100",
      nb: "Krediterte leverandørfaktura 2026-001 via retur R-100",
      en: "Credited supplier invoice 2026-001 via return R-100",
    },
    {
      stored: "Opprettet retur R-100",
      nb: "Opprettet retur R-100",
      en: "Created return R-100",
    },
    {
      stored: "Sendte retur R-100",
      nb: "Sendte retur R-100",
      en: "Sent return R-100",
    },
    {
      stored: "Kansellerte retur R-100",
      nb: "Kansellerte retur R-100",
      en: "Cancelled return R-100",
    },
    {
      stored: "Krediterte retur R-100",
      nb: "Krediterte retur R-100",
      en: "Credited return R-100",
    },
    {
      stored: "Sendte innkjøpsordre PO-1001 via EMAIL",
      nb: "Sendte innkjøpsordre PO-1001 via EMAIL",
      en: "Sent purchase order PO-1001 via EMAIL",
    },
    {
      stored: "Lastet ned utsending for PO-1001 (csv)",
      nb: "Lastet ned utsending for PO-1001 (csv)",
      en: "Downloaded dispatch for PO-1001 (csv)",
    },
    {
      stored: "Opprettet etterfyllingsregel for SKU-1 Filter",
      nb: "Opprettet etterfyllingsregel for SKU-1 Filter",
      en: "Created reorder rule for SKU-1 Filter",
    },
    {
      stored: "Endret etterfyllingsregel for SKU-1 Filter",
      nb: "Endret etterfyllingsregel for SKU-1 Filter",
      en: "Updated reorder rule for SKU-1 Filter",
    },
    {
      stored: "Slettet etterfyllingsregel for SKU-1 Filter",
      nb: "Slettet etterfyllingsregel for SKU-1 Filter",
      en: "Deleted reorder rule for SKU-1 Filter",
    },
    {
      stored: "Etterfylling opprettet innkjøpsordre PO-1002",
      nb: "Etterfylling opprettet innkjøpsordre PO-1002",
      en: "Reorder created purchase order PO-1002",
    },
    {
      stored: "Utløste etterfylling for SKU-1 Filter",
      nb: "Utløste etterfylling for SKU-1 Filter",
      en: "Triggered reorder for SKU-1 Filter",
    },
    // PLAT-11
    {
      stored: "Slått på vedlikeholdsmodus",
      nb: "Slått på vedlikeholdsmodus",
      en: "Enabled maintenance mode",
    },
    {
      stored: "Slått av vedlikeholdsmodus",
      nb: "Slått av vedlikeholdsmodus",
      en: "Disabled maintenance mode",
    },
    // XFER-01
    {
      stored: "Startet kundeeksport for 2 kunder",
      nb: "Startet kundeeksport for 2 kunder",
      en: "Started customer export for 2 customers",
    },
    {
      stored: "Bygde kundeeksport for 2 kunder",
      nb: "Bygde kundeeksport for 2 kunder",
      en: "Built customer export for 2 customers",
    },
    {
      stored: "Kundeeksport feilet",
      nb: "Kundeeksport feilet",
      en: "Customer export failed",
    },
    {
      stored: "Lastet ned eksportnøkkel: abc123def456",
      nb: "Lastet ned eksportnøkkel: abc123def456",
      en: "Downloaded export key: abc123def456",
    },
    {
      stored: "Kunne ikke dekryptere importpakke",
      nb: "Kunne ikke dekryptere importpakke",
      en: "Could not decrypt import package",
    },
    {
      stored: "Dekrypterte importpakke",
      nb: "Dekrypterte importpakke",
      en: "Decrypted import package",
    },
  ];

  it("oversetter alle nye handlinger til norsk og engelsk", () => {
    for (const item of cases) {
      expect(
        describeAuditAction(item.stored, translatorFor("nb")),
        `nb: ${item.stored}`,
      ).toBe(item.nb);
      expect(
        describeAuditAction(item.stored, translatorFor("en")),
        `en: ${item.stored}`,
      ).toBe(item.en);
    }
  });

  it("har oversettelse på polsk og tysk for alle nye handlinger", () => {
    for (const item of cases) {
      for (const locale of ["pl", "de"] as const) {
        const translated = describeAuditAction(
          item.stored,
          translatorFor(locale),
        );
        expect(translated, `${locale}: ${item.stored}`).not.toBeNull();
        expect(translated, `${locale}: ${item.stored}`).not.toBe(item.stored);
      }
    }
  });

  it("har samme nøkkelstruktur i alle fire språkfragmenter", () => {
    const baseKeys = keyPaths(fragments.nb);
    for (const locale of ["en", "pl", "de"] as const) {
      expect(keyPaths(fragments[locale]), locale).toEqual(baseKeys);
    }
  });

  it("lar ukjente handlinger falle tilbake til lagret tekst", () => {
    const stored = "En helt egen handling fra fremtiden";
    for (const locale of ["nb", "en", "pl", "de"] as const) {
      expect(describeAuditAction(stored, translatorFor(locale))).toBeNull();
      expect(
        describeAuditAction(stored, translatorFor(locale)) ?? stored,
      ).toBe(stored);
    }
  });
});
