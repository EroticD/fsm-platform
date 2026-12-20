# Demomiljø på demo.eqal.no – drift og oppsett

Dette er driftsartefaktene for det offentlige demomiljøet: en egen Docker
Compose-stack (`docker-compose.demo.yml`, prosjekt `fsm-demo`) med egne volum,
egen app-port på loopback (`127.0.0.1:3001`) og timevis nullstilling til rene
engelske demodata. Arkitektur, kontoer og sikkerhetshensyn er beskrevet i
[`docs/DEMO.md`](../../docs/DEMO.md).

| Fil | Bruk |
| --- | --- |
| [`../../docker-compose.demo.yml`](../../docker-compose.demo.yml) | Stacken: Postgres 15.13 + app, prosjekt `fsm-demo`, volumene `fsm_demo_postgres_data` og `fsm_demo_uploads`. |
| [`env.example`](./env.example) | Mal for `.env` i repo-roten. |
| [`reset-demo.sh`](./reset-demo.sh) | Idempotent nullstilling: tømmer DB-schema og opplastinger, kjører migreringer og engelsk seed. |
| [`fsm-demo-reset.service`](./fsm-demo-reset.service) / [`fsm-demo-reset.timer`](./fsm-demo-reset.timer) | systemd-enhet og timevis timer (kjøres som root). |
| [`Caddyfile`](./Caddyfile) | `demo.eqal.no` → `reverse_proxy 127.0.0.1:3001` med automatisk TLS. |

## Forutsetninger

- DNS A/AAAA for `demo.eqal.no` peker på testserverens offentlige IP. Port 80
  og 443 må være åpne for at Caddy kan hente Let's Encrypt-sertifikat.
- Docker Engine med Compose v2 (`docker compose`).
- Repoet ligger på serveren. Eksemplene under bruker `/root/fsm-demo`; **juster
  stien i `fsm-demo-reset.service`, `fsm-demo-reset.timer` og kommandoene hvis
  repoet ligger et annet sted** (for eksempel `/root/fsm-platform` eller
  `/opt/fsm-platform`). Skriptet finner selv repo-roten fra egen plassering,
  men systemd-enheten setter `WorkingDirectory` og `REPO_DIR` eksplisitt.
- Stacken må ikke dele katalog eller `.env` med en produksjonsstack på samme
  maskin. Demo har eget prosjektnavn og egne volum, men `.env` leses fra
  repo-roten.

## Førstegangsoppsett

### 1. Klargjør repo og `.env`

```bash
cd /root/fsm-demo
cp deploy/demo/env.example .env
chmod 600 .env
$EDITOR .env
```

Fyll inn:

- `APP_IMAGE` – pinnet release-tag eller digest (ikke `latest`).
- `POSTGRES_PASSWORD` – lang, tilfeldig verdi med bare bokstaver og tall
  (brukes i `DATABASE_URL` i compose-filen uten URL-koding).
- `NEXTAUTH_SECRET` – for eksempel `openssl rand -base64 32`.
- `POSTGRES_DB` (standard `fsm_demo`) og `POSTGRES_USER` (standard `admin`).

`APP_URL` og `NEXTAUTH_URL` settes til `https://demo.eqal.no` i compose-filen.

Sjekk at `scripts/seed-demo-en.ts` finnes i repoet – reset-skriptet monterer
den inn i engangskontaineren ved seeding.

### 2. Start stacken

```bash
docker compose -f docker-compose.demo.yml pull
docker compose -f docker-compose.demo.yml up -d
docker compose -f docker-compose.demo.yml ps
```

App-containeren bruker `docker-entrypoint.sh` og kjører `prisma migrate deploy`
ved oppstart (demo bruker `POSTGRES_USER`/admin som både runtime- og
migrasjonsrolle, og `ALLOW_DB_DDL_ROLE=true` er et bevisst demo-unntak).
Første oppstart venter på at Postgres blir healthy og kan ta et par minutter.

### 3. Engangs-seed (og første nullstilling)

Kjør reset-skriptet én gang manuelt. Det gjør hele løpet: tømmer databasen,
kjører migreringer via oppstartsskriptet, venter på `/api/ready` og kjører den
engelske seeden med demo-kontoene.

```bash
sudo /root/fsm-demo/deploy/demo/reset-demo.sh
```

Skriptet logger hvert steg med tidsstempel. Ved feil avslutter det med exit != 0
og skriver ut relevante container-logger.

Vil du bare kjøre seeden manuelt mot en allerede migrert demo-database, er
mønsteret det samme som i produksjonsdokumentasjonen:

```bash
./deploy/demo/reset-demo.sh   # foretrukket – idempotent og gjør alt i riktig rekkefølge
```

eller en engangskontainer direkte (bytt ut `<image>` og sørg for at `.env` er
lest trygt, ikke med `source`):

