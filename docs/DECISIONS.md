# Beslutninger og avgrensninger

Denne filen oppsummerer valg som ble tatt under P2/P3-arbeidet, og hva som
bevisst er utsatt. Den er ment som grunnlag for neste planleggingsrunde.

> **Aktuell arbeidskø ligger i `docs/BACKLOG.md`.** Nye oppgaver føres der;
> denne filen dokumenterer bare beslutninger og avgrensninger.

## Fullført i denne runden

- **P2-B2** – full i18n for hovedflatene. `node scripts/check-i18n.mjs` er
  grønn på paritet: 2 851 nøkler i både nb og en. Hardkodede norske strenger
  rapporteres fortsatt som kjente varsler (PDF-motoren er bevisst unntatt).
- **P2-B3** – axe-scans på innlogging, dashbord, kunder, dokumenter og
  innstillinger; Lighthouse mobil a11y 100/100; fokusfelle, skip-link,
  redusert bevegelse, 44 px trykkflater, toasts, skeletons og sticky
  lagreknapp på mobil.
- **Dekningskrav** – `npm run test:coverage` håndhever terskler for
  forretningslogikken i `src/lib` og `src/server`.
- **P3 – feltoperasjoner**:
  - statisk service worker, IndexedDB-kladder/outbox, offline-banner,
    `capture="environment"`, lokal-first autolagring og replay
  - varsler: in-app, e-postko, preferansematrise, tildeling/dato/kansellering/
    rapport/booking/avtale/forfalt
  - kundeportal: rapporthistorikk, kvittering og forespørsel om
    kontaktinfooppdatering
  - iCal-feed med personlig token, tilbakekalling og kartvisning gruppert per by

## Beslutninger

1. **Kundebestilling uten dato.** Kunden kan fortsatt bare oppgi tittel og
   beskrivelse. Dette følger det tidligere kravet om at kunden ikke skal velge
   dato; kontoret planlegger oppdraget. P3-kortets «preferred date/time» er
   derfor ikke innført.
2. **PDF-etiketter forblir norske.** `ReportDocument` kjører i
   `@react-pdf/renderer` utenfor next-intl-konteksten. En senere endring kan
   sende `locale` og en egen PDF-ordbok inn til komponenten.
3. **Tag og DocumentTag holdes separate.** Det følger det tidligere kravet om
   at dokumenttags og oppdragstags ikke skal blandes, og overstyrer P2-C3-kortets
   forslag om å slå dem sammen.
4. **Kart uten kart-SDK.** Kartvisningen grupperer oppdrag per by og lenker til
   Google Maps. Det krever ingen API-nøkkel eller ekstern karttjeneste.
5. **Offline omfatter kladder, ikke signering.** Skjemaet kan fylles ut og
   lagres lokalt offline, og kladden sendes når nettet er tilbake. Selve
   signeringen og innsendingen krever fortsatt nett, slik at en signert rapport
   alltid er bekreftet av serveren.
6. **Varsler er in-app, e-post, SMS og push.** Dette startet som in-app +
   e-post; SMS (5B) og push (0.9.0) er senere levert. E-postkoen ligger i
   `EmailMessage` og tømmes av jobbworkeren; SMS og push har egne utbokser.
7. **Multi-tenancy er ikke innført.** Multi-tenant/white-label er ikke en
   oppgave, men et strategisk valg: se PLAT-07 og eierbeslutning 5 i
   `docs/BACKLOG.md`. For on-prem/single-company er det utsatt.
8. **Felles UI-primitiver.** Sider gjenbruker `PageHeader`, `SectionCard`,
   `EmptyState`, `KpiCard`, `Pagination` og `Skeleton` fra `src/components/`
   i stedet for egne kopier. Det er bevisst ingen egen `src/components/ui/`-
   pakke; nye flater skal bruke primitivene før nye komponenter lages.

## Utsatt: P4 og P5

P4/P5 er ikke egne faser, men kort i køen `docs/BACKLOG.md`: PRV-01
(objektlagring og Redis), INT-03 (regnskap), INV-01 (lager), INT-01 (utgående
webhooks), SSO-01, RBAC-01 med GOV-02, PLAT-07 (white-label) og PRV-02 (HA/DR).
De er utsatt fordi de krever infrastruktur, eksterne kontoer eller
organisatoriske avklaringer som ikke kan ferdigstilles og verifiseres lokalt;
levert/ikke levert per område står i `CHANGELOG.md` og i BACKLOGs «Levert».
To restanser har ingen egen ID i BACKLOG og må løftes dit: juridisk avklaring av
oppbevaringsfrister (P5-3 GDPR) og abonnementsfakturering/entitlements (P5-5).

## Sikkerhetsgjennomgang 24. oktober 2026 (SEC-1–SEC-10)

Sikkerhetsarbeidet ble gjennomført på `dev` og er med i 0.9.0 på `master`/`dev`.

- **SEC-1** – opplastede filer kan bare knyttes til en entitet av opplasteren
  eller av den eksisterende eieren. Ueide dokumentopplastinger kan bare claimеs
  av den som lastet dem opp.
- **SEC-2/3** – 2FA-endringer øker `sessionVersion`, fornyer bare den aktive
  økten, feiler lukket når hemmeligheten mangler, og krever passord + TOTP.
  2FA-innstillinger er rate-limitet per bruker og IP, og alle feilede forsøk
  audit-logs uten kode eller passord.
- **SEC-4** – kundebestilling er rate-limitet per kunde og IP, har tak på fem
  åpne bestillinger, dedupliserer like bestillinger og varsler bare kontoret i
  destinasjonsavdelingen.
- **SEC-5** – offline-kladder har 2 MB HTTP-grense, 1 MB serialisert grense,
  signaturer lagres som `USER`-eide filer, og kladder ryddes etter sju dager.
- **SEC-6** – iCal-tokens lagres bare som SHA-256-hash, vises én gang, kan
  roteres/tilbakekalles og avgrenses til kundens egne eller montørens tildelte
  oppdrag i riktig avdeling. Plaintext-kolonnen er droppet; eksisterende
  abonnementer må regenereres.
