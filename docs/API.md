# REST API

FSM-plattformen har et lesbart REST-API for oppdrag, visiter, kunder, avtaler,
SLA, utstyr, vedlikehold, rapporter og dokumenter. API-et bruker egne
API-nøkler og er helt atskilt fra nettleserøkten: informasjonskapsler godtas
aldri, og alle kall må sende en Bearer-nøkkel.

- **Base URL:** `https://<din-fsm-installasjon>/api/v1`
- **OpenAPI 3.1:** [`GET /api/v1/openapi.json`](/api/v1/openapi.json) (åpent, uten nøkkel)
- **Nøkkeladministrasjon:** **Innstillinger → API-nøkler** (bare administrator)
- **Modul:** hele `/api/v1` er modulen `api`. Er den slått av, svarer alle
  endepunkter `404`. Endepunkter for avslåtte moduler (avtaler, utstyr,
  rapporter, dokumenter) filtreres også bort fra OpenAPI. Se
  [`MODULES.md`](MODULES.md).

## Autentisering

Alle dataendepunkter under `/api/v1` – også `/me` – krever en gyldig nøkkel:

```http
Authorization: Bearer fsm_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

Nøkkelen består av prefikset `fsm_` og 32 tilfeldige bytes. Serveren lagrer
bare en SHA-256-hash og et kort visningsprefiks, aldri selve nøkkelen.

### Opprette en nøkkel

1. Gå til **Innstillinger → API-nøkler** som administrator.
2. Skriv inn et navn og eventuelt en utløpsdato.
3. Trykk **Opprett nøkkel**.
4. Kopier nøkkelen med én gang.

> **Nøkkelen vises bare én gang.** Den kan ikke hentes frem igjen, verken i
> grensesnittet eller via API-et. Mister du den, må du tilbakekalle den og
> opprette en ny. Nøkkelen lagres aldri i URL-er, lokal lagring eller
> serverlogger.

En nøkkel kan tilbakekalles fra samme fane. Tilbakekalling virker umiddelbart.
Utløpte og tilbakekalte nøkler gir `401 unauthorized`. Du kan også **rotere** en
nøkkel: den gamle tilbakekalles og en ny med samme scopes og skrivebeskyttelse
opprettes. Det nye tokenet vises én gang. Sist brukt og utløpsdato vises i
listen, og opprettelse, tilbakekalling og rotasjon havner i aktivitetsloggen.

### Rettigheter og scopes

**Nøkkelen arver rettighetene til brukeren som opprettet den**, inkludert
avdelings- og kundeomfanget. I tillegg har hver nøkkel eksplisitte scopes, og
kan merkes skrivebeskyttet. En nøkkel med bare lese-scopes får `403` på
skriveendepunkter, og en skrivebeskyttet nøkkel får `403` på alle andre metoder
enn `GET`/`HEAD` – selv om eieren har rettigheten.

| Scope | Dekker |
| --- | --- |
| `workorders:read` / `workorders:write` | Oppdrag, detaljer og endringer |
| `visits:read` / `visits:write` | Visiter, også under `/work-orders/{id}/visits` |
| `customers:read` | Kunder |
| `contracts:read` / `contracts:write` | Serviceavtaler og PDF |
| `sla:read` | SLA-policyer |
| `equipment:read` / `equipment:write` | Utstyr og målinger |
| `maintenance:read` / `maintenance:write` | Vedlikeholdsplaner |
| `reports:read` | Rapporter og PDF |
| `documents:read` | Dokumenter |
| `quotes:read` / `quotes:write` | Tilbud og sending (modulen `quotes`) |
| `orders:read` / `orders:write` | Innmeldte ordrer fra andre systemer |
| `invoices:read` / `invoices:write` | Fakturaer og betalingsregistrering (modulen `invoicing`) |
| `inventory:read` / `inventory:write` | Lager, beholdning og reservasjoner (modulen `inventory`) |

Nøkler opprettet før scopes ble innført har tom liste og regnes som «alle
scopes» til de roteres. Nye nøkler må ha minst ett scope. Standard levetid er
90 dager (`API_KEY_DEFAULT_LIFETIME_DAYS`), og maks er 365 dager
(`API_KEY_MAX_LIFETIME_DAYS`). Se tabellen under for hvilket scope hvert
endepunkt krever:

| Endepunkt | Påkrevd rettighet |
| --- | --- |
| `GET /me` | Gyldig nøkkel |
| `GET /work-orders` | `workorders.view` |
| `POST /work-orders` | `workorders.create` |
| `GET /work-orders/{id}` | `workorders.view` + oppdraget i brukerens omfang |
| `PATCH /work-orders/{id}` | `workorders.update` |
| `GET /work-orders/{id}/visits` | `workorders.view` + oppdraget i brukerens omfang |
| `POST /work-orders/{id}/visits` | `workorders.edit` |
| `GET /visits/{id}` | `workorders.view` + oppdraget i brukerens omfang |
| `PATCH /visits/{id}` | `workorders.assign` (flytting/montører), `workorders.update` (status) eller `workorders.edit` (metadata) |
| `DELETE /visits/{id}` | `workorders.edit` |
| `GET /customers`, `GET /customers/{id}` | `customers.view` |
| `GET /contracts` | `contracts.view` |
| `POST /contracts` | `contracts.manage` |
| `GET /contracts/{id}` | `contracts.view` + avtalen i brukerens avdeling |
| `PATCH /contracts/{id}` | `contracts.manage` + avtalen i brukerens avdeling |
| `GET /contracts/{id}/pdf` | `contracts.view` |
| `GET /sla-policies` | `contracts.view`, `contracts.manage` eller `sla.manage` |
| `GET /equipment`, `GET /equipment/{id}` | `equipment.view` |
| `POST /equipment`, `PATCH /equipment/{id}` | `equipment.manage` |
| `GET /equipment/{id}/meters` | `equipment.view` |
| `POST /equipment/{id}/meters` | `equipment.manage` |
| `GET /maintenance-plans` | `equipment.view` |
| `POST /maintenance-plans` | `equipment.manage` |
| `GET /reports`, `GET /reports/{id}`, `GET /reports/{id}/pdf` | `reports.view` |
| `GET /documents`, `GET /documents/{id}` | `documents.view` |
| `GET /quotes`, `GET /quotes/{id}` | `customers.view`, `customers.manage` eller `workorders.view` |
| `POST /quotes`, `PATCH /quotes/{id}`, `POST /quotes/{id}/send` | `customers.manage` |
| `GET /orders`, `GET /orders/{id}` | `workorders.view` + oppdraget i brukerens omfang |
| `POST /orders` | `workorders.create` + kunden i brukerens avdeling |
| `PATCH /orders/{id}` | `workorders.update` (kansellering krever `workorders.edit`) |
| `GET /invoices`, `GET /invoices/{id}` | `customers.view`, `customers.manage` eller `workorders.view` |
| `POST /invoices/{id}/payments` | `customers.manage` |
| `GET /inventory/items`, `/{id}`, `/locations`, `/stock` | `equipment.view` |
| `POST /inventory/reservations`, `.../release`, `.../consume` | `workorders.update` eller `equipment.manage` |

Endrer du brukerens rolle eller rettigheter, gjelder endringen også alle
nøklene brukeren eier. En deaktivert bruker gir `401`.

## Responsformat

Vellykkede svar bruker en konvolutt:

```json
{
  "data": { "id": "cm...", "title": "Service av varmepumpe" }
}
```

Lister har i tillegg `meta`:

```json
{
  "data": [],
  "meta": {
    "page": 1,
    "limit": 50,
    "total": 0,
    "totalPages": 0
  }
}
```

Feil bruker alltid samme form:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Ugyldig forespørsel",
    "details": { "field": "scheduledFor" }
  }
}
```

