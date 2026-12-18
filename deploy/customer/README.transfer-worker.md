# Egen worker for kundeoverføring (XFER-01)

Kundeoverføring bruker `CustomerTransferJob` som DB-kø med lease-lås. App-prosessen
starter ikke lenger køløkken; workeren kjører som egen prosess:

```bash
npm run transfer:worker                # langvarig løkke
npm run transfer:worker -- --once      # re-kø utløpte leases, tøm køen og avslutt
npm run transfer:worker -- --once --limit=10
```

Krever `DATABASE_URL`, samme lagringslag som appen (`UPLOAD_DIR` eller `S3_*`),
og eventuelt `CUSTOMER_TRANSFER_EXPORT_PASSPHRASE` for kryptert eksport.

## Lease og gjenopptak

- `claimNextTransferJob()` tar én jobb atomisk med
  `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED)`, setter
  `status=RUNNING`, `leaseOwner`, `leaseExpiresAt` og øker `attempts`.
- Workeren fornyer leasen mens jobben kjører. Alle statusoverganger er betinget av
  `leaseOwner`, slik at en gammel worker ikke kan overskrive resultatet etter at en
  annen har overtatt.
- `CUSTOMER_TRANSFER_LEASE_MS` (standard 300000) styrer leasetiden.
  `CUSTOMER_TRANSFER_MAX_ATTEMPTS` (standard 3) styrer når en utløpt RUNNING-jobb
  dead-letteres som `FAILED` med stabil `errorJson`:
  `customer_transfer.worker_attempts_exhausted`.
- Eldre RUNNING-rader uten `leaseExpiresAt` bruker
  `CUSTOMER_TRANSFER_STALE_JOB_MS` mot `updatedAt` som bakoverkompatibel fallback.
- Flere worker-replikaer kan kjøre samtidig; lease-låsen serialiserer jobbene.
- Nødutgang: `CUSTOMER_TRANSFER_IN_APP_WORKER=true` starter den gamle in-app-løkken
  for én prosess. Anbefales ikke i drift.

## Systemd og compose

- `deploy/systemd/fsm-transfer-worker.service` + `deploy/customer/customer-transfer-worker.env.example`
  (legg env-filen i `/etc/fsm/fsm-transfer-worker.env`, chmod 600).
- `deploy/customer/Dockerfile.transfer-worker` bygger et eget worker-image med `tsx`
  (Next.js standalone-imaget inneholder ikke `tsx`).
- `deploy/customer/docker-compose.transfer-worker.yml.example` er en override for
  `docker-compose.prod.yml`. Den må bruke samme Postgres og samme upload-volum/S3 som
  appen, ellers ser den ikke staging-filene.

## Kryptering

- Kryptert eksport velges i admin-UI-et («Krypter eksporten»). Workeren bygger ZIP-en
  strømmende til en lokal staging-fil, verifiserer sentralkatalog/lokal headere, og
  krypterer strømmende til `.fsmenc` (AES-256-GCM, scrypt) med
  `CUSTOMER_TRANSFER_EXPORT_PASSPHRASE` (minst 12 tegn, fra secrets-manager).
- `packageChecksum` er SHA-256 av klartekst-ZIP-en (samme sjekksum importen forventer
  etter dekryptering). `resultJson.artifactChecksum`/`artifactSize` beskriver `.fsmenc`-filen.
- Admin kan laste ned `.fsmenc` og nøkkelfilen (`/api/innstillinger/kunder/eksport/<jobId>/key`).
  Nøkkelnedlasting revideres som `transfer.export.key_downloaded` uten passfrasen.
- Begrensning: nøkkelen er én delt eksportnøkkel fra serverkonfig. Automatisk
  nøkkeldistribusjon og rotasjon er ikke implementert; bytt verdien bevisst og hold
  den atskilt fra pakken. Import kan fortsatt motta `.fsmenc` med passfrase i
  multipart-feltet `passphrase`, eller CLI (`npm run transfer:encrypt/decrypt`).

## Verifisering

- Ved bygging: `writeZipFile` beregner SHA-256 og CRC32 mens arkivet strømmes;
  `verifyZipFile` kontrollerer EOCD, sentralkatalog, lokal headere og data descriptors
  før jobben blir `READY`/`COMPLETED`.
- Ved nedlasting: `downloadExportPackage` verifiserer sjekksum og ZIP-struktur på nytt
  (eller artifact-sjekksum for `.fsmenc`) før filen sendes.
