# Endringslogg

Alle vesentlige endringer i FSM-plattformen dokumenteres her.
Versjoner følger `package.json` og git-taggene `v<versjon>`.

## Unreleased (dev)

## 0.11.13 — 2026-12-31

- **Rapportskjemaet:** stegknappene for steg 1/2/3 ligger nå i vanlig
  dokumentflyt øverst i skjemaet og ruller bort sammen med innholdet. Bare
  statuslinjen med fremdrift, avvik og kladd er fast når man scroller.

## 0.11.12 — 2026-12-31

- **Rapportskjemaet:** validering og manglende felt vises først når montøren
  har begynt å fylle ut eller har forsøkt å sende, slik at et tomt skjema ikke
  møter en liste over alt som mangler.
- **Rapportskjemaet:** den faste stegstripen komprimeres når siden rulles ned,
  slik at steg 1/2/3 skjules og bare fremdrift, avvik og kladd blir stående.

## 0.11.11 — 2026-12-31

- **Rapportskjemaet:** valideringsoppsummeringen og «Signer og send»-knappen
  ligger nå i normal dokumentflyt nederst i skjemaet etter signaturene, i
  stedet for som en flytende bunnlinje over feltene. Ved manglende utfylling
  vises snarveier som hopper direkte til de manglende sjekkpunktene eller
  enhetsvurderingene.

## 0.11.10 — 2026-12-30

- **Rapportskjemaet (ny klikkbane-analyse):**
  - Påkrevde, synlige sjekkpunkter uten svar – også bildefelt uten HTML
    `required` – stopper innsendingen med en melding om hva som mangler, i
    stedet for at serveren avviser med «ugyldig-data» etter
    forhåndskontrollen.
  - Innsending sperres mens bilder lastes opp eller ligger i den lokale køen,
    så et bilde ikke blir utelatt fra en låst rapport uten at montøren ser det.
  - Forhåndskontrollen åpnes ikke før nettleserens påkrevde felt er gyldige.
  - Feilbanneret fra en avvist innsending forsvinner når montøren begynner å
    rette skjemaet eller prøver å sende på nytt.
  - Ankeret `#bilder` settes bare på første synlige enhet, ikke på hver enhet
    (unike DOM-id-er).
  - «Signer og send rapport» bruker primærknappestil, ikke fare-stil.
- **Rapportskjemaet (KP-oppfølging):**
  - Nettleserens egen valideringsboble er byttet ut med appens oversatte
    feltmeldinger og en oppsummering i den faste handlingslinjen, med samme
    valideringshjelper som `ValidatedForm` nå deler
    (`components/forms/form-validation.ts`).
  - Deaktivert send-knapp viser årsaken rett over knappen, ikke bare øverst i
    skjemaet.
  - Mangellisten navngir enheten når flere enheter deler malen, og bruker
    `role="status"` så skjermlesere ikke avbryter for hvert tastetrykk.
  - `?error=` fjernes fra adressen når banneret skjules, så reload ikke henter
    fram gammel feil.
  - Bildesteg og stegstripe viser pågående opplastinger (`0+1`), og «Fullfør
    enhet»/sveip forklarer at bildet lastes opp i stedet for å kalle feltet
    ubesvart.
- **Rapportskjemaet (KR-oppfølging):**
  - På mobil blir varsler og valideringsoppsummering stående synlig mens et
    felt har fokus; bare send-knappen skjules mens montøren skriver.
  - Radiogrupper får sjekkpunktets legend som feltnavn i valideringsmeldingen,
    og den innebygde feilmeldingen settes etter legend/alternativlabel i
    stedet for inne i labelen.
  - Første endring rydder bare feilen for feltet som rettes; resten av
    oppsummeringen står til de også er rettet eller skjemaet sendes på nytt.
  - Innebygde feltmeldinger har ikke lenger egen `role="alert"`; oppsummeringen
    og `aria-describedby` står for opplesningen.
  - Manglende enhet/vurdering/svar forklares ett sted (over send-knappen) i
    stedet for både øverst i sjekkpunktene og ved knappen.
- **Rapportskjemaet (NT-oppfølging):**
  - Valideringsoppsummeringen viser bare meldingen (som alt navngir feltet) i
    stedet for «Felt: Felt er påkrevd.» – også i `ValidatedForm`.
  - Sperrelisten viser alle grunnene samtidig (enhet, vurdering, manglende svar)
    i stedet for bare den første.
  - «Ingen enheter» forklares også ved «Legg til enhet».
  - Den faste handlingslinjen har maks høyde og eget rullefelt for varsler, og
    rullefeltet får ekstra bunnplass når varsler vises.
  - Oppsummeringslenker ruller til gruppens fieldset for radiogrupper og
    avkrysninger, mens fokus settes på selve kontrollen.
- **Rapportskjemaet (PL-oppfølging):**
  - Påkrevde bilder som fortsatt lastes opp telles ikke lenger som «mangler
    svar» samtidig som opplastingsvarselet vises.
  - Manglende vurdering navngir nå enhetene på samme måte som manglende svar.
  - Validering av en radiogruppe gir én feil, og feilmeldingen knyttes til
    alle alternativene i gruppen.
  - Fokus og rulling på feilfelt deles med `ValidatedForm`; rullingen gjentas
    etter at mobilens tastatur har endret viewporten.
- **Rapportskjemaet (QN-oppfølging):**
  - Rydding av en valideringsfeil tar med alle alternativene i radiogruppen, så
    ingen står igjen med `aria-invalid` mot en slettet melding.
  - Den forsinkede korreksjonsrullingen avbrytes når brukeren selv ruller,
    taster eller navigerer, og ved en ny valideringsfeil.
  - Sperrelisten bruker et rent enhetsnavn uten ikon (`unitName`) i stedet for
    overskriftsetiketten med 🔧.
- **Rapportskjemaet (RN-oppfølging):**
  - Når en ugyldig kontroll er borte (remount/sletting), rydder `clearFormIssue`
    bare feilen som hører til den, ikke alle feilene i skjemaet.
  - Utsatt korreksjonsrulling avbrytes når skjemaet unmountes (navigasjon eller
    bytte av oppdrag).
  - Valideringsfeil for felt som forsvinner (slettet enhet eller skjult
    betinget felt) fjernes fra oppsummeringen etter at DOM-en er oppdatert.

## 0.11.9 — 2026-12-30

- **Rapportskjemaet (klikkbane-audit):**
  - «Marker oppdraget som fullført» i forhåndskontrollen står nå av som standard,
    nullstilles hver gang dialogen lukkes og sendes bare med når montøren har
    krysset av bevisst. Før kunne et tidligere valg bli med på en ny innsending
    uten at avkrysningen var synlig.
  - Kommentaren på et tilstandsfelt huskes når montøren bytter til et annet svar
    og tilbake, og en skjult kommentar blir ikke lenger med i den signerte
    rapporten. Lokale kladder beholder teksten også når feltet er skjult.
  - Lokal kladdegjenoppretting sperrer autolagring og kaster ventende timere til
    de gjenopprettede feltene er rendret på nytt, så en kladd skrevet midt i
    remounten ikke kan overskrive den nyere lokale kladden med tomme felt.
  - Hopplenkene i «mangler»-varselet lagrer felt-id i stedet for DOM-id og regner
    ut ankeret ved klikk, så de fortsatt virker etter remount og gjenoppretting.
  - «Sett alle til OK» og enhetens hurtigfullføring rydder hverandres
    angre-tilstand, og sletting av en enhet rydder all enhetslokal tilstand
    (angre, revisjoner, oppfølgingsvarsler og duplikatfeil).
  - Bekreft-knappen kan ikke sende inn to ganger mens server-handlingen pågår,
    og nettleserens påkrevde felt valideres før innsendingen slippes gjennom.
  - Stegstripen viser bare bilde-steget når malen har bildefelt, og nummererer
    stegene etter det som faktisk finnes.

## 0.11.8 — 2026-12-28

- Sikkerhetsoppdatering: Prisma CLI-laget i Docker-imaget overstyrer nå
  `mysql2` til 3.27.0, slik at CVE-2026-139877 / GHSA-f763-mv98-7rv9 ikke
  lenger finnes i publiserte image. Docker-bygget skanner imaget med Trivy før
  publisering.
- Rensket eksempel-URL-er for database i `.env.example`, Azure-eksempelet og
  `docs/OPERATIONS.md` slik at de ikke ligner reelle hemmeligheter.
- TruffleHog-skjermingen bruker en smal ekskluderingsliste for de tre kjente
  eksempelfilene ved fullhistorikk-skann; push og PR skanner dem fortsatt.
- Oppdaterte Debian-digest, CodeQL-actions, TruffleHog 3.100.2,
  dependency-review-action 5.0.1, Playwright 1.66.1 og Lighthouse 13.9.1.

## 0.11.7 — 2026-12-21

- Restore-testen setter `search_path` til `public, pg_catalog` under
  gjenoppretting av den midlertidige testdatabasen, slik at SQL-funksjoner som
  `fsm_search_norm()` kan bruke `unaccent` og ukentlig restore-test faktisk
  fullfører.

## 0.11.6 — 2026-12-21

- Sikkerhetsoppdatering: `mysql2` overstyres til `^3.27.0` for å lukke
  GHSA-f763-mv98-7rv9 (SQL-injeksjon i `mysql2` 3.24.6 og eldre) som kom via
  `prisma`. `npm audit` er igjen 0 sårbarheter.

## 0.11.5 — 2026-12-21

- Docker Compose sender nå `REQUIRE_2FA_ROLES` videre til appen, slik at
  produksjon og kundeinstallasjoner kan pålegge to-trinns verifisering for
  privilegerte roller.
- `scripts/backup-freshness.sh` bruker alle filnavnmønstre når den finner nyeste
  backup, slik at krypterte `.age`-backuper blir gjenkjent og kontrollert.

## 0.11.4 — 2026-12-21

- **Sikkerhet og kvalitet:** lukket åpne CodeQL- og avhengighetsfunn.
  Oppdaterte `eslint-config-next` og `typescript-eslint` slik at avhengighetene
  ikke lenger drar inn sårbare `minimatch`-versjoner (`npm audit` er nå 0).
- Skrev om SCIM-filtertokeniseringen og HTML-saniteringen til lineære
  skannefunksjoner uten tilbakesporing, med gjentatt sanitering slik at nøstede
  script/style-tagger og kommentarer ikke blir stående.
