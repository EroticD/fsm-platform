# Forsyningskjede og release-integritet

Dokumentet beskriver hvordan PLAT-10 er løst: digest-pinning av base images og
Prisma CLI, SBOM, SAST, hemmelighetsskanning, signert provenance og hvordan
avhengigheter og digest-er oppdateres.

Kontrollen er håndhevet av `scripts/verify-supply-chain.mjs` med tester i
`scripts/tests/supply-chain.test.mjs`. Testen kjører i `Sikkerhet`-workflowen
(`.github/workflows/security.yml`) og feiler hvis noen innfører en tag uten
`@sha256`, en action uten commit-SHA, eller fjerner SBOM/provenance fra
publiseringsworkflowen.

## 1. Digest-pinning

### Base images i Dockerfile

Alle eksterne `FROM`-referanser er pinnet til OCI index-digest:

| Referanse | Digest | Brukes i |
| --- | --- | --- |
| `node:26-bookworm-slim` | `sha256:7aca44a7e957ff8170d0ea1fcfdc4c5828cd31927abd829007d4e5b668ad207e` | `base` og alle byggesteg |
| `debian:bookworm-slim` | `sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e` | `tessdata` |

Stage-aliaser (`FROM base AS deps`) er ikke eksterne referanser og trenger
ingen digest.

### Tjenesteimages i Compose og deploy

Standardverdiene i `${VAR:-standard}` er pinnet med digest, slik at lokal
utvikling og produksjon bruker samme låste innhold uten ekstra konfigurasjon.
Operatøren kan fortsatt overstyre med `POSTGRES_IMAGE`, `REDIS_IMAGE`,
`CADDY_IMAGE` eller `MINIO_IMAGE` (for eksempel ved bevisst oppgradering).

| Variabel | Standardverdi (pinnet) | Filer |
| --- | --- | --- |
| `POSTGRES_IMAGE` | `postgres:15.13@sha256:15d29ec7af31e0f60c2394ed5e3b4d45b6b8d78ffc6faf994e9796c1415b8785` | `docker-compose.yml`, `docker-compose.prod.yml`, `docker-compose.demo.yml`, `docker-compose.ha.yml` |
| `REDIS_IMAGE` | `redis:7.4-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe` | `docker-compose.ha.yml` |
| `CADDY_IMAGE` | `caddy:2.10-alpine@sha256:4c6e91c6ed0e2fa03efd5b44747b625fec79bc9cd06ac5235a779726618e530d` | `docker-compose.ha.yml`, `deploy/azure/docker-compose.azure.yml`, `deploy/azure/azure.env.example` |
| `MINIO_IMAGE` | `minio/minio:RELEASE.2025-04-22T22-12-26Z@sha256:3f97c5651cb6662b880c787a232b6b34fec8d8922e08d6617b25d241a21164bb` | `docker-compose.ha.yml` (valgfri `minio`-profil) |

`APP_IMAGE` er påkrevd satt av operatøren og er ikke en standardverdi. Den kan
peke på en release-tag (`vX.Y.Z`) eller et digest. For produksjon anbefales
digest etter at releaseen er verifisert; se `docs/OPERATIONS.md` («image-pinning»).

### Prisma CLI

Dockerfile installerer Prisma-CLI-en i et eget steg med både versjon og
sha512-integrity låst:

```dockerfile
ARG PRISMA_VERSION=7.10.1
ARG PRISMA_INTEGRITY=sha512-GoVeErHGGtsSjsflQ1r2BA3RKTXtxNraQJz8OLkLhoLr7OgCscdx4qw4WMM4HnERYc+a1cq2VnMNbep+vOjNcQ==
```

Byggesteget laster ned `https://registry.npmjs.org/prisma/-/prisma-<versjon>.tgz`,
beregner sha512 og avbryter hvis verdien ikke matcher `PRISMA_INTEGRITY` før
tarballen installeres med `npm install`. Verdien er identisk med `integrity` for
`node_modules/prisma` i `package-lock.json`, og repotesten feiler hvis de to
divergerer. Appens øvrige avhengigheter er låst via `npm ci` mot
`package-lock.json`.