- **SEC-7** – origin-sjekken krever gyldig Bearer-hemmelighet eller
  same-origin/none, `/api/ready` skjuler detaljer uten `READY_SECRET`, cron
  sammenligner i konstant tid, og varsel-e-post prøves fem ganger med backoff.
- **SEC-9** – time-/materialpris ble først satt på serveren. Funksjonen er
  senere fjernet helt fordi systemet ikke skal fakturere eller føre timer.
- **SEC-10** – produksjon krever HTTPS-URL-er, Docker kjører read-only med
  minste privilegier, backup kan krypteres og kopieres eksternt, og CI kjører
  audit, i18n og containerskanning.

### Bevisste valg

1. **Timebruk, materialer og fakturaeksport er fjernet.** Systemet skal bare
   dokumentere arbeidet på et oppdrag, ikke fakturere eller opprette ordrer.
   I stedet har oppdrag fått et valgfritt eksternt `orderNumber`. (Dette var
   SEC-fasens beslutning; de modulgated P2-modulene for tilbud og fakturering er
   senere levert og dokumentert i `docs/REV.md`.)
2. **Ingen backfill av iCal-tokens.** Gamle tokens var plaintext og er droppet.
   Sikkerhetsmessig er det bedre å kreve regenerering enn å hash-e dem videre.
3. **Myk sletting av oppdrag.** Oppdrag, rapporter, revisjoner og vedlegg
   beholdes til `RETENTION_DAYS` (standard 365) er utløpt. `legalHold` på
   oppdrag eller rapport blokkerer automatisk hard sletting.
4. **Rapportrevisjoner lagres i databasen, men har foreløpig ingen egen
   leservisning.** En admin kan gjenopprette og inspisere via databasen; en
   read-only revisjonsside/PDF er anbefalt neste steg. Revisjonen fryser navn,
   enhetskrav, kvittering, signaturer og enhetene. Siden skjemaet ikke har egne
   kolonner for mal-id, låsemetadata eller PDF-hash, legges disse i
   `ReportRevision.dataJson` under `_revisionMeta` sammen med rapportens
   opprinnelige data.
5. **Ordrenummer er valgfritt, men unikt per avdeling.** Visningsfeltet
   `orderNumber` bevares slik kunden skrev det. `orderNumberNormalized` er
   trimmet, store bokstaver og uten mellomrom/tegnsetting, og brukes til
   duplikatkontroll (`@@unique([departmentId, orderNumberNormalized])`). Ved
   kloning tømmes ordrenummeret bevisst, fordi nummeret hører til det
   opprinnelige oppdraget; kontoret setter et nytt hvis klonen trenger det.
   Endringer logges med før/etter-verdi.
6. **Automatisk utbedringsoppdrag.** Når en rapport inneholder minst ett avvik,
   opprettes nøyaktig ett udatert `OPEN`-oppdrag med `deviationSourceKey =
   report:<rapport-id>`. Oppdraget arver kunde, avdeling og kontaktperson, får
   innsenderen som montør, og beskriver alle avviksenhetene med sjekkpunkter,
   svar og kommentarer. Den unike nøkkelen gjør gjentatt innsending idempotent;
   `submitReport` returnerer `remediationWorkOrderId` slik at UI kan lenke til
   oppdraget.

### HMS-skjemaer

- **HMS er en egen malkategori.** `Template.category` er `SERVICE` eller `HMS`,
  og HMS-maler har `hmsType` (`SJA`, `HOT_WORK`, `INTERNAL_CONTROL`,
  `DEVIATION`, `SAFETY_ROUND`, `WRITTEN_INSTRUCTION` eller `GENERAL`).
  Rapportens kategori og HMS-type fryses ved signering, slik at lister og PDF
  viser riktig historikk selv om malen endres senere.
- **Standardmaler installeres av migrasjonen.** Seks HMS-skjemaer fra
  `/HMS-skjemaer` er lagt inn med stabile id-er og `requiresUnits = false`.
  Migrasjonen overskriver ikke maler som allerede finnes. De kan redigeres i
  maladministrasjonen som vanlige maler.
- **HMS-skjemaer knyttes til oppdrag, ikke til en egen rapporttabell.** Dermed
  gjelder samme låsing, signatur, revisjon, bevaringsplikt, PDF og
  tilgangskontroll som for servicerapporter. Både kundeoppdrag og interne
  oppdrag (`customerId = null`) kan bruke HMS-skjemaer.
- **Egen HMS-inngang.** `/hms` samler malbibliotek, dokumentasjon og en
  koblingsflate. Kobling går gjennom `addTemplate` i oppdragstjenesten, slik at
  avdelingssperre, låste oppdrag og revisjonslogg ikke kan omgås.
- **Internkontroll og øvrige HMS-skjemaer følger samme malmotor.** Risikovurdering,
  avvik, vernerunde og skriftlig instruks er egne `hmsType`-verdier, ikke
  hardkodede tabeller. Skjemaene kan derfor tilpasses uten kodeendringer.

### Bevaringsplikt, retensjon og eksport

- **Bevaringsplikt (legal hold) er en frysebryter, ikke bare en slettesperre.**
  Nye rapporter på et oppdrag med bevaringsplikt arver flagget. Innsending,
  opplåsing, kladd og vedleggssletting avvises når oppdraget eller rapporten er
  under hold.
- **Avslag krever grunn.** Å slå av bevaringsplikt på et oppdrag krever en
  eksplisitt administratorhandling med grunn, og frigjør **ikke** rapportenes
  egne hold i det stille. Rapporter frigjøres enkeltvis med
  `setReportLegalHold(..., false, grunn)`, og hver frigjøring logges med
  rapport-id. Å slå på hold synkroniseres fortsatt til alle rapportene.