- Rettet XML-dekoding i SMS-innboks (unngår dobbelt-unescaping), backslash-
  escaping i CSV/Markdown-hjelpere og URL-sjekker i FCM-testene.
- Fjernet logging av demopassord og miljøavledede e-post-/navneverdier i
  CLI-hjelpere; bruker nå trygge meldinger og unik, upartisk
  referansegenerering med kryptografisk tilfeldighet i arbeidsoppdragsnumre.

## 0.11.3 — 2026-12-21

- Rettet tilgjengelighetsfeil i kundeoverføringen: filfeltet er nå koblet til
  ledeteksten via `Field` og eksplisitt id, slik at skjermlesere får et navn på
  filopplastingskontrollen.

## 0.11.2 — 2026-12-21

- Rettet tilgjengelighetsfeil i `Field`: når kontrollen hadde eksplisitt `id`
  (for eksempel avdelingsskjemaet), pekte `label` på en annen id og feltene
  mistet tilgjengelig navn. Field bruker nå barnets id når det finnes, slik at
  label, hjelpetekst og feilmelding kobles til riktig kontroll.

## 0.11.1 — 2026-12-21

- **Plattformdekkende UI-samsvar:** alle hovedflater bruker nå samme
  komponenter og tokens etter `docs/DESIGN.md`: `PageShell`, `PageHeader`,
  `Card`/`SectionCard`, `Field` + `Input`/`Select`/`Textarea`,
  `Button`/`SubmitButton`/`buttonClassName`, `ErrorBanner`, `EmptyState`,
  `StatusBadge`, `.office-table` og `.type-*`-klassene.
- Gjennomgått: innstillinger og admin, faktura/tilbud/prisbok, lager/innkjøp/
  utlegg, oppdrag og dashbord, feltappen (Field Pulse), kunder/utstyr/kalender,
  rapporter/rapportbygger/bookinger, kundeportal/sporing/PDF-viser, søk/
  dokumenter/meldinger, HMS, varsler, 404, lasting og feilsider.
- Fjernet lokale `INPUT`/`LABEL`-konstanter, rå Tailwind-palettfarger og
  vilkårlige knappevarianter; ett tydelig primærvalg per flate og destruktive
  handlinger som `danger-outline`. Rå hex er byttet til tokens der token finnes.
- Delte komponenter ryddet: `SectionCard` uten dekorativ signalfarge og med
  `type-title-3`, `ConfirmDialog` med felles knappestiler, `RouteError` og
  `NotFound` med felles ramme og tokens.

## 0.11.0 — 2026-12-21

- **Tilbud → ordre + arbeidsordre i én operasjon:** aksepterte tilbud har én
  primærknapp «Opprett Ordre & Arbeidsordre». Den oppretter salgsordre og
  arbeidsoppdrag i én transaksjon, kobler dem sammen og oppdaterer tilbudet.
  Operasjonen er idempotent dersom ett eller begge ledd allerede finnes, og
  avviser tilbud som ikke er akseptert. Tilbudssiden viser lenke til både
  salgsordren og arbeidsoppdraget.
- **Arbeidsordre fra ordre:** ordresiden har en tydelig primærhandling for å
  opprette og koble arbeidsoppdrag når ordren mangler det, i tillegg til å lenke
  eksisterende oppdrag.
- **UX-samsvar med Laws of UX:** ordre-, regnskaps- og varetellingssidene bruker
  nå plattformens felles komponenter og tokens: PageShell, PageHeader, Card,
  Field/Input/Select/Textarea, Button/buttonClassName, ErrorBanner, EmptyState,
  StatusBadge og office-table. Ett tydelig primærvalg per flate (Von Restorff),
  samme utseende for samme rolle (Similarity), tydelig gruppering (Common
  Region) og 44 px trykkflater (Fitts). Ordresiden har fått riktig PageShell-
  ramme også på detaljsiden.
- Nye oversettelsesnøkler for samlet konvertering og salgsordrelenke på
  nb/en/pl/de.

## 0.10.3 — 2026-12-21

- Rettet brødsmulestier for de nye sidene: bilag, kontoplan, MVA, bank,
  revisjon, årsregnskap og varetelling bruker nå oversatte etiketter også i
  engelsk demo. `/ordre/ny` og `/regnskap/bilag/ny` viser riktig tittel i
  stedet for «New work order».

## 0.10.2 — 2026-12-21

- Alle nye sider for salgsordre, regnskap, varetelling og årsregnskap er
  lokalisert med next-intl på nb/en/pl/de. Engelsk er nå standard i demoen også
  for disse sidene, med egne fragmenter for ordre, regnskap, varetelling og
  årsregnskap og oversatte feil-/suksessmeldinger.

## 0.10.1 — 2026-12-21

- Rettet tidsavhengig feil i `runShutdown`: når den globale tidsgrensen er
  brukt opp, avbrytes resten av oppryddingskøen selv om timeren fyrer et par
  millisekunder før klokken har passert fristen. Hindrer at senere oppgaver
  kjøres etter en timeout og stabiliserer `shutdown.test.ts` i CI.

## 0.10.0 — 2026-12-21

### Minimumsnivå for tilbud, faktura, ordre og regnskap (2026-12-21)

- **Tilbud:** linje- og dokumentrabatt før MVA, konfigurerbare MVA-satser og
  valuta per tilbud med lagret NOK-kurs, versjonering ved sending/ny versjon fra
  sendt, utløpt eller avslått tilbud, lagret akseptinformasjon, avdelingsscope
  på koblede data og server-generert tilbuds-PDF fra uforanderlig snapshot.
- **Faktura og kreditnota:** server-PDF og uforanderlig snapshot med selger- og
  kjøperopplysninger, org.nr/MVA, adresse, bank, KID, MVA-spesifikasjon per
  sats, rabatt og valutakurs. Kreditnota også for betalte fakturaer med egne
  kreditnotalinjer, refusjonsregistrering og MVA per linje ved blandede satser.
  Reversering av feilregistrert betaling, idempotens/radlåsing og
  dobbeltfakturasperre mot tilbud, oppdrag, rapport og salgsordre.
- **Purring:** innebygd purreserie og inkassovarsel (minst 14 dagers frist) med
  e-post/SMS, konfigurerbart gebyr og rente, historikk og revisjon.
- **Fakturagrunnlag:** forslag fra timer, materialer, utlegg og rapportlinjer
  med redigerbar forhåndsvisning, koblet til oppdrag/tilbud/salgsordre.
- **Regnskap (ny modul):** norsk tilnærmet kontoplan, bilag og hovedbok med
  balansekontroll og periodelås, MVA-melding per termin, bankavstemming med
  KID/OCR-import og matching, revisjonspakke (ZIP med kontrollsummer) og
  automatisk bokføring fra faktura, kreditnota, betaling, refusjon og lager.
  Regnskapssynken mot Fiken/Tripletex/PowerOffice er utvidet med inkrementell
  betalingssynk, retry, kreditnota-/refusjonssynk, MVA-kodekart, bakgrunnssynk
  og to-veis avstemming.
- **Salgsordre (ny modul):** kunde-/salgssordre med ordrenummer
  `SO-ÅÅÅÅ-NNNNN`, 1:N-kobling til arbeidsoppdrag, konvertering fra tilbud,
  fakturakobling og bro fra eksterne ordrer med synlig ordrenummer/kilde på
  oppdraget. Nye sider under `/ordre` og API under `/api/ordre`.
- **Varetelling:** tellelister per lokasjon, telling med oppslag/strekkode,
  avviksrapport, låsing og justering av lagerbeholdning med revisjonsspor.
- **Årsregnskap:** resultatregnskap, balanse, redigerbare noter og
  årsrapport-PDF per regnskapsår, med finalisering og uforanderlig snapshot.
- **EHF/Peppol og API:** EHF Billing 3.0/Peppol BIS 3.0-XML for faktura og
  kreditnota (eksport/API, sending skjer eksternt), samt begrenset v1-API for
  faktura: list, hent og registrer betaling med idempotens og nye scopes.
- **Innstillinger og fallback:** redigerbare MVA-satser, valutaer og
  leverandørfelter under merkevare/fakturainnstillinger; tilbud, faktura,
  ordre og regnskap forblir valgfrie moduler, og kjerneflyten virker uten dem.

## 0.9.24 — 2026-12-19

### Pause og avbryt for kjøring og tidskontroll (2026-12-19)

- Visittiden kan pauses mens status er `EN_ROUTE` eller `ON_SITE`. Pauser
  lagres i `VisitTimePause`, flere pauser per økt er tillatt, og pausetiden
  trekkes fra i reise- og arbeidstid (telleren fryses).
- «Avbryt kjøring» mens `EN_ROUTE` setter visitten tilbake til `PLANNED`,
  nullstiller `enRouteAt`, sletter posisjonspinger, tilbakekaller sporingslenker
  og tilbakestiller første SLA-respons hvis ingen andre visiter har svart.
  Handlingen revisjonsloggføres.
- Arbeidstid registreres i `VisitWorkSegment`. «Avbryt tidskontroll» mens
  `ON_SITE` avslutter aktiv økt og lagrer delvis arbeidstid; montøren kan
  gjenoppta eller starte ny økt på samme visitt/oppdrag, og fullføre som før.
- Nye serverfunksjoner `pauseVisitTime`, `resumeVisitTime`, `abortVisitTravel`,
  `abortVisitWork` og `startVisitWork`, feltknapper med bekreftelse, pauset
  teller og revisjonsoversettelser på alle språk.

## 0.9.23 — 2026-12-18

### P2 Produkt og plattform (2026-12-18)

- **FLD-02:** auto-lukking av siste kjøring per avdeling. `AutoCloseMode` er
  `OFF`, `FIXED_TIME` (standard, klokkeslett Europe/Oslo) eller
  `AFTER_LAST_VISIT` (N minutter etter siste fullførte besøk). Policyen lukker
  bare når alle dagens besøk er fullført og avbryter ved senere/aktive visiter
  eller overnatting; aldri gjetting av ulønnet reise. Idempotent schedulerjobb,
  revisjon `workorder.auto_closed`, avdelingsinnstillinger og feltforklaring.
- **BI-01:** rapportbygger med valgbare seksjoner/metrikker
  (omsetning, kostnader, margin, timer, oppdrag, fakturaer, utlegg), filtre,
  lagrede `ReportDefinition`-definisjoner, `allowedRoles`, PDF/CSV-eksport med
  felt-RBAC-maskering (`••••`) og revisjon av kjøringer/eksport.