## 2. Oppdateringspolicy

Dependabot (`.github/dependabot.yml`) lager ukentlige PR-er for npm,
GitHub Actions og Docker. PR-ene er forslag, ikke auto-merge. Hver PR skal:

1. Være grønn i CI (`quality`, `docker`, `Sikkerhet`) og forsyningskjedetesten.
2. For base images: ha verifisert digest med
   `docker buildx imagetools inspect <image>:<tag>` (index-digest, ikke
   plattformdigest). Bytt både tag og digest i Dockerfile/Compose.
3. For Prisma: oppdatere `PRISMA_VERSION` og `PRISMA_INTEGRITY` samtidig med
   `package.json`/`package-lock.json` (`npm install prisma@<versjon>` gir ny
   `integrity` i lockfila).
4. For GitHub Actions: SHA-en skal peke på en ekte tag/commit, med
   `# vX.Y.Z`-kommentar. Verifiser med `git ls-remote --tags <repo>`.
5. Være gjennomgått av en annen person før merge (release-miljøet krever
   godkjenning for publisering).

I tillegg gjøres en manuell kvartalsvis gjennomgang av alle digest-er og
action-SHA-er, også hvis Dependabot ikke har laget PR:

```bash
# Base images og tjenesteimages: sammenlign output mot verdiene i tabellene.
docker buildx imagetools inspect node:26-bookworm-slim
docker buildx imagetools inspect debian:bookworm-slim
docker buildx imagetools inspect postgres:15.13
docker buildx imagetools inspect redis:7.4-alpine
docker buildx imagetools inspect caddy:2.10-alpine

# Actions: finn gjeldende SHA for taggen.
git ls-remote --tags --refs https://github.com/actions/checkout.git refs/tags/v7

# Repokontroll etter endringer:
node scripts/verify-supply-chain.mjs
node --test scripts/tests/supply-chain.test.mjs
```

Et digest-bytte skal alltid følges av fullt Docker-bygg, Trivy-skann og
E2E/CI før publisering. Ved sikkerhetsrådgivning på et base image kan byttet
gjøres umiddelbart (samme prosedyre, uten å vente på kvartalsvis gjennomgang).

## 3. SBOM og provenance

Publiseringsworkflowen (`.github/workflows/docker-publish.yml`) bygger og
skanner først imaget lokalt, og pusher deretter med:

- `sbom: true` – BuildKit lager en SBOM-attestasjon (SPDX) knyttet til
  image-indexen i GHCR.
- `provenance: true` – SLSA-provenance (BuildKit `mode=max`) knyttet til
  image-indexen. Attestasjonen er signert av builderen og kan verifiseres mot
  GitHub:
  ```bash
  gh attestation verify oci://ghcr.io/<eier>/fsm-platform@sha256:<digest> \
    --repo <eier>/fsm-platform
  ```
- Et CycloneDX-SBOM-artefakt (`sbom.cdx.json`) genereres av Trivy for den
  publiserte digesten og lastes opp som GitHub Actions-artefakt
  (`sbom-<versjon>`) med 90 dagers oppbevaring.

Attestasjonene ligger i registeret sammen med imaget; artefaktet er for
nedlasting og revisjon. Verifiser alltid digest-en som står i release-loggen,
ikke taggen.

## 4. SAST, hemmelighetsskanning og avhengighetskontroll

Ny workflow: `.github/workflows/security.yml` (kjører på push til
`master`/`main`/`dev`, pull requests, ukentlig schedule og manuelt).

| Jobb | Verktøy | Formål |
| --- | --- | --- |
| `supply-chain-policy` | `node --test scripts/tests/supply-chain.test.mjs` | Håndhever digest/SHA-pinning, Prisma-integrity og SBOM/provenance |
| `codeql` | `github/codeql-action` (init + analyze) | SAST for `javascript-typescript`, `build-mode: none`; resultater i code scanning |
| `secret-scanning` | `trufflesecurity/trufflehog` v3.99.9 | Skanner commits/PR-er etter lekkede hemmeligheter |
| `dependency-review` | `actions/dependency-review-action` | Blokkerer PR-er med sårbare runtime-avhengigheter (`high`+) |
| `trivy-fs` | `aquasecurity/trivy-action` | Fil-/lockfilskanning, SARIF lastet opp til code scanning |