API-svar sendes med `Cache-Control: private, no-store` og
`Vary: Authorization`, slik at mellomlag ikke blander nøkler. PDF-svaret er
også `no-store`.

## Paginering

Listeendepunktene tar `page` (starter på 1, standard 1) og `limit`
(standard 50, **maks 100**). `meta.totalPages` er `0` når det ikke finnes rader.
Verdier over 100 avvises eller kappes til 100 av serveren.

```bash
curl -s "$FSM_BASE_URL/api/v1/work-orders?page=2&limit=25" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

## Rate limit

Hver nøkkel kan bruke **120 forespørsler per minutt**. Grensen gjelder per
nøkkel, ikke per bruker eller IP. Ved overskridelse svarer API-et `429` med
`Retry-After` (sekunder) og:

```json
{ "error": { "code": "rate_limited", "message": "For mange forespørsler" } }
```

## Feilkoder

| HTTP | `error.code` | Betydning |
| --- | --- | --- |
| 400 | `validation_error` | Ugyldig JSON, manglende body eller ukjent felt |
| 401 | `unauthorized` | Manglende, ugyldig, utløpt eller tilbakekalt nøkkel |
| 403 | `forbidden` | Nøkkelens bruker mangler rettigheten |
| 404 | `not_found` | Objektet finnes ikke eller er utenfor brukerens omfang |
| 409 | `conflict` | Duplikat ordrenummer, låst oppdrag, bevaringsplikt, overlappende visitt, hierarkisyklus eller utfaset utstyr |
| 413 | `validation_error` | JSON-body er større enn grensen |
| 422 | `validation_error` | Feltvalidering feilet |
| 429 | `rate_limited` | Mer enn 120 kall per minutt |
| 500 | `server_error` | Ukjent serverfeil |

Utstyr og vedlikehold legger maskinlesbare årsaker i `error.details.code`:
`equipment.errors.*` og `maintenance.errors.*`. Eksempel:
`equipment.errors.hierarchyCycle`, `equipment.errors.retired`,
`maintenance.errors.productRequired`.

`details` er valgfritt og kan inneholde hvilket felt som feilet, eller annen
maskinlesbar informasjon. `404` brukes også når et objekt ligger utenfor
avdelings- eller kundeomfanget, slik at API-et ikke røper at det finnes.

## Endepunkter

| Metode | Sti | Rettighet | Beskrivelse |
| --- | --- | --- | --- |
| `GET` | `/me` | Gyldig nøkkel | Identitet, avdeling og effektive rettigheter |
| `GET` | `/work-orders` | `workorders.view` | Liste med filtre og paginering |
| `POST` | `/work-orders` | `workorders.create` | Opprette oppdrag |
| `GET` | `/work-orders/{id}` | `workorders.view` | Oppdragsdetaljer |
| `PATCH` | `/work-orders/{id}` | `workorders.update` | Endre status og/eller datoer |
| `GET` | `/work-orders/{id}/visits` | `workorders.view` | Visiter på oppdraget |
| `POST` | `/work-orders/{id}/visits` | `workorders.edit` | Opprette visitt |
| `GET` | `/visits/{id}` | `workorders.view` | Visitt med montører og oppdrag |
| `PATCH` | `/visits/{id}` | avhengig av operasjon | Flytt, tildel, endre status eller metadata |
| `DELETE` | `/visits/{id}` | `workorders.edit` | Slette visitt |
| `GET` | `/contracts` | `contracts.view` | Avdelingssperret avtaleliste |
| `POST` | `/contracts` | `contracts.manage` | Opprette serviceavtale |
| `GET` | `/contracts/{id}` | `contracts.view` | Avtale med linjer og prisliste |
| `PATCH` | `/contracts/{id}` | `contracts.manage` | Delvis oppdatering |
| `GET` | `/contracts/{id}/pdf` | `contracts.view` | Last ned avtale-PDF |
| `GET` | `/sla-policies` | `contracts.view`/`sla.manage` | Aktive SLA-policyer |
| `GET` | `/customers` | `customers.view` | Kunde liste med søk |
| `GET` | `/customers/{id}` | `customers.view` | Kundekort |
| `GET` | `/equipment` | `equipment.view` | Utstyrsliste med søk og filtre |
| `POST` | `/equipment` | `equipment.manage` | Registrere utstyr |
| `GET` | `/equipment/{id}` | `equipment.view` | Utstyr med målinger, planer og historikk |
| `PATCH` | `/equipment/{id}` | `equipment.manage` | Endre eller flytte utstyr |
| `GET` | `/equipment/{id}/meters` | `equipment.view` | Målinger for utstyret |
| `POST` | `/equipment/{id}/meters` | `equipment.manage` | Registrere måling |
| `GET` | `/maintenance-plans` | `equipment.view` | Vedlikeholdsplaner |
| `POST` | `/maintenance-plans` | `equipment.manage` | Opprette vedlikeholdsplan |
| `GET` | `/reports` | `reports.view` | Rapportliste |
| `GET` | `/reports/{id}` | `reports.view` | Rapportdetaljer |
| `GET` | `/reports/{id}/pdf` | `reports.view` | Last ned PDF |
| `GET` | `/documents` | `documents.view` | Dokumentliste |
| `GET` | `/documents/{id}` | `documents.view` | Dokumentmetadata |
| `GET` | `/quotes` | `quotes:read` | Tilbudsliste med filtre |
| `POST` | `/quotes` | `quotes:write` | Opprette tilbud (serverberegnede totaler) |
| `GET` | `/quotes/{id}` | `quotes:read` | Tilbud med linjer og versjoner |
| `PATCH` | `/quotes/{id}` | `quotes:write` | Oppdatere kladd |
| `POST` | `/quotes/{id}/send` | `quotes:write` | Sende tilbud til kunden |
| `GET` | `/invoices` | `invoices:read` | Fakturaliste med filtre og paginering |
| `GET` | `/invoices/{id}` | `invoices:read` | Faktura med linjer og betalinger |
| `POST` | `/invoices/{id}/payments` | `invoices:write` | Registrere betaling med idempotens |
| `GET` | `/orders` | `orders:read` | Innmeldte ordrer |
| `POST` | `/orders` | `orders:write` | Idempotent innmelding av ordre |
| `GET` | `/orders/{id}` | `orders:read` | Ordre med payload og oppdrag |
| `PATCH` | `/orders/{id}` | `orders:write` | Endre status eller kansellere |
| `GET` | `/inventory/items` | `inventory:read` | Varer med beholdning |
| `GET` | `/inventory/items/{id}` | `inventory:read` | Vare med nivåer og bevegelser |
| `GET` | `/inventory/locations` | `inventory:read` | Lagerlokasjoner |
| `GET` | `/inventory/stock` | `inventory:read` | Beholdning per vare og lokasjon |
| `POST` | `/inventory/reservations` | `inventory:write` | Reservere deler |
| `POST` | `/inventory/reservations/{id}/release` | `inventory:write` | Frigjøre reservasjon |
| `POST` | `/inventory/reservations/{id}/consume` | `inventory:write` | Forbruke reservasjon |

---

## Identitet

### `GET /me`

Returnerer brukeren nøkkelen handler som, avdelingen og de effektive
rettighetene. Bruk dette til å bekrefte at nøkkelen virker og har riktig
tilgang.

```bash
curl -s "$FSM_BASE_URL/api/v1/me" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": {
    "id": "cm...",
    "name": "Kari Nordmann",
    "email": "kari@firma.no",
    "role": "OFFICE",
    "department": { "id": "cm...", "name": "Oslo" },
    "permissions": ["workorders.view", "customers.view", "reports.view"],
    "customerId": null
  }
}
```

---

## Oppdrag

### `GET /work-orders`

Returnerer oppdrag brukeren har tilgang til, avgrenset til egen avdeling med
mindre brukeren er administrator. Myk-slettede oppdrag vises ikke. Hvert
oppdrag har en `visits`-liste med opptil 20 visiter; bruk
`/work-orders/{id}/visits` for full, paginert liste.

**Query-parametere**

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |
| `status` | streng | `PLANNED`, `IN_PROGRESS`, `WAITING`, `COMPLETED`, `CANCELLED`, `OPEN`, `PENDING` |
| `customerId` | streng | Filtrer på kunde |
| `technicianId` | streng | Filtrer på tildelt montør |
| `q` | streng | Søk i tittel, oppdragsreferanse, ordrenummer og kundenavn |
| `scheduledFrom` | dato | `YYYY-MM-DD`, fra og med |
| `scheduledTo` | dato | `YYYY-MM-DD`, til og med |
| `updatedSince` | dato-tid | Bare oppdrag endret etter tidspunktet (ISO 8601) |

```bash
curl -s "$FSM_BASE_URL/api/v1/work-orders?status=PLANNED&page=1&limit=25" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "title": "Service av varmepumpe",
      "orderNumber": "2026-1042",
      "status": "PLANNED",
      "scheduledFor": "2026-11-03",
      "scheduledTo": null,
      "customer": { "id": "cm...", "name": "Nordlys Eiendom AS" },
      "technicians": [{ "id": "cm...", "name": "Ola Montør", "email": "ola@firma.no" }],
      "department": { "id": "cm...", "name": "Oslo" },
      "reportCount": 0,
      "visits": [
        {
          "id": "cm...",
          "workOrderId": "cm...",
          "sequence": 0,
          "startsAt": "2026-11-03T09:00:00.000Z",
          "endsAt": "2026-11-03T11:00:00.000Z",
          "allDay": false,
          "status": "ASSIGNED",
          "notes": null,
          "technicians": [{ "id": "cm...", "name": "Ola Montør", "email": "ola@firma.no" }],
          "createdAt": "2026-10-30T08:15:00.000Z",
          "updatedAt": "2026-10-30T09:15:00.000Z"
        }
      ],
      "createdAt": "2026-10-30T08:15:00.000Z",
      "updatedAt": "2026-10-30T08:15:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 25, "total": 1, "totalPages": 1 }
}
```

### `GET /work-orders/{id}`

Returnerer detaljer med beskrivelse, adresse, kontakt, tags, maler,
rapportoversikt, siste kommentarer, vedleggsmetadata og opptil 20 innebygde
visiter. Selve filinnholdet inngår ikke. Ukjent eller utilgjengelig id gir
`404 not_found`.

```bash
curl -s "$FSM_BASE_URL/api/v1/work-orders/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `POST /work-orders`