- **REV-03:** prisbok med gode/bedre/best-tiers, kostpris/margin og
  publisering; gjenbruk av prisbok (eller valgt tier) i tilbud via
  `applyPriceBookToQuote` uten å duplisere MVA-/linjelogikk. Margin- og
  kosttall følger `billingAmounts`-maskeringen.
- **INV-01:** leverandørfakturaer med serverberegnede summer, treveismatching
  mot mottatt mengde/pris og duplikatsperre; returer/kreditt med lagerbevegelse
  ved SENT og sikker reversering; ordreutsending i JSON/CSV/EDI med
  `PurchaseOrderDispatch`; serie-/lotsporbarhet på mottak, forbruk og retur;
  automatisk etterfylling med `ReorderRule`, radlås, cooldown og idempotente
  innkjøpsutkast. Nye sider under `/lager/innkjop/*` og API.
- **PLAT-11:** vedlikeholdsmodus fra admin-innstilling (`MaintenanceModeSetting`)
  med `MAINTENANCE_MODE` som nødoverstyring. Vanlige sider/API-er svarer 503
  med `Retry-After`; `/api/health`, `/api/ready`, `/api/metrics` er unntatt.
  `uptimeSeconds` er fjernet fra offentlig `/api/health`.
- **XFER-01:** strømmende ZIP-skriving og verifisering (EOCD, sentralkatalog,
  CRC32/SHA-256) uten hele arkivet i minnet; DB-kø med atomisk lease
  (`FOR UPDATE SKIP LOCKED`), fornying, stale-requeue og dead-letter; egen
  worker-prosess `npm run transfer:worker`; kryptert eksport (`.fsmenc`,
  AES-256-GCM/scrypt) med nøkkelnedlasting i adminflyten og revisjon.
- **OPS-07:** masseoperasjoner for kunder, utstyr og oppdrag (arkiver,
  gjenopprett, tildel ansvarlig/tekniker, legg til/fjern tag, status/prioritet)
  med forhåndsvisning, resultat per rad, scope-/tilgangskontroll og
  hash-kjedet revisjon; delvis suksess og idempotens.
- **PLAT-10:** digest-pinnede base images (node, Debian, Postgres, Redis,
  Caddy, MinIO) og Prisma CLI-integrity; SBOM + provenance i image-bygget;
  SHA-pinnede CodeQL/secret-scanning/dependency-review/Trivy i CI;
  `scripts/verify-supply-chain.mjs` og `docs/SUPPLY-CHAIN.md`.
- **PLAT-12:** performance-budsjett for klientbundler og skjermbildemanifest
  med dimensjoner/SHA-256, verifisert i CI; `docs/PERFORMANCE-BUDGET.md`.
- **QUOTA-01:** alle opplastingsveier bruker atomisk reservasjon/kvittér
  (`/api/upload`, kladdesignaturer, rapport-PDF-cache og kundeoverføring);
  bruker- og kundekvoter er additive, samtidighetstestet og
  `checkUploadQuota` er fjernet.

## 0.9.22 — 2026-12-17

Rapport-, revisjons- og avtale-PDF-er følger nå språket i forespørselen:

- Rapport-PDF og revisjons-PDF sender locale fra NEXT_LOCALE/DEFAULT_LOCALE til
  ReportDocument, så etiketter (KUNDE/OPPDRAG/Avvik, svarlabels osv.) blir
  engelske i det engelske demomiljøet i stedet for blandet norsk/engelsk.
- Språket inngår i PDF-hashen, så en PDF i en annen locale ikke gjenbruker feil
  språkversjon fra cachen.
- Avtale-PDF (web og API v1) bruker forespørselens språk når ?locale mangler.

## 0.9.21 — 2026-12-17

Rydder de siste norske strengene i det engelske demomiljøet:

- Brødsmulestien bruker oversatte nav-nøkler også for faktura, tilbud, lager,
  utlegg, avtaler, lønnsomhet, bookinger og meldinger (ingen rå segmentnavn).
- Revisjonsloggen oversetter eksport-handlingene (faktura-CSV, kundeportal,
  bevispakke, revisjonslogg-ZIP, lønnsomhet og lønnsgrunnlag) ved visning.
- Demo-seeden oppdaterer de seks innebygde HMS-malene til engelsk tittel,
  rapportnavn, beskrivelse og feltetiketter/valg (samme id-er og struktur).

## 0.9.20 — 2026-12-17

Rettelser i demo-seeden og reset-oppsettet etter første kjøring mot en tom
database: gjenbruker migreringens standardavdeling i stedet for å kollidere med
unik `isDefault`, skriver måleravlesninger etter visittene (fremmednøkkel),
inkluderer `metadata` i revisjonsradenes hash-kjede (verifisert med
`npm run audit:verify`), og reset-skriptet monterer demo-opplastingsvolumet i
seed-containeren slik at demodokumentene havner i riktig volum.

## 0.9.19 — 2026-12-17

Utgivelsen samler komplettering av påbegynt funksjonalitet, RBAC-01 med
redigerbar feltmatrise, kontor/felt-bryter, alfabetisk innstillingsmeny og
støtte for offentlig demomiljø (DEMO_MODE/DEFAULT_LOCALE, engelsk demo-seed,
timevis nullstilling).

### Offentlig demomiljø (demo.eqal.no)

- `DEMO_MODE=true` viser et demokonto-panel på `/logg-inn` med de fire
  offentlige kontoene og knapper som fyller inn e-post/passord uten å sende
  skjemaet. Panelet rendres aldri uten `DEMO_MODE=true`.
- `DEFAULT_LOCALE` styrer standardspråket når `NEXT_LOCALE` mangler (demo:
  `en`); uten variabelen er standard fortsatt `nb`.
- `scripts/seed-demo-en.ts` fyller en tom demodatabase med engelske data for
  alle moduler (relativt til dagens dato) og fire demo-kontoer, med gyldig
  hash-kjedet revisjonslogg. `docker-compose.demo.yml`, `deploy/demo/` og
  `docs/DEMO.md` beskriver stack, Caddy og timevis nullstilling.

### Kontor/felt-bryter og alfabetisk innstillingsmeny

- **Visningsmodus:** interne brukere med `workorders.view` kan bytte mellom
  Kontor (`/`, lys kontorstil, kontomeny) og Felt (`/mine-oppdrag`, mørk
  feltstil, feltmeny) fra en to-delt bryter i hamburgermenyen. Valget lagres i
  cookien `fsm_view_mode` (ett år), styrer tema, navigasjon og mobilbunnlinje,
  og respekteres av `/`-redirecten (montør med «office» blir på dashbordet;
  kontor med «field» sendes til feltflaten). Kundeportalen er alltid kontor.
- **Innstillinger:** fane-raden er erstattet av en tilgjengelig rullegardín
  (`<select>`) med samme valg og `?tab=`-dype lenker. Rekkefølgen er alfabetisk
  på kanoniske nøkler og er identisk i alle språk; standardfanen når ingen er
  valgt er første tillatte i denne rekkefølgen. Ubrukt `settings.tabsHint` er
  fjernet.

### RBAC-01: redigerbar feltmatrise og granulering

- **Redigerbar matrise:** Innstillinger → Roller viser nå nedtrekksvalg per
  gruppe og rolle. Lagring skjer via server action → `saveFieldPolicyMatrix`,
  krever ADMIN eller `settings.manage`, normaliseres (ADMIN alltid full,
  CUSTOMER/USER aldri over standardnivået) og auditeres med
  `settings.fieldPolicy.updated`. Overstyringen lagres i nye
  `FieldPolicySetting` (migrasjon) og leses med kort TTL-cache.
- **Eksplisitte feltnøkler:** `fields.customerContact`, `fields.billingAmounts`,
  `fields.reportSignatures` og `fields.payrollAmounts` er nå ordinære
  rettighetsnøkler (gruppe «Feltnivå») som kan gis til en bruker eller rolle i
  UI-en; de inngår ikke i noen rolles standard.
- **Håndheving:** lagret matrise trås gjennom customers, invoices, søk, API v1,
  utlegg og BI. Nye flater: rapport-PDF og revisjons-PDF/-side maskerer
  signaturer uten å lagre maskerte varianter i delt PDF-cache; kontrakter
  maskerer prislistebeløp uten `billingAmounts`; BI/lønnsomhet følger
  aggregatpolicy (inntekt/kost/resultat, `••••` i CSV) og skjuler
  per-tekniker-rader på «own»-nivå; utlegg totaler maskeres.
- **Dokumentasjon:** `docs/RBAC.md` oppdatert til v2, inkludert eierbeslutning om
  at `reportSignatures` forblir én gruppe (montører ser begge signaturer fordi
  de samler dem inn på enheten).

### Komplettering av påbegynt funksjonalitet

- **OCR i Docker:** `tesseract.js` og `tesseract.js-core` er eksterne pakker i
  `next.config.ts`, worker-stien løses eksplisitt (package-resolve med fallback
  til `node_modules`), og `Dockerfile` kopierer pakkene og runtime-avhengighetene
  inn i sluttsteget. Skannede PDF-er får tekstlag i produksjonsimaget.
- **Egendefinerte oppdragsstatuser i felt og kalender:** feltdetaljen viser og
  velger egendefinerte statuser gjennom samme action, revisjon og
  tilgangskontroll som kontoret; heltekort, oppdragsliste, FullCalendar-kort
  og ICS-feeden viser det egendefinerte navnet.
- **Live posisjon fra hero-kortet:** automatisk posisjonsdeling starter også på
  `/mine-oppdrag` når heltevisitten er På vei eller På stedet og avdelingen har
  sporing på; en modul-lås hindrer at forsiden og detaljsiden starter hver sin
  klokke.
- **Arbeidsadresse i rapport-PDF og dashbord:** rapportens adresseblokk følger
  `workOrderAddress` (oppdragets adresse, deretter kundested, deretter kunde);
  dashbordets kø-, tavle- og «neste oppgave»-kort viser samme adresse.
- **PDF-komprimering:** hopper over alt komprimerte filer via metadata,
  `--concurrency` (1–3), `--report` med gjenopptak, og bytter først etter
  `qpdf --check` og likt sideantall.
- **PDF-karantene:** scheduler-jobben varsler administratorer daglig og sletter
  originaler eldre enn 30 døgn (`npm run pdfs:quarantine` for manuell kjøring).