Alle jobs har `contents: read`; bare `codeql` og `trivy-fs` har
`security-events: write`. Alle actions er pinnet til 40-tegns commit-SHA med
versjonskommentar:

| Action | SHA | Versjon |
| --- | --- | --- |
| `actions/checkout` | `3d3c42e5aac5ba805825da76410c181273ba90b1` | v7 |
| `actions/setup-node` | `949feb2413d6458794dcd2491c4babbbce0c15c1` | v7 |
| `actions/upload-artifact` | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` | v7.0.2 |
| `actions/dependency-review-action` | `2031cfc080254a8a887f58cffee85186f0e49e48` | v4.9.0 |
| `github/codeql-action` (`init`, `analyze`, `upload-sarif`) | `faf3e3d1797bc5b1e86869552ce4a683cbc8d678` | v4.39.7 |
| `trufflesecurity/trufflehog` | `3bd2b5887eb0efb8fa18bfd1d296032924e4ffdc` | v3.99.9 |
| `aquasecurity/trivy-action` | `ed142fd0673e97e23eac54620cfb913e5ce36c25` | v0.36.0 |
| `docker/build-push-action` | `c3c9e263c25d99ce0380d002d59b67737d91b0dc` | v7 |
| `docker/setup-buildx-action` | `f87e5991a6d7451dcb8d9637bfbc97413f497069` | v4 |
| `docker/metadata-action` | `dc802804100637a589fabce1cb79ff13a1411302` | v6.2.0 |
| `docker/login-action` | `8aa5831fb8d48d8f76594c7ddde61ae58019f550` | v4 |

## 5. Kjente avvik og forutsetninger

- **CodeQL på privat repo** krever GitHub Advanced Security/code scanning.
  Workflowen er gyldig uansett, men jobben feiler hvis repoet er privat uten
  lisens. Hvis «default setup» for CodeQL er slått på i repoinnstillingene, må
  den skrus av for å unngå dobbel kjøring.
- **MinIO-digest:** `docker buildx imagetools inspect` og Docker Hub-API-et
  svarte «not found» for `minio/minio:RELEASE.2025-04-22T22-12-26Z` ved
  implementeringen (18.12.2026). Digest-en over er index-digest-en fra Docker
  Hub-arkivet og er ikke verifisert mot registeret lokalt. Verifiser på nytt
  før `--profile minio` tas i bruk, eller bytt til en tilgjengelig speil.
- **TruffleHog CLI-image:** action-en er SHA-pinnet og `version` er satt til
  `3.99.9` i stedet for `latest`, men den sammensatte action-en kjører
  `ghcr.io/trufflesecurity/trufflehog:<versjon>` og støtter ikke digest som
  input. Bytte til digest krever eget steg med `docker run` og digest.
- **`npm`/`undici` i base-steget:** Dockerfile oppgraderer til `npm@12.2.1` og
  legger inn `undici@6.29.1` for å fjerne kjente HIGH-funn i base-imaget. Disse
  er versjonspinnet, men ikke integrity-pinnet med sha512. Det er utenfor
  PLAT-10s acceptansekrav (base image/Prisma CLI), men bør vurderes i en
  oppfølging.
- **CI-tjenestebildet:** `.github/workflows/ci.yml` bruker `postgres:15` som
  GitHub Actions service-container. Filen er utenfor PLAT-10-eierskapet og er
  ikke endret; den bør digest-pinnes til `postgres:15.13@sha256:...` i en
  oppfølging.
- **`docs/OPERATIONS.md`** har fortsatt en eldre tekst om at base images ikke
  er digest-pinnet. Den bør oppdateres til å vise til dette dokumentet.
- **Release-tagger:** `APP_IMAGE` i env-malene bruker fortsatt release-tag
  (`v0.9.x`). Workflowen publiserer både tag og `sha-<kort>`; operatører bør
  låse produksjon til digest fra release-loggen.