- **Retensjon.** `cleanupRetainedWorkOrders` hard-sletter bare mykt slettede
  oppdrag som er eldre enn `RETENTION_DAYS` (standard 365) **og** som ikke har
  noen rapporter. Så snart et oppdrag har en rapport – signert eller ikke –
  beholdes oppdraget, rapporten, revisjonene, kommentarene og filene på ubestemt
  tid. Bevaringsplikt på oppdrag eller rapport stopper også sletting.
- **Eksport.** Det finnes ingen automatisk eksportjobb. Bevis eksporteres trygt
  ved å bruke databasebackupen eller en adminstyrt spørring mot `WorkOrder`,
  `Report`, `ReportRevision` og `AuditLog` for ett oppdrag om gangen. En egen
  admin-eksport med signert pakke og hash-kjede er anbefalt neste steg; den må
  kreve administratorrettighet og logges i `AuditLog`. Rapporter skal ikke
  eksporteres fra klienten eller gjennom en offentlig rute.

### Åpne spørsmål

Dette er spørsmål, ikke oppgaver. Blir svaret «ja», føres arbeidet som et kort i
`docs/BACKLOG.md` – denne filen beholder bare begrunnelsen.

- Skal kunden fortsatt få en egen bekreftelses-e-post ved booking? I dag går
  bookingvarsel til kontoret via varselkøen, og `sendBookingNotification` er
  bare brukt av tester.
- Skal revisjonshistorikken få egen admin-side og PDF-rendering fra en
  `ReportRevision`?
- Skal `legalHold` få en admin-bryter i UI, og hva er riktig oppbevaringsfrist
  per kundetype?
- Rate limits og jobbkø er databasebaserte og deles mellom instanser. Ved
  mange instanser bør Redis/BullMQ vurderes (PRV-01 i `docs/BACKLOG.md`).
- `TRUST_PROXY=true` og eksplisitt `TRUST_PROXY_HOPS` må settes når appen står
  bak en reverse proxy som overskriver `X-Forwarded-*`; ellers brukes ikke
  IP-nøkler. Produksjon avviser tvetydig proxykonfigurasjon.

## Phase 1 — visiter, tid på dagen og arbeidsstyrke (2026-10-30)

- **Visiten er planleggingsenheten.** `Visit` har absolutte `startsAt`/`endsAt`
  (`timestamptz`), status, notat og montører. `WorkOrder.scheduledFor`/
  `scheduledTo` beholdes som avledede min/maks-datoer for eksisterende lister,
  søk, API og rapporter. De skrives bare i samme transaksjon som visiten.
- **Alle datoer tolkes i Europe/Oslo.** Heldagsvisiter starter ved Oslo-midnatt
  og slutter ved neste Oslo-midnatt; sommertid kan derfor gi 23/25 timers døgn.
  `dateOnlyInOslo` er eneste støttede vei fra instant til kalenderdato.
- **Ingen nye rettighetsnøkler.** Se visitt = `workorders.view`, opprette/
  redigere/slette = `workorders.edit`, flytte/tildele = `workorders.assign`,
  statusflyt = `workorders.update`. Montører kan dermed bruke feltflyten uten
  å få kontorets redigeringsrett.
- **Én standardvisitt per datofestet oppdrag.** Eldre oppdrag er backfilt med
  én heldagsvisitt; nye oppdrag, serviceavtaler, bestillinger og kloner lager
  visitt i samme transaksjon. Udaterte oppdrag har null visiter.
- **Datoflytting på oppdragsnivå er kompatibilitet, ikke ny funksjonalitet.**
  Den kan bare endre null/én visitt. Flere visiter eller en visitt i `EN_ROUTE`/
  `ON_SITE` avvises; videre planlegging skjer på visittnivå.
- **Drag-and-drop tildeler montør, ikke dato.** På dashbordets tavle og i
  ressursoversikten kan et kort dras til en montør. Slippet går gjennom
  `workorders.assign` og `moveTechnician`/`assignTechnician`; kolonner er
  prioritetsbøtter og er bevisst ikke slippmål. Kalender og dispatch har egne,
  eksplisitte dato-/tidsflytter.

## Språk (2026-10-30)

- Plattformen har fire fullstendige kataloger: **norsk, engelsk, polsk og tysk**.
  `messages/pl.json` og `messages/de.json` er komplette oversettelser av den
  flettede engelske katalogen, med samme nøkkelsett som nb/en.
- Språkvelgeren er en native `<select>` i topplinjen. Valget lagres i
  `NEXT_LOCALE`-cookien og bruker `router.refresh()`, uten URL-prefiks.
- Datoer, tall og relativ tid følger språket via `intlLocale` (`nb-NO`,
  `en-GB`, `pl-PL`, `de-DE`). PWA-manifestet har egne navn og beskrivelser for
  alle fire språk.
- Paritetskontrollen `npm run check:i18n` sammenligner nå alle fire kataloger;
  hardkodede norske strenger og ubrukte nøkler rapporteres fortsatt som før.

## Avtaler, SLA og prislister (2026-10-30)

- **Prislister er referansedata.** `PriceListItem.amount` vises i avtale-PDF og
  innstillinger, men systemet beregner, fakturerer eller eksporterer aldri
  beløp. Produktet er fortsatt et dokumentasjons- og planleggingssystem, ikke
  et quote-to-cash-system.
- **SLA-klokker regnes med åpningstider.** Alle frister går gjennom
  `src/lib/business-hours.ts`; ingen direkte dato-aritmetikk. Standard når en
  avdeling ikke har lagret åpningstider er hverdager 08–16 i Europe/Oslo.
  Helligdager kan være globale eller avdelingsspesifikke.
- **Én klokke per oppdrag og policy.** `SlaClock` har unik
  `(workOrderId, policyId)`. Første `EN_ROUTE`/`ON_SITE` registrerer respons,
  `DONE` eller `COMPLETED` registrerer løsning, og `CANCELLED` kansellerer
  klokken. Sveipingen er idempotent og varsler bare på overgangen til
  `AT_RISK`/`BREACHED`.
- **Automatisk fornyelse er betinget.** Scheduleren fornyer bare avtaler med
  `renewalMode = AUTO` og bruker en betinget `updateMany` på forrige sluttdato,
  slik at samtidige kjøringer fornyer nøyaktig én gang. Manuelle avtaler som
  passerer sluttdatoen blir `EXPIRED`.