## 0.9.18 — 2026-12-16

Avhengigheter: `semver` pinnet til 7.8.6 med override, slik at `npm audit`
(og CI-steget Sikkerhetsrevisjon av avhengigheter) er ren.

## 0.9.17 — 2026-12-16

Dockerfile: base-steget har en `DEBIAN_SECURITY_REFRESH`-arg som invaliderer
byggcachen når Debian har fått sikkerhetsfikser. Første gang henter den
shadow-utils/login med fiks for CVE-2026-150246. Ingen funksjonelle endringer.

## 0.9.16 — 2026-12-02

Live posisjon: hver posisjonsping varsler sanntidskanalen, så kontorets kart og
dispatch henter nye markører uten manuell oppdatering. Posisjonsdeling starter
automatisk når visitten er På vei eller På stedet (montøren kan stoppe den;
valget huskes på enheten), og fortsetter også mens montøren er På stedet.

## 0.9.15 — 2026-12-02

Felt: på oppdrag som går over flere dager kan montøren velge hvilken dag
statusknappene gjelder (`?dag=<visitt>`), også en tidligere dag, og avslutte
den der. Valgt dag beholdes etter statusendring og «Avslutt kjøring». Dagene i
tidslinjen er klikkbare.

## 0.9.14 — 2026-12-02

- Forfalte oppdrag kan flyttes: planlagte dager i fortiden fjernes når perioden
  endres, mens dager med tidsregistrering eller pågående/ferdig status fortsatt
  er beskyttet. Redigeringssiden viser nå den konkrete årsaken når en endring
  stoppes, i stedet for en generell feil.
- Rapportfelt av typen tall kan merkes som «måleravlesning». Når rapporten
  sendes inn, skrives verdien til hver enhets målerhistorikk (timeteller,
  sykluser) med kilde REPORT, i samme transaksjon som rapporten.

## 0.9.13 — 2026-12-02

Lager: lokasjonsvelgeren på varekortet bygget alternativene fra eksisterende
beholdningsnivåer, så en vare som ikke allerede lå på en bil/lokasjon kunne
aldri flyttes dit. Alle lokasjoner brukeren har tilgang til vises nå, med
beholdning der det finnes.

## 0.9.12 — 2026-12-02

Teknikere kan abonnere på sin egen kalender fra feltappen. Feeden er les-only,
scopet til egne tildelte oppdrag i egen avdeling, og oppdateres når oppdrag
flyttes, endres eller kanselleres. Hver hendelse har `LAST-MODIFIED` fra
oppdraget/visitten, og adressen følger oppdragets adresse med kundeadresse som
fallback. Innstillingene bruker konfigurert offentlig adresse.

## 0.9.11 — 2026-12-02

Middleware-omdirigeringen for kundeportalen bruker absolutt URL igjen
(konfigurert adresse, ellers forespørselens vert). En relativ `Location` fra
middleware gir 500 i Next, som vist i E2E-testen for kundeportalen.

## 0.9.10 — 2026-12-02

Prisma-CLI-steget i Dockerfile pinnet `effect` til 3.22.6 også der, så det
ferdige imaget ikke lenger inneholder 3.20.0 (CVE-2026-121707). Byggetrinnet
hadde egen npm-installasjon og arvet ikke overrides fra package.json.

## 0.9.9 — 2026-12-02

Container-imaget fjerner npm og npx fra kjøresteget. De er byggeverktøy, brukes
ikke ved oppstart, og npm-en i base-imaget drar med seg en egen node-tar som
Trivy flagger med 18 HIGH-CVE-er. Ingen funksjonelle endringer.

## 0.9.8 — 2026-12-02

### Rettet etter tilbakemelding fra produksjon
- Sesjonscookien varer i 30 døgn og fornyes ved bruk, ikke 12 timer. Samme
  levetid brukes både av next-auth og av cookien som skrives ved innlogging.
- Avtalers sluttdato følger startdato og intervall; en manuelt valgt sluttdato
  beholdes.
- Lagerlokasjon kan opprettes av admin uten egen avdeling: admin får
  avdelingsvalg, serveren faller tilbake til standardavdelingen, og feil vises
  i skjemaet.
- Egendefinerte oppdragsstatuser: ny `WorkOrderCustomStatus`, `customStatusId`
  på oppdrag og innstillings-UI. Enum-statusen styrer fortsatt logikken, mens
  den egne statusen er visningsnavnet.
- Kontaktmaskering er fjernet: kontor, admin og montør ser telefon og e-post.
  Portalen er avgrenset til egen kunde i spørringene.
- Oppdragets adresse vises i kalender, dispatch, oppdragslister og detaljsider
  når den er lagt inn; ellers kundested eller kunde.
- Hero-kortet i feltappen åpner oppdraget, har egen «Til skjema»-knapp og
  På vei / På stedet / Fullført.
- Alle brukerlenker bygges fra `publicBaseUrl`: `APP_URL`, deretter
  `NEXTAUTH_URL`, deretter `X-Forwarded-Host` kun med `TRUST_PROXY=true`.
  Loopback-verter avvises i produksjon, og omdirigeringer bruker relativ
  `Location`.

## 0.9.7 — 2026-11-14

## 0.9.6 — 2026-11-13

### Felt
- «Avslutt kjøring» har 44 px trykkflate, og manglende sjekkpunkter er egne
  hoppknapper som scroller til og fokuserer feltet. Kommateksten ligger igjen
  som skjermlesertekst.
- Etter innsending går feltflyten til neste tildelte oppdrag med kvittering når
  et slikt finnes; ellers som før. Kontorløpet er uendret.
- Bilder tatt uten dekning lagres i IndexedDB og lastes opp automatisk når
  nettet kommer tilbake. Køen overlever refresh og OS-drap av PWA, vises som
  ventende miniatyrer, og ryddes når rapporten er sendt.
- «Neste jobb» har egen lenke til oppdraget, «Ta oppdrag» går til oppdraget i
  stedet for toppen av listen, og «Vis flere» beholder posisjonen via anker.

### Kontor
- `?side=` klemmes til siste side i tilbud, faktura og avtaler.
- Kvitteringsparametere (`?versioned=`, `?overdueSweep=`, `?meldt=`) fjernes fra
  URL-en etter at toasten er vist; feilparametere blir stående.
- Utlegg viser lokaliserte datoer, bruker `IsoDateInput`, har synlig
  statusfilter og paginering (i minnet, siden tjenesten henter maks 200).

### Kontor
- Oppdragslisten har klikkbar rad med tittellenken som tilgjengelig inngang, og
  indre kontroller ligger over radlenken.
- Tildeling, gjenoppretting og utleggsskjemaene bruker `SubmitButton`, så
  knappen låses og viser «lagrer …» mens serverhandlingen går.

### Utvikling
- `src/lib/error-codes.ts` har 162 typede feilkoder. Produsenter bruker
  `satisfies ErrorCode`, og en test feiler hvis en kode produseres uten å stå i
  registeret eller mangler i modulens feedback-mappe. `tilbud` manglet
  `quote.duplicate` og har fått den.
- `npm run seed:demo` fyller utviklingsbasen med kunde, avtale, oppdrag,
  rapport, tilbud, faktura, lager og utlegg. Idempotent, nekter i produksjon og
  krever `SEED_DEMO_CONFIRM=ja`.

### Drift
- Scheduleren har ±10 % jitter per runde og hopper over kjøringer som overlapper,
  med logglinje. Vedlikeholdsgenereringen kjører opptil 3 planer samtidig
  (`MAINTENANCE_CONCURRENCY`) med isolerte feil og uendret rekkefølge.
- `/api/metrics` deler innsamlingen i 12 sekunder (`METRICS_CACHE_SECONDS`), så
  samtidige Prometheus-skrapinger ikke gjør ni `COUNT` hver.

### Drift
- SLA-sveipet henter forretningskalenderen én gang per avdeling per kjøring
  (før: to oppslag per klokke), og forfalte varsler behandler hele etterslepet
  med `orderBy` og paginering i stedet for å stoppe etter 100. Mottakere hentes
  én gang per avdeling.
- `npm run pdfs:compress` komprimerer opplastede PDF-er med Ghostscript
  (`/ebook`), beholder originalen som hardlenke i `uploads/.pdf-originals/` og
  bytter bare når filen blir minst 10 % mindre. Tørrkjøring mot dev-biblioteket
  anslår 0,8–1,6 GB besparelse. Ghostscript er lagt i Docker-imaget.

### Kvalitet og drift
- Feltappen har ett-trykks «Fullfør oppdrag» med samme bekreftelse som før;
  statusvelgeren beholdes for andre statuser.
- Kundeskjemaene beholder verdiene og åpner `<details>` når serveren avviser
  lagringen, så en duplikatfeil ikke tømmer det brukeren har skrevet.
- Modulbryterne bruker `ConfirmDialog` i stedet for `window.confirm`.
- Kundeimporten har egen body-grense i proxyen (520 MiB) i stedet for den
  globale 55 MB, så store ZIP-er når appen og får appens forklarende feil.
  Gjelder både nginx- og Caddy-oppsettet.
- Prisma-poolen har `connectionTimeoutMillis`, `statement_timeout` og
  `application_name`, overstyrbare med `DATABASE_CONNECT_TIMEOUT_MS`,
  `DATABASE_STATEMENT_TIMEOUT_MS` og `DATABASE_APP_NAME`.
- `.nvmrc` peker på Node 26, og `.npmrc` håndhever `engines` (`>=24`).

### Lagring
- Opplastinger dedupliseres med hardlenker: like filer (samme SHA-256) deler
  inode, og hvert filnavn beholdes. Ved opplasting gjenkjennes innholdet via
  `Upload.contentHash`, og `npm run uploads:dedupe -- --apply` rydder
  eksisterende filer og fyller hash for eldre rader. Målt i utviklingsmiljøet:
  2,87 GB av 5,5 GB var duplikater; etter kjøring 2,6 GB, uten endrede filnavn
  eller URL-er.
- OCR-tekst lagres ikke lenger to ganger. `job-worker` skriver bare
  `pageTexts`, `searchTsv` bygges fra sidene, og eksport/import utleder
  `contentText` fra `pageTexts` (`src/lib/document-text.ts`). Migrasjonen tømmer
  `contentText` der sideteksten finnes og skriver om triggeren. Målt: 22 MB
  frigjort i databasen; `Document` gikk fra 109 MB til 63 MB etter
  `VACUUM (FULL, ANALYZE)`.

