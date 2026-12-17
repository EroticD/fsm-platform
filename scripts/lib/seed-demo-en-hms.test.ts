/**
 * Paritetstester for de engelske HMS-malene i demo-seeden.
 *
 * Kjøres med Nodes innebygde testløper:
 *   node --import tsx --test scripts/lib/seed-demo-en-hms.test.ts
 *
 * Testen importerer både den norske originaldefinisjonen (`src/lib/hms.ts`)
 * og den selvstendige engelske kopien. Selve seed-skriptet importerer aldri
 * `src/`, fordi runtime-imaget ikke har `src/` tilgjengelig.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  SEED_DEMO_EN_HMS_TEMPLATES,
  type SeedDemoEnHmsField,
} from "./seed-demo-en-hms";
import { HMS_TEMPLATE_DEFINITIONS } from "../../src/lib/hms";

const NORWEGIAN_CHARS = /[æøåÆØÅ]/;

const NORWEGIAN_WORDS = [
  "sikker",
  "jobb",
  "analyse",
  "tillatelse",
  "varmt",
  "arbeid",
  "risikovurdering",
  "handlingsplan",
  "avvik",
  "melding",
  "vernerunde",
  "sjekkliste",
  "skriftlig",
  "instruks",
  "virksomhet",
  "avdeling",
  "ansvarlig",
  "leder",
  "verneombud",
  "deltaker",
  "signatur",
  "dato",
  "frist",
  "fare",
  "tiltak",
  "konsekvens",
  "sannsynlighet",
  "funnet",
  "funn",
  "åpen",
  "pågår",
  "lukket",
  "lav",
  "middels",
  "høy",
  "utført",
  "utførende",
  "brannvakt",
  "rømning",
  "beredskap",
  "opplæring",
  "verneutstyr",
  "sikkerhet",
  "sikkerhetsdatablad",
  "arbeidsgiver",
  "arbeidsleder",
  "arbeidssted",
  "utstyr",
  "kjemikalier",
  "maskiner",
  "prosjekt",
  "nummer",
  "versjon",
  "revisjon",
  "godkjent",
  "utarbeidet",
  "klokkeslett",
  "varighet",
  "forhold",
  "trinn",
  "hjelm",
  "hørselvern",
  "vernesko",
  "hansker",
  "øyevern",
  "åndedrettsvern",
  "merknader",
  "hensikt",
  "hvor",
  "hvem",
  "hva",
  "hvilke",
  "hvilket",
  "når",
  "slokke",
  "slokkeutstyr",
  "nødnummer",
  "varsling",
  "varslet",
  "bekreftet",
  "avsperret",
  "avsperring",
  "sperring",
  "tilgjengelig",
  "kontrollert",
  "gjennomført",
  "kontroll",
  "sveising",
  "sliping",
  "skjærbrenning",
  "trykkløst",
  "trykkløs",
  "spenningsløst",
  "gassmåling",
  "trykkprøve",
  "arbeidsklær",
  "brannslokker",
  "brannslokkere",
  "brannalarm",
  "rømningsvei",
  "rømningsveier",
];

function assertEnglish(value: string, context: string) {
  assert.equal(
    NORWEGIAN_CHARS.test(value),
    false,
    `${context} inneholder norske tegn: "${value}"`,
  );
  const words = value
    .toLowerCase()
    .split(/[^a-zæøå]+/i)
    .filter(Boolean);
  for (const word of words) {
    assert.equal(
      NORWEGIAN_WORDS.includes(word),
      false,
      `${context} inneholder det norske ordet "${word}": "${value}"`,
    );
  }
}

test("engelske HMS-maler har samme id-er, felter og typer som originalene", () => {
  assert.equal(
    SEED_DEMO_EN_HMS_TEMPLATES.length,
    HMS_TEMPLATE_DEFINITIONS.length,
    "antall HMS-maler må være likt",
  );

  for (const original of HMS_TEMPLATE_DEFINITIONS) {
    const english = SEED_DEMO_EN_HMS_TEMPLATES.find(
      (template) => template.id === original.id,
    );
    assert.ok(english, `mangler engelsk mal for ${original.id}`);
    assert.equal(english.hmsType, original.hmsType, `hmsType for ${original.id}`);
    assert.equal(
      english.fields.length,
      original.fields.length,
      `antall felter for ${original.id}`,
    );

    for (let index = 0; index < original.fields.length; index += 1) {
      const originalField = original.fields[index];
      const context = `${original.id}[${index}] (${originalField.id})`;
      const englishField: SeedDemoEnHmsField | undefined = english.fields[index];
      assert.ok(englishField, `mangler engelsk felt ${context}`);
      assert.equal(englishField.id, originalField.id, `field-id ${context}`);
      assert.equal(englishField.type, originalField.type, `type ${context}`);
      assert.equal(
        englishField.required,
        originalField.required,
        `required ${context}`,
      );
      assert.equal(
        englishField.options?.length,
        originalField.options?.length,
        `options-lengde ${context}`,
      );
    }
  }
});

test("ingen engelske HMS-maler har norske tegn eller kjente norske ord", () => {
  for (const template of SEED_DEMO_EN_HMS_TEMPLATES) {
    for (const [key, value] of Object.entries({
      title: template.title,
      reportName: template.reportName,
      description: template.description,
    })) {
      assertEnglish(value, `${template.id}.${key}`);
    }
    for (const field of template.fields) {
      assertEnglish(field.label, `${template.id}.${field.id}.label`);
      for (const option of field.options ?? []) {
        assertEnglish(option, `${template.id}.${field.id}.option`);
      }
    }
  }
});
