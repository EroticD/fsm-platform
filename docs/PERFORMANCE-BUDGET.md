# Performance-budsjett og skjermbildemanifest

Dette dokumentet beskriver de to statiske kvalitetssjekkene som ble lagt til
for PLAT-12: et performance-budsjett for produksjonsbygget og et manifest for
alle skjermbildene i repoet. Begge sjekkene kjører i CI og feiler ved regresjon.

## Performance-budsjett

Budsjettet måles mot et ferdig Next.js-bygg (`.next/`) og omfatter ukomprimert
klientkode. Tallene under er målt med `node scripts/verify-performance-budget.mjs`
på et lokalt bygg av 2026-12-18 (Next.js 16.4.6, Turbopack).

| Metrikk | Målt | Budsjett | Margin |
| --- | ---: | ---: | ---: |
| Største klientchunk | 1 175 122 B (1,12 MiB) | 1 400 000 B (1,34 MiB) | 16,1 % |
| Total klient-JS | 4 274 319 B (4,08 MiB) | 5 200 000 B (4,96 MiB) | 17,8 % |
| Total CSS | 164 921 B (161,1 kB) | 210 000 B (205,1 kB) | 21,5 % |
| Største First Load JS per rute | 2 064 469 B (1,97 MiB) | 2 500 000 B (2,38 MiB) | 17,4 % |

Ruten med størst First Load JS er `/mine-oppdrag/[id]/skjema/[templateId]`.
Budsjettet har omtrent 16–22 % margin til dagens bygg, slik at vanlige endringer
ikke slår ut, mens en reell regresjon (for eksempel en tung avhengighet i en
del av klientbundelen) stopper CI.

### Hva måles

Skriptet `scripts/verify-performance-budget.mjs` bruker bare Node og leser
byggfiler:

- **Største klientchunk**: største `.js`-fil under `.next/static/` (rekursivt).
- **Total klient-JS**: summen av alle `.js`-filer under `.next/static/`.
- **Total CSS**: summen av alle `.css`-filer under `.next/static/`.
- **Største First Load JS per rute**: høyeste verdi i
  `.next/diagnostics/route-bundle-stats.json`, som Next.js 16 skriver etter
  bygg. Dersom filen mangler, faller skriptet tilbake til å summere chunkene
  fra `build-manifest.json` (`rootMainFiles`) og hver rutes
  `*_client-reference-manifest.js`. Serverchunker under `.next/server/` er ikke
  med.

Størrelsene er ukomprimert byggvolum, ikke gzip/brotli-overføring. Det gjør
målingen deterministisk og uavhengig av komprimeringsbibliotek, men den sier
ikke alene noe om LCP eller kjøretidsytelse. Lighthouse-tilgjengelighet kjøres
fortsatt i `a11y`-jobben; funksjonell ytelse måles med E2E og manuell testing.

### Kjøre lokalt

```bash
npm run build
node scripts/verify-performance-budget.mjs
# mot en annen byggemappe:
node scripts/verify-performance-budget.mjs --dist .next
```

Skriptet skriver en tabell med målt verdi, budsjett, margin og status, pluss
topp 10 ruter etter First Load JS. Exitkode 1 betyr at budsjettet er
overskredet eller at bygget mangler. I CI ligger steget **Sjekk
performance-budsjett** i `quality`-jobben rett etter `npm run build`.

### Oppdatere budsjettet

Budsjettkonstantene ligger i `BUDGETS` øverst i
`scripts/verify-performance-budget.mjs`. Rutinen ved en bevisst endring er:

1. Bygg på nytt med `npm run build` og kjør skriptet for å få ferske tall.
2. Vurder om økningen kan unngås med kode splitting, lazy lasting eller ved å
   flytte logikk til serveren. Ikke hev budsjettet for å skjule en regresjon.
