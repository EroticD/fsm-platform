#!/usr/bin/env bash
# Nullstiller demomiljøet på demo.eqal.no til rene engelske demodata.
#
# Kjøres som root fra repo-roten (eller med REPO_DIR satt):
#
#   sudo deploy/demo/reset-demo.sh
#   sudo REPO_DIR=/root/fsm-demo deploy/demo/reset-demo.sh
#
# Skriptet er idempotent og rører bare Compose-prosjektet `fsm-demo`
# (docker-compose.demo.yml, volumene fsm_demo_postgres_data/fsm_demo_uploads).
# Produksjonsstacken (prosjektet `fsm-platform`, containerne fsm-platform-app-1
# og fsm-platform-postgres-1) blir aldri berørt – prosjektnavnet verifiseres
# eksplisitt før noe gjøres.
#
# Steg:
#   1. Leser .env uten `source` (grep -m1 KEY= | cut -d= -f2-).
#   2. Stopper demo-appen (og sikrer at demo-postgres kjører).
#   3. Dropper og gjenoppretter public-schema i demo-postgres.
#   4. Tømmer demo-opplastingsvolumet (beholder /app/uploads-mappen).
#   5. Starter demo-appen igjen, slik at entrypoint kjører `prisma migrate deploy`.
#   6. Venter på healthy container og HTTP 200 fra /api/ready på 127.0.0.1:3001.
#   7. Kjører scripts/seed-demo-en.ts i en engangskontainer med tsx fra
#      /root/fsm-tools (samme mønster som produksjonsdokumentasjonen).
#
# Hver steg logges med tidsstempel til stdout (journald når timeren kjører).
# Skriptet avslutter med exit != 0 ved feil.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="${REPO_DIR:-$(cd -- "$SCRIPT_DIR/../.." && pwd)}"
ENV_FILE="${ENV_FILE:-$REPO_DIR/.env}"
COMPOSE_FILE="$REPO_DIR/docker-compose.demo.yml"
PROJECT_NAME="fsm-demo"
APP_PORT="${DEMO_APP_PORT:-3001}"
APP_URL="${DEMO_URL:-https://demo.eqal.no}"
WAIT_SECONDS="${RESET_WAIT_SECONDS:-300}"
SEED_SCRIPT="$REPO_DIR/scripts/seed-demo-en.ts"
TOOLS_DIR="${TSX_TOOLS_DIR:-/root/fsm-tools}"
SEED_CONFIRM="${SEED_DEMO_CONFIRM:-ja}"

log() {
  printf '%s reset-demo: %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*"
}

die() {
  log "✖ $*"
  exit 1
}

on_error() {
  local rc=$?
  log "✖ Avbrutt med feil (exit $rc) på linje $LINENO"
  exit "$rc"
}
trap on_error ERR

compose() {
  docker compose \
    --project-name "$PROJECT_NAME" \
    --env-file "$ENV_FILE" \
    -f "$COMPOSE_FILE" \
    "$@"
}

# Les én nøkkel fra .env uten å sourche filen. Verdier med mellomrom eller
# spesialtegn beholdes intakt. Returnerer tom streng hvis nøkkelen mangler.
env_get() {
  local key="$1" value
  value="$(grep -m1 "^${key}=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- || true)"
  value="${value%$'\r'}"
  # Fjern enkle/doble anførselstegn rundt hele verdien, hvis de finnes.
  if [ "${#value}" -ge 2 ]; then
    case "$value" in
      \"*\") value="${value#\"}"; value="${value%\"}" ;;
      \'*\') value="${value#\'}"; value="${value%\'}" ;;
    esac
  fi
  printf '%s' "$value"
}

urlencode() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"
  else
    printf '%s' "$1"
  fi
}

# --- 0. Forutsetninger og sikkerhetssperrer ---------------------------------

log "Starter nullstilling av demomiljøet (repo: $REPO_DIR)"

