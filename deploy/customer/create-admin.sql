-- Oppretter eller oppdaterer en aktiv ADMIN-bruker i et kundetestmiljø.
--
-- Kjøres mot en allerede migrert database (docker-entrypoint.sh har kjørt
-- `prisma migrate deploy`). Skriptet er idempotent: finnes e-posten, oppdateres
-- navn, bcrypt-hash, rolle, aktiv-status og avdeling; øktene ugyldiggjøres bare
-- når hashen faktisk endres.
--
-- Påkrevde psql-variabler:
--   email          e-postadressen til administratoren
--   password_hash  bcrypt-hash (60 tegn, $2a$/$2b$/$2y$, kostnad 10)
-- Valgfri psql-variabel:
--   name           visningsnavn (standard: Administrator)
--
-- Eksempel (hash genereres utenfor containeren, se README.md):
--   psql -v ON_ERROR_STOP=1 \
--        -v email='henning@porttech.no' \
--        -v password_hash='$2b$10$...' \
--        -v name='Henning' \
--        -f deploy/customer/create-admin.sql
--
-- eller via docker exec med skriptet på stdin:
--   docker exec -i <postgres-container> psql -U admin -d fsm_customer \
--     -v ON_ERROR_STOP=1 -v email='...' -v password_hash='$2b$10$...' \
--     < deploy/customer/create-admin.sql
--
-- Merk om Prisma-skjemaet i v0.9.20:
--   * Passordkolonnen heter "password" (ikke "passwordHash").
--   * "User" har ingen createdAt/updatedAt-kolonner; tidspunkter ligger på
--     avdelingen og i relaterte tabeller.
--   * "role" har fremmednøkkel til "Role"("key"), og migreringen oppretter
--     systemrollen ADMIN. Rollen må finnes før brukeren kan settes inn.
--   * "email" er valgfri og unik; appen normaliserer til små bokstaver ved
--     innlogging, så e-posten lagres med lower(btrim(...)).
--   * "permissions" og "permissionsCustomized" har standardverdier i databasen,
--     men settes eksplisitt her slik at en oppdatering nullstiller tidligere
--     tilpassede rettigheter.

\set ON_ERROR_STOP on

\if :{?name}
\else
\set name Administrator
\endif

BEGIN;

-- Sikre at det finnes en avdeling å knytte administratoren til. I en migrert
-- database finnes «Hovedavdeling» (dep_hovedavdeling) med isDefault=true fra
-- migreringen, og da gjør denne setningen ingenting. Den dekker bare tilfellet
-- der alle avdelinger er slettet, slik at scriptet ikke feiler på manglende
-- departmentId. Den delvise unike indeksen Department_one_default tillater
-- bare én standardavdeling.
INSERT INTO "Department" (
    "id",
    "name",
    "description",
    "isActive",
    "isDefault",
    "createdAt",
    "updatedAt"
)
SELECT
    'dep_hovedavdeling',
    'Hovedavdeling',
    'Standardavdeling opprettet av create-admin.sql.',
    true,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "Department")
ON CONFLICT ("name") DO NOTHING;

-- Gjenbruk eksisterende standardavdeling. Faller tilbake til eldste avdeling
-- hvis ingen er markert som standard, slik at departmentId alltid blir satt.
WITH target_department AS (
    SELECT "id"
    FROM "Department"
    ORDER BY "isDefault" DESC, "createdAt" ASC, "id" ASC
    LIMIT 1
)
INSERT INTO "User" (
    "id",
    "name",
    "email",
    "emailVerified",
    "role",
    "password",
    "isActive",
    "departmentId",
    "permissions",
    "permissionsCustomized",
    "sessionVersion"
)
SELECT
    -- Prisma bruker cuid i appen; id er ren TEXT uten database-standard, så vi
    -- lager en stabil-lengde id med samme form (c + 24 heksadesimale tegn).
    'c' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 24),
    NULLIF(btrim(:'name'), ''),
    lower(btrim(:'email')),
    CURRENT_TIMESTAMP,
    'ADMIN',
    :'password_hash',
    true,
    d."id",
    ARRAY[]::TEXT[],
    false,
    0
FROM target_department d
ON CONFLICT ("email") DO UPDATE SET
    "name" = COALESCE(EXCLUDED."name", "User"."name"),
    "password" = EXCLUDED."password",
    "role" = 'ADMIN',
    "isActive" = true,
    "departmentId" = EXCLUDED."departmentId",
    "permissions" = ARRAY[]::TEXT[],
    "permissionsCustomized" = false,
    "emailVerified" = COALESCE("User"."emailVerified", EXCLUDED."emailVerified"),
    -- Samme effekt som passordbytte i appen: gamle JWTs avvises når hashen
    -- endres. Uendret hash (idempotent rerun) lar øktene leve.
    "sessionVersion" = CASE
        WHEN "User"."password" IS DISTINCT FROM EXCLUDED."password"
        THEN "User"."sessionVersion" + 1
        ELSE "User"."sessionVersion"
    END
RETURNING "id", "email", "name", "role", "isActive", "departmentId";

COMMIT;