## 0.9.5 — 2026-11-13

**Utgivelsessammendrag:** 0.9.5 er første utgivelse med publisert Docker-image
etter 0.9.4. Taggen `v0.9.4` ble rød i CI fordi E2E-testen for offline-kladden
åpnet IndexedDB med hardkodet versjon 1, mens appen har migrert lageret til
versjon 2 for visittstatuskøen. Det var ingen produktfeil, men bildebyggingen
krever grønn CI på taggen, så 0.9.4 fikk aldri noe image. 0.9.5 inneholder
nøyaktig samme produktendringer som 0.9.4, pluss testrettelsen.

### Feilrettinger
- E2E-testen `outboxCount` åpner IndexedDB uten versjon og tåler at
  outbox-lageret ikke finnes ennå, slik at den ikke bryter ved neste
  skjemamigrering.
- Verifisert lokalt mot produksjonsserver og seedet `fsm_ui_e2e`: offline-testen
  passerer.

## 0.9.4 — 2026-11-13

**Utgivelsessammendrag:** 0.9.4 samler kundehjelpen fra Enhetsregisteret og
Kartverket, registervakten, offline registrering av ankomst, indekserbart søk,
kontrollert nedstenging og korrelasjonslogging. Søket bruker nå
uttrykksindekser, så store installasjoner slipper sekvensskann på hvert
tastetrykk. Migreringen legger på en SQL-funksjon og nye GIN-indekser; den er
additiv og krever ingen datakonvertering. Etter oppgradering bør
`npm run audit:verify` og et søk i kundelisten kjøres som røyktest.

### Søk, offline og logging
- Søket normaliserer via `fsm_search_norm()` og matcher med `LIKE`, med 51 nye
  GIN trgm-uttrykksindekser. `EXPLAIN` viser `BitmapOr` over indeksene i stedet
  for sekvensskann; kontaktsøket er flyttet til `UNION ALL` for at planleggeren
  skal kunne bruke dem.
- Ankomst og «start kjøring» kan registreres uten dekning: køen ligger i
  IndexedDB med klienttidsstempel og idempotensnøkkel, og sendes når nettverket
  er tilbake. Serveren godtar maks fem minutter fram og 24 timer tilbake, og
  flytter tidspunktet bare én gang. Fullføring er bevisst ikke offline-købar.
- `logServerError` leser `x-request-id` og skriver strukturerte feil. Alle 61
  `console.error` i `src/server` er erstattet, med kontekst i 14 filer.
- `npm run i18n:add` skriver en nøkkel i riktig fragment eller monolitt for alle
  fire språk, atomisk og med `--dry-run`; i18n-sjekken rapporterer linjenummer
  og totalt antall funn.

### Kvalitet og drift
- Kontrollert nedstenging: SIGTERM/SIGINT stopper scheduler og job-worker, venter
  på pågående jobb og lukker Prisma-poolen innen en samlet frist. Før ble
  pågående OCR/PDF-jobber avbrutt og lå som `RUNNING` til requeue.
- Dashbord, kalender og dispatch henter bare feltene de viser, ikke hele
  `Customer`- og `User`-rader. Kalenderen har fått et datovindu, og antall
  ufordelte telles i databasen.
- Hurtigtildeling beholder side og filter i returlenken.
- Tilbud, faktura, avtaler og enheter viser egen tomtilstand når filtre ikke gir
  treff, med «Nullstill filtre» i stedet for onboarding-teksten.
- Rapportskjemaet har «Sett alle til OK» per enhet med angre. Knappen fyller
  bare tomme tilstandsfelt, så registrerte avvik overskrives aldri.
- Utviklerverktøy: `npm run test:watch`, `.test.tsx` i Vitest og `npm run
  db:drift` (samme sjekk som CI).

### Kunder
- Kundeopprettelse og kunderedigering kan hente navn, adresse, postnummer,
  poststed og telefon fra Enhetsregisteret ut fra organisasjonsnummeret.
  Oppslaget er valgfritt, caches i 24 timer og feiler mykt, så skjemaet kan
  fylles ut manuelt når registeret ikke svarer. Kilde: Brønnøysundregistrene,
  NLOD 1.0.
- Navnesøk i Enhetsregisteret: skriv firmanavnet, velg treff, og org.nummer og
  adresse fylles ut automatisk.
- Adressesøk mot Kartverket (Geonorge) i kunde- og stedsskjemaet. Treffene
  rangeres etter postnummeret som allerede er skrevet, slik at riktig kommune
  havner øverst.
- Avdelingsvelger i «nytt sted»: hent underenhetene til kundens
  organisasjonsnummer og bruk adressen deres.
- Organisasjonsnummer valideres med mod11 ved oppretting og redigering, og
  lagres normalisert. To aktive kunder kan ikke ha samme nummer.
- Registervakt: `npm run registry:check` sjekker aktive kunders
  organisasjonsnumre og merker kundekortet ved konkurs, avvikling eller når
  enheten er slettet. Endringer logges i revisjonsloggen. Kjøres som egen jobb,
  ikke i webprosessen.

### Dokumentasjon
- README er kortet fra 375 til 273 linjer: Caddy-oppsettet, dataflyttingen og
  oppgraderingsprosedyren peker nå på eierne i `deploy/proxy/` og
  `docs/BACKUP-RESTORE.md`/`docs/OPERATIONS.md` i stedet for å gjenta dem.
  Dokumentindeksen dekker alle 28 filer i `docs/`, og funksjonslisten tar med
  tilbud, fakturering, lager, utlegg, lønnsomhet og regnskap.
- `docs/OPERATIONS.md` (1516 → 1356) og `docs/AZURE.md` (2346 → 2191) peker på
  runbooken for backup, rollback og databaseroller; Azure-spesifikke steg er
  beholdt. `CONTRIBUTING.md` og `docs/DECISIONS.md` peker på `TESTING.md` og
  `BACKLOG.md`.
- Manualens README beskriver den faktiske bildekonvensjonen (flate `.jpg` under
  `screenshots/manual/`), og to døde ankere er rettet.

## 0.9.3 — 2026-11-12

**Utgivelsessammendrag:** 0.9.3 lukker feilen der et oppdrag fullført via
rapport ble stående som aktiv reise, gir gjenåpning en presis gjenoppretting av
visiter, og gjør revisjonsloggen til en sammenhengende beviskjede. Alle
skriveveier går nå gjennom hash-kjeden, avviste og feilede handlinger logges, og
utlevering av filer, PDF-er og CSV spores. Ingen datamigreringer er påkrevd utover
nye kolonner; kjeden bør likevel verifiseres med `npm run audit:verify` etter
oppgradering.

### Revisjonslogg
- Alle 22 direkte skrivinger til `AuditLog` går nå gjennom `audit()` eller
  `auditStandalone()`. Rader fra innlogging, 2FA, SSO, SAML, SCIM, roller,
  avdelinger og break-glass ligger dermed i hash-kjeden; `audit:verify` er
  grønn og `audit-write-paths.test.ts` hindrer tilbakefall.
- Nye felter på `AuditLog`: `ip`, `userAgent`, `requestId`, `outcome`,
  `actionCode`, `retentionClass` og `targetUserId`. Avviste og feilede
  handlinger logges med `outcome: DENIED`.
- Nye hendelser: feilet innlogging, låst/inaktiv konto, feil TOTP og
  gjenopprettingskode, avvist SSO, SCIM-authfeil, utlogging og sesjonsutløp.
- Utlevering logges: filer via `/uploads`, rapport-/avtale-PDF, faktura-CSV,
  portalens CSV-eksport og kundeoverføring (bygg, nedlasting og dekryptering).
  Lesing og eksport av revisjonsloggen logges også.
- Forretningsdata logges med før/etter: kunde, utstyr, avtale, rolle,
  rettigheter, faktureringsinnstillinger og lager. Serviceavtaler bruker nå
  `entityType: "Contract"` i stedet for `"Customer"`.
- Retensjonsklasser: `ACCOUNTING_5Y` (fem år), `SECURITY_1Y`, `OPS_90D`.
  Global verdi er gulv, ikke tak.
- `audit:backfill -- --rebuild` regner kjeden på nytt når en rad har laget
  forgrening; kjørt på utviklingsdatabasen og verifisert.

### Feilrettinger
- **Lukking av oppdrag rydder hele livssyklusen.** Rapporter som fullfører
  oppdraget på stedet, knytter nå på samme rydding som manuell statusendring:
  pågående visiter lukkes, returkjøring avsluttes, offentlige sporingslenker
  tilbakekalles og SLA-klokken løses – i samme transaksjon. Tidligere ble
  oppdraget stående som aktivt i lister, kalender og sporing.
- **Kansellering fra bookingkøen og kundeportalen** bruker samme rydding.
  Før ble bare én visitt kansellert, og sporingslenke og SLA-klokke ble stående.
- **Gjenåpning gir oppdraget en aktiv visitt igjen.** Lukkingen markerer
  hvilke visiter den selv lukket (`Visit.autoClosedAt`). Ved gjenåpning settes
  bare disse tilbake – til `ASSIGNED` når de hadde montør, ellers `PLANNED`.
  Reise- og tilstedetidspunktene nullstilles og bevares i revisjonsloggen, så
  en manuelt kansellert visitt ikke vekkes og en gammel retur ikke henger igjen.
- **SLA-oppryddingen erstatter feil klokke** i stedet for bare å kansellere den.
  Erstatningsklokken beholder opprinnelig start- og responstidspunkt og får
  tilstanden regnet fra fristene, så et forfalt oppdrag ikke blir seende friskt
  ut. Oppdrag som allerede er lukket hoppes over.
- **Feltappens hjemlenke peker på feltflaten.** `BrandedHeader` bruker
  mobilvarianten av hjemplanen for montører, så logo og brødsmuler ikke lenger
  sender montøren til kontordashbordet.
- Ryddingen er samlet i `closeWorkOrderState` / `reopenWorkOrderState` og brukes
  av alle veier som lukker eller gjenåpner et oppdrag.
- Nytt idempotent skript `npm run repair:closed-work-orders` retter rader som
  allerede henger. Tørrkjøring er standard; `--apply` skriver. Lukkestatusene
  leses fra `WorkOrderStatusSetting`.
- Ingen datamigreringer er nødvendige.