[ "$(id -u)" -eq 0 ] || log "⚠ Kjøres ikke som root – må ha tilgang til Docker."
[ -f "$COMPOSE_FILE" ] || die "Fant ikke $COMPOSE_FILE"
[ -f "$ENV_FILE" ] || die "Fant ikke $ENV_FILE (kopier deploy/demo/env.example til .env og chmod 600)"
[ -f "$SEED_SCRIPT" ] || die "Fant ikke $SEED_SCRIPT. Seed-skriptet scripts/seed-demo-en.ts må finnes i repoet (eller i imaget)."
command -v docker >/dev/null 2>&1 || die "docker mangler i PATH"

# Nekt hvis compose-filen ikke deklarerer samme prosjektnavn som skriptet.
grep -Eq "^name:[[:space:]]*${PROJECT_NAME}[[:space:]]*$" "$COMPOSE_FILE" \
  || die "docker-compose.demo.yml deklarerer ikke 'name: $PROJECT_NAME'. Nekter å fortsette."

# --- 1. Les .env trygt ------------------------------------------------------

APP_IMAGE="$(env_get APP_IMAGE)"
POSTGRES_USER="$(env_get POSTGRES_USER)"; POSTGRES_USER="${POSTGRES_USER:-admin}"
POSTGRES_DB="$(env_get POSTGRES_DB)"; POSTGRES_DB="${POSTGRES_DB:-fsm_db}"
POSTGRES_PASSWORD="$(env_get POSTGRES_PASSWORD)"
NEXTAUTH_SECRET="$(env_get NEXTAUTH_SECRET)"

[ -n "$APP_IMAGE" ] || die "APP_IMAGE mangler i $ENV_FILE"
[ -n "$POSTGRES_PASSWORD" ] || die "POSTGRES_PASSWORD mangler i $ENV_FILE"
[ -n "$NEXTAUTH_SECRET" ] || die "NEXTAUTH_SECRET mangler i $ENV_FILE"