- **Avdelingssperren gjelder også kundekortet.** C-05 er rettet: avtalefanen
  laster bare avtaler i aktørens avdeling, og `_count.contracts` bruker samme
  filter.

## Dispatch-intelligens (2026-10-30)

- **Ruting er server-only.** `src/lib/routing/` velger OSRM når
  `OSRM_BASE_URL` er satt, ellers haversine × 1,35 med 50 km/t. Adapteren har
  60 sekunders tidsavbrudd, cache per avrundet koordinatnøkkel og faller alltid
  tilbake til haversine ved feil. Ingen rutenøkkel eller ruteleverandør kalles
  fra klienten. Testene injiserer `fetch` og gjør aldri eksterne kall.
- **Én geo-modul for routing, ETA og kart.** `src/lib/geo.ts` har både
  `{latitude, longitude}` og `{lat, lng}` som normaliseres internt. Dermed
  bruker dispatch, sporing og kart samme haversine, veifaktor og
  gjennomsnittsfart; det finnes ingen dupliserte avstandsformler.
- **Scoring er deterministisk og forklarbar.** `rankDispatchCandidates` er ren
  matematikk; tjenestelaget henter data og gir dem inn. Kompetansekrav,
  fravær og arbeidstid er harde filtre. Overlapp er bare en opptatt-markering;
  montøren kan fortsatt tildeles flere samtidige oppdrag. Poengsummen består av
  kompetanse, avstand, reisetid, ledig tid, SLA-hast og belastning, og hver
  komponent lagres i revisjonsloggen ved automatisk tildeling.
- **Auto-tildeling er tørrkjøring som standard.** `autoAssign(..., { dryRun })`
  skriver ingenting og varsler ingen før `dryRun: false`. Anvendelse krever
  `workorders.assign`, går i én transaksjon via den transaksjonsbevisste
  visittjenesten, og varsler først etter commit.
- **Avdelingskapasitet har en delvis unik indeks.** `CapacityPlan` har vanlig
  unik `(departmentId, date, technicianId)` pluss en delvis unik indeks på
  `(departmentId, date) WHERE technicianId IS NULL`. PostgreSQL ellers ville
  tillatt flere avdelingsrader for samme dag fordi NULL ikke er lik NULL.
  Prisma uttrykker ikke delvise indekser; indeksen ligger derfor i migreringen
  og blir ignorert av `migrate diff` (verifisert: drift = 0).
- **`findSlot` trekker fra aktive `BookingHold`.** 5A-modellen finnes nå, så
  ledige tidsrom filtreres mot både visiter og uutløpte, ubekreftede holds.
  Tørrkjøringen skriver ingen hold eller visiter.
- **Kartets teknikerlag leser ferske pinger.** `/kart` viser tekniske
  posisjoner fra siste `VisitLocationPing` for aktive `EN_ROUTE`/`ON_SITE`-
  visiter i avdelinger med `trackingEnabled`. Ingen historikk, ingen pinger
  eldre enn 24 timer, og ingen posisjon for avsluttede visiter.
- **Ny rettighet: `dispatch.configure`.** Administrator og kontor får den i
  seed-migreringen; montører og kundeportal gjør det ikke. Den styrer
  territorier og fordelingsregler, mens selve tildelingen fortsatt bruker
  `workorders.assign`.

## Phase 5A — datoforespørsel og kontorplanlegging (revidert 2026-11-07)

- **Nye bestillinger er datoforespørsler.** Kunden velger sted, tjeneste og
  ønsket dato; ønsket klokkeslett skrives i beskrivelsen. `createBooking`
  oppretter alltid `BookingRequest(PENDING)`, `WorkOrder(OPEN)` og ingen
  `Visit`. Kontoret eller montøren planlegger tid og montør i `/bookinger`.
  Den tidligere direkte slotbekreftelsen er fjernet fordi den ikke var nåbar
  fra kundeportalen.
- **Samtidighet uten `btree_gist`.** Kontorets bekreftelse bruker
  `SERIALIZABLE`-transaksjon + `pg_advisory_xact_lock` per montør, og
  kontrollerer arbeidstid, fravær og reservasjoner på nytt inne i låsen.
  Overlappende visiter er en opptatt-markering, ikke en hard sperre: kontoret
  kan bevisst bekrefte to oppdrag på samme tid, og montøren kan tildeles flere
  samtidige oppdrag. En eksklusjonsconstraint er derfor ikke ønsket.
- **30-minutters slots, 60 dagers horisont, maks tre per dag per montør.**
  Slotmatematikken ligger i `src/lib/availability.ts` og er uten I/O.
  `BusinessHours` snittes med `UserAvailability`; fravær, aktive visiter,
  aktive `BookingHold` og 24 timers ledetid trekkes fra når systemet foreslår
  ledige tider. `DONE` og `CANCELLED` blokkerer ikke. Heldagsvisiter er en
  planleggingsmarkør som gjør montøren opptatt, men stenger ikke hele
  kalenderdagen. Forslagene er råd; kontorets eksplisitte valg kan overlappe.
- **Manglende arbeidstid er en eksplisitt standard.** Har en montør ingen
  `UserAvailability`, brukes avdelingens åpningstider og resultatet flagger
  `unconfiguredPolicy = "business_hours"`. Har avdelingen ingen
  `BusinessHours`, brukes hverdager 08–16 og `businessHoursConfigured = false`.
  Valget er synlig i portalen, ikke en stille fallback. Dette gjelder bare
  forslagsmotoren og den eldre ombookingsflyten.
- **BookingHold er bare en del av den eldre ombookingsflyten.** En kunde med
  en allerede bekreftet avtale kan bruke slotvelgeren til å flytte den; da
  reserveres timen i fem minutter mens skjemaet fylles ut. Nye bestillinger
  oppretter aldri hold. En bakgrunnsjobb sletter utløpte/konsumerte rader, og
  utløpte `PENDING`-forespørsler merkes `EXPIRED`.