## 0.9.2 — 2026-11-11

**Utgivelsessammendrag:** 0.9.2 retter innloggingsredirecten, stopper
enroute, returkjøring og offentlig sporing når et oppdrag fullføres eller
lukkes, gir teknikeren kontordashbord på datamaskin og «I dag» på mobil, og
innfører feltspesifikke skjemafeil med oppsummering, fokus og inline-melding.
Ingen datamigreringer er nødvendige.

### Skjemafeil
- Ny felles skjemavalidator viser en oppsummering øverst med antall feil,
  hvilket felt som er feil og hva som må rettes. Første feil får fokus, og
  meldingen vises også rett under feltet.
- Validatoren er tatt i bruk på oppdrag (kontor og felt), kunde, utstyr,
  faktura, tilbud, booking, bookinger og de viktigste innstillingsskjemaene.
- Serverfeil for faktura og tilbud viser nå den konkrete årsaken (låst,
  ikke kladd, beløp over utestående, duplikatnummer, utløpt lenke osv.) i
  stedet for en generisk «Handlingen kunne ikke fullføres».
- Duplikat ordrenummer og ugyldig sluttdato vises direkte på riktig felt i
  oppdragsskjemaet.

### Feilrettinger
- Innlogging havner ikke lenger tilbake på `/logg-inn` når NextAuth eller en
  beskyttet side sender en `callbackUrl` som peker på login- eller
  auth-endepunktet. Slike mål avvises, og brukeren sendes til rollens hjem.
- Montører får kontordashbordet på datamaskin og `/mine-oppdrag` på mobil.
  En eksplisitt, trygg `callbackUrl` overstyrer fortsatt enhetsvalget.
- Når et oppdrag fullføres eller lukkes, avsluttes aktive visiter og
  returkjøring i samme transaksjon. Offentlige sporingslenker tilbakekalles,
  og dashbord, kart og sporing ignorerer gamle «på vei»-rader på lukkede
  oppdrag.

## 0.9.1 — 2026-11-08

**Utgivelsessammendrag:** 0.9.1 samler designsystemet på tvers av alle
kontorsider, fullfører UX-08 (FullCalendar 7 visuell QA) og UX-09
(live-kartets forutsetninger), og gjør `docs/BACKLOG.md` til eneste
arbeidskø. Utgivelsen inneholder også oppdatert plattformanalyse,
fagdokumentasjon, skjermbilder og PDF-manualer. Ingen funksjoner er fjernet
og ingen datamigreringer er nødvendige.

### Design, UX og tilgjengelighet
- Ny felles kontorramme `PageShell` og oppdatert `PageHeader` med
  `type-title-1`, brytbar tittel og eyebrow. Alle kontorsider bruker samme
  maksbredde, luft og vertikale rytme.
- `Card`, `Button`/`buttonClassName`, `Field`, `StatusBadge`, `EmptyState` og
  `ErrorBanner` er konsolidert. Knapper har variantene primær, sekundær,
  ghost, fare og fare-outline; skjemafelt får synlig `required`-markør og
  `aria-required`.
- 12 px tekstgulv innført (`text-2xs`), rå felt-hex erstattet med
  `--field-line`, og gamle `min-h-screen`-sidemaler og Command Center-hex
  fjernet fra kontorflatene.
- `docs/DESIGN.md` dokumenterer de nye primitivene og `--field-line`,
  statusflatene og typografiklassene.
- **UX-08:** FullCalendar 7 viser riktig dato og ISO-ukenummer i begge
  ukeradene i to-ukersvisningen, også på mobil. Timegrid åpner på 07:00 i en
  rullbar beholder, og korte hendelser beholder tid/tittel uten å klippe.
  Ny E2E-dekning i `e2e/calendar-visual.spec.ts`.
- **UX-09:** live-kartets tomtilstander forklarer både avdelingens sporing og
  montørens «Del posisjon», med lenker til innstillinger og feltflaten.
  Negative tester dekker gamle pinger, avsluttede visiter og avdeling med
  sporing av.

### Dokumentasjon og backlog
- Ny `docs/BACKLOG.md` er eneste kilde til gjenstående arbeid: leverte ting,
  åpne P1/P2/P3-oppgaver, avhengigheter, akseptansekriterier og
  eierbeslutninger.
- Fjernet utdaterte backlog-, baseline- og overføringsdokumenter, samt den
  gamle OpenAPI-baselinen fra 0.8.0. Innholdet er migrert til den nye køen.
- `PLATFORM-ANALYSIS.md` er oppdatert med faktiske tall og status for 0.9.0,
  inkludert P2 v1, API v1, SAML/SCIM, felt-RBAC, S3/Redis/HA/PITR og
  konfigurerbare oppdragsstatuser.
- Fagdocs for tilbud, regnskap, push, lønn, lager og BI er rettet mot faktisk
  kode, og manualens kundeoverføringstekst beskriver den durabelige
  bakgrunnsjobben. PDF-manualene er bygget på nytt.

## 0.9.0 — 2026-11-08

**Utgivelsessammendrag:** 0.9.0 samler dev-arbeidet til en modulær
plattform med P2 v1 (tilbud, fakturering, lager, utlegg, lønnsomhet og
kundeoverføring), betalinger og regnskapssynk, vedvarende e-postutboks og
pushvarsler, ruting på OpenStreetMap/OSRM med valgfri Google Routes API og
overtidsplanlegging, manuell ruterekkefølge, SAML 2.0/SCIM-grupper og
feltnivå-RBAC, S3/Redis/HA/PITR, API v1 for tilbud, ordrer og lager,
konfigurerbare oppdragsstatuser og kunde-/kontaktisolasjon. Manualen og
skjermbildene er oppdatert for utgivelsen.

### Konfigurerbare oppdragsstatuser
- Ny adminfane **Oppdragsstatus** der hver innebygde status kan merkes som
  åpen, planlagt eller lukket, aktiveres/deaktiveres og sorteres.
- Standardoppsettet er uendret: OPEN/PENDING er åpne, PLANNED/WAITING/
  IN_PROGRESS er planlagte, og COMPLETED/CANCELLED er lukkede.
- Nye oppdrag starter som **PENDING** (åpen, venter på planlegging). Standard
  status kan endres i samme fane, men kan ikke være en lukket status.
- Lister, søk, rapporter, portal, varsler, ruting og låsing bruker den
  konfigurerte lukkefunksjonen i stedet for hardkodede COMPLETED/CANCELLED.
- Endringer revideres, og minst én åpen og én lukket status må være aktiv.

### Kunde- og kontaktisolasjon
- Tilbuds- og fakturaskjemaene viser ikke kontaktfeltet før en kunde er valgt.
- Kontaktene hentes per valgt kunde fra et serveravgrenset endepunkt og
  filtreres på nytt i klienten; kontakter fra andre kunder kan ikke vises
  eller sendes inn.
- Innstillinger for nye kundeportalbrukere bruker samme kunde-først-velger.
- Serveren avviser fortsatt kontakt som ikke tilhører kunden, og fakturakladder
  kan nå også fjerne en kontakt.

### Manuell rute og rekkefølge
- Ruteplanleggeren har nummerfelt per stopp (1/2/3/4). Lagring normaliserer
  rekkefølgen, lagrer `Visit.routeSequence` og flytter tidspunktene med samme
  revisjonssporede tjenestelag som «Bruk rekkefølge».
- Oppdragsdetaljen har tilsvarende rekkefølgenummer per arbeidsdag under
  «Dager og tid». Nummeret lagres uten å flytte tid; ruteplanleggeren bruker
  det ved neste visning.
- Automatisk optimalisering brukes fortsatt når ingen manuell rekkefølge er
  satt. Manuell rekkefølge respekterer overtid, tidsvinduer, overlapp og
  fravær, og alle endringer revideres.

### API, testing og P2-titler
- API v1 har fått tilbud, eksterne ordrer og lager: `/api/v1/quotes`,
  `/api/v1/orders` og `/api/v1/inventory/**`, med egne scopes, idempotente
  ordremottak, `Idempotency-Key`, OpenAPI og avdelings-/kundeisolasjon.
  Eksterne ordresystemer kan sende ordrer med `source` + `externalId` og få
  samme ordre tilbake ved replay. Se `docs/API.md`.
- Ny modulbasert testflyt: `npm run test:changed` og
  `npm run test:module -- <modul>` mapper endrede filer til berørte tester.
  PR-er og `dev` kjører bare berørte tester; full dekning og integrasjon
  kjøres fortsatt på `master` og release-tagger. Se `docs/TESTING.md`.
- P2-titler er fullført i navigasjon og modulinnstillinger på nb/en/pl/de.
  Stale «(P2)»/«ikke levert»-tekster er fjernet, og modulbeskrivelsene
  beskriver levert funksjonalitet.
- Ruting bruker nå OpenStreetMap/OSRM og valgfri Google Routes API for
  trafikkbevisst ETA. TomTom/HERE er fjernet. Planlegging kan legge oppdrag
  utenfor tidsvindu/arbeidstid som overtid i stedet for å la dem stå
  ufordelte; overtiden vises per stopp og i rutesammendraget.
- `docs/BACKLOG.md` samler åpne gap med prioritering, evidens og anbefalt
  neste arbeid.

### Betalinger, e-post, push og ruting
- Faktura kan få betalingslenke via Stripe Checkout eller Vipps MobilePay.
  Webhooker signaturverifiseres, er idempotente og registrerer delbetalinger
  gjennom den eksisterende betalingsflyten. Kundeportalen viser «Betal» når
  leverandøren er konfigurert. Se `docs/PAYMENTS.md`.
- Regnskapssynk v1 for Fiken, Tripletex og PowerOffice Go, med CSV som
  eksplisitt eksportfallback. Synken er manuell, idempotent og revideres. Se
  `docs/ACCOUNTING.md`.
- Transaksjons-e-post går gjennom en vedvarende utboks med retry/backoff for
  tilbud, faktura, betaling, booking og tildeling. Admin kan slå av/på hver
  hendelse, velge avsender/reply-to og sende test. Se `docs/EMAIL.md`.
- Server-side pushvarsler via FCM HTTP v1 og APNs, med enhetsregistrering,
  token-opprydding, durabel utboks og dype lenker. Mobilappen registrerer
  tokens og håndterer varseltrykk. Se `docs/PUSH.md`.
