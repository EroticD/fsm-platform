# Kundetestmiljø på `<kunde>.eqal.no`

Gjenbrukbar oppskrift for et kundetestmiljø av FSM-plattformen: en egen
Docker Compose-stack med `docker-compose.prod.yml` (publisert image, ikke
DEMO_MODE), eget domene og egne volum. Dette er **ikke** det offentlige
demomiljøet på `demo.eqal.no` og ikke produksjon: dataene blir liggende mellom
omstarter, og ingen nullstilles hver time.

PortTech AS sin kundetest bruker oppskriften med domenet `pt.eqal.no` og
administratoren `henning@porttech.no` (rolle `ADMIN`). Denne README-en bruker
`pt.eqal.no` og `henning@porttech.no` som gjennomgående eksempel; bytt ut
domenet, e-posten og databasenavnet for andre kunder.

| Fil | Bruk |
| --- | --- |
| [`Caddyfile.example`](./Caddyfile.example) | Caddy-oppsett for `<kunde>.eqal.no` → `127.0.0.1:3000` med overskrevne `X-Forwarded-*`, body-grenser (520 MiB for kundeimport, 55 MB ellers) og sikkerhetsheadere. |
| [`env.example`](./env.example) | Komplett mal for `.env` til `docker-compose.prod.yml` i kundetestmiljø. |
| [`create-admin.sql`](./create-admin.sql) | Idempotent SQL som oppretter eller oppdaterer en aktiv `ADMIN`-bruker med bcrypt-hash og standardavdeling. |

## Forutsetninger

- Egen Ubuntu-server (PortTech: Ubuntu 26.04) med Docker Engine + Compose v2,
  Caddy og repoet utsjekket, for eksempel i `/opt/porttech`.
- Stacken er beregnet på egen server. Compose-prosjektnavnet blir katalognavnet
  (for eksempel `porttech`), med volumene `porttech_fsm_postgres_data` og
  `porttech_fsm_uploads`. Deler serveren med en annen stack, må du bruke et eget
  katalognavn og/eller `-p <prosjekt>` på hver `docker compose`-kommando; ellers
  kolliderer `127.0.0.1:3000` og `127.0.0.1:5432` med prod-stacken.
- DNS A/AAAA for `pt.eqal.no` peker på serverens offentlige IP, og port 80/443 er
  åpne, slik at Caddy kan hente Let's Encrypt-sertifikat automatisk.
- `.env` med reelle hemmeligheter ligger bare på serveren (gitignorert). Ikke
  legg passord, hasher, nøkler eller PortTech-logo i repoet.

## 1. DNS

Legg inn A (og eventuelt AAAA) for `pt.eqal.no` mot serverens IP. Kontroller fra
en maskin utenfor serveren:

```bash
dig +short pt.eqal.no
```

## 2. Konfigurer `.env`

```bash
cd /opt/porttech                 # repo-roten på kundetestserveren
cp deploy/customer/env.example .env
chmod 600 .env
$EDITOR .env
```

Fyll inn minst:

- `APP_IMAGE` – pinnet til en publisert release-tag eller digest, ikke `latest`.
  Malen står på `ghcr.io/eroticd/fsm-platform:v0.9.20`.
- `POSTGRES_USER`, `POSTGRES_DB` og `POSTGRES_PASSWORD` – egne verdier for dette
  miljøet. Passordet bør være langt, tilfeldig og bare inneholde bokstaver og
  tall, fordi det settes inn i `DATABASE_URL` i compose-filen uten URL-koding.
- `NEXTAUTH_SECRET` – for eksempel `openssl rand -base64 32`. Må være unik for
  miljøet; aldri gjenbruk produksjonens eller demoens verdi.
- `NEXTAUTH_URL` og `APP_URL` – begge `https://pt.eqal.no`.
- `TRUST_PROXY=true` og `TRUST_PROXY_HOPS=1` – matcher Caddy på samme vert som
  overskriver `X-Forwarded-*`. Én proxy foran appen gir hopp 1.

