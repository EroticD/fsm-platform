#!/usr/bin/env bash
#
# Sikkerhetskopierer PostgreSQL og opplastingsvolumet.
# Kjøres fra repo-roten:
#
#   ./scripts/backup.sh
#
# Miljøvariabler:
#   BACKUP_DIR            hvor filene havner (standard ./backups)
#   POSTGRES_USER         databasebruker (standard admin)
#   POSTGRES_DB           databasenavn (standard fsm_db)
#   UPLOADS_VOLUME        volumnavnet, hvis det ikke kan finnes automatisk
#   BACKUP_AGE_RECIPIENT  age-mottaker (age1...). Krypterer direkte i strøm,
#                         slik at ukrypterte filer aldri ligger på disk.
#                         Påkrevd når NODE_ENV=production eller
#                         REQUIRE_BACKUP_ENCRYPTION=true.
#   REQUIRE_BACKUP_ENCRYPTION  sett true for å kreve kryptering også lokalt.
#   BACKUP_REMOTE         rclone-mål, f.eks. remote:fsm-backups
#   BACKUP_VERIFY_REMOTE  verifiser ekstern kopi med rclone check (standard true)
#   BACKUP_STATUS_FILE    statusfil for freshness/metrics
#                         (standard <BACKUP_DIR>/backup-status.json)
#   RETENTION_BACKUPS     hvor mange komplette lokale backup-sett som beholdes
#                         (standard 3). Eldre sett og løse filer slettes etter
#                         vellykket kjøring; før ny backup ryddes også gamle sett
#                         slik at en full disk ikke stopper rotasjonen.
#
# Docker Compose leser COMPOSE_FILE, så produksjon kan brukes med:
#   COMPOSE_FILE=docker-compose.prod.yml ./scripts/backup.sh

set -euo pipefail

# Backupene kan inneholde persondata. Bare eieren skal kunne lese dem.
umask 077

BACKUP_DIR="${BACKUP_DIR:-./backups}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DB_USER="${POSTGRES_USER:-admin}"
DB_NAME="${POSTGRES_DB:-fsm_db}"
AGE_RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
REQUIRE_ENCRYPTION="${REQUIRE_BACKUP_ENCRYPTION:-false}"
STATUS_FILE="${BACKUP_STATUS_FILE:-$BACKUP_DIR/backup-status.json}"
RETENTION_BACKUPS="${RETENTION_BACKUPS:-3}"

# I produksjon skal en backup aldri skrives ukryptert til disk. Feil lukket
# før noe dumpes, slik at et manglende miljøoppsett ikke gir en stille
# ukryptert kopi av database og opplastinger.
if [ "${NODE_ENV:-}" = "production" ] || [ "$REQUIRE_ENCRYPTION" = "true" ]; then
  if [ -z "$AGE_RECIPIENT" ]; then
    echo "✖ Kryptering er påkrevd, men BACKUP_AGE_RECIPIENT er ikke satt." >&2
    echo "  Sett en age-mottaker (age1...) eller slå av kravet bevisst." >&2
    exit 1
  fi
fi

mkdir -p "$BACKUP_DIR"
BACKUP_DIR_ABS="$(cd "$BACKUP_DIR" && pwd)"

if [ -n "$AGE_RECIPIENT" ] && ! command -v age >/dev/null 2>&1; then
  echo "age er ikke installert, men BACKUP_AGE_RECIPIENT er satt." >&2
  exit 1
fi

# Fjern filene som ble påbegynt i denne kjøringen hvis noe feiler. En avbrutt
# kjøring skal ikke etterlate en DB-fil uten tilhørende opplastings- og
# sjekksumfil.
CREATED_OUTPUTS=()
cleanup_partial() {
  local output
  for output in "${CREATED_OUTPUTS[@]}"; do
    [ -f "$output" ] && rm -f -- "$output" || true
  done
}
trap cleanup_partial ERR

