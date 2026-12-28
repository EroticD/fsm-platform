# syntax=docker/dockerfile:1

# Må holdes i sync med `prisma` i package.json. CLI-en installeres i et eget
# steg fordi den har toppnivåavhengigheter (effect, c12, ...) som ikke følger
# med @prisma-mappen.
ARG PRISMA_VERSION=7.10.1
# Samme sha512-integrity som `prisma` har i package-lock.json. npm sin egen
# installasjon verifiserer også tarballen, men denne sjekken gjør at en endret
# registry-metadata eller tarball stopper bygget før Prisma-CLI-en brukes.
# Oppdater begge verdiene samtidig; se docs/SUPPLY-CHAIN.md.
ARG PRISMA_INTEGRITY=sha512-GoVeErHGGtsSjsflQ1r2BA3RKTXtxNraQJz8OLkLhoLr7OgCscdx4qw4WMM4HnERYc+a1cq2VnMNbep+vOjNcQ==

# ---------------------------------------------------------------------------
# base – felles utgangspunkt. Debian (glibc) brukes fordi Prismas query-engine
# er kompilert mot OpenSSL 3.0, som er det som finnes i Debian bookworm.
#
# Base-imagene er pinnet med digest (index-digest), ikke bare tag. Slik kan
# ikke taggen flyttes under oss. Oppdatering gjøres bevisst:
#   docker buildx imagetools inspect node:26-bookworm-slim
#   docker buildx imagetools inspect debian:bookworm-slim
# og deretter bytte digest-en her. Se docs/SUPPLY-CHAIN.md for policy og
# verifisering (scripts/verify-supply-chain.mjs feiler på upinnede referanser).
# ---------------------------------------------------------------------------
FROM node:26-bookworm-slim@sha256:7aca44a7e957ff8170d0ea1fcfdc4c5828cd31927abd829007d4e5b668ad207e AS base
ENV NEXT_TELEMETRY_DISABLED=1
# Øk denne når nye Debian-sikkerhetsoppdateringer skal hentes: BuildKit cacher
# apt-get-laget ellers selv om repoet har fått fikser (sett med CVE-2026-150246
# i shadow-utils/login).
ARG DEBIAN_SECURITY_REFRESH=2026-12-16
# Node-imaget kan være bygget med eldre Debian-pakker enn det som ligger i
# security-repoet. Oppgrader først, slik at f.eks. libssl3 får sikkerhetsfikser
# før Trivy skanner det ferdige imaget.
RUN echo "debian refresh ${DEBIAN_SECURITY_REFRESH}" >/dev/null \
 && apt-get update \
 && apt-get upgrade -y \
 && apt-get install -y --no-install-recommends openssl ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*
# Node 22-imaget leveres med en eldre npm som har kjente HIGH-sårbarheter.
# Oppdater npm eksplisitt, slik at container-skanningen ikke feiler på den.
RUN npm install -g npm@12.2.1 \
 && cd /tmp \
 && npm pack undici@6.29.1 >/dev/null \
 && tar -xzf undici-6.29.1.tgz \
 && rm -rf /usr/local/lib/node_modules/npm/node_modules/undici \
 && mv package /usr/local/lib/node_modules/npm/node_modules/undici \
 && rm -f undici-6.29.1.tgz \
 && npm cache clean --force
WORKDIR /app

# ---------------------------------------------------------------------------
# deps – installerer alle avhengigheter (også utvikleravhengigheter, siden
# Prisma-CLI-en trengs ved oppstart for å kjøre migrasjoner).
# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json prisma.config.mjs ./
COPY prisma ./prisma
RUN --mount=type=cache,target=/root/.npm \
    npm ci