- **Alle ventende datoforespørsler kan bekreftes.** `PENDING` uten lagret
  tidsvindu krever at kontoret oppgir dato, start og slutt. Eldre
  `PENDING`-rader med et gyldig lagret vindu kan fortsatt bekreftes med det.
  Begge veier ender i `BookingRequest(CONFIRMED)`, `WorkOrder(PLANNED)` og
  `Visit(PLANNED)` i samme transaksjon.
- **Kundebestillingen lagrer et stedsnapshot.** `CustomerSite` er en enkel
  liste per kunde. `BookingRequest.siteId` peker på stedet, og adressen kopieres
  til oppdraget slik at senere endringer i stedsregisteret ikke flytter
  historikken. Multi-site på oppdrag og utstyr er fortsatt Phase 5D.
- **Ingen fakturering i 5A.** Prislister er referansedata; booking og visitt
  inneholder ingen beløp, faktura eller betalingsflyt. (P2-modulen `invoicing`
  er senere levert; se `docs/REV.md`.)

## Live sporing og kundeomtaler (Phase 5C, 2026-10-30)

- **Sporing er opt-in per avdeling.** `Department.trackingEnabled` er
  `false` som standard (D-5). En avdeling uten sporing kan verken opprette
  sporingslenker eller motta posisjonsping.
- **Én aktiv lenke per visitt.** `TrackingLink.tokenHash` er unik, og nye
  lenker tilbakekaller alle tidligere aktive lenker for samme visitt i samme
  transaksjon. Tokenet er 32 tilfeldige byte (64 hex-tegn); bare SHA-256-hashen
  lagres, og klarteksten returneres én gang ved oppretting.
- **Lenken lever til visittens slutt + 2 timer.** Etter utløp, tilbakekalling,
  `DONE`/`CANCELLED`, avslått sporing eller en visitt som ikke er
  `EN_ROUTE`/`ON_SITE`, svarer den offentlige siden 404. Koordinater sendes
  aldri til klienten.
- **Statustidspunkt på visitten, ikke en hendelsestabell.** Vi valgte
  `enRouteAt`, `onSiteAt` og `doneAt` direkte på `Visit`. Det er tilstrekkelig
  for ETA, rapportering og revisjon i denne fasen, gir én atomisk UPDATE i
  `setVisitStatus`, og unngår en ekstra join/tabell for en lineær statusflyt.
  En `VisitEvent`-tabell kan senere innføres for vilkårlige hendelser, men er
  ikke nødvendig for de tre faste milepælene. Når en visitt blir `DONE` eller
  `CANCELLED`, tilbakekalles sporingslenker og alle posisjonsping slettes.
- **ETA er luftlinje × 1,35 ÷ gjennomsnittsfart.** `src/lib/geo.ts` er eneste
  kilde. Farten konfigureres med `TRACKING_AVERAGE_SPEED_KMH` (standard 50,
  avgrenset til 5–120). Uten et faktisk posisjonsping eller destinasjons-
  koordinater vises ingen ETA – aldri en falsk ankomst. Ingen ruteleverandør
  er innført i sporingens standardvei; Phase 6-rutingen (OSRM når
  `OSRM_BASE_URL` er satt) ligger bak samme `src/lib/geo.ts`-grunnlag og kan
  brukes av sporingen senere uten å endre ETA-kontrakten.
- **Posisjonsping er ferskvare.** Kun tildelt montør, kun egen visitt, kun
  `EN_ROUTE`, kun aktiv avdeling med sporing. Klienten sender eksplisitt med
  `cache: "no-store"` og køer aldri ping offline; gamle posisjoner spilles
  ikke av. En sveipende jobb sletter ping eldre enn 24 timer.
- **Omtaler er interne.** `Review.visitId` er unik, og `requestReview` bruker
  `upsert`, så gjentatte kall er idempotente. Innsending er én atomisk
  `updateMany` med `submittedAt: null`; andre forsøk får en konflikt. Omtaler
  publiseres ikke, og dashbordet viser bare aggregert gjennomsnitt/antall
  avgrenset av oppdragenes synlighetsomfang.

## SMS og toveismeldinger (Phase 5B, 2026-10-30)

- **Leverandør velges med miljøet, ikke i databasen (D-2).** `SMS_PROVIDER`
  er `console` som standard: en tørrkjøring som aldri gjør nettverkskall.
  `linkmobility`, `pswincom` og `twilio` bruker bare `fetch` og HMAC – ingen
  leverandør-SDK er innført. Avsendernavn kommer fra `SMS_SENDER_ID`.
- **Ingen SMS uten et registrert samtykke.** `ChannelPreference` har både
  `optedIn` og `optedOut`. Manglende rad betyr «ukjent» og blokkerer sending;
  bare `optedIn = true` og `optedOut = false` slipper gjennom. STOP/START
  håndheves fra `SmsSetting.optOutKeywords`/`optInKeywords`, med norske,
  engelske og lokale varianter. Samtykket kontrolleres både ved køing og av
  workeren rett før sending; en sen STOPP gir `FAILED` uten nettverkskall. Et
  `SMS_ALLOWLIST` kan begrense test- og stagingutsendelser ytterligere.
- **Utgående SMS er en databasekø.** `SmsMessage` har `QUEUED` → `SENDING` →
  `SENT`/`DELIVERED`, `attempts`, `nextAttemptAt`, lease (`lockedAt`/
  `lockedBy`) og `DEAD_LETTER`. Claimet er én `UPDATE … FOR UPDATE SKIP
  LOCKED`, så to instanser aldri sender samme rad. Etter tre forsøk
  dead-letteres meldingen. Workeren har eget `SMS_WORKER`-flagg og starter
  uavhengig av PDF-jobben.