Oppretter et oppdrag. `title` og `scheduledFor` er påkrevd. `departmentId`
styres av brukerens avdeling med mindre brukeren er administrator. Svarer
`201` med `Location: /api/v1/work-orders/{id}`.

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/work-orders" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Årlig service",
    "customerId": "cm_customer",
    "scheduledFor": "2026-11-12",
    "description": "Kontroller filter og trykk.",
    "technicianIds": ["cm_user"],
    "templateIds": ["cm_template"]
  }'
```

```json
{ "data": { "id": "cm_workorder" } }
```

### `PATCH /work-orders/{id}`

Endrer status og/eller planlagte datoer. Minst ett kjent felt må sendes.
`status` går gjennom samme statusovergang og revisjonslogg som i grensesnittet.
Låste oppdrag og bevaringsplikt gir `409 conflict`.

```bash
curl -s -X PATCH "$FSM_BASE_URL/api/v1/work-orders/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "status": "IN_PROGRESS" }'
```

```bash
curl -s -X PATCH "$FSM_BASE_URL/api/v1/work-orders/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "scheduledFor": "2026-11-14", "scheduledTo": "2026-11-15" }'
```

---

## Visiter

En visitt er en tidsblokk i et oppdrag. Oppdragets `scheduledFor`/`scheduledTo`
er avledet fra de aktive visitene. Alle tidsstempler er ISO 8601 med klokkeslett
og tidssone, for eksempel `2026-11-03T09:00:00.000Z`. `endsAt` er eksklusiv, så
en visitt som slutter `11:00` opptar ikke tidsrommet fra og med `11:00`.

Statusene følger flyten `PLANNED → ASSIGNED → EN_ROUTE → ON_SITE → DONE`, med
`CANCELLED` som alternativ før visitten er fullført. `DONE` og `CANCELLED` er
lukkede tilstander.

### `GET /work-orders/{id}/visits`

Visiter på oppdraget, sortert på `startsAt`. Krever `workorders.view` og at
oppdraget ligger i brukerens avdeling eller kundeomfang. Ukjent eller
utilgjengelig oppdrag gir `404 not_found`.

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |

```bash
curl -s "$FSM_BASE_URL/api/v1/work-orders/cm123/visits?page=1&limit=25" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "workOrderId": "cm...",
      "sequence": 0,
      "startsAt": "2026-11-03T09:00:00.000Z",
      "endsAt": "2026-11-03T11:00:00.000Z",
      "allDay": false,
      "status": "ASSIGNED",
      "notes": "Ta med filter.",
      "technicians": [
        { "id": "cm...", "name": "Ola Montør", "email": "ola@firma.no" }
      ],
      "createdAt": "2026-10-30T08:15:00.000Z",
      "updatedAt": "2026-10-30T09:15:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 25, "total": 1, "totalPages": 1 }
}
```

### `POST /work-orders/{id}/visits`

Oppretter en visitt. Krever `workorders.edit`. Svarer `201` med
`Location: /api/v1/visits/{id}`.

| Felt | Type | Påkrevd | Beskrivelse |
| --- | --- | --- | --- |
| `startsAt` | dato-tid | Ja | ISO 8601 med klokkeslett |
| `endsAt` | dato-tid | Ja | ISO 8601, etter `startsAt`; maks 31 døgn |
| `allDay` | boolsk | Nei | Standard `false` |
| `technicianIds` | streng[] | Nei | Aktive ansatte i oppdragets avdeling |
| `notes` | streng \| null | Nei | Fritekst |
| `sequence` | heltall | Nei | Rekkefølge innen samme tid, standard `0` |

Ukjente felt gir `400 validation_error`. Overlappende visitt for en montør gir
`409 conflict` med `details.code: "visits.errors.overlap"`.

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/work-orders/cm123/visits" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "startsAt": "2026-11-03T09:00:00.000Z",
    "endsAt": "2026-11-03T11:00:00.000Z",
    "technicianIds": ["cm_user"],
    "notes": "Ta med filter."
  }'
```