- Ruteoptimalisering med tidssoner, kompetanse, prioritet og arbeidstid.
  Visiter som ikke rekker tidsvinduet eller arbeidstiden planlegges med
  overtid i stedet for å bli ufordelte, med konfigurerbar grense. Ruting er
  OpenStreetMap/OSRM, og trafikkbevisst ETA kan hentes fra Google Routes API
  med OSRM/haversine-fallback. Endelig rekkefølge brukes først etter
  eksplisitt, revidert handling. Se `docs/ROUTING.md`.
### SAML 2.0, SCIM-grupper og feltnivå-RBAC v1
- SAML 2.0-tjenesteleverandør med `@node-saml/node-saml`: per-leverandør
  konfigurasjon, SP-metadata, ACS og innloggingsrute, signert assertion,
  audience/recipient/tidsvindu, databasebasert replay-vakt og eksplisitt
  gruppe→rolle/avdeling. OIDC-oppsettet er urørt.
- SCIM 2.0 Groups med list/get/create/replace/patch/delete, RFC 7644-filter,
  paginering, SCIM-feilformat, samme bearer-token som Users, revisjon og
  gruppekrav på brukerressursen. Medlemskap gir bare tilgang gjennom
  `SCIM_GROUP_ROLE_MAP`/`SCIM_GROUP_DEPARTMENT_MAP`; ADMIN krever fortsatt
  `SCIM_ALLOW_ADMIN=true`.
- Feltnivå-RBAC v1 for kundekontakt, faktura-/betalingsbeløp,
  rapportsignaturer og lønns-/utleggsbeløp. Serveren maskerer før API, søk,
  eksport og UI; ADMIN/OFFICE beholder dagens tilgang, montører og
  kundeportalen får minste privilegium. Se `docs/RBAC.md`.
- Additiv migrering `20261109094000_saml_scim_groups_rbac` for SCIM-grupper og
  SAML-cache.
### Infrastruktur: S3, Redis og HA/PITR
- Opplastinger går gjennom et felles `StorageDriver`-grensesnitt med lokal
  disk (standard) og S3/MinIO. `/uploads/<filnavn>` og lagrede nøkler er
  uendret. `npm run storage:migrate` kopierer og verifiserer eksisterende
  filer. Se `docs/STORAGE.md`.
- PDF-køen kan varsles via Redis (`QUEUE_DRIVER=redis`), og rate limits/cache
  kan bruke Redis. Databasen er fortsatt standard og fallback; ingen jobb
  avhenger av at Redis er oppe.
- Ny HA-profil `docker-compose.ha.yml` med app-replikaer, Caddy, Redis,
  delt S3 og Postgres WAL-arkivering. Verifisert base-backup og
  `restore-pitr.sh` med RPO/RTO og øvelsessjekkliste i
  `docs/BACKUP-RESTORE.md` og `docs/SCALING.md`.
- `DATABASE_POOL_MAX` styrer DB-tilkoblinger per appprosess.
- Ekte S3, Redis og PITR-restore er ikke verifisert uten legitimasjon/miljø;
  se restrisiko i `docs/BACKLOG.md` (PLAT-01/02/06).

### Native Android- og iOS-app flyttet til eget repo
- Android- og iOS-appen ligger nå i det egne repoet `fsm-mobile`. Plattformen
  inneholder ikke lenger Capacitor-prosjekter, skall eller signeringsfiler.
- Appen starter på en lokal oppsettside der brukeren skriver inn
  FSM-serverens URL; adressen lagres native og er ikke bygget inn.
- Serveradressen kan endres fra tannhjulet i appen.
- Plattformens service worker cacher nå alle samme-opprinnelse GET-sider,
  API-GET og filer under `/uploads/` i **7 døgn** per bruker. Cacheene slettes
  ved utlogging, utløpt økt og «Bytt server», og appen ber om persistent
  lagring.
- Bygg og signering er dokumentert i `fsm-mobile`-repoet.

### Residualer etter P2 v1
- Lønnsomhet viser nå faktisk omsetning fra fakturaer side om side med
  estimatet når `invoicing` er på. Netto fakturert beløp uten MVA, kreditnotaer
  trekkes fra, kladder telles ikke, og CSV/audit merker om faktisk tall finnes.
- Tilbud har fått utskriftsvisning `/tilbud/[id]/skriv` med samme print-til-PDF-
  flyt som fakturaene.
- Kundeoverføring støtter Ed25519-signaturer i tillegg til HMAC, med
  modusvalg, nøkkelrotasjon og stabile feilkoder. Importpanelet har
  passfrasefelt for krypterte `.fsmenc`-pakker.
- Lager har fått leverandørregister, innkjøpsordrer og varemottak. Delvis og
  fullt mottak øker beholdningen atomisk, overmottak avvises, og alle
  overganger revideres.
- Opplastingskvoten reserveres atomisk, slik at samtidige opplastinger ikke
  lenger kan overskride grensen. Avviste opplastinger frigjør kvoten og etterlater
  ingen filer.
- Eldre tidsstyrte enkeltdagsvisiter kan normaliseres med et tørrkjørings-først-
  skript; tvetydige rader rapporteres uten å endres.
- P2-fragmentene for tilbud, fakturering, lager, utlegg og lønnsomhet er
  oversatt til polsk og tysk.

### Modulær plattform, personvern og P2 v1
- Ny modulkatalog med kjerne og av-/påslåbare moduler, `ModuleState`,
  admin-fane, avhengighetsvalidering, audit, `MODULE_PRESET`, gating av
  navigasjon, innstillinger, sider, actions, API, søk, eksport/import og
  bakgrunnsjobber. Kjernen (kunder, oppdrag, arbeidsdager/tid, revisjon,
  innstillinger) kan kjøres uten valgfrie moduler.
- Ny `docs/MODULES.md` med katalog, avhengigheter, presets og
  oppgraderingsløp. Eksisterende installasjoner får alle leverte moduler på.
- GDPR-sletting/anonymisering (DATA-01): admin-only forhåndsvisning,
  legal-hold-blokkering, transaksjonell anonymisering, idempotens og
  revisjonsspor.
- DOC-01 er avstemt: nye bookinger er datoforespørsler, direkte
  slotbekreftelse er fjernet for nye bestillinger, og overlapp er en
  opptatt-markering.
- P2 v1: tilbud (`/tilbud`), fakturering (`/faktura`), lager (`/lager`),
  kjøring/utlegg (`/utlegg`), lønnsomhet (`/lonnsomhet`) og herdet
  kundeoverføring med durable jobber, signatur, valgfri AES-GCM-kryptering,
  versjonsmigrering og filavstemming. Funksjonene er modulgatede og har
  dokumenterte residualer (bl.a. ingen PSP/regnskapsintegrasjon, ingen
  leverandørfaktura og ingen ekstern lønnstjeneste).

## 0.8.11 — 2026-11-08

### Arbeidsdager, tid og SLA
- Oppdrag planlegges nå som rene datoer: **Dato for utførelse** og eventuell
  **Til dato**. Hver dato blir én arbeidsdag med egen intern økt, også når
  oppdraget strekker seg over flere dager. Kontoret oppretter, flytter eller
  sletter ikke enkeltdager; datoperioden avstemmes automatisk, og dager med
  startet eller registrert tid gir en tydelig konflikt i stedet for sletting.
- Kontorsiden har fått skrivebeskyttet **Dager og tid** med én rad per
  arbeidsdag, status, tidsstempler og summer for arbeid, kjøring til, kjøring
  fra og totalt. Den gamle visittplanleggingen er fjernet fra oppdragsdetaljen.
- Feltkortet følger **På vei → På stedet → Ferdig**, deretter **Avslutt
  kjøring**. Tiden registreres per dag. Neste dags økt kan startes selv om en
  tidligere dag venter på avsluttet kjøring; neste `EN_ROUTE` lukker forrige
  reisesegment, slik at flere jobber samme dag deler reisetid uten dobbelttelling.
- Summeringen inkluderer all reisetid. Kalenderen tegner hver arbeidsdag som
  egen hendelse med faktisk start, slutt og varighet når tid er registrert.
- SLA starter bare når oppdraget har en aktiv, datogyldig avtale med en aktiv
  SLA-policy. Det er ikke lenger fallback til avdelingens standardpolicy eller
  en global policy. Respons registreres på `EN_ROUTE`/`ON_SITE`, løsning på
  `DONE`; returkjøring flytter ikke klokken.
- Ny opprydding `npm run sla:cleanup` (tørrkjøring som standard, `--apply` for
  å skrive) kansellerer ikke-kansellerte SLA-klokker uten gyldig avtaledekning
  eller med en annen policy enn avtalen gir. Hver endring revisjonslogges, og
  kansellerte klokker ignoreres av sveiping, dispatch og SLA-panelet.
- Oppryddingen kjører nå automatisk fra scheduleren (standard hvert sjette
  døgn, `SLA_CLEANUP_INTERVAL_HOURS`; `SLA_CLEANUP_ENABLED=false` slår av).
  Kjøringen er advisory-låst og idempotent, lagres i `SlaCleanupRun`, og
  eksponerer siste kjøring, kansellert antall, feil og stale-signal i
  `/api/metrics` med Prometheus-alarmer. CLI-en består som diagnoseverktøy.
- Kundebestillinger er nå dokumentert og implementert som rene
  datoforespørsler: den ikke-nåbare direkte slotbekreftelsen er fjernet, alle
  ventende forespørsler planlegges og bekreftes av kontoret, overlapp er en
  opptatt-markering, og `BookingHold` brukes bare ved ombooking av en allerede
  bekreftet avtale.
- Engangsbackfill `npm run visits:backfill:daily` splitter eldre flerdagers
  heldagsvisiter til én økt per dag uten å kopiere tidsstempler.

### Kalender: FullCalendar 7
- Kalenderen bruker nå `fullcalendar` 7.1.4 og `temporal-polyfill` i stedet for
  de fire `@fullcalendar/*` v6-pakkene. Klassisk tema registreres som
  v7-plugin, og skeleton-, tema- og palett-CSS importeres én gang i
  `globals.css`.
- Verktøylinjen bruker v7s `start`/`center`/`end` og `buttons` (tekst, hint og
  klasse) i stedet for `buttonText`/`buttonHints`. Hendelser og dager styles
  gjennom v7s offentlige klassehooks (`eventClass`, `rowEventClass`,
  `dayCellClass`, `dayLaneClass` …) og `--fc-classic-*`-variabler. Gamle
  v6-selektorer som `.fc-daygrid-*` og `.fc-toolbar-*` er fjernet.