- **Innkommende webhook er idempotent.** `@@unique([provider, providerId])`
  gjør at samme levering bare gir én `SmsMessage` og én `Message`, selv om
  leverandøren prøver på nytt. Ruten leser rå body før parsing, verifiserer
  HMAC/Twilio-signatur, rate-limiter per leverandør og IP, og har bevisst
  ingen same-origin-sjekk. Svaret er leverandørspesifikt (JSON, tekst eller
  TwiML), men alltid «ok» for en duplikat.
- **Samtaler er avgrenset som oppdrag.** `MessageThread` har `departmentId`
  og arver avdelingen fra oppdraget/kunden. Kontoret ser bare egne
  avdelinger; kundeportalbrukere bare egen kunde. `threadKey` er en stabil
  beregnet nøkkel, slik at samtidige innkommende meldinger ikke lager to
  tråder.
- **Maler er data med hviteliste.** `SmsTemplate` har `(eventKey, locale)` som
  unik nøkkel og en eksplisitt `variables`-liste. Tjenestelaget avviser
  ukjente `{plassholdere}`. Standardmalene for `BOOKING_CONFIRMED`,
  `VISIT_REMINDER`, `ON_MY_WAY`, `VISIT_DONE` og `REVIEW_REQUEST` seedes i
  migreringen for nb/en/pl/de.
- **5A-kobling.** 5B kompilerer uten 5A, men er nå koblet på den ekte
  bookingflyten. `createBooking` i `src/server/portal.ts` kaller
  `trySendBookingConfirmedSms` med bookingenes transaksjonsklient når
  bestillingen opprettes direkte som `CONFIRMED`. `confirmBooking` i
  `src/server/bookings.ts` gjør det samme når kontoret bekrefter en
  `PENDING`-forespørsel, og `rescheduleBooking` sender en ny bekreftelse når
  en allerede bekreftet booking flyttes. Kallet er beste-forsøk: manglende
  kontakt, manglende samtykke eller SMS-feil velter aldri bookingen.

## Kundeportalens utvidelse og flersted (Phase 5D, 2026-10-30)

- **Én sentral portaltilgang.** `resolvePortalAccess` i
  `src/server/portal-access.ts` slår opp kunden, kontakten og
  `PortalDelegation`. En kontakt uten delegasjonsrad beholder full tilgang for
  bakoverkompatibilitet; en rad med `isActive = false` stenger portalen helt.
  `canViewDocuments`, `canViewContracts`, `canViewEquipment` og `canBook`
  håndheves på nytt i tjenestelaget, PDF-ruten, `/uploads`, eksporten og alle
  portalrutene – ikke bare i UI-et.
- **Dokumenter er kunde-eide `Upload`-rader.** Portalen viser bare
  `ownerType = CUSTOMER` for egen kunde, filtrerer hver rad gjennom
  `canReadUpload` og paginerer listen. En delegert kontakt uten
  `canViewDocuments` får 403 også på direkte `/uploads/...`-lenker.
  Rapport-PDF-er er fortsatt egne dokumenter: kunden får bare en låst
  (signert) rapport, og aldri en opplåst rapport via en gammel URL.
- **Flersted er additive felt.** `WorkOrder.siteId` og `Product.siteId` er
  valgfrie referanser til `CustomerSite`; `BookingRequest.siteId` fantes fra
  5A. Migreringen oppretter ett primært sted fra kundens adresse bare når
  kunden mangler steder, markerer et eldste sted som primært når ingen er det,
  og kobler eksisterende oppdrag/utstyr/bestillinger til det primære stedet.
  Adressefeltene og geokodingen på oppdraget er uendret; manglende `siteId`
  faller tilbake til kundens adresse.
- **Nye steder eies av kunden, ikke klienten.** `createPortalSite` bruker
  alltid `access.customerId`, og bookingens stedsvalg valideres mot kundens
  egne steder før adresse og geokoding kopieres til oppdraget.
- **Merkevare er kundens, ikke global.** `PortalShell` bruker
  `Customer.brandColor` som aksent og `Customer.logoUrl` bare når URL-en er en
  trygg `/uploads/...`-fil. Kunder kan laste opp egen logo fra kundekortet;
  den globale `Branding`-logoen er ikke endret.
- **CONTRACT er en egen opplastings-eier.** `UploadOwnerType` og
  `canReadUpload` har `CONTRACT`; oppryddingen beholder filer så lenge
  avtalen finnes, og claim/access følger samme regler som de øvrige eierne.
- **Sporing og omtale fra besøk.** Besøkstidslinjen viser status, sted og
  aktiv sporingslenke. Knappene oppretter en ny offentlig lenke (eldre lenker
  tilbakekalles) eller ber om omtale; tokens lagres fortsatt bare som hasher,
  og de eksisterende 5C-rutene `/sporing/[token]` og `/anmeldelse/[token]`
  gjenbrukes.

## Kundeoverføring: admin-eksport og import (v1, 2026-11-03)

- **Kun admin med `settings.manage`.** Vakten krever aktiv bruker, rolle
  `ADMIN` og rettigheten `settings.manage`. Kontor med `settings.manage`,
  montører, kundeportal og inaktive admins får `403` i hver rute og hver
  handling. Rutene ligger under `/api/innstillinger/kunder/` og eksponeres
  bevisst ikke på `/api/v1`, slik at API-nøkler ikke arver overføringsmakt.
- **Dokumenteierskap er additivt og datadrevet.** `Document.customerId` og
  `Document.productId` er nullable med indekser. Bare dokumenter med kjent
  eier eksporteres; globale dokumenter blir liggende og ekskluderes. Eierskap
  backfylles ikke ved gjetting fra tittel eller filnavn.
- **Ny ID for hver importert rad.** Kilde-ID-er brukes bare i pakken og i
  `CustomerTransferRecord`-tabellen. Forretningsnøkler (org.nr, kundenummer,
  e-post, serienummer, avtalenummer, oppdragsreferanse, rapportnummer,
  filhash) styrer konfliktvalg. `qrToken` gjenbrukes aldri.
- **Standard er å hoppe over konflikter.** `update` er bare tillatt for trygge
  kunde- og utstyrsfelt. Rapporter er uforanderlige bevis og oppdateres aldri.
  Portalerbrukere med e-postkollisjon mot en annen rolle/kunde er en hard
  konflikt. Ansatte og maler opprettes aldri; avdelinger/tags/kategorier bare
  med eksplisitt valg.