# ---------------------------------------------------------------------------
# prisma-cli – et minimalt node_modules med Prisma-CLI-en og alle dens
# toppnivåavhengigheter. Appens egne avhengigheter kommer fra standalone-treet.
# ---------------------------------------------------------------------------
FROM base AS prisma-cli
ARG PRISMA_VERSION
ARG PRISMA_INTEGRITY
# npm 12 blokkerer install-skript som standard. Kjør Prisma sin
# engine-postinstall eksplisitt, ellers mangler schema-engine i imaget.
# Last ned den eksakte npm-tarballen og verifiser sha512-integrityen før
# installasjon, slik at CLI-versjonen er låst til samme innhold som
# package-lock.json uavhengig av hva npm-registerets metadata måtte si.
RUN --mount=type=cache,target=/root/.npm \
    mkdir -p /cli \
 && cd /cli \
 && npm init -y >/dev/null \
 && npm pkg set overrides.effect="^3.22.6" \
 && npm pkg set overrides.mysql2="^3.27.0" \
 && PRISMA_VERSION="${PRISMA_VERSION}" PRISMA_INTEGRITY="${PRISMA_INTEGRITY}" node -e ' \
      const fs = require("node:fs"); \
      const crypto = require("node:crypto"); \
      const version = process.env.PRISMA_VERSION; \
      const url = `https://registry.npmjs.org/prisma/-/prisma-${version}.tgz`; \
      const tarball = `/tmp/prisma-${version}.tgz`; \
      (async () => { \
        const res = await fetch(url); \
        if (!res.ok) throw new Error(`Nedlasting av ${url} feilet: ${res.status}`); \
        const buf = Buffer.from(await res.arrayBuffer()); \
        const got = "sha512-" + crypto.createHash("sha512").update(buf).digest("base64"); \
        if (got !== process.env.PRISMA_INTEGRITY) { \
          throw new Error(`Prisma CLI integrity mismatch: fikk ${got}, forventet ${process.env.PRISMA_INTEGRITY}`); \
        } \
        fs.writeFileSync(tarball, buf); \
      })().catch((err) => { console.error(err); process.exit(1); }); \
    ' \
 && npm install --omit=dev --no-audit --no-fund "/tmp/prisma-${PRISMA_VERSION}.tgz" \
 && node node_modules/@prisma/engines/scripts/postinstall.js

# ---------------------------------------------------------------------------
# tessdata – henter OCR-språkdata i et eget steg. Da slipper det ferdige
# imaget curl og annet som bare trengs under bygging.
# ---------------------------------------------------------------------------
# Pinnet med digest; oppdater med
#   docker buildx imagetools inspect debian:bookworm-slim
# (se docs/SUPPLY-CHAIN.md).
FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS tessdata
# Sjekksummene låser de eksakte OCR-dataene. Oppdater dem bevisst sammen med
# URL-versjonen; ellers stopper bygget hvis innholdet på CDN-et endres.
ARG NOR_TRAINEDDATA_SHA256=6c5d91a5b684da387bfcf16b38bae8d94771812dc9ef706b413c728ca1d37c93
ARG ENG_TRAINEDDATA_SHA256=45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /tessdata \
 && curl -fsSL -o /tmp/nor.traineddata.gz https://cdn.jsdelivr.net/npm/@tesseract.js-data/nor/4.0.0_best_int/nor.traineddata.gz \
 && curl -fsSL -o /tmp/eng.traineddata.gz https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz \
 && printf '%s  %s\n' "$NOR_TRAINEDDATA_SHA256" /tmp/nor.traineddata.gz "$ENG_TRAINEDDATA_SHA256" /tmp/eng.traineddata.gz | sha256sum -c - \
 && gunzip -f /tmp/nor.traineddata.gz /tmp/eng.traineddata.gz \
 && mv /tmp/nor.traineddata /tmp/eng.traineddata /tessdata/

# ---------------------------------------------------------------------------
# builder – genererer Prisma-klienten og bygger Next.js-appen.
# ---------------------------------------------------------------------------
FROM base AS builder
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Kalles via sin virkelige sti, ikke .bin-symbolet, se kommentaren i runner-steget.
RUN node ./node_modules/prisma/build/index.js generate
RUN npm run build

# ---------------------------------------------------------------------------
# runner – det ferdige imaget. Inneholder bare det som trengs i drift.
# ---------------------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production
# Deterministisk tidssone for logger og datoformatering. Kalenderdatoer lagres
# som date i databasen, så dette påvirker ikke selve datoverdiene.
ENV TZ=Europe/Oslo
ENV PORT=3000
# Next.js sin standalone-server lytter på dette vertsnavnet i containeren.
ENV HOSTNAME=0.0.0.0
# Opplastede bilder og vedlegg havner her, og mappen monteres som et volum.
ENV UPLOAD_DIR=/app/uploads
# OCR-språkdata legges inn på forhånd, slik at OCR ikke trenger nettverkstilgang
# når appen kjører. Koden leser TESSDATA_DIR (se src/lib/pdf-text.ts).
ENV TESSDATA_DIR=/app/tessdata