# Rotér lokale backup-sett etter antall, ikke etter alder. Et sett regnes som
# komplett når opplastingsarkivet finnes; DB-, opplastings- og sjekksumfilene
# for eldre sett slettes sammen, og løse filer fra avbrutte kjøringer ryddes.
prune_old_backups() {
  local keep_count="${1:-$RETENTION_BACKUPS}"
  local dir="$BACKUP_DIR"
  [ -d "$dir" ] || return 0
  local -a keep_stamps=()
  mapfile -t keep_stamps < <(
    find "$dir" -maxdepth 1 -type f \
      \( -name 'uploads-*.tar.gz' -o -name 'uploads-*.tar.gz.age' \) -printf '%f\n' \
      | sed -n -E 's/^uploads-([0-9]{8}-[0-9]{6})\.tar\.gz(\.age)?$/\1/p' \
      | sort -ru | head -n "$keep_count"
  )
  [ "${#keep_stamps[@]}" -gt 0 ] || return 0
  local keep_list=" ${keep_stamps[*]} "
  local file base stamp
  for file in "$dir"/db-*.sql.gz "$dir"/db-*.sql.gz.age \
              "$dir"/uploads-*.tar.gz "$dir"/uploads-*.tar.gz.age \
              "$dir"/checksums-*.sha256; do
    [ -f "$file" ] || continue
    base="$(basename "$file")"
    stamp="$(printf '%s\n' "$base" | sed -n -E 's/^(db|uploads|checksums)-([0-9]{8}-[0-9]{6}).*/\2/p')"
    [ -n "$stamp" ] || continue
    if [[ "$keep_list" != *" $stamp "* ]]; then
      rm -f -- "$file"
      echo "→ Slettet gammel backup $base"
    fi
  done
}

# Rydd før ny backup skrives, slik at en disk med gamle sett frigjør plass før
# det nye opplastingsarkivet på flere GB skal skrives.
prune_old_backups "$RETENTION_BACKUPS"

encrypt_or_plain() {
  # Leser fra stdin og skriver til filen i $1. Krypterer når mottaker er satt.
  local output="$1"
  if [ -n "$AGE_RECIPIENT" ]; then
    age --recipient "$AGE_RECIPIENT" --output "$output"
  else
    cat >"$output"
  fi
}

DB_SUFFIX=".sql.gz"
[ -n "$AGE_RECIPIENT" ] && DB_SUFFIX=".sql.gz.age"
DB_FILE="$BACKUP_DIR/db-$STAMP$DB_SUFFIX"

echo "→ Dumper database $DB_NAME ..."
CREATED_OUTPUTS+=("$DB_FILE")
docker compose exec -T postgres pg_dump -U "$DB_USER" -d "$DB_NAME" \
  | gzip -c | encrypt_or_plain "$DB_FILE"
[ -s "$DB_FILE" ] || { echo "Databasebackupen ble tom." >&2; exit 1; }

echo "→ Finner opplastingsvolumet ..."
if [ -z "${UPLOADS_VOLUME:-}" ]; then
  UPLOADS_VOLUME="$(docker volume ls --format '{{.Name}}' | grep -E '_fsm_uploads$' | head -n 1 || true)"
fi

if [ -z "${UPLOADS_VOLUME:-}" ]; then
  echo "Fant ikke opplastingsvolumet. Sett UPLOADS_VOLUME=<navn> og prøv igjen." >&2
  exit 1
fi

UPLOADS_SUFFIX=".tar.gz"
[ -n "$AGE_RECIPIENT" ] && UPLOADS_SUFFIX=".tar.gz.age"
UPLOADS_FILE="$BACKUP_DIR/uploads-$STAMP$UPLOADS_SUFFIX"

echo "→ Pakker $UPLOADS_VOLUME ..."
CREATED_OUTPUTS+=("$UPLOADS_FILE")
# Tar skriver til stdout, slik at også opplastingsarkivet kan krypteres uten
# en midlertidig ukryptert fil.
docker run --rm \
  -v "$UPLOADS_VOLUME:/data:ro" \
  "${POSTGRES_IMAGE:-postgres:15.13}" \
  tar czf - -C /data . \
  | encrypt_or_plain "$UPLOADS_FILE"