- **Pakken er ikke kryptert eller signert i v1.** SHA-256-sjekksummer gir
  integritet, ikke autentisitet. Krypterte ZIP-er avvises. Konfidensialitet
  bygger på autentisert HTTPS, 24 timers staging med `0700/0600` og
  tilgangskontroll. En fremtidig versjon kan legge på en dokumentert
  envelope-kryptering og signatur av `checksums.sha256` + kanonisk manifest.
- **Signaturer og HMS-data er opt-in.** Standardpakken markerer
  `signatureExcluded` og bruker rapport-PDF-en som visuelt bevis. Rettslig
  grunnlag for signaturbilder må vurderes før administratoren slår på
  `includeSignatures`.
- **Kilde-audit er proveniens, ikke historie.** Revisjonsrader følger med som
  `data/audit-snapshot.json` (maks 5 000) og refereres fra
  `provenance/audit.json`. De kopieres aldri inn i målbasens `AuditLog`.
  Importen skriver én ny `CustomerTransfer`-rad i samme transaksjon.
- **Synkron v1 med varig tilstand.** Eksport/import kjører i requesten og
  buffrer ZIP-en i minnet. `CustomerTransferJob` lagrer status, sjekksum,
  kildeinstans, antall, feilkoder, staging-sti og utløp uten PII. En
  bakgrunnsjobb rydder staging hver time. Grensene er 50 MiB per fil,
  500 MiB per pakke, 20 000 oppføringer og 100:1 kompresjon.
- **Serialisering og atomisitet.** Importen tar en radlås på jobben og en
  advisory-lås per pakkesjekksum, og skriver alle DB-rader i én transaksjon.
  Filer skrives med `wx` før commit og slettes hvis transaksjonen feiler.
  Forhåndsvisningstokenet er kortlevd, bundet til aktør/jobb/sjekksum, og
  målbasens fingeravtrykk oppdages på nytt før bekreftelse.

## Arbeidsdager, tidsregistrering og SLA (2026-11-07)

- **Én intern økt per kalenderdag.** `WorkOrder.scheduledFor..scheduledTo` er
  rene datoer. For hver dag finnes nøyaktig én `Visit` med `allDay: true`,
  Oslo-midnatt til neste Oslo-midnatt, `sequence` lik dagindeksen og status
  `PLANNED` ved opprettelse. Oppdragets datofelter avledes fortsatt av
  visittene. `ensureDailyVisits` er idempotent og `reconcileDailyVisits`
  legger til manglende dager, beholder eksisterende dager uendret, og fjerner
  bare rene planlagte dager fram i tid. En dag med `EN_ROUTE`, `ON_SITE`,
  `DONE` eller tidsstempler gir en tydelig konflikt i stedet for sletting.
- **Tid registreres per dag, ikke per oppdrag.** `enRouteAt` er start på
  tilkjøring, `onSiteAt` start på arbeid, `doneAt` arbeid ferdig og
  `travelFromEndedAt` retur-/viderekjøring ferdig. Hver verdi settes bare én
  gang. En montør kan ha flere jobber samme dag; når neste visitt starter
  `EN_ROUTE`, lukkes forrige fullførte visitt sin `travelFromEndedAt` på samme
  tidspunkt. Segmentet er dermed returkjøring for forrige jobb og tilkjøring
  for neste, uten å telles som to reiser i én visitt. Siste jobb på dagen
  lukkes med tjenesten `finishTravelFrom` («Avslutt kjøring» i UI).
- **Summering inkluderer all reisetid.** `travelTo = onSiteAt - enRouteAt`,
  `work = doneAt - onSiteAt`, `travelFrom = travelFromEndedAt - doneAt`, og
  totalen er summen av alle tre. `src/lib/visit-time.ts` eksporterer stabile
  typer og funksjoner for per visitt, per dag og per oppdrag.
- **Kalenderen viser faktisk total tid.** En dag med tidsstempler tegnes som
  tidsstyrt hendelse fra `enRouteAt` til `travelFromEndedAt` når den er
  avsluttet, ellers til `doneAt`, og til «nå» mens den pågår. Dager uten
  tidsstempler er fortsatt heldagsdatoer. Hver dag er en egen hendelse.
- **Dispatch-tildeling gjelder hele oppdraget.** Manuell tildeling eller
  fjerning av montør på én visitt speiles til de øvrige `PLANNED`/`ASSIGNED`
  dagene i samme oppdrag. Automatisk dispatch planlegger hver dag for seg og
  slår derfor bevisst av speilingen (`syncSiblings: false`).
- **SLA krever aktiv avtale.** `resolveSlaPolicyId` har ikke lenger fallback
  til avdelingens eller en global standardpolicy. En klokke starter bare når
  oppdraget (eller kunden) har en `ACTIVE` avtale med gyldig dato og en aktiv
  `SlaPolicy`. Kunder uten serviceavtale får ingen klokke. Første
  `EN_ROUTE`/`ON_SITE` er respons; `DONE` er løsning. Returkjøring
  (`travelFromEndedAt`) er etterspill og gjenåpner eller flytter ikke klokken.
  Dette er en produktbeslutning: løsningstidspunktet er når arbeidet er
  ferdig, ikke når montøren er tilbake.
- **Kontoret planlegger dato, felten registrerer tid.** Oppdragssiden viser
  «Dager og tid» skrivebeskyttet: én rad per arbeidsdag med status,
  tidsstempler og summer for arbeid, tilkjøring, returkjøring og totalt.
  Kontoret oppretter, flytter eller sletter ikke enkeltdager i UI-et; det gjøres
  ved å endre datoperioden (avstemmingen) eller i dispatch/API. Feltkortet
  beholder de tre primære handlingene **På vei**, **På stedet** og **Ferdig**,
  og viser **Avslutt kjøring** som sekundær handling til `travelFromEndedAt` er
  satt. Neste dags økt er startbar selv om en tidligere dag venter på
  avsluttet kjøring.