```json
{ "data": { "id": "cm_visit" } }
```

### `GET /visits/{id}`

Returnerer visitten med montører og et kort oppdragssammendrag. Krever
`workorders.view`, og visitten slås alltid opp gjennom oppdragets omfang.
Ukjent eller utilgjengelig visitt gir `404 not_found`.

```bash
curl -s "$FSM_BASE_URL/api/v1/visits/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": {
    "id": "cm...",
    "workOrderId": "cm...",
    "sequence": 0,
    "startsAt": "2026-11-03T09:00:00.000Z",
    "endsAt": "2026-11-03T11:00:00.000Z",
    "allDay": false,
    "status": "ASSIGNED",
    "notes": null,
    "technicians": [
      { "id": "cm...", "name": "Ola Montør", "email": "ola@firma.no" }
    ],
    "createdAt": "2026-10-30T08:15:00.000Z",
    "updatedAt": "2026-10-30T09:15:00.000Z",
    "workOrder": {
      "id": "cm...",
      "title": "Service av varmepumpe",
      "orderNumber": "2026-1042",
      "status": "PLANNED",
      "scheduledFor": "2026-11-03",
      "scheduledTo": null,
      "customer": { "id": "cm...", "name": "Nordlys Eiendom AS" },
      "department": { "id": "cm...", "name": "Oslo" }
    }
  }
}
```

### `PATCH /visits/{id}`

Endrer **én operasjon om gangen**. En kropp som blander flere operasjoner gir
`400 validation_error`, slik at det er entydig hvilken tjeneste og
revisjonslogg som gjelder.

| Operasjon | Felt | Rettighet | Beskrivelse |
| --- | --- | --- | --- |
| Flytting | `startsAt` + `endsAt` | `workorders.assign` | Begge må sendes sammen. Overlapp kontrolleres på nytt |
| Status | `status` | `workorders.update` | Må være en lovlig overgang |
| Montører | `technicianIds` | `workorders.assign` | Erstatter hele listen; minst én id |
| Metadata | `notes`, `allDay`, `sequence` | `workorders.edit` | Kan kombineres |

```bash
# Flytt
curl -s -X PATCH "$FSM_BASE_URL/api/v1/visits/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "startsAt": "2026-11-04T09:00:00.000Z", "endsAt": "2026-11-04T12:00:00.000Z" }'

# Endre status
curl -s -X PATCH "$FSM_BASE_URL/api/v1/visits/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "status": "ON_SITE" }'

# Erstatt montørlisten
curl -s -X PATCH "$FSM_BASE_URL/api/v1/visits/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "technicianIds": ["cm_user"] }'
```

Svaret er den oppdaterte visitten på samme form som `GET /visits/{id}`.

### `DELETE /visits/{id}`

Sletter visitten permanent og svarer `204` uten body. Oppdraget og
revisjonsloggen består. Krever `workorders.edit`. Bevaringsplikt eller låst
oppdrag gir `409 conflict`.

```bash
curl -s -X DELETE "$FSM_BASE_URL/api/v1/visits/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### Feilkoder for visiter

Felt- og tilstandsfeil har alltid `details.code`:

| `details.code` | HTTP | Betydning |
| --- | --- | --- |
| `visits.errors.invalidTimeRange` | 422 | Manglende/ugyldig tidsrom, eller slutt før start |
| `visits.errors.durationTooLong` | 422 | Visitten er lengre enn 31 døgn |
| `visits.errors.invalidSequence` | 422 | `sequence` er ikke et ikke-negativt heltall |
| `visits.errors.invalidTechnician` | 422 | Ukjent/inaktiv montør, eller montør utenfor avdelingen |
| `visits.errors.statusTransition` | 422 | Ukjent status eller ulovlig overgang |
| `visits.errors.invalidInput` | 422 | Ugyldig id eller annet inndata |
| `visits.errors.noChange` | 422 | Ingen faktisk endring (f.eks. tom montørliste) |
| `visits.errors.overlap` | 409 | Montøren er booket i overlappende visitt |
| `visits.errors.legalHold` | 409 | Oppdraget har bevaringsplikt |
| `visits.errors.workOrderLocked` | 409 | Oppdraget er låst i en avsluttet status |
| `visits.errors.visitLocked` | 409 | Visitten er `DONE` eller `CANCELLED` |

---

## Kunder

### `GET /customers`

Aktive kunder brukeren har `customers.view` for. Søk dekker navn,
organisasjonsnummer, kundenummer og sted.

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |
| `q` | streng | Søk i navn, org.nr., kundenummer og sted |

```bash
curl -s "$FSM_BASE_URL/api/v1/customers?q=nordlys&limit=10" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "name": "Nordlys Eiendom AS",
      "customerNumber": "10042",
      "orgNumber": "912345678",
      "city": "Oslo",
      "phone": "+47 22 00 00 00",
      "email": "post@nordlys.no",
      "departmentId": "cm...",
      "responsibleTechnician": { "id": "cm...", "name": "Ola Montør", "email": "ola@firma.no" }
    }
  ],
  "meta": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
}
```

### `GET /customers/{id}`

Returnerer kundekortet med kontaktpersoner, enheter, serviceavtaler,
portalbrukere (`users`) og antall. Passord, tokens og andre hemmeligheter
returneres aldri. Slettede eller ukjente kunder gir `404`.

```bash
curl -s "$FSM_BASE_URL/api/v1/customers/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

