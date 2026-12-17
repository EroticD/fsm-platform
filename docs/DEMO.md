# Demomiljø på demo.eqal.no

Offentlig demomiljø for FSM-plattformen: en egen Docker Compose-stack med
engelske, syntetiske demodata som nullstilles hver time. Driftsoppsett og
filer ligger i [`deploy/demo/`](../deploy/demo/README.md).

## Arkitektur

- **Stack:** `docker-compose.demo.yml` med eget prosjektnavn `fsm-demo` og egne
  volum, `fsm_demo_postgres_data` og `fsm_demo_uploads`. Den deler verken
  containere, nettverk eller data med produksjon (`fsm-platform`).
- **Postgres:** `postgres:15.13` med begrenset minne, kun på internt
  Compose-nettverk (ingen vertsport).
- **App:** publisert image fra `${APP_IMAGE}`, lytter på `127.0.0.1:3001:3000`
  (prod bruker 3000). Samme herding som prod: read-only rotfilsystem, tmpfs,
  `cap_drop: ALL`, `no-new-privileges`.
- **Proxy:** Caddy på verten terminerer TLS for `demo.eqal.no` og proxier til
  `127.0.0.1:3001` (`deploy/demo/Caddyfile`). Appen har `TRUST_PROXY=true` og
  `TRUST_PROXY_HOPS=1`.
- **Migreringer:** app-containeren bruker `docker-entrypoint.sh` og kjører
  `prisma migrate deploy` ved oppstart, som i prod.
- **Databasetilgang:** demo bruker `POSTGRES_USER` (superbruker, standard
  `admin`) som både runtime- og migrasjonsrolle, og setter
  `ALLOW_DB_DDL_ROLE=true` slik at `/api/ready` blir grønn uten
  rolleprovisjonering.

## Demo-kontoer

Alle kontoer har passord `Demo1234!` og vises i demo-innloggingspanelet på
`/logg-inn`:

| E-post | Rolle |
| --- | --- |
| `admin@demo.eqal.no` | Administrator |
| `office@demo.eqal.no` | Kontor |
| `tech@demo.eqal.no` | Tekniker |
| `customer@demo.eqal.no` | Kundeportal |

## Engelsk standard

Stacken setter `DEMO_MODE=true` og `DEFAULT_LOCALE=en`. Nye besøkende og
demokontoene får engelsk grensesnitt og engelske demodata. `DEMO_MODE` styrer
også demo-innloggingspanelet og de demo-spesifikke sikkerhetssperrene i appen;
den skal aldri settes i produksjon.

## Timevis nullstilling

`deploy/demo/fsm-demo-reset.timer` kjører `deploy/demo/reset-demo.sh` hver time
(`OnCalendar=hourly`, `Persistent=false`, som root). Skriptet er idempotent:

1. Stopper demo-appen og sikrer at demo-postgres kjører.
2. Dropper og gjenoppretter `public`-schema i demo-databasen
   (`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`) med riktig eier.
3. Sletter alt innhold i demo-opplastingsvolumet (mappen blir stående, også
   skjulte filer fjernes).
4. Starter appen igjen, slik at entrypoint kjører `prisma migrate deploy`.
5. Venter på at containeren er healthy og at `http://127.0.0.1:3001/api/ready`
   svarer 200.
6. Kjører `scripts/seed-demo-en.ts` i en engangskontainer med `tsx` fra
   `/root/fsm-tools` mot demo-databasen, med `DEMO_MODE=true` og
   `SEED_DEMO_CONFIRM=ja`.

**Nullstilles:** alle rader og skjemaobjekter i demodbassen (inkludert
`_prisma_migrations`, som gjenskapes av migreringene), alle opplastede filer,
og dermed alle brukerendringer, innlogginger, oppdrag, bilder og innstillinger
gjort i demoen.

**Beholdes:** Docker-volumene selv, Postgres-containeren, `.env`, imaget og
Caddy-konfigurasjonen. Demoen er derfor tilbake i samme utgangspunkt etter
hver kjøring.

Skriptet nekter å kjøre hvis Compose-prosjektet eller containerne ikke tilhører
`fsm-demo`, og bruker alltid `-f docker-compose.demo.yml` og prosjektnavnet
eksplisitt. Produksjonsstacken (`fsm-platform-app`/`fsm-platform-postgres`)
blir aldri rørt.

## Sikkerhetshensyn

- **Offentlig skriveadgang:** alle med lenken kan logge inn og endre data i
  demoen. Det er meningen – og derfor finnes ingen ekte data, og alt
  nullstilles hver time.
- **Ingen ekte data:** demodataene er syntetiske og genereres av
  `scripts/seed-demo-en.ts`. Ikke last opp eller legg inn reelle kunde- eller
  personalopplysninger i demoen.
- **Ingen e-post, SMS eller eksterne tjenester:** alle SMTP-, Twilio-,
  PSWinCom-, Link Mobility-, S3- og Redis-variabler er tomme/av i compose-filen.
  `SMS_PROVIDER=console` er tørrkjøring uten nettverkskall, `SMS_WORKER=false`,
  `STORAGE_DRIVER=local`, og geokoding er slått av. Ingen meldinger forlater
  prosessen.
- **`ALLOW_DB_DDL_ROLE=true` er et bevisst demo-unntak:** det gjør at
  `/api/ready` godtar at runtime-rollen er superbruker (admin) uten
  provisjonering av `fsm_migrator`/`fsm_app`. Produksjon skal aldri gjøre dette;
  der skal rollene være separert og `ALLOW_DB_DDL_ROLE` være fjernet (se
  «Databaserroller» i [`OPERATIONS.md`](OPERATIONS.md)).
- **Ingen hemmeligheter fra prod:** demo har egne `POSTGRES_PASSWORD` og
  `NEXTAUTH_SECRET` i sin `.env`. Ikke gjenbruk produksjonens `.env` eller
  hemmeligheter.
- **Rate limits og IP:** `TRUST_PROXY=true` + `TRUST_PROXY_HOPS=1` forutsetter
  at Caddy står foran og overskriver `X-Forwarded-*`. Appen skal ikke eksponeres
  direkte; den lytter bare på `127.0.0.1:3001`.

## Slå av eller låse demoen

```bash
# Stopp timevis nullstilling (anbefalt først)
sudo systemctl disable --now fsm-demo-reset.timer

# Stopp og fjern demo-stacken uten å slette dataene
docker compose -f docker-compose.demo.yml down

# Fjern også demo-volumene (sletter database og opplastinger)
# docker compose -f docker-compose.demo.yml down -v

# Lås tilgangen: fjern eller kommenter demo.eqal.no-blokken i Caddy og reload
sudo systemctl reload caddy
```

Vil du midlertidig begrense tilgangen uten å stoppe stacken, kan Caddy-blokken
beskyttes med `basic_auth` eller `remote_ip`, eller port 80/443 stenges i
brannmuren. Å stoppe app-containeren alene (`docker compose -f
docker-compose.demo.yml stop app`) gir 502 fra Caddy og beholder dataene til
neste reset.

## Se også

- [`deploy/demo/README.md`](../deploy/demo/README.md) – steg-for-steg
  førstegangsoppsett, timer, Caddy og verifisering.
- [`OPERATIONS.md`](OPERATIONS.md) – produksjonsdrift, databaseroller og
  readiness.