- **Backfill er engangs og ikke-destruktiv.** `npm run visits:backfill:daily`
  splitter eldre flerdagers heldagsvisiter. Første dag beholder status,
  notater, tidsstempler og montører; nye dager blir `PLANNED` uten kopiert
  tid. Eksisterende visiter får `travelFromEndedAt = null` til de lukkes
  manuelt eller av neste `EN_ROUTE`.
- **Eldre SLA-klokker ryddes, ikke slettes.** `npm run sla:cleanup` finner
  ikke-kansellerte klokker uten aktiv, datogyldig avtale med aktiv policy –
  eller der avtalen nå gir en annen policy – og setter dem til `CANCELLED` i
  en transaksjon med revisjonslogg. Tørrkjøring er standard. Klokker med
  gyldig dekning og allerede kansellerte klokker røres ikke. Kansellerte
  klokker ignoreres av sveipingen, dispatch-prioritering og SLA-panelet.


## Modulær plattform (2026-11-07)

- **Kjerne og moduler, ikke tenants.** Én installasjon har én database og én
  kodebase. Kjernen (auth, brukere, avdelinger, kunder, oppdrag,
  arbeidsdager/tid, revisjon og innstillinger) er alltid på. Øvrige
  kapabiliteter er installasjonsnivåmoduler med en eksplisitt katalog i
  `src/lib/modules.ts`.
- **Av betyr gated kode, ikke slettede data.** `ModuleState` styrer bare om
  sider, handlinger, API-er og arbeidsjobber er tilgjengelige. Tabeller og rader
  røres ikke; en avslått modul kan slås på igjen uten datatap.
- **Avhengigheter valideres i begge retninger.** En modul kan ikke slås på før
  avhengighetene er på, og kan ikke slås av mens en avhengig modul er på.
  Kjernen kan aldri slås av.
- **Eksisterende installasjoner får alt på.** Første oppstart uten
  `ModuleState` bruker `MODULE_PRESET=full` som standard. Nye kjerne-only
  installasjoner setter `MODULE_PRESET=core`. Endringer revideres og caches i
  maks ti sekunder per prosess.
- **Direkte kall feiler lukket.** Navigasjon og faner skjules, men server
  actions, API-ruter og direkte URL-er sjekker modulen på nytt. Søk og
  kundeoverføring filtrerer bort data fra avslåtte moduler.

## P2 produkt og plattform (2026-12-18)

- **FLD-02:** Begge auto-lukkingsmodi kan konfigureres per avdeling; fast
  klokkeslett er standard. AFTER_LAST_VISIT venter `autoCloseDelayMinutes`, og
  begge avbryter ved aktive eller senere besøk samme dag/overnatting. Reisetid
  gjettes aldri; lukking går via `closeWorkOrderState` og `autoClosedAt`.
- **BI-01:** Rapportbyggeren bruker valgbare seksjoner/metrikker og lagrede
  definisjoner med `allowedRoles`, ikke fri pivot/SQL. Tilgang arves fra
  BI-/rapporttilgang; maskerte beløp skrives som «••••» også i CSV/PDF.
- **REV-03:** Prisbok modelleres som `PriceBook`+`PriceBookItem` med tier som
  streng (`GOOD`/`BETTER`/`BEST`), kost/margin som Decimal og gjenbrukes i
  tilbud via eksisterende linje-/MVA-beregning. Kostpris/margin følger
  `billingAmounts`-maskeringen.
- **INV-01:** Retur trekker beholdningen ved SENT (én gang) og reverserer ved
  kansellering; kreditering knytter fakturaen uten nytt trekk. Matching bruker
  2 % / 0,01 toleranse; etterfylling hindrer duplikate åpne ordrer og bruker
  cooldown + radlås.
- **OPS-07:** Bulk v1 dekker arkivering/gjenoppretting, ansvarlig/tekniker,
  tagger og status/prioritet for kunder, utstyr og oppdrag. Delvis suksess
  rapporteres per rad, avviste rader auditeres, og oppdrag i lukket historikk
  kan ikke gjenåpnes via bulk.
- **XFER-01:** Overførings-workeren er en egen prosess med DB-kø og lease;
  app-prosessen starter den bare med `CUSTOMER_TRANSFER_IN_APP_WORKER=true`.
  ZIP strømmes og verifiseres per jobb. Kryptering i adminflyt bruker én delt
  `CUSTOMER_TRANSFER_EXPORT_PASSPHRASE`; automatisk nøkkelrotasjon er en kjent
  begrensning.
- **PLAT-11:** Vedlikeholdsmodus styres av DB-innstilling, med
  `MAINTENANCE_MODE` som umiddelbar nødoverstyring. Helse-, readiness- og
  metrics-ruter er unntatt; offentlig `/api/health` viser ikke oppetid.
- **QUOTA-01:** All opplasting kvoteres via `reserveUploadQuota`/
  `commitUploadQuota`; systemopplastinger (rapport-PDF) belastes kundekvoten
  med intern systembruker. `checkUploadQuota` finnes ikke lenger.

## Pause og avbryt av kjøring/tidskontroll (2026-12-19)

- Pause gjelder aktiv reise- eller arbeidsøkt på visitten; status står stående
  (`EN_ROUTE`/`ON_SITE`), pausetid ekskluderes fra reise-/arbeidstid, og flere
  pauser per økt tillates (`VisitTimePause`).
- Avbryt kjøring (`EN_ROUTE`) reverserer til `PLANNED` og nullstiller
  `enRouteAt`; sporing/pinger ryddes, og første SLA-respons tilbakestilles bare
  hvis ingen andre visiter på oppdraget har svart.
- Avbryt tidskontroll (`ON_SITE`) avslutter aktiv arbeidsøkt (`VisitWorkSegment`)
  og lagrer delvis tid; montøren kan gjenoppta/starte ny økt på samme
  visitt/oppdrag. Visitten blir stående `ON_SITE` til den fullføres.
