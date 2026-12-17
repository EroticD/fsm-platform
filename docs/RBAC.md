# Feltnivå-RBAC

Status: **v2** – redigerbar matrise, eksplisitte feltnøkler i rettighets-UI og
håndheving i eksport, PDF-er, revisjoner, søk og aggregater (RBAC-01).

## Prinsipp

- **Serveren er autoriteten.** Hver lesetjeneste som returnerer et sensitivt
  felt må kalle redaksjonshjelperen i `src/lib/field-rbac.ts`. Skjuling i UI er
  kosmetikk og regnes ikke som kontroll.
- **Standardmatrisen bevarer dagens tilgang for ADMIN og OFFICE.** Montører,
  kundeportal og `USER` får minste privilegium.
- **Maskering er standard, ikke tomt svar.** E-post og telefon maskeres,
  beløp og signatur-URL-er settes til `null`, og feltet `redactedFields`
  forteller hvorfor. Da kan UI vise en maske uten å gjette (aldri 0 for «skjult»).
- **Ingen automatisk eskalering.** En feltnøkkel kan bare utvide tilgang for
  én bruker eller én rolle. Den kan aldri gi ADMIN eller endre rollen.
- **Lagret matrise virker per forespørsel.** `loadFieldPolicyMatrix()` i
  `src/server/field-policy.ts` leser overstyringen fra `FieldPolicySetting`
  (kort TTL-cache) og faller tilbake til standard ved feil. Alle lesetjenester
  sender matrisen inn i `fieldAccess`/`canSeeField`/`redactRecord`; uten
  argument brukes standardmatrisen, så enhetstester og skript virker uendret.

## Policy-matrise

| Feltgruppe | ADMIN | OFFICE | TECHNICIAN | CUSTOMER | USER |
| --- | --- | --- | --- | --- | --- |
| `customerContact` – e-post, telefon | Full | Full | Full | Full (egen kunde) | Full |
| `billingAmounts` – faktura- og betalingsbeløp | Full | Full | Maskert | Egne | Maskert |
| `reportSignatures` – rapportens signaturbilder | Full | Full | Full | Egne | Maskert |
| `payrollAmounts` – lønn, kjøretur og utlegg | Full | Full | Egne | Maskert | Maskert |

`customerContact` er bevisst ikke maskert for interne roller: kontaktopplysninger
er nødvendig arbeidsinformasjon, og kundeportalen er scopet til egen kunde i
spørringene. Det var et tidligere dokumentavvik at tabellen viste «Maskert» for
TECHNICIAN/USER; koden og denne tabellen er nå like.

«Egne» betyr at `ownerId` eller `customerId` må matche aktøren. En montør ser
egne reiseregninger og utlegg, men ikke kollegenes. Kundeportalen ser egne
fakturabeløp og egen kontaktinfo, men ingen interne beløp eller signaturer.

### Endre matrisen

Innstillinger → Roller viser den redigerbare matrisen
(`FieldPolicyMatrix` → `FieldPolicyMatrixEditor`). Lagring går gjennom
`saveFieldPolicyAction` → `saveFieldPolicyMatrix`, krever aktiv aktør med
`settings.manage` (eller ADMIN), normaliseres og auditeres med
`settings.fieldPolicy.updated` (bare endrede grupper i `before`/`after`).

Guardrails i `normalizeFieldPolicyMatrix` (`src/lib/field-policy.ts`):

- Verdier er `full`, `own` eller `none`. Ukjente grupper/roller/verdier
  faller tilbake til standard.
- **ADMIN er alltid `full`** for alle grupper; kan ikke låses ute.
- **CUSTOMER og USER kan aldri heves over standardnivået** for gruppen
  (`customerContact` beholder `full`; de øvrige har tak `own` eller `none`).
  De kan strammes til lavere nivå.

### Felter per gruppe

| Gruppe | Felter som maskeres |
| --- | --- |
| `customerContact` | `email`, `phone`, `contactEmail`, `contactPhone`, `customerEmail`, `customerPhone` |
| `billingAmounts` | `subtotal`, `vatTotal`, `total`, `paidTotal`, `creditedTotal`, `outstanding`, `amount`, `unitPrice`, `lineTotal`, `lineVat`, `vatAmount`, `pendingAmount`, `approvedAmount`, `mileageAmount`, `expenseAmount`, `expenseVat` |
| `reportSignatures` | `technicianSignatureUrl`, `customerSignatureUrl`, `signatureUrl` |
| `payrollAmounts` | `amount`, `vatAmount`, `rate`, `pendingAmount`, `approvedAmount`, `mileageAmount`, `expenseAmount`, `expenseVat` |

Kontaktpersonens **navn** og kundens adresse er ikke en del av
`customerContact`; de er nødvendige for å utføre oppdraget. Rapportenes
`technicianName`/`customerName` beholdes av samme grunn, mens selve
signaturbildet er skjult.

### Signaturer – tekniker og kunde

`reportSignatures` er én gruppe for både teknisk og kundens signatur. Montøren
ser begge fordi de signerer og fullfører rapporten på enheten (eierbeslutning
2026-12-17). Skal en kunde eller rolle skjules for kundens signatur senere, må
gruppen splittes i `technicianSignature` og `customerSignature` med egne
nøkler og matrisekolonner.

## Eksplisitt tildeling

En administrator kan gi ett felt til én bruker eller én rolle med nøkkelen i
rettighetslisten. Nøklene vises nå som egne avkrysninger under «Feltnivå» i
rolle- og brukeradministrasjonen, og filtreres ikke lenger bort av
`cleanPermissions`:

```text
fields.customerContact
fields.billingAmounts
fields.reportSignatures
fields.payrollAmounts
```

Nøkkelen utvider tilgang til hele feltgruppen for den aktøren, også fra `none`
i matrisen, men aldri for inaktive kontoer. Den inngår ikke i noen rolles
standardrettigheter; den må gis eksplisitt.

## Hvor det håndheves

| Flate | Tjeneste/fil | Kontroll |
| --- | --- | --- |
| Kundekort | `src/server/customers.ts` | Kunde, kontakter og portalbrukere redigeres før retur |
| REST-kunder | `src/app/api/v1/customers/**` | Samme feltkart i liste og detalj |
| Søk | `src/lib/search.ts` | Kunde- og kontakttreff maskeres; matrise sendes fra `/api/search` og `/sok` |
| Faktura | `src/server/invoices.ts` | Liste, detalj, portal og CSV-eksport (CSV per rad med eier/kunde) |
| Rapporter (JSON) | `src/app/api/v1/reports/[id]/route.ts` | Signatur-URL-er fjernes uten tilgang |
| Rapport-PDF | `src/server/reports.ts`, `report-pdf.ts`, `report-pdf-store.ts` | Maskert rendering når `reportSignatures` mangler; **lagres aldri** i delt `Report.pdfUrl`/cache |
| Revisjoner (PDF og side) | `src/server/report-revisions.ts` | Signaturer nulles ut / vises som utilgjengelig for seeren |
| Kontrakter (JSON og PDF) | `src/server/contracts.ts`, `contract-pdf.tsx` | `priceList` maskeres/utelates uten `billingAmounts` for kunden (CUSTOMER own ser egen) |
| Lønn/utlegg | `src/server/expenses.ts` | Egne utlegg og totaler maskeres når `payrollAmounts` mangler for eieren; godkjenning/eksport er fail-closed (403) |
| Lønnsomhet/BI | `src/lib/bi.ts` (`redactProfitability`), `src/server/bi.ts` | Inntekt følger `billingAmounts`, kost følger `payrollAmounts`, resultat maskeres hvis én mangler; CSV skriver `••••` |
| Kundeportal | `src/server/invoices.ts`, portalruter | Scopet til egen kunde; «own» gir egne fakturaer |
| UI | `formatAmount` og feltene selv | `null` vises som `••••`, aldri som 0 |

Nye lesetjenester som returnerer et av feltene over **må** laste matrisen med
`loadFieldPolicyMatrix()`, sende den inn i redaksjonen og ha en test som viser
at en avvikende matrise maskerer. En integrasjonstest skal bevise at rollen uten
tilgang får maskert verdi, både direkte fra tjenesten og via eksport.

## Aggregatpolicy

- Hver pengeverdi har en primærgruppe: inntekt/timepris → `billingAmounts`,
  kostnad/kostnadssats → `payrollAmounts`. `estimatedProfitOre` maskeres hvis én
  av gruppene er maskert.
- Et aggregat som summerer over andre rader enn aktørens egne, skjules helt på
  `own`-nivå (per-tekniker-tabellen i BI filtreres til egne rader).
- Maskerte CSV-felter skrives som `••••`; interne kostnadssatser i CSV-metadata
  remaskeres når `payrollAmounts` mangler.
- Lønnsomhetssiden er fortsatt en kontorflate: ADMIN/OFFICE med `reports.view`.
  Beløpene styres deretter av matrisen, så en innstramming for OFFICE eller
  ADMIN maskerer både skjerm og CSV. Montører og `USER` får 403/redirect.

## Kjente avgrensninger

- Rapporter som allerede er generert og lagret (f.eks. `Report.pdfUrl` for en
  bruker som hadde full tilgang) er tjenestebevis og endres ikke av en ny
  matrise. Nye visninger følger matrisen, og en maskert variant lagres aldri.
- Revisjoner fryser datainnholdet i `ReportRevision`; PDF/HTML rendres på nytt
  per seer og følger gjeldende policy uten å endre snapshotet.
- Tilbudsbeløp, lagerkostnader og kundeoverførings-/bevis-eksport er ikke koblet
  til feltmatrisen ennå; de er ADMIN-/OFFICE-begrensede flater i dag og bør
  vurderes når matrisen utvides.
- Aggregerte tall som ikke er beløp (timer, ordreantall, dekningsgrad) maskeres
  ikke.

## Tester

- `src/lib/field-rbac.test.ts` – matrise, matrix-parameter, egne-rader,
  eksplisitt nøkkel, maskering og at JSON ikke inneholder originalverdien.
- `src/lib/field-policy.test.ts` – normalisering og guardrails (ADMIN låst,
  CUSTOMER/USER-tak).
- `src/server/field-policy.test.ts` – lasting, cache, fallback, lagring med
  tillatelse og audit.
- `src/server/integration/field-rbac.integration.test.ts` – ADMIN/OFFICE vs.
  montør mot ekte PostgreSQL, kundeportalens egne fakturaer og CSV-eksport.
- `src/lib/bi.test.ts`, `src/server/bi.test.ts`, `src/server/expenses.test.ts`,
  `src/lib/report-pdf.test.ts`, `src/lib/report-pdf-store.test.ts`,
  `src/server/report-revisions.test.ts`, `src/server/contracts.test.ts`,
  `src/lib/search.test.ts`, `src/app/api/v1/**` – per rolle og per avvikende
  matrise for eksport, PDF, revisjoner, søk og aggregater.