# SQL-identifikatorer brukes i psql-kommandoer under – valider strengt.
[[ "$POSTGRES_USER" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "Ugyldig POSTGRES_USER: $POSTGRES_USER"
[[ "$POSTGRES_DB" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || die "Ugyldig POSTGRES_DB: $POSTGRES_DB"

# Sjekk at Compose faktisk resolverer til fsm-demo før noe endres.
resolved_project="$(compose config --format json 2>/dev/null | sed -n 's/^[[:space:]]*"name":[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1 || true)"
if [ -n "$resolved_project" ] && [ "$resolved_project" != "$PROJECT_NAME" ]; then
  die "Compose-prosjektet er '$resolved_project', ikke '$PROJECT_NAME'. Nekter å røre det."
fi

# Verifiser at eksisterende containere for tjenestene tilhører fsm-demo.
assert_demo_service() {
  local svc="$1" cid proj
  cid="$(compose ps -a -q "$svc" 2>/dev/null | head -n1 || true)"
  [ -n "$cid" ] || return 0
  proj="$(docker inspect --format '{{ index .Config.Labels "com.docker.compose.project" }}' "$cid" 2>/dev/null || true)"
  [ "$proj" = "$PROJECT_NAME" ] || die "Container $cid ($svc) tilhører prosjektet '$proj', ikke '$PROJECT_NAME'. Nekter å røre den."
}
assert_demo_service postgres
assert_demo_service app

# --- 2. Sikre demo-postgres og stopp appen ----------------------------------

log "Sikrer at demo-postgres kjører ..."
compose up -d postgres >/dev/null

postgres_ready=0
for _ in $(seq 1 60); do
  pcid="$(compose ps -q postgres | head -n1 || true)"
  if [ -n "$pcid" ]; then
    phealth="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$pcid" 2>/dev/null || true)"
    if [ "$phealth" = "healthy" ]; then
      postgres_ready=1
      break
    fi
  fi
  sleep 2
done
[ "$postgres_ready" -eq 1 ] || { compose logs --tail=60 postgres || true; die "Demo-postgres ble ikke healthy innen 120 sekunder."; }
log "Demo-postgres er healthy."

if [ -n "$(compose ps -q app 2>/dev/null || true)" ]; then
  log "Stopper demo-appen ..."
  compose stop -t 30 app >/dev/null
else
  log "Demo-appen kjører ikke ennå – fortsetter."
fi

# --- 3. Nullstill public-schema i demo-postgres -----------------------------

log "Dropper og gjenoppretter public-schema i $POSTGRES_DB (demo-postgres) ..."
compose exec -T postgres psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null <<SQL
DROP SCHEMA IF EXISTS public CASCADE;
CREATE SCHEMA public;
ALTER SCHEMA public OWNER TO "$POSTGRES_USER";
GRANT ALL ON SCHEMA public TO "$POSTGRES_USER";
SQL
log "public-schema er tomt og eid av $POSTGRES_USER."

# --- 4. Tøm demo-opplastingsvolumet -----------------------------------------

log "Tømmer demo-opplastingsvolumet (beholder /app/uploads-mappen) ..."
compose run --rm --no-deps -T --entrypoint sh app \
  -c 'find /app/uploads -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +'

# --- 5. Start appen igjen (entrypoint kjører prisma migrate deploy) ---------

log "Starter demo-appen igjen – entrypoint kjører prisma migrate deploy ..."
compose up -d --no-deps app >/dev/null

# --- 6. Vent på healthy container og /api/ready = 200 -----------------------

log "Venter på at app-containeren blir healthy (maks ${WAIT_SECONDS}s) ..."
deadline=$((SECONDS + WAIT_SECONDS))
app_cid=""
healthy=0
while [ "$SECONDS" -lt "$deadline" ]; do
  app_cid="$(compose ps -q app | head -n1 || true)"
  if [ -z "$app_cid" ]; then
    sleep 2
    continue
  fi
  state="$(docker inspect --format '{{.State.Status}}' "$app_cid" 2>/dev/null || true)"
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$app_cid" 2>/dev/null || true)"
  if [ "$state" = "exited" ] || [ "$state" = "dead" ]; then
    compose logs --tail=80 app || true
    die "App-containeren avsluttet (state=$state) før den ble healthy."
  fi
  if [ "$state" = "running" ] && [ "$health" = "healthy" ]; then
    healthy=1
    break
  fi
  sleep 2
done
if [ "$healthy" -ne 1 ]; then
  compose logs --tail=80 app || true
  die "App-containeren ble ikke healthy innen ${WAIT_SECONDS} sekunder (state=${state:-ukjent}, health=${health:-ukjent})."
fi
log "App-containeren er healthy."

http_ready=0
deadline=$((SECONDS + 60))
while [ "$SECONDS" -lt "$deadline" ]; do
  if command -v curl >/dev/null 2>&1; then
    code="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${APP_PORT}/api/ready" 2>/dev/null || true)"
    [ "$code" = "200" ] && http_ready=1 && break
  else
    if docker exec "$app_cid" node -e "fetch('http://127.0.0.1:3000/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      http_ready=1
      break
    fi
  fi
  sleep 2
done
[ "$http_ready" -eq 1 ] || die "http://127.0.0.1:${APP_PORT}/api/ready svarte ikke 200 innen tidsfristen."
log "http://127.0.0.1:${APP_PORT}/api/ready svarer 200."

# --- 7. Seed engelske demodata via engangskontainer -------------------------

tsx_cli="$TOOLS_DIR/node_modules/tsx/dist/cli.mjs"

install_tsx() {
  log "tsx mangler i $TOOLS_DIR – installerer tsx@4 ..."
  command -v npm >/dev/null 2>&1 \
    || die "tsx mangler og npm er ikke tilgjengelig. Installer manuelt: mkdir -p $TOOLS_DIR && cd $TOOLS_DIR && npm init -y && npm i tsx@4"
  mkdir -p "$TOOLS_DIR/.npm-cache" "$TOOLS_DIR/.home"
  # npm 12 blokkerer install-scripts; gi npm en skrivbar cache/HOME og kjør
  # esbuild sin install-script eksplisitt etterpå.
  if ! (cd "$TOOLS_DIR" \
    && HOME="$TOOLS_DIR/.home" npm_config_cache="$TOOLS_DIR/.npm-cache" npm init -y >/dev/null \
    && HOME="$TOOLS_DIR/.home" npm_config_cache="$TOOLS_DIR/.npm-cache" npm install --no-audit --no-fund tsx@4); then
    die "Kunne ikke installere tsx i $TOOLS_DIR. Kjør manuelt: mkdir -p $TOOLS_DIR && cd $TOOLS_DIR && npm init -y && npm i tsx@4"
  fi
  if [ -f "$TOOLS_DIR/node_modules/esbuild/install.js" ]; then
    (cd "$TOOLS_DIR" && node node_modules/esbuild/install.js) \
      || die "esbuild install.js feilet. Kjør: cd $TOOLS_DIR && node node_modules/esbuild/install.js"
  fi
  [ -f "$tsx_cli" ] \
    || die "tsx ble ikke installert riktig ($tsx_cli mangler). Kjør manuelt: cd $TOOLS_DIR && npm i tsx@4"
}

if [ ! -f "$tsx_cli" ]; then
  install_tsx
fi

# Hvis npm 12 hoppet over esbuild sitt install-script, finnes ingen binær.
if [ -f "$TOOLS_DIR/node_modules/esbuild/install.js" ] \
  && ! ls "$TOOLS_DIR"/node_modules/@esbuild/*/bin/esbuild >/dev/null 2>&1; then
  log "esbuild-binæren mangler – kjører node_modules/esbuild/install.js ..."
  (cd "$TOOLS_DIR" && node node_modules/esbuild/install.js) \
    || die "Klarte ikke å installere esbuild-binæren. Kjør: cd $TOOLS_DIR && node node_modules/esbuild/install.js"
fi

docker network inspect "${PROJECT_NAME}_default" >/dev/null 2>&1 \
  || die "Fant ikke Docker-nettverket ${PROJECT_NAME}_default. Start stacken med: docker compose -f docker-compose.demo.yml up -d"

db_url="postgresql://$(urlencode "$POSTGRES_USER"):$(urlencode "$POSTGRES_PASSWORD")@postgres:5432/$(urlencode "$POSTGRES_DB")?schema=public"

# Seed-skriptet skriver demodokumentene til opplastingsvolumet. Finn det
# faktiske volumet via Compose-etikettene (navnet er <prosjekt>_<nøkkel>).
UPLOADS_VOLUME="$(docker volume ls \
  --filter "label=com.docker.compose.project=${PROJECT_NAME}" \
  --filter "label=com.docker.compose.volume=fsm_demo_uploads" \
  -q | head -n 1)"
[ -n "$UPLOADS_VOLUME" ] || UPLOADS_VOLUME="${PROJECT_NAME}_fsm_demo_uploads"

log "Kjører engelsk demo-seed (scripts/seed-demo-en.ts) mot demo-databasen ..."
if ! docker run --rm \
  --network "${PROJECT_NAME}_default" \
  -v "$TOOLS_DIR:/tools:ro" \
  -v "$SEED_SCRIPT:/app/scripts/seed-demo-en.ts:ro" \
  -v "${UPLOADS_VOLUME}:/app/uploads" \
  -e DATABASE_URL="$db_url" \
  -e UPLOAD_DIR=/app/uploads \
  -e DEMO_MODE=true \
  -e DEFAULT_LOCALE=en \
  -e SEED_DEMO_CONFIRM="$SEED_CONFIRM" \
  -e APP_URL="$APP_URL" \
  --entrypoint node \
  "$APP_IMAGE" \
  /tools/node_modules/tsx/dist/cli.mjs /app/scripts/seed-demo-en.ts; then
  die "Demo-seeden feilet. Se loggen over; kjør gjerne kontaineren manuelt for detaljer."
fi

log "✔ Nullstilling fullført – demomiljøet er klart på $APP_URL"