---

## Utstyr og vedlikehold

Utstyrsregisteret bygger på `Product` og støtter kategoritre, fysisk hierarki
(bygg → system → enhet), garanti, QR-identitet og målinger. Alle endepunktene
krever `equipment.view`; mutasjoner krever `equipment.manage`. Kundeportalen
bruker egne endepunkter og er ikke omfattet av disse rutene.

### `GET /equipment`

Søk og filtrering på tvers av kunder. `categoryId` tar med hele undertreet, og
`parentId=` (tom verdi) gir bare rot-enheter.

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `q` | streng | Modell, serienummer, plassering eller kundenavn |
| `status` | streng | `ACTIVE`, `OUT_OF_SERVICE` eller `RETIRED` |
| `categoryId` | streng | Kategori inkludert undertrær |
| `customerId` | streng | Begrens til én kunde |
| `parentId` | streng | Overordnet enhet; tom verdi gir røtter |
| `page`, `limit` | heltall | Paginering, maks 100 per side |

```bash
curl -s "$FSM_BASE_URL/api/v1/equipment?q=pumpe&status=ACTIVE&limit=10" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "model": "Grundfos CR 10",
      "serialNumber": "NV-4001",
      "location": "Kjeller",
      "status": "ACTIVE",
      "criticality": 1,
      "meterUnit": "timer",
      "installDate": "2024-05-01",
      "warrantyUntil": "2027-05-01",
      "customer": { "id": "cm...", "name": "Nordlys Eiendom AS" },
      "category": { "id": "cm...", "name": "Pumper" },
      "parent": { "id": "cm...", "model": "Ventilasjonssystem" },
      "counts": {
        "children": 0,
        "meterReadings": 12,
        "maintenancePlans": 2,
        "reports": 4,
        "workOrders": 6
      }
    }
  ],
  "meta": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
}
```

### `POST /equipment`

```json
{
  "customerId": "cm...",
  "model": "Grundfos CR 10",
  "serialNumber": "NV-4001",
  "location": "Kjeller",
  "categoryId": "cm...",
  "parentId": null,
  "installDate": "2024-05-01",
  "warrantyUntil": "2027-05-01",
  "status": "ACTIVE",
  "criticality": 1,
  "meterUnit": "timer"
}
```

Svar `201` med `{ "data": { "id": "cm..." } }`. En QR-token utstedes
automatisk. Ugyldig kategori, forelder hos annen kunde eller hierarkisyklus gir
`422`/`409` med stabil kode i `error.details.code` på formen
`equipment.errors.*`.

### `GET /equipment/{id}`

Returnerer identitet, kunde, kategori, foreldresti, underenheter, målinger,
vedlikeholdsplaner, dokumenter og avgrenset historikk. Ukjent id gir `404`.

### `PATCH /equipment/{id}`

Tar et vilkårlig utvalg av feltene fra `POST`, pluss `status`. `categoryId`,
`parentId`, `installDate` og `warrantyUntil` kan settes til `null` for å fjerne
verdien. Flytting som lager en syklus avvises med `409` og
`equipment.errors.hierarchyCycle`.

### `GET/POST /equipment/{id}/meters`

Målinger er desimaler med kilde `MANUAL`, `VISIT` eller `IMPORT`. Listen
støtter `page` og `limit`; registrering svarer `201` med den nye målingen.

```json
{
  "value": 1240.5,
  "readAt": "2026-10-30",
  "source": "MANUAL",
  "note": "Avlest etter service"
}
```

Ved registrering kontrolleres alle aktive målerplaner i samme transaksjon. En
måling som passerer terskelen lager nøyaktig ett vedlikeholdsoppdrag, også når
to målinger kommer samtidig. Utfaset utstyr gir `409` med
`equipment.errors.retired`.

### `GET/POST /maintenance-plans`

Listeendepunktet støtter `productId`, `customerId`, `trigger`, `active`,
`page` og `limit`. Oppretting svarer `201` med den nye planen.

```json
{
  "title": "Årlig service",
  "trigger": "CALENDAR",
  "productId": "cm...",
  "customerId": "cm...",
  "intervalMonths": 12,
  "leadDays": 14,
  "nextDueDate": "2027-01-15"
}
```

`CALENDAR` krever `intervalMonths` og `nextDueDate`. `METER` krever `productId`
og `meterInterval`, og bruker siste måling som utgangspunkt. Kalenderplaner
genererer oppdrag innenfor ledetiden; genereringen er idempotent og tåler
samtidige kjøringer. Hver forekomst har `dueDate`, `status` (`PENDING`,
`GENERATED`, `SKIPPED`) og eventuell `workOrderId`.

---

## Rapporter

## Serviceavtaler og SLA

Avtaler er avdelingssperret: administrator ser alle, andre ser avtaler i egen
avdeling. Prislister er referansedata for visning – API-et beregner, fakturerer
eller eksporterer aldri beløp.

### `GET /contracts`

Støtter `status` (`DRAFT`, `ACTIVE`, `PAUSED`, `EXPIRED`, `TERMINATED`),
`customerId`, `expiringDays`, `q`, `page` og `limit`.

```bash
curl -s "$FSM_BASE_URL/api/v1/contracts?status=ACTIVE&expiringDays=60" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "title": "Årlig service",
      "contractNumber": "A-100",
      "status": "ACTIVE",
      "startDate": "2026-01-01",
      "endDate": "2026-12-31",
      "nextServiceDate": "2026-12-01",
      "intervalMonths": 12,
      "renewalMode": "AUTO",
      "noticeDays": 30,
      "customer": { "id": "cm...", "name": "Acme AS" },
      "department": { "id": "cm...", "name": "Øst" },
      "slaPolicy": { "id": "cm...", "name": "Standard" },
      "priceList": null,
      "lineCount": 2,
      "workOrderCount": 3
    }
  ],
  "meta": { "total": 1, "page": 1, "limit": 50, "totalPages": 1 }
}
```