La `SEED_DATABASE=false`, `ALLOW_DB_DDL_ROLE=true` og de tomme SMTP-/SMS-feltene
stå som de er; se «Avvik og testunntak» nedenfor. `DEMO_MODE` og `DEFAULT_LOCALE`
skal ikke settes.

Databasetilkoblingen: I kundetest utelates `DATABASE_RUNTIME_URL` og
`DATABASE_MIGRATION_URL`, slik at `docker-compose.prod.yml` faller tilbake til
`POSTGRES_USER` for både `DATABASE_URL` (runtime) og migreringer
(`DATABASE_MIGRATION_URL` er tom, og oppstartsskriptet bruker da `DATABASE_URL`).
`ALLOW_DB_DDL_ROLE=true` gjør at `/api/ready` likevel blir grønn når
runtime-rollen er superbruker.

## 3. Caddy

```bash
install -m 644 deploy/customer/Caddyfile.example /tmp/pt.caddy
$EDITOR /tmp/pt.caddy            # bytt kunde.eqal.no → pt.eqal.no
sudo install -m 644 /tmp/pt.caddy /etc/caddy/Caddyfile.d/pt.caddy
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Legg filen der Caddy på serveren inkluderer `Caddyfile.d/*` (avhenger av
distribusjon; ellers importer den fra hoved-Caddyfile). Caddy henter TLS
automatisk og proxier til `127.0.0.1:3000`, som er app-porten i
`docker-compose.prod.yml`. Body-grensene er 520 MiB for
`/api/innstillinger/kunder/import*` og 55 MB for alt annet, og
`X-Forwarded-*`/`X-Real-IP` overskrives (ikke appendes). Snutten heter
`fsm_customer_proxy` for ikke å kollidere med prod- eller demo-Caddyfila.

## 4. Start stacken

```bash
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps
```

Første oppstart venter på at Postgres blir healthy og kan ta et par minutter.
App-containeren kjører `docker-entrypoint.sh`, som venter på databasen og kjører
`prisma migrate deploy` før appen starter. Følg loggen:

```bash
docker compose -f docker-compose.prod.yml logs -f app
# forventet: «✔ Databasen svarer.» og «→ Kjører migrasjoner ...»
```

`docker-compose.prod.yml` monterer `./monitoring` read-only; katalogen finnes i
repoet og må være med i utsjekken.

## 5. Opprett ADMIN-brukeren

`SEED_DATABASE=true` kan ikke brukes: `scripts/seed.mjs` importerer `bcryptjs`,
som ikke finnes i runtime-imaget, og feiler i containeren. Første administrator
opprettes derfor med `create-admin.sql`.

### 5.1 Generer bcrypt-hash utenfor containeren

Hashen skal være bcrypt med kostnad 10 (60 tegn, `$2a$`/`$2b$`/`$2y$`). Velg én
av disse, og hold passordet utenfor skalloggen:

```bash
# Alternativ A: bcryptjs fra repoet (Node med node_modules tilgjengelig)
cd /opt/porttech
read -rsp 'Passord til admin: ' ADMIN_PASSWORD && echo
HASH=$(node --input-type=module -e 'import bcrypt from "bcryptjs"; console.log(bcrypt.hashSync(process.argv[1], 10))' "$ADMIN_PASSWORD")
unset ADMIN_PASSWORD

# Alternativ B: htpasswd (apache2-utils) – gir $2y$-hash, som bcryptjs også leser
read -rsp 'Passord til admin: ' ADMIN_PASSWORD && echo
HASH=$(htpasswd -bnBC 10 "" "$ADMIN_PASSWORD" | cut -d: -f2 | tr -d '\n')
unset ADMIN_PASSWORD

# Alternativ C: Python med bcrypt-pakken – gir $2b$-hash
read -rsp 'Passord til admin: ' ADMIN_PASSWORD && echo
HASH=$(python3 -c 'import bcrypt,sys; print(bcrypt.hashpw(sys.argv[1].encode(), bcrypt.gensalt(10)).decode())' "$ADMIN_PASSWORD")
unset ADMIN_PASSWORD
```

Alternativ A krever at `node_modules` finnes i repoet på serveren (for eksempel
etter `npm ci`); ellers kan hashen lages på en arbeidsstasjon og limes inn. Hashen
er en hemmelighet på linje med passordet – ikke legg den i repoet, skjermbilder
eller chat.

### 5.2 Kjør SQL-en i Postgres-containeren

`create-admin.sql` leser psql-variablene `email` og `password_hash`, og valgfritt
`name` (standard `Administrator`). Den er idempotent: finnes e-posten, oppdateres
navn, hash, rolle `ADMIN`, `isActive=true` og standardavdelingen; øktene
ugyldiggjøres bare når hashen endres.

```bash
cd /opt/porttech
PG_CONTAINER="$(docker compose -f docker-compose.prod.yml ps -q postgres)"

docker exec -i "$PG_CONTAINER" psql \
  -U admin -d fsm_customer \
  -v ON_ERROR_STOP=1 \
  -v email='henning@porttech.no' \
  -v password_hash="$HASH" \
  -v name='Henning' \
  < deploy/customer/create-admin.sql
```

Juster `-U` og `-d` hvis `POSTGRES_USER`/`POSTGRES_DB` i `.env` er noe annet enn
`admin`/`fsm_customer`. Forventet utskrift er én rad med `role=ADMIN`,
`isActive=t` og `departmentId=dep_hovedavdeling` (eller en annen eksisterende
standardavdeling). SQL-en gjenbruker avdelingen med `isDefault=true` og oppretter
`Hovedavdeling` bare hvis databasen helt mangler avdelinger.

## 6. Verifiser

```bash
# Appen internt på loopback (uautentisert kall gir kort status)
curl -fsS http://127.0.0.1:3000/api/ready
# forventet: {"status":"ready"}

# Gjennom Caddy og HTTPS
curl -fsS https://pt.eqal.no/api/ready
curl -sI https://pt.eqal.no/ | grep -i '^strict-transport-security'

# Containeren skal være healthy
docker inspect --format '{{.State.Health.Status}}' \
  "$(docker compose -f docker-compose.prod.yml ps -q app)"
```

- Åpne `https://pt.eqal.no/logg-inn` og logg inn med `henning@porttech.no` og
  passordet som ble hashet. Grensesnittet skal være på norsk (ingen
  `DEFAULT_LOCALE`), og det skal ikke finnes noe demokontopanel.
- Bytt passordet etter første innlogging hvis det har vært delt, eller kjør
  `create-admin.sql` på nytt med en ny hash.
- Ønsker du detaljert readiness-svar (rolle, disk, kø), sett `READY_SECRET` i
  `.env` og kall med `Authorization: Bearer <verdi>`. `databaseRole.canDdl` vil
  være `true` i kundetest fordi superbrukeren brukes – det er testunntaket.

## 7. Bytte `APP_IMAGE` senere

1. Velg en publisert release-tag (eller digest) og oppdater `APP_IMAGE` i `.env`
   på serveren. Pinn aldri til `latest`.
2. Kontroller at Compose bruker den nye referansen, hent imaget og rull ut:

   ```bash
   docker compose -f docker-compose.prod.yml config --images
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```

   `up -d` gjenskaper app-containeren og kjører `docker-entrypoint.sh` på nytt,
   inkludert ventende migreringer. `postgres`-containeren og volumene blir
   stående.
3. Følg loggen til migreringene er ferdige og verifiser på nytt:
   `curl -fsS http://127.0.0.1:3000/api/ready`, `https://pt.eqal.no/api/ready` og
   helsestatusen. Kontroller at innlogging og en representativ kundeimport
   fungerer.
4. Ved rollback: sett forrige tag i `.env`, `pull` og `up -d`. Har den nye
   versjonen kjørt en destruktiv migrering, må databasen gjenopprettes fra
   backup i stedet – ta gjerne en `pg_dump`/backup av volumene før større hopp.

## Avvik og testunntak

- **`ALLOW_DB_DDL_ROLE=true` er et bevisst testunntak.** Kundetest bruker
  `POSTGRES_USER` (superbruker) som både runtime- og migrasjonsrolle uten å
  provisjonere `fsm_migrator`/`fsm_app`, og readiness nekter ellers fordi
  runtime-rollen kan endre skjema. Produksjon skal bruke `fsm_app` i
  `DATABASE_RUNTIME_URL`, `fsm_migrator` i `DATABASE_MIGRATION_URL`, og ikke sette
  denne bryteren (se «Databaseroller» i [`docs/OPERATIONS.md`](../../docs/OPERATIONS.md)).
- **`SEED_DATABASE=false`.** Runtime-imaget mangler `bcryptjs`, så
  `scripts/seed.mjs` feiler i containeren. `create-admin.sql` erstatter seed for
  første administrator.
- **Prisma-skjemaet i v0.9.20.** Passordkolonnen heter `password` (ikke
  `passwordHash`), og `User`-modellen har verken `createdAt` eller `updatedAt`.
  `role` er fremmednøkkel til `Role.key`, og migreringen oppretter systemrollen
  `ADMIN`. `email` er unik og lagres normalisert (små bokstaver) av SQL-en, slik
  appens innlogging forventer. Endres skjemaet i en senere release, må
  `create-admin.sql` kontrolleres mot migrasjonene.
- **`DEMO_MODE` og `DEFAULT_LOCALE` er utelatt.** `DEMO_MODE=true` er forbeholdt
  `demo.eqal.no` (og sendes uansett ikke videre av `docker-compose.prod.yml`).
  Uten `DEFAULT_LOCALE` er norsk standard, som er ønsket for PortTech.
- **Ingen leverandørnøkler.** SMTP-feltene er tomme, SMS står i tørrkjøring
  (`SMS_PROVIDER=console`, `SMS_WORKER=false`), og S3/Redis-variabler er tomme.
  Ingen meldinger går ut før kundens egne leverandører eventuelt avtales og
  konfigureres.
- **Ingen timevis nullstilling.** I motsetning til demomiljøet beholdes data og
  opplastinger i volumene til stacken eller volumene slettes bevisst.
- **Ingen hemmeligheter eller kundemateriell i repoet.** `.env` er gitignorert;
  malen inneholder bare plassholdere. PortTech-logoen hører ikke hjemme i
  repoet.

## Feilsøking

- **`/api/ready` svarer 503 `not_ready`:** sjekk at `ALLOW_DB_DDL_ROLE=true` er
  satt (ellers avviser readiness superbrukeren), at `docker compose logs app`
  viser fullførte migreringer, og at `NEXTAUTH_URL`/`APP_URL` er https.
- **502 fra Caddy:** app-containeren er ikke healthy eller lytter ikke på
  `127.0.0.1:3000`; sjekk `docker compose -f docker-compose.prod.yml ps` og
  `curl http://127.0.0.1:3000/api/health`.
- **`Cannot find package 'bcryptjs'` i loggen:** `SEED_DATABASE=true` står i
  `.env`. Sett den til `false` og bruk `create-admin.sql`.
- **`create-admin.sql` feiler på fremmednøkkel til `Role`:** databasen er ikke
  migrert ennå, eller migreringen som oppretter `ADMIN`-rollen har ikke kjørt.
- **Port 3000 eller 5432 er opptatt:** en annen stack på samme server bruker
  porten. Kundetestmiljøet bør ha egen server eller eget prosjekt/nettverk.
- **`READY_SECRET`/`CRON_SECRET` tomme:** uautentiserte kall til `/api/ready`
  får bare kort status; detaljer krever Bearer-token.

Se også [`docs/OPERATIONS.md`](../../docs/OPERATIONS.md),
[`docs/DEMO.md`](../../docs/DEMO.md) og
[`deploy/demo/README.md`](../demo/README.md). Endringene i kundetestmiljøet
følger `docker-compose.prod.yml`; oppdater denne README-en hvis oppskriften
endres.