[ -s "$UPLOADS_FILE" ] || { echo "Opplastingsarkivet ble tomt." >&2; exit 1; }

if [ -n "$AGE_RECIPIENT" ]; then
  echo "→ Krypterte backupene med age."
fi

# Sjekksumfilen gjør at freshness-proben kan oppdage en avkuttet eller endret
# fil, også etter kopiering. Den inneholder bare hasher, ikke persondata, og
# trenger derfor ikke krypteres.
CHECKSUMS_FILE="$BACKUP_DIR/checksums-$STAMP.sha256"
CREATED_OUTPUTS+=("$CHECKSUMS_FILE")
echo "→ Skriver sjekksummer ..."
(
  cd "$BACKUP_DIR"
  sha256sum "$(basename "$DB_FILE")" "$(basename "$UPLOADS_FILE")" \
    >"$(basename "$CHECKSUMS_FILE")"
)
[ -s "$CHECKSUMS_FILE" ] || { echo "Sjekksumfilen ble tom." >&2; exit 1; }

# Valgfri kopi til ekstern lagring (rclone) – først etter at filene er skrevet,
# kryptert og sjekksummet. Eksempel:
#   BACKUP_REMOTE=remote:fsm-backups
if [ -n "${BACKUP_REMOTE:-}" ]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "rclone er ikke installert, men BACKUP_REMOTE er satt." >&2
    exit 1
  fi
  rclone copy "$BACKUP_DIR" "$BACKUP_REMOTE" --include "*-$STAMP.*"
  echo "→ Kopierte backupene til $BACKUP_REMOTE."

  # Verifiser at den eksterne kopien faktisk har samme innhold. Uten dette er
  # «kopiert» bare en påstand fra rclone. Enkelte backender støtter ikke
  # hashing; da kan BACKUP_VERIFY_REMOTE=false settes bevisst.
  if [ "${BACKUP_VERIFY_REMOTE:-true}" = "true" ]; then
    rclone check "$BACKUP_DIR" "$BACKUP_REMOTE" \
      --include "db-$STAMP.*" \
      --include "uploads-$STAMP.*" \
      --include "checksums-$STAMP.sha256" \
      --one-way
    echo "→ Verifiserte den eksterne kopien."
  fi
fi

# Skriv en liten statusfil som /api/metrics og backup-freshness.sh leser.
# Den skrives atomisk og bare etter at dump, arkiv, sjekksum og eventuell
# ekstern kopi er ferdig.
echo "→ Oppdaterer backupstatus ..."
mkdir -p "$(dirname "$STATUS_FILE")"
STATUS_TMP="$STATUS_FILE.tmp.$$"
ESC_REMOTE="$(printf '%s' "${BACKUP_REMOTE:-}" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')"
cat >"$STATUS_TMP" <<JSON
{
  "completedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)",
  "stamp": "$STAMP",
  "databaseFile": "$(basename "$DB_FILE")",
  "uploadsFile": "$(basename "$UPLOADS_FILE")",
  "checksumsFile": "$(basename "$CHECKSUMS_FILE")",
  "encrypted": $([ -n "$AGE_RECIPIENT" ] && echo true || echo false),
  "remote": "$ESC_REMOTE",
  "databaseBytes": $(wc -c <"$DB_FILE" | tr -d ' '),
  "uploadsBytes": $(wc -c <"$UPLOADS_FILE" | tr -d ' ')
}
JSON
mv "$STATUS_TMP" "$STATUS_FILE"

# Rotér lokalt: behold de nyeste RETENTION_BACKUPS komplette settene. Eldre
# sett og løse filer slettes bare etter at dump, arkiv, sjekksum, eventuell
# ekstern kopi og statusfil er skrevet.
prune_old_backups "$RETENTION_BACKUPS"

echo "✓ Ferdig:"
echo "  $DB_FILE"
echo "  $UPLOADS_FILE"
echo "  $CHECKSUMS_FILE"
echo "  $STATUS_FILE"