### `POST /contracts`

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/contracts" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "customerId": "cm...",
    "title": "Årlig service",
    "contractNumber": "A-100",
    "startDate": "2026-01-01",
    "endDate": "2026-12-31",
    "intervalMonths": 12,
    "slaPolicyId": "cm...",
    "priceListId": "cm...",
    "renewalMode": "AUTO",
    "lines": [{ "productId": "cm...", "scope": "Pumpe" }]
  }'
```

Svarer `201` med `Location: /api/v1/contracts/{id}`. `contractNumber` er unik
når den er satt; duplikat gir `409 conflict`.

### `GET /contracts/{id}`

Returnerer avtalen med linjer, prisliste, SLA og kunde. Ukjent eller
utilgjengelig id gir `404 not_found`.

### `PATCH /contracts/{id}`

Delvis oppdatering. Utelatte felter beholder verdien sin. `status` kan settes
til en av livssyklusstatusene; `ACTIVE` gjør avtalen aktiv, alle andre setter
`isActive = false`.

### `GET /contracts/{id}/pdf`

Returnerer en A4-PDF med avtale, kunde, periode, SLA, dekning og prisliste.
`locale` kan være `nb` (standard), `en`, `pl` eller `de`.

### `GET /sla-policies`

Aktive policyer brukeren kan bruke. Administrator ser alle; andre ser globale
policyer og policyer i egen avdeling.

### SLA på oppdrag

Både `GET /work-orders` og `GET /work-orders/{id}` har `sla` på hvert oppdrag:

```json
{
  "sla": {
    "id": "cm...",
    "policyId": "cm...",
    "policyName": "Standard",
    "state": "AT_RISK",
    "startedAt": "2026-10-30T07:00:00.000Z",
    "respondBy": "2026-10-30T09:00:00.000Z",
    "resolveBy": "2026-10-30T13:00:00.000Z",
    "respondedAt": null,
    "resolvedAt": null,
    "breachedAt": null
  }
}
```

`state` er `ON_TRACK`, `AT_RISK`, `BREACHED`, `MET` eller `CANCELLED`. `null`
betyr at ingen aktiv SLA-policy gjelder for oppdraget.

### `GET /reports`

Signerte rapporter innenfor brukerens rapportomfang. Myk-slettede rapporter
vises ikke.

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |
| `customerId` | streng | Filtrer på kunde |
| `workOrderId` | streng | Filtrer på oppdrag |
| `locked` | boolsk | `true`/`false` |
| `acknowledged` | boolsk | Kundekvittering `true`/`false` |
| `q` | streng | Søk i rapportnavn, nummer og tittel |
| `from` | dato | `YYYY-MM-DD`, fra og med fullføringsdato |
| `to` | dato | `YYYY-MM-DD`, til og med fullføringsdato |

```bash
curl -s "$FSM_BASE_URL/api/v1/reports?workOrderId=cm123&limit=20" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "name": "Årlig vaktmesterrapport",
      "reportNumber": "abc1234",
      "completedAt": "2026-10-29T12:40:00.000Z",
      "isLocked": true,
      "customerAcknowledgedAt": null,
      "workOrder": {
        "id": "cm...",
        "title": "Service av varmepumpe",
        "customer": { "id": "cm...", "name": "Nordlys Eiendom AS" }
      },
      "unitsCount": 2,
      "technicianName": "Ola Montør"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### `GET /reports/{id}`

Returnerer metadata, skjemasvar, enheter, signaturer og kundekvittering.
Signaturbilder oppgis bare som trygge `/uploads/...`-adresser; interne
maldata og fillagringsstier returneres ikke.

```bash
curl -s "$FSM_BASE_URL/api/v1/reports/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `GET /reports/{id}/pdf`

Laster ned den ferdige PDF-en med `Content-Type: application/pdf` og
`Content-Disposition: attachment`. Krever samme tilgang som detaljvisningen.

```bash
curl -s "$FSM_BASE_URL/api/v1/reports/cm123/pdf" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -o rapport.pdf
```

---

## Dokumenter

### `GET /documents`

Returnerer metadata for dokumentbiblioteket. Selve filinnholdet og interne
lagringsstier inngår ikke.

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |
| `folderId` | streng | Filtrer på mappe |
| `tag` | streng | Filtrer på dokumenttag |
| `q` | streng | Søk i tittel og filnavn |

```bash
curl -s "$FSM_BASE_URL/api/v1/documents?q=serviceavtale&limit=10" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

```json
{
  "data": [
    {
      "id": "cm...",
      "title": "Serviceavtale 2026",
      "fileName": "serviceavtale-2026.pdf",
      "mimeType": "application/pdf",
      "fileSize": 248321,
      "folder": { "id": "cm...", "name": "Avtaler" },
      "tags": [{ "id": "cm...", "name": "Avtale", "color": "#3b82f6" }],
      "uploadedBy": "Kari Nordmann",
      "updatedAt": "2026-10-20T09:30:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
}
```

### `GET /documents/{id}`

Returnerer metadata, mappesti og versjonsoversikt. Endepunktet gir ikke
filbytes eller interne lagringsstier.

```bash
curl -s "$FSM_BASE_URL/api/v1/documents/cm123" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

---

## Tilbud

Tilbud er bare redigerbare mens de er i kladd. Alle linjer og totaler regnes
på nytt på serveren; klienten kan aldri overstyre `subtotal`, `vatTotal` eller
`total`. Beløp returneres som desimalstrenger. Endepunktene krever modulen
`quotes`; er den av, svarer de `404`.

### `GET /quotes`

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |
| `status` | streng | `DRAFT`, `SENT`, `ACCEPTED`, `REJECTED` eller `EXPIRED` |
| `customerId` | streng | Filtrer på kunde |
| `q` | streng | Søk i tittel, tilbudsnummer og kundenavn |

```bash
curl -s "$FSM_BASE_URL/api/v1/quotes?status=DRAFT&limit=25" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `POST /quotes`

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/quotes" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "Service av varmepumpe",
    "customerId": "cm_customer",
    "validUntil": "2026-12-31",
    "vatRate": "25",
    "lines": [
      { "description": "Arbeid", "quantity": "2", "unit": "time", "unitPrice": "950", "vatRate": "25" },
      { "description": "Fyllmasse", "quantity": "1", "unit": "stk", "unitPrice": "250", "vatRate": "25" }
    ]
  }'