3. Oppdater `BUDGETS` og tabellen over med nye tall, dato og en kort
   begrunnelse i commit-meldingen. Behold en margin på omtrent 15–20 %.
4. Kjør `node scripts/verify-performance-budget.mjs` og
   `node --test scripts/tests/test-performance-budget.test.mjs`.

Testene bruker midlertidige byggfragmenter og verifiserer både godkjent bygg,
overskredet chunk, overskredet rute, fallback uten
`route-bundle-stats.json` og manglende bygg.

## Skjermbildemanifest

Alle skjermbilder under `screenshots/` (PNG, JPEG og WebP) er oppført i
`screenshots/manifest.json`. Hver oppføring inneholder:

| Felt | Beskrivelse |
| --- | --- |
| `file` | Repo-relativ sti, for eksempel `screenshots/pages/desktop/oppdrag.jpg` |
| `width`, `height` | Pixels dimensjoner lest fra filhodet |
| `bytes` | Filstørrelse i bytes |
| `sha256` | SHA-256 av hele filen |
| `locale` | `nb-NO` eller `en-US` (engelsk README/manual) |
| `role` | `public`, `admin`, `technician`, `customer` eller `unknown` |
| `viewport` | `desktop` eller `mobile` |

Roller og viewport hentes fra `screenshots/pages/manifest.json` og
`screenshots/manual/manifest.json` når de finnes, og utledes ellers fra
filnavnet (for eksempel `13-mobil-oppdrag.png` → `technician`,
`14-kundeportal.png` → `customer`). Lokale utledes fra katalogen: `screenshots/en/`
er `en-US`, resten er `nb-NO`. Manuelle fokusbilder er fanget med norsk
grensesnitt og er derfor `nb-NO` selv om de også brukes i den engelske
manualen.

### Generere og verifisere

```bash
# Generer/oppdater manifestet etter nye eller endrede skjermbilder:
node scripts/verify-screenshot-manifest.mjs --update

# Verifiser at manifestet dekker alle bildene og at dimensjoner/hash stemmer:
node scripts/verify-screenshot-manifest.mjs
```

Verifiseringen feiler med tydelig liste dersom:

- `screenshots/manifest.json` mangler eller ikke kan leses,
- et bilde i manifestet mangler på disk,
- bredde, høyde, bytes eller `sha256` avviker fra filen,
- et bilde under `screenshots/` ikke er oppført i manifestet,
- en oppføring mangler eller har ugyldig `locale`/`role`.

Skriptet bruker bare Node-standardbiblioteket: PNG-, JPEG- og WebP-dimensjoner
leses fra filhodet og hash regnes med `node:crypto`. Det trenger verken
Playwright, `sharp` eller `npm ci`, og CI-jobben `screenshots` kjører derfor
bare checkout, Node og verifiseringsskriptet.

`capture-screenshots.mjs` og `capture-all-screenshots.mjs` oppdaterer
`screenshots/manifest.json` automatisk etter vellykket fangst. Etter manuell
fokusfangst (`capture-manual-screenshots.mjs`) eller manuell redigering av
bilder må `--update` kjøres. Eksisterende `locale`/`role` bevares ved oppdatering,
slik at en korrigering av et nytt bilde ikke overskrives.

### Oppdateringsrutine

1. Ta nye skjermbilder med riktig skript.
2. Kjør `node scripts/verify-screenshot-manifest.mjs --update`.
3. Se gjennom diffen i `screenshots/manifest.json`. Nye bilder får utledet
   `locale`/`role`; rett opp hvis et bilde havner i feil kategori (typisk
   `unknown`), og kjør `--update` på nytt for å bevare korreksjonen.
4. Kjør `node scripts/verify-screenshot-manifest.mjs` og
   `node --test scripts/tests/test-screenshot-manifest.test.mjs`.

Testene dekker generering, locale/rolle-utledning, endret hash, feil
dimensjoner, manglende fil, udekket bilde og manglende manifest.