- Hendelsesfarger bruker `color`/`contrastColor` og statusprikk i tillegg til
  farge. Dato- og ukenummerformatering er flyttet til `calendar-format.ts`
  fordi v7 kollapser overskrifter på smale kolonner og sender feil dato til
  `dayHeaderContent` i to-ukersvisningen.
- E2E-testene bruker `data-testid="calendar-event"` og `.kal-day-cell[data-date]`
  i stedet for v6-klasser, og dra-og-slipp venter til v7s første `datesSet` er
  ferdig. Uke- og to-ukersvisningene beholder høyde og ukenumre også etter
  v7s `min-height: 0 !important` på dagnettet.

## 0.8.10 — 2026-11-04

### Geokoding
- Geokoding bruker nå en leverandørkjede: Nominatim → Kartverket → Photon.
  Blokkert eller utilgjengelig Nominatim gjør ikke lenger at alle adresser
  feiler stille.
- Kartverket brukes med gate, postnummer og kommune for autoritative norske
  adresser; Photon er siste fallback.
- Knappen på kartet viser nå hvorfor geokoding feilet (ingen treff, timeout,
  utilgjengelig eller deaktivert) i stedet for «0 adresser».
- Geokoding ved oppretting/redigering av oppdrag bruker samme fallback og
  logger en stabil feilkode uten adresse/PII.

## 0.8.9 — 2026-11-04

### Kundeadskillelse og enhetsflytting
- Steds- og enhetsvelgere henter bare data for valgt kunde; all informasjon
  lastes server-side og valideres på nytt ved lagring. Ingen andre kunders
  steder eller enheter sendes til nettleseren.
- Kundekortet har søkbare lister for steder og enheter.
- Ny flytteflyt for enhet: hele enheten (og eventuell underenhet) flyttes med
  oppdrag, rapporter/revisjoner/PDF, målinger, vedlikeholdsplaner, dokumenter,
  vedlegg og QR-koder. Aktive kontraktslinjer blokkerer flytting, og alle
  handlinger revideres.

### Kamera og QR
- Kamera blokkeres ikke lenger av `Permissions-Policy`; iOS/Android får
  kameraforhåndsspørsel på `/skann`.
- BarcodeDetector brukes når den finnes, med ZXing som fallback på Safari og
  andre nettlesere som mangler API-et. Tydelige feil for HTTPS, nekting,
  manglende kamera og dekodingsfeil.

### Rettelser
- Opplasting: standardkvotene ble feilaktig regnet i byte i stedet for MB, så
  reelle bilder/PDF-er fikk 507. Standard er nå 2 GiB per bruker og 10 GiB per
  kunde, med tydelige proxy-/serverfeil i klienten.
- PDF: rapporter og revisjoner kan vises trygt i appen (`?inline=1`) etter
  sanitering, med nedlasting som eget valg. Direkte nedlasting er fortsatt
  standard for ukjente klienter.
- Kundeoverføring: eksport dedupliseres per kundeutvalg/valg, feil lagres på
  jobben og vises i UI, og første forsøk blokkeres ikke av gamle tellere.
  Grensen er 10 starter/time med versjonert nøkkel.
- Feltapp: navnet på featured-oppdraget og korttitlene åpner oppdraget.

### Dokumentasjon og skjermbilder
- README er forenklet med Docker quick start, Caddy, flytting av database og
  datavolum, og oppdatering til ny versjon.
- Brukermanualene (nb/en) er oppdatert med nye funksjoner og regenererte PDF-er.
- Skjermbilder er regenerert for alle sider i desktop/mobil, nye sider er lagt
  til, og utdaterte eksperimentmapper er fjernet.

## 0.8.8 — 2026-11-03

### Toveis SMS og påminnelser
- Innkommende SMS med leverandørsignatur, idempotens, leveringsstatus,
  STOP/START-samtykke og kobling mot kunde/kontakt/tråd.
- Kontorinnboks kan lese og svare på tråder med avdelings-/kundescope.
- Konfigurerbare påminnelsesregler per avdeling (SMS/e-post, 24 t/2 t,
  stille timer, maks per besøk) med durabel utsending, dedupe og historikk.

### SSO og SCIM
- OIDC SSO med Entra ID, Keycloak, Authentik og Zitadel; discovery, PKCE,
  state/nonce, verifisert e-post-kobling og eksplisitt rolle-/gruppemapping.
- SCIM 2.0 for brukerprovisjonering med hash-lagrede token, rotasjon,
  filtrering/paginering, deaktivering og SCIM-feilformat.
- Admin-fane for SSO/SCIM, break-glass innlogging og revisjon.

### Feltapp, navigasjon og strekkode
- `/skann` med BarcodeDetector/kamera og manuell fallback; QR-token og
  oppdragsreferanse løses med vanlig tilgangskontroll.
- Naviger til Apple Maps/Google Maps/geo, kopier adresse og ring kunde.
- PWA-forbedringer, installasjons-/oppdateringsflyt og Capacitor-skalldokumentasjon
  for Android/iOS.

### Eksisterende QR-koder på utstyr
- Kunder kan registrere QR-verdier som allerede sitter på porter, dører og
  maskiner, med valgfri etikett og flere koder per enhet.
- Feltappens skanner slår opp egne token/referanser først, deretter de
  registrerte eksterne kodene, og autoriserer alltid enheten på nytt.
- Kodeverdier er globalt unike, kan slettes eksplisitt og følger med i
  kundeoverføringspakken.

### PDF-rapporter
- Rettet feil der bilder og signaturer manglet i ferdige PDF-er: PDF-byggeren
  tolket arbeidsoppdraget feil og hoppet over bildeforberedelsen.
- Data-URL-bilder og lokalt opplastede bilder bygges nå inn, også i
  revisjons-PDF-er. Cached PDF-er regenereres automatisk.
- Manglende bilder gir en synlig advarsel i PDF-en og en stabil
  driftslogg-hendelse i stedet for stille utelatelse.

### Rute og sanntids ETA
- Ruteplanlegger `/kalender/rute` med nearest-neighbour + 2-opt, kjøretid,
  distanse, ventetid og ETA per stopp; valgfri OSRM med lokal fallback.
- «Bruk rekkefølge» flytter bare flyttbare besøk, med overlapp-/fraværssjekk
  og revisjon.
- Offentlig ETA i sporingen basert på siste posisjonsping, med eksplisitt
  ferskhet og planlagt tid når sanntidsdata mangler.

## 0.8.6 — 2026-11-03

### Kundeoverføring (CUST-EXPORT-01 v1)
- Admin-only eksport og import av kundepakker som ZIP med `manifest.json`,
  sjekksummer, deterministiske JSON-filer og innholdsadresserte filer.
- Dry-run med konfliktanalyse før skriving; import i én databasetransaksjon
  med nye ID-er, id-remapping, filstaging og rollback.
- Dekker kunde, kontakter, steder, portaldelegering, utstyr, målinger,
  vedlikeholdsplaner, kontrakter, oppdrag, besøk, rapporter/revisjoner/PDF,
  dokumenter/versjoner og vedlegg.
- Avviser blant annet path traversal, MIME-spoofing, sjekksumavvik,
  zip-bomber og ugyldige krysskundereferanser. Ingen passord, hasher, 2FA-,
  sesjons- eller API-hemmeligheter følger pakken.

### Sikkerhet
- Krypterte offline-kladder og outbox med AES-GCM og PIN-beskyttet nøkkel,
  inkludert låsing etter omstart/idle og migrering av eldre kladder.
- PDF-er leveres som vedlegg og saneres for aktivt innhold.
- Strømmende opplasting med harde grenser og per-bruker/kunde-kvoter.
- API-nøkler med scopes, skrivebeskyttelse, levetid, rotasjon og audit.
- Påkrevd 2FA kan slås på for `ADMIN`/`OFFICE` med dokumentert break-glass.
- Same-origin-sjekken godtar samme-origin `Referer` når `Origin` mangler.

### Drift og data
- Hash-kjedet revisjonslogg med oppbevaringsregler, legal hold, verifisering
  og admin-eksport.
- Signert bevis-eksport per oppdrag med manifest og SHA-256.
- Automatiserte backuper med sjekksum, ferskhetskontroll og varsling.
- `/api/metrics`, varselregler og trusted proxy-konfigurasjon.
- Separate runtime- og migrasjonsroller for PostgreSQL; readiness nekter
  DDL-kapabel runtime-rolle i produksjon.

### Produkt og UX
- Bemanning/kompetanse, arbeidstid, fravær og kapasitetsplaner.
- Portaldelegering per kontakt og administrerbare kundesteder.
- Planlegg og bekreft datoforespørsler direkte i bookingkøen.
- Vedlikeholdsplaner kan redigeres/slettes; utstyrsfilter bevares.
- Full dispatch-innstillinger, omtaler for ansatte, bookingbekreftelse på
  e-post, iCal med én hendelse per besøk og PDF-sidesøk.
- Utvidet a11y/E2E-dekning og API-/OpenAPI-kontrakttest.

### Kvalitet
- 2 360 enhetstester, 74 integrasjonstester mot ekte PostgreSQL og
  86 E2E-tester (2 skipped) verifisert.
- Strict i18n for nb/en/pl/de, typecheck, lint og produksjonsbygg grønt.
- Ny fragmentvakt sikrer at alle i18n-fragmenter faktisk flettes inn.

### Kjente begrensninger
- Kundeoverføring er synkron/in-memory (500 MiB pakke, 50 MiB per fil) og
  har ingen pakkekryptering/signatur eller bakgrunnsrekonciliering.
- Signaturbilder i kundepakker er opt-in; kilde-audit er kun proveniens.
- Se `docs/BACKLOG.md` for gjenstående arbeid (blant annet
  GDPR-sletting og bookingpolicy).

## 0.8.5 — 2026-11-02
- Søkbar og synlig oppdragsreferanse på tvers av kontor, felt og PDF.
- Forbedret bookingflyt med datoforespørsler og standardvisitt.
- Dokumentert arbeidsliste og spesifikasjon for kundeoverføring.

## 0.8.0
- Første samlede plattformutgave med oppdrag, kalender, feltapp/PWA,
  kundeportal, dokumenter, rapporter, utstyr, avtaler, SMS, sporing,
  API v1 og selvdriftsoppsett.