```

```json
{ "data": { "id": "cm_quote" } }
```

`201 Created` har `Location: /api/v1/quotes/{id}`.

### `GET /quotes/{id}`

```json
{
  "data": {
    "id": "cm_quote",
    "quoteNumber": "T-261109-AB12CD",
    "title": "Service av varmepumpe",
    "status": "DRAFT",
    "version": 1,
    "currency": "NOK",
    "subtotal": "2150.00",
    "vatTotal": "537.50",
    "total": "2687.50",
    "vatRate": "25.00",
    "validUntil": "2026-12-31",
    "lines": [
      {
        "description": "Arbeid",
        "quantity": "2.00",
        "unit": "time",
        "unitPrice": "950.00",
        "vatRate": "25.00",
        "lineTotal": "1900.00",
        "lineVat": "475.00"
      }
    ]
  }
}
```

### `PATCH /quotes/{id}`

Felt som utelates bevares. Sendte tilbud gir `409`. Linjer erstattes i sin
helhet når `lines` sendes.

```bash
curl -s -X PATCH "$FSM_BASE_URL/api/v1/quotes/cm_quote" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "lines": [
      { "description": "Arbeid", "quantity": "3", "unit": "time", "unitPrice": "950" }
    ]
  }'
```

### `POST /quotes/{id}/send`

Fryser linjene i en versjon, utsteder engangslenke og legger e-posten i
utboksen. Tokenet returneres ikke til integrasjonen. Dette er en handling, ikke
en ny ressurs, så svaret er `200` – ikke `201`.

```json
{ "data": { "id": "cm_quote", "status": "SENT", "version": 1 } }
```

---

## Faktura

Fakturaendepunktene er begrenset til lesing, status og betalingsregistrering.
De krever modulen `invoicing`; er den av, svarer de `404`. Beløp returneres som
desimalstrenger og kan være `null` når feltnivå-RBAC maskerer dem. Fakturaer
utenfor brukerens avdelings- eller kundeomfang gir `404`. EHF XML eksporteres
via de interne rutene `/api/faktura/{id}/ehf` og
`/api/faktura/credit-notes/{id}/ehf` med vanlig øktinnlogging.

### `GET /invoices`

| Parameter | Type | Beskrivelse |
| --- | --- | --- |
| `page` | heltall | Side, standard 1 |
| `limit` | heltall | Rader per side, maks 100 |
| `status` | streng | `DRAFT`, `SENT`, `PARTIALLY_PAID`, `PAID`, `OVERDUE` eller `CREDITED` |
| `customerId` | streng | Filtrer på kunde |
| `q` | streng | Søk i fakturanummer, kundenavn, oppdragstittel og linjebeskrivelse |
| `overdue` | streng | `1` eller `true` for bare forfalte fakturaer |
| `from` | dato | Utstedelsesdato fra og med (`YYYY-MM-DD`) |
| `to` | dato | Utstedelsesdato til og med (`YYYY-MM-DD`) |

```bash
curl -s "$FSM_BASE_URL/api/v1/invoices?status=SENT&limit=25" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `GET /invoices/{id}`

Returnerer fakturaen med linjer, betalinger og kreditnotaer. Maskerte
beløpsfelt er `null` og listes i `redactedFields`.

```json
{
  "data": {
    "id": "cm_invoice",
    "invoiceNumber": "F-2026-0001",
    "status": "SENT",
    "currency": "NOK",
    "subtotal": "1000.00",
    "vatTotal": "250.00",
    "total": "1250.00",
    "outstanding": "1250.00",
    "issueDate": "2026-03-01",
    "dueDate": "2026-03-15",
    "lines": [
      {
        "description": "Arbeid",
        "quantity": "1.00",
        "unit": "time",
        "unitPrice": "1000.00",
        "vatRate": "25.00",
        "lineTotal": "1000.00",
        "lineVat": "250.00"
      }
    ]
  }
}
```

### `POST /invoices/{id}/payments`

Registrerer en manuell betaling. `idempotencyKey` i body eller headeren
`Idempotency-Key` er påkrevd. En ny betaling gir `201 Created` med
`Location: /api/v1/invoices/{id}`. Gjentatt kall med samme nøkkel på samme
faktura gir `200` med `Idempotent-Replay: true` og samme betalingsrad, aldri et
dobbeltbeløp. Ukjent felt og klientberegnede totaler avvises med `400`.

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/invoices/cm_invoice/payments" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: pay-2026-03-10-1" \
  -d '{
    "amount": "500",
    "paidAt": "2026-03-10",
    "method": "BANK_TRANSFER",
    "reference": "OCR"
  }'
```

```json
{
  "data": {
    "paymentId": "cm_payment",
    "invoiceId": "cm_invoice",
    "duplicate": false,
    "status": "PARTIALLY_PAID"
  }
}
```

---

## Eksterne ordrer

`/orders` tar imot ordrer fra et annet ordresystem og mapper dem til et vanlig
oppdrag. Oppdraget går gjennom samme avdelingssperre, visitgenerering, SLA og
revisjonslogg som et oppdrag opprettet i kontorflaten.

| Felt | Påkrevd | Beskrivelse |
| --- | --- | --- |
| `source` | Ja | Stabilt navn på kildesystemet |
| `externalId` | Ja | Ordrenummer i kildesystemet |
| `customerId` / `customerNumber` / `orgNumber` | Ett av dem | Kunden |
| `siteId` | Nei | Kundens anlegg; må tilhøre kunden |
| `title` | Ja | Oppdragets tittel |
| `description` | Nei | Fritekst |
| `requestedDate` / `scheduledFor` | Ja | Ønsket dato (`YYYY-MM-DD`) |
| `priority` | Nei | `LOW`, `NORMAL`, `HIGH` eller `URGENT` |
| `lines` | Nei | `description`, `quantity`, `unitPrice`, `vatRate`, `unit` |
| `payload` / `externalPayload` | Nei | Metadata fra kildesystemet, lagres uendret |

### `POST /orders`

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/orders" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: erp-WO-2026-0042" \
  -d '{
    "source": "erp",
    "externalId": "WO-2026-0042",
    "orgNumber": "912345678",
    "title": "Akutt service",
    "description": "Lekkasje på varmtvannstank.",
    "requestedDate": "2026-11-12",
    "priority": "HIGH",
    "lines": [
      { "description": "Servicebesøk", "quantity": "1", "unitPrice": "1250", "vatRate": "25" }
    ],
    "payload": { "erpStatus": "CONFIRMED", "orderLineCount": 1 }
  }'
```

Første kall svarer `201 Created` med `Location`; en replay med samme
`(source, externalId)` og samme innhold svarer `200 OK` med headeren
`Idempotent-Replay: true` og samme ordre. Samme nøkkel med annet innhold gir
`409` og `details.code = "orders.idempotencyConflict"`.

```json
{
  "data": {
    "id": "cm_external",
    "source": "erp",
    "externalId": "WO-2026-0042",
    "priority": "HIGH",
    "totals": { "currency": "NOK", "subtotal": "1250.00", "vatTotal": "312.50", "total": "1562.50" },
    "workOrder": {
      "id": "cm_workorder",
      "reference": "O-261112-A1B2C3D4",
      "status": "PENDING",
      "scheduledFor": "2026-11-12",
      "department": { "id": "cm_dep", "name": "Oslo" }
    }
  }
}
```