# Metadata som brukes av GitHub Container Registry og andre registere.
ARG BUILD_VERSION=dev
ARG BUILD_REVISION=unknown
LABEL org.opencontainers.image.title="FSM-plattformen" \
      org.opencontainers.image.description="Service- og vedlikeholdssystem (FSM) med oppdrag, kalender, servicerapporter og PDF." \
      org.opencontainers.image.version="${BUILD_VERSION}" \
      org.opencontainers.image.revision="${BUILD_REVISION}" \
      org.opencontainers.image.licenses="BUSL-1.1"

# Kjør som en vanlig bruker, ikke root.
RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs nextjs

# poppler-utils gir pdftotext/pdftoppm, som tekstuttrekk og OCR bygger på.
# qpdf fjerner aktivt innhold (JavaScript, /Launch, innebygde filer) fra
# rapport-PDF-er før de leveres. Se src/lib/pdf-active-content.ts.
# ghostscript brukes av `npm run pdfs:compress` for å krympe skannede
# dokumenter i dokumentbiblioteket (se docs/OPERATIONS.md).
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils qpdf ghostscript \
 && rm -rf /var/lib/apt/lists/*

COPY --from=tessdata --chown=nextjs:nodejs /tessdata /app/tessdata

# Selve appen: standalone-serveren, statiske filer og public-mappen.
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# OCR: tesseract.js er ekstern (serverExternalPackages i next.config.ts) og
# starter worker-scriptet og WASM-kjernen via filer som ikke fanges av Next
# sin statiske tracing. Kopier pakkene og deres runtime-avhengigheter
# eksplisitt, ellers feiler OCR med "Cannot find module .../worker-script".
# idb-keyval brukes bare i nettleservarianten og er utelatt; zlibjs deles av flere kodeveier.
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/tesseract.js ./node_modules/tesseract.js
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/tesseract.js-core ./node_modules/tesseract.js-core
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/bmp-js ./node_modules/bmp-js
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/is-url ./node_modules/is-url
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/regenerator-runtime ./node_modules/regenerator-runtime
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/wasm-feature-detect ./node_modules/wasm-feature-detect
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/node-fetch ./node_modules/node-fetch
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/zlibjs ./node_modules/zlibjs

# Prisma-skjema, konfigurasjon, seed-skript og CLI – trengs for
# `prisma migrate deploy` og `node scripts/seed.mjs` ved oppstart.
COPY --from=builder --chown=nextjs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nextjs:nodejs /app/prisma.config.mjs ./prisma.config.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts
# CLI-en kalles via sin egen fil (node_modules/prisma/build/index.js) fordi den
# finner hjelpefilene sine relativt til sin egen mappe. Symbolet i .bin blir en
# vanlig fil når den kopieres mellom byggesteg, og da feiler oppslaget.
COPY --from=prisma-cli --chown=nextjs:nodejs /cli/node_modules ./node_modules

# BSL 1.1 krever at lisensen vises sammen med hver kopi av programvaren.
COPY --chown=nextjs:nodejs LICENSE ./LICENSE

COPY --chown=nextjs:nodejs docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# npm og npx er byggeverktøy og brukes ikke ved kjøring: oppstartsskriptet
# kaller Prisma-CLI-en og node direkte. De fjernes fordi npm-en i base-imaget
# drar med seg en egen node-tar som stadig får nye HIGH-CVE-er, og den er ikke
# en del av appens angrepsflate.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx \
 && chmod +x /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /app/uploads \
 && chown -R nextjs:nodejs /app/uploads

USER nextjs
EXPOSE 3000

# Containeren regnes som frisk når appen svarer på liveness-sjekken. Den er
# bevisst uten databasekall, slik at en midlertidig treg database ikke får
# Docker til å restarte en ellers fungerende prosess. Readiness (database,
# disk, kø) sjekkes av orchestratoren på /api/ready.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