```bash
APP_IMAGE=$(grep -m1 '^APP_IMAGE=' .env | cut -d= -f2-)
DBURL="postgresql://admin:<passord>@postgres:5432/fsm_demo?schema=public"
docker run --rm --network fsm-demo_default \
  -v /root/fsm-tools:/tools:ro \
  -v "$PWD/scripts/seed-demo-en.ts:/app/scripts/seed-demo-en.ts:ro" \
  -e DATABASE_URL="$DBURL" -e DEMO_MODE=true -e DEFAULT_LOCALE=en \
  -e SEED_DEMO_CONFIRM=ja -e APP_URL=https://demo.eqal.no \
  --entrypoint node "$APP_IMAGE" \
  /tools/node_modules/tsx/dist/cli.mjs /app/scripts/seed-demo-en.ts
```

### 4. Installer timevis timer

```bash
sudo cp deploy/demo/fsm-demo-reset.service deploy/demo/fsm-demo-reset.timer /etc/systemd/system/
# Hvis repoet ikke ligger i /root/fsm-demo: rediger WorkingDirectory,
# REPO_DIR, ExecStart og Documentation i fsm-demo-reset.service.
sudoedit /etc/systemd/system/fsm-demo-reset.service
sudo systemctl daemon-reload
sudo systemctl enable --now fsm-demo-reset.timer
systemctl list-timers 'fsm-demo-reset.timer'
```

Kjør en runde manuelt og les journalen:

```bash
sudo systemctl start fsm-demo-reset.service
journalctl -u fsm-demo-reset.service -n 100 --no-pager
```

### 5. Caddy

Legg [`Caddyfile`](./Caddyfile) i Caddy sin konfigurasjonsmappe eller inkluder
den fra hoved-Caddyfile (avhenger av distribusjon, for eksempel
`/etc/caddy/Caddyfile.d/demo.caddy` med `import /etc/caddy/Caddyfile.d/*`):

```bash
sudo install -m 644 deploy/demo/Caddyfile /etc/caddy/Caddyfile.d/demo.caddy
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy henter TLS-sertifikat automatisk for `demo.eqal.no` og proxier til
`127.0.0.1:3001` med overskrevne `X-Forwarded-*`-headere (matcher
`TRUST_PROXY=true` og `TRUST_PROXY_HOPS=1` i compose-filen).

### 6. Verifiser

```bash
# Appen internt på loopback
curl -fsS http://127.0.0.1:3001/api/ready

# Gjennom Caddy/TLS
curl -fsS https://demo.eqal.no/api/ready

# Containeren skal være healthy
docker inspect --format '{{.State.Health.Status}}' \
  "$(docker compose -f docker-compose.demo.yml ps -q app)"
```

- Åpne `https://demo.eqal.no/logg-inn`: innloggingssiden skal vise demokontoene
  (`admin@demo.eqal.no`, `office@demo.eqal.no`, `tech@demo.eqal.no`,
  `customer@demo.eqal.no`, passord `Demo1234!`) og engelsk som standard.
- Kjør en nullstilling og mål tiden: `time sudo deploy/demo/reset-demo.sh`.
  Normal varighet er typisk rundt 1–2 minutter (migreringer, helsesjekk med
  `start_period` 90 s og seed); første kjøring med image-pull kan ta lenger tid.
- Kontroller at prod ikke berøres: `docker ps` skal fortsatt vise
  `fsm-platform-app-1`/`fsm-platform-postgres-1` med uendret uptime, og
  `docker volume ls` skal vise `fsm-demo_fsm_demo_postgres_data` og
  `fsm-demo_fsm_demo_uploads` i tillegg til prod-volumene. Reset-skriptet
  nekter å kjøre hvis Compose-prosjektet eller containerne ikke tilhører
  `fsm-demo`.

## Feilsøking

- **tsx mangler i `/root/fsm-tools`**: skriptet forsøker å installere `tsx@4`
  selv i et skrivbart npm-miljø. Manuelt:
  `mkdir -p /root/fsm-tools && cd /root/fsm-tools && npm init -y && npm i tsx@4`.
  npm 12 blokkerer install-scripts; kjør
  `node node_modules/esbuild/install.js` hvis tsx klager på manglende
  esbuild-binær.
- **Seeden feiler med `Cannot find package 'bcryptjs'`**: runtime-imaget tar
  bare med Next standalone + Prisma-CLI. Seed-skriptet må enten ikke trenge
  `bcryptjs`, eller imaget må inkludere pakken. Dette eies av app-/seed-endringen,
  ikke deploy-artefaktene.
- **Appen blir unhealthy**: `docker compose -f docker-compose.demo.yml logs -n 100 app`.
  Sjekk at `ALLOW_DB_DDL_ROLE=true` står i compose-filen og at migreringene
  kjørte (loggen skal vise `Kjører migrasjoner ...`).
- **502 fra Caddy**: sjekk at app-containeren er healthy og lytter på
  `127.0.0.1:3001`, og at Caddyfilen ikke peker på produksjonsporten 3000.

Se også [`docs/DEMO.md`](../../docs/DEMO.md) og
[`docs/OPERATIONS.md`](../../docs/OPERATIONS.md).