### `GET /orders`

`GET /orders` støtter `page`, `limit`, `source` og `status` (oppdragets
status). Hver rad viser kilde, ekstern id og det mappede oppdraget.

### `GET /orders/{id}`

Returnerer ordren med `payload`, linjer og totaler i tillegg til oppdraget.

### `PATCH /orders/{id}`

```bash
curl -s -X PATCH "$FSM_BASE_URL/api/v1/orders/cm_external" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"cancel": true, "reason": "Kunden avbestilte"}'
```

Bruk `status` for en vanlig statusendring eller `cancel: true` for kansellering
– ikke begge. Kansellering krever `workorders.edit`.

---

## Lager

Endepunktene krever modulen `inventory`. Reservasjoner reduserer tilgjengelig
beholdning, men flytter ikke fysisk vare før de forbrukes.

### `GET /inventory/items`

Lister aktive varer med `onHand`, `reserved` og `available` i aktørens
lokasjonsomfang. `q` søker i SKU og navn.

```bash
curl -s "$FSM_BASE_URL/api/v1/inventory/items?q=pakning" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `GET /inventory/items/{id}`

Returnerer varen med beholdning per lokasjon, siste bevegelser og
reservasjoner.

### `GET /inventory/locations`

```bash
curl -s "$FSM_BASE_URL/api/v1/inventory/locations" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `GET /inventory/stock`

Beholdning per vare og lokasjon. `itemId` og `locationId` er valgfrie filtre.

```bash
curl -s "$FSM_BASE_URL/api/v1/inventory/stock?itemId=cm_item&locationId=cm_loc" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `POST /inventory/reservations`

Reserverer deler mot `workOrderId` eller `visitId` og svarer `201` med
reservasjonens id, mengde og ny tilgjengelig mengde. Hele operasjonen er
atomisk.

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/inventory/reservations" \
  -H "Authorization: Bearer $FSM_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"itemId": "cm_item", "locationId": "cm_loc", "quantity": 2, "workOrderId": "cm_wo"}'
```

### `POST /inventory/reservations/{id}/release`

Frigjør en aktiv reservasjon uten å trekke beholdning. Svaret er `200`, ikke
`201`, fordi ingen ny ressurs opprettes.

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/inventory/reservations/cm_res/release" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

### `POST /inventory/reservations/{id}/consume`

Trekker den reserverte mengden fra fysisk beholdning. Svaret er `200`, ikke
`201`.

```bash
curl -s -X POST "$FSM_BASE_URL/api/v1/inventory/reservations/cm_res/consume" \
  -H "Authorization: Bearer $FSM_API_KEY"
```

| Situasjon | HTTP | `details.code` |
| --- | --- | --- |
| For lite tilgjengelig beholdning | `409` | `inventory.insufficientStock` |
| Reservasjonen er allerede frigjort/forbrukt | `409` | `inventory.reservationNotActive` |
| Varen finnes ikke eller er inaktiv | `404` | – |
| Mangler `workOrderId`/`visitId` | `422` | `inventory.workOrderRequired` |

---

## Integrasjon med ordresystem

Anbefalt flyt fra et eksternt ordresystem:

1. Slå opp eller opprett kunden hos FSM (kunden kan også oppgis med
   `orgNumber` eller `customerNumber`).
2. Send ordren til `POST /api/v1/orders` med `source` og et stabilt
   `externalId`. Legg gjerne på `Idempotency-Key` med samme verdi som
   `externalId`.
3. Lagre `data.id` (ekstern ordre) og `data.workOrder.id` (oppdraget) i
   kildesystemet.
4. Bruk `GET /orders/{id}` for å følge status, og `PATCH /orders/{id}` for
   statusendring eller kansellering.
5. Ved usikkerhet etter timeout: send nøyaktig samme forespørsel på nytt. Den
   er idempotent og returnerer samme ordre.

**Idempotens.** `(source, externalId)` er alltid nøkkelen. `Idempotency-Key`
er en valgfri sekundær nøkkel. En replay med identisk innhold gir `200` og
`Idempotent-Replay: true`; samme nøkkel med annet innhold gir `409`. Selve
oppdraget og den eksterne referansen skrives i samme transaksjon, så en feil
eller samtidig kollisjon etterlater aldri et halvt resultat.

**Retries.** Bruk eksponentiell backoff ved `429`, `500` og nettverksfeil.
`429` har `Retry-After`. Ved `409 orders.idempotencyConflict` må
kildesystemet bruke en ny `externalId` eller undersøke om ordren faktisk er
endret. Ved `422` er det ingen vits i å prøve på nytt uten å rette payloaden.

**Webhooks er ikke inkludert.** API-et sender ingen hendelser tilbake til
kildesystemet. Integrasjonen må polle `GET /orders/{id}` eller
`GET /orders?source=...` for status. Alle mutasjoner havner i revisjonsloggen.

---

## SCIM 2.0 (separat fra `/api/v1`)

SCIM-provisjonering ligger under `/api/scim/v2` og bruker egne tokens, ikke
API-nøklene over. Tokens opprettes under **Innstillinger → SSO og SCIM**.

- **Base URL:** `https://<din-fsm-installasjon>/api/scim/v2`
- **Autentisering:** `Authorization: Bearer scim_...`
- **Endepunkter:** `GET/POST /Users`, `GET/PUT/PATCH/DELETE /Users/{id}` og
  `GET /ServiceProviderConfig`.
- **Liste:** `filter`, `startIndex` og `count` (maks 100).
- **Feil:** `application/scim+json` med
  `{ "schemas": ["urn:ietf:params:scim:api:messages:2.0:Error"], "detail": ..., "status": "400" }`.
- **Sletting:** `DELETE` er myk deaktivering. Passord settes aldri.
- **Rate limit:** 120 kall per minutt per token.

Se `docs/OPERATIONS.md` og `docs/manual/nb/31-sso-scim.md` for oppsett mot
Entra ID, Keycloak, Authentik og Zitadel. SCIM Groups er ikke implementert.

---

## Sikkerhet og drift

- Nøkkelen er en hemmelighet. Behandle den som et passord, og legg den i et
  miljøvariabelt hemmelighetslager – ikke i git.
- Bruk alltid HTTPS. API-et avviser ikke HTTP selv, men nøkkelen sendes i
  klartekst uten TLS.
- Nøkler kan få utløpsdato og tilbakekalles umiddelbart.
- Mutasjoner går gjennom samme tjenestelag og revisjonslogg som i
  grensesnittet.
- API-et godtar aldri NextAuth-informasjonskapsler. En nettleser som er
  innlogget, får altså ikke tilgang uten en Bearer-nøkkel.
