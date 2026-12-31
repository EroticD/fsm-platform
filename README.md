# FSM Platform

A field-first service and maintenance system (FSM) built with Next.js, Prisma and
PostgreSQL. It covers the whole flow from planning a work order to viewing or
downloading the signed service report as a PDF.

**Try the live demo:** <https://demo.eqal.no> — pick any of the demo accounts on
the login page (`admin@demo.eqal.no`, `office@demo.eqal.no`,
`tech@demo.eqal.no`, `customer@demo.eqal.no`, password `Demo1234!`). The demo
resets to fresh English data every hour.

## Why another FSM platform?

Most field service systems are sold per technician per month, run only in the
vendor's cloud, and treat the field app as a thin form on top of an office
system. In daily use that shows up as a handful of recurring problems.

### Problems with typical FSM platforms

- **Cost grows with the team.** Per-seat pricing plus add-on modules makes the
  system expensive exactly when the company grows, and small offices end up
  paying for modules they never enable.
- **The field app assumes connectivity.** Basements, industrial sites and rural
  service points have no coverage. Forms and photos that were not uploaded are
  lost, and the technician has to drive back or retype the job in the evening.
- **The data model is rigid.** Statuses, checklists, roles and fields are fixed
  by the vendor, so every change becomes a change request, a project and an
  invoice.
- **Report data is locked in PDFs.** Findings, measurements and deviations are
  printed rather than stored, so they cannot be searched, compared over time or
  used for maintenance planning.
- **The audit trail is weak.** Who changed a work order, a price or a report,
  and when, is either missing or editable by administrators.
- **Customer and equipment data is entered by hand.** Addresses, organisation
  numbers and contacts are retyped from national registers instead of looked up.
- **Integrations and exports are an afterthought.** Accounting, payroll and
  customer portals become custom projects, and getting your own data out is
  harder than getting it in.
- **The vendor holds the data.** Self-hosting, EU data residency and a data
  processing agreement become commercial negotiations rather than technical
  choices.

### What this platform does differently

- **Self-hosted by default.** One app container and one PostgreSQL container,
  with files on disk or in S3/MinIO. The database, the uploads and the backups
  are yours, and the installation runs on a small VM.
- **Offline-first field app.** Drafts and photos are stored in IndexedDB on the
  device, survive refresh and app restarts, and are uploaded automatically when
  the network returns. Work orders are split into one visit per day, and a
  technician can go back and close yesterday's visit after working past
  midnight.
- **Reports that stay data.** Per-unit checklists with comments, photos and
  signatures; locked reports are frozen with a revision snapshot, and number
  fields can feed the unit's meter history (hours, cycles) instead of being
  printed and forgotten. Everything is searchable afterwards.
- **A real audit trail.** Every change goes through a hash-chained audit log
  with retention classes, so a row cannot be edited or deleted without breaking
  the chain.
- **Configurable without code.** Administrators manage departments, roles,
  field-level permissions, work order statuses (including custom ones),
  checklist templates and module switches per installation.
- **Registers instead of typing.** Organisation numbers are validated against
  the Norwegian Enhetsregisteret, and addresses come from Geonorge/Kartverket,
  with a registry watch that flags changes at the customer.
- **Integrations as part of the product.** REST API with scoped keys, invoice
  sync to Fiken, Tripletex and PowerOffice Go, SMS and e-mail through a durable
  outbox, read-only iCalendar feeds, and a customer portal that is limited to
  the customer's own data.
- **Transparent source.** The code is published under BSL 1.1, with a defined
  change date to Apache 2.0. Production use requires a commercial agreement;
  the terms are in the repository rather than in a sales conversation.

## What the system does

- **Work orders and calendar** – plan, assign and follow up service work orders
  in list, board, calendar, dispatch and route views, with department scoping
  and technician assignment.
- **Service reports** – per-unit checklists, comments, photos and signatures,
  and a finished PDF that can be viewed in the app or downloaded.
- **Units and service history** – each customer has an overview of their
  equipment, and each unit shows earlier services with results, comments and
  photos. Units can be moved to another customer with the full history.
- **Customers and customer portal** – customer records with contacts,
  agreements, sites and portal users who only see their own company.
- **Quotes** – quotes with lines, versions and conversion to work orders.
- **Invoicing and payment** – invoices, credit notes, CSV and payment links.
- **Inventory and spare parts** – stock levels, reservations, consumption and
  purchase orders.
- **Travel and expenses** – expenses per work order with approval and payroll
  basis.
- **Profitability** – estimated and actual revenue per department, customer and
  technician.
- **Accounting** – invoice sync to Fiken, Tripletex and PowerOffice Go.
- **Maps, tracking and ETA** – maps, location tracking and estimated arrival.
- **Reviews** – public review page and an aggregate on the dashboard.
- **Departments, roles and permissions** – work orders and agreements belong to
  a department, and administrators can create roles and adjust permissions and
  fields.
- **Service agreements, SLA and bookings** – recurring service, deadlines and a
  booking queue with confirmation and notifications.
- **SMS, office inbox and reminders** – two-way SMS with consent, conversations
  in the office inbox and automatic SMS/e-mail reminders before visits.
- **E-mail and push** – transactional e-mail and push notifications from a
  durable outbox.
- **Document library, OCR, tags and global search** – PDFs with folders, tags,
  versioning and full-text search.
- **SSO, SCIM and security** – OIDC against Entra ID, Keycloak, Authentik and
  Zitadel, SCIM user provisioning, 2FA and audit log.
- **PWA and field app** – installable field app with offline drafts, camera/QR,
  barcode scanning, navigation and manual code entry when the camera is
  unavailable.
- **Modules** – capabilities are switched on and off per installation without
  deleting data.
- **REST API** – separate Bearer keys and the same permission checks as in the
  app.

## Screenshots

| Dashboard | Work orders |
| --- | --- |
| ![Dashboard](screenshots/en/01-dashbord.png) | ![Work orders](screenshots/en/02-oppdrag.png) |

| Calendar | Customers |
| --- | --- |
| ![Calendar](screenshots/en/04-kalender.png) | ![Customers](screenshots/en/05-kunder.png) |

| Document library | Customer portal |
| --- | --- |
| ![Documents](screenshots/en/07-dokumenter.png) | ![Customer portal](screenshots/en/14-kundeportal.png) |

<details>
<summary>More screenshots (work order details, customer record, reports, settings and mobile)</summary>

| | |
| --- | --- |
| ![Work order details](screenshots/en/03-oppdrag-detalj.png) | ![Customer record](screenshots/en/06-kunde-detalj.png) |
| ![Document folder](screenshots/en/08-dokumenter-mappe.png) | ![Reports](screenshots/en/09-rapporter.png) |
| ![Security](screenshots/en/10-innstillinger-sikkerhet.png) | ![Branding](screenshots/en/11-innstillinger-merkevare.png) |
| ![Mobile dashboard](screenshots/en/12-mobil-dashbord.png) | ![Mobile work orders](screenshots/en/13-mobil-oppdrag.png) |
| ![Customer portal mobile](screenshots/en/15-kundeportal-mobil.png) | |

</details>

Every page view is also captured in desktop and mobile format under
[`screenshots/pages/`](screenshots/pages/), with route coverage in `manifest.json`.
`npm run screenshots:verify` checks that every `page.tsx` is covered.

## Quick start with Docker

This is the recommended way to run production. You need Docker with Compose v2,
a domain name and at least 1 GB RAM and 2 GB swap. Set up a reverse proxy
afterwards – see [Caddy](#caddy-reverse-proxy).

1. Get the code and create the environment file:

   ```bash
   git clone <repo-url> fsm-platform
   cd fsm-platform
   cp .env.example .env
   chmod 600 .env
   ```

2. Fill in the required values in `.env`:

   ```dotenv
   POSTGRES_PASSWORD=<long-random-password>
   NEXTAUTH_SECRET=<openssl rand -base64 32>
   NEXTAUTH_URL=https://fsm.example.com
   APP_URL=https://fsm.example.com

   # Pin to a published version, not latest.
   APP_IMAGE=ghcr.io/eroticd/fsm-platform:v0.11.13
   POSTGRES_IMAGE=postgres:15.13
   ```

   `POSTGRES_PASSWORD`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL` and `APP_URL` are
   required in the production Compose file. `NEXTAUTH_URL` and `APP_URL` must be
   `https://`. All variables are documented in [`.env.example`](.env.example).

3. Pull the image and start the services:

   ```bash
   docker compose -f docker-compose.prod.yml pull
   docker compose -f docker-compose.prod.yml up -d
   ```

   Compose starts Postgres, waits until the database is healthy, and the app
   runs `prisma migrate deploy` on startup. On a fresh database you can create
   the first administrator with `SEED_DATABASE=true` and `SEED_ADMIN_*`; turn it
   off afterwards.

4. Check that the service is ready:

   ```bash
   docker compose -f docker-compose.prod.yml ps
   curl -fsS http://127.0.0.1:3000/api/health
   curl -fsS http://127.0.0.1:3000/api/ready
   docker compose -f docker-compose.prod.yml logs -f app
   ```

   `/api/health` is liveness, and `/api/ready` checks the database – and with
   `READY_SECRET`/`CRON_SECRET` also the upload volume and the job queue.
   Readiness is used as the healthcheck without a restart loop on database
   failure; the app only listens on `127.0.0.1:3000`.

## Caddy reverse proxy

The app should not be exposed directly. The proxy terminates TLS, limits the
request body to slightly above the app's 50 MB limit, and overwrites forwarding
headers so the client cannot spoof IP or protocol. Client IP behind a proxy
requires `TRUST_PROXY=true` and the correct `TRUST_PROXY_HOPS` (the number of
proxies, not the number of `X-Forwarded-For` entries); otherwise IP-based rate
limits are inactive.

Ready-made Caddyfile and nginx example: [`deploy/proxy/Caddyfile`](deploy/proxy/Caddyfile)
and [`deploy/proxy/README.md`](deploy/proxy/README.md). Body limit, timeouts,
client IP checks and 502 troubleshooting:
[`docs/OPERATIONS.md`](docs/OPERATIONS.md#proxy-og-klient-ip).

## Demo environment

**Live demo:** <https://demo.eqal.no> (public demo accounts are listed on the login page).

A separate public demo stack runs on `demo.eqal.no` with its own Compose
project (`fsm-demo`), its own volumes and port `127.0.0.1:3001`, so it does not
touch production. It resets hourly to synthetic English data with public demo
accounts (`admin@demo.eqal.no`, `office@demo.eqal.no`, `tech@demo.eqal.no`,
`customer@demo.eqal.no`, password `Demo1234!`). No e-mail, SMS or S3 providers
are configured, and `ALLOW_DB_DDL_ROLE=true` is a deliberate demo-only
exception. Setup, timer and Caddy: [`deploy/demo/README.md`](deploy/demo/README.md);
architecture and security: [`docs/DEMO.md`](docs/DEMO.md).

## Moving the database and data

The database lives in the Docker volume `fsm_postgres_data` and uploaded files
in `fsm_uploads`. Both must be backed up and moved from the **same point in
time**; the `.next` cache and `/tmp` are `tmpfs` and can be discarded. Use
[`scripts/backup.sh`](scripts/backup.sh), and verify the backup with
[`scripts/restore-test.sh`](scripts/restore-test.sh).

Order, volume ownership, `pg_dump`/`pg_restore`, verification and rollback are a
runbook: [§6 in `docs/BACKUP-RESTORE.md`](docs/BACKUP-RESTORE.md#6-gjenoppretting--runbook).
Never run `docker system prune --volumes` in production; it deletes both
volumes.

## Updating to a new version

1. Read the [changelog](CHANGELOG.md) and take a fresh backup. In production,
   `REQUIRE_BACKUP_BEFORE_MIGRATE=true` can require it before migrating.
2. Set `APP_IMAGE` in `.env` to the new pinned tag and pull the image with
   `docker compose -f docker-compose.prod.yml pull app`.
3. Run the migrations by recreating the app
   (`docker compose -f docker-compose.prod.yml up -d --force-recreate app`);
   `prisma migrate deploy` runs on startup.
4. Verify `/api/health` and `/api/ready`, and do a smoke test: sign in, open a
   customer, upload a file and open a report PDF.
5. **Roll back** on failure: set `APP_IMAGE` back to the previous known good
   tag or digest, run `pull app` and `up -d app`, and verify again.

The full Compose procedure – including [rollback](docs/OPERATIONS.md#rollback)
and [pinning to a digest](docs/OPERATIONS.md#produksjonssett-image-pinning) – is
in [`docs/OPERATIONS.md`](docs/OPERATIONS.md); the Azure setup is in
[`docs/AZURE.md`](docs/AZURE.md).

## Local development

Prerequisites: Node.js 24+ (26 is used in production), Docker and npm.

```bash
npm ci
cp .env.example .env      # set DATABASE_URL and NEXTAUTH_SECRET
docker compose up -d postgres
npm run db:migrate
npm run seed              # optional: creates an administrator
npm run dev
```

The app is then on <http://localhost:3000>. OCR of scanned PDFs needs
`poppler-utils` locally (`pdftotext`/`pdftoppm`); the Docker image installs it
with Norwegian and English language data. E2E, screenshots and development
details are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Documentation

All operational documents live in `docs/`; start with
[`OPERATIONS.md`](docs/OPERATIONS.md) and [`BACKUP-RESTORE.md`](docs/BACKUP-RESTORE.md).

**Operations**

- [OPERATIONS.md](docs/OPERATIONS.md) – production, environment files, health, proxy, SSO, troubleshooting
- [DEMO.md](docs/DEMO.md) – public demo on demo.eqal.no, hourly reset, demo accounts and security notes
- [BACKUP-RESTORE.md](docs/BACKUP-RESTORE.md) – RPO/RTO, PITR, restore test, rollback
- [STORAGE.md](docs/STORAGE.md) – local disk or S3/MinIO, keys, resumable migration
- [SCALING.md](docs/SCALING.md) – replicas, Redis queue/cache, database limits, rollout
- [AZURE.md](docs/AZURE.md) – VM, Compose, Caddy, Flexible Server, Key Vault, Blob backup
- [ROUTING.md](docs/ROUTING.md) – routing providers, traffic ETA and timelines

**Modules and integrations**

- [MODULES.md](docs/MODULES.md) – module catalogue, dependencies, presets and what happens when a module is disabled
- [REV.md](docs/REV.md) – quotes and invoicing (REV-01/REV-02)
- [INVENTORY.md](docs/INVENTORY.md) – inventory, reservations and purchase orders
- [PAYROLL_EXPORT.md](docs/PAYROLL_EXPORT.md) – travel, expenses and payroll basis
- [BI.md](docs/BI.md) – the profitability page and report builder
- [PAYMENTS.md](docs/PAYMENTS.md) – payment links via PSP (cards and Vipps)
- [ACCOUNTING.md](docs/ACCOUNTING.md) – Fiken, Tripletex, PowerOffice Go and CSV
- [EMAIL.md](docs/EMAIL.md) – transactional e-mail and outbox with retry
- [PUSH.md](docs/PUSH.md) – push notifications via FCM and APNs
- [API.md](docs/API.md) – REST API with examples; OpenAPI at `/api/v1/openapi.json`

**Development and testing**

- [CONTRIBUTING.md](CONTRIBUTING.md) – setup, tests and pull requests
- [TESTING.md](docs/TESTING.md) – Vitest levels, Playwright and test data
- [DESIGN.md](docs/DESIGN.md) – design system, colours and component rules
- [AGENTS.md](AGENTS.md) – agent instructions for code work ([CLAUDE.md](CLAUDE.md) is equivalent)

**Security and compliance**

- [SECURITY.md](SECURITY.md) – security model and reporting
- [RBAC.md](docs/RBAC.md) – field-level RBAC for sensitive data
- [audit-retention.md](docs/audit-retention.md) – hash chain, retention and export of the audit log
- [privacy-erasure.md](docs/privacy-erasure.md) – GDPR erasure and anonymisation of customer data
- [security-audit-2026-10-29.md](docs/security-audit-2026-10-29.md) – static security audit (v0.7.5)
- [compliance/README.md](docs/compliance/README.md) – ISO/IEC 27001:2022 and SOC 2: scope and reading guide
- [ISO27001-SOA.md](docs/compliance/ISO27001-SOA.md) – Statement of Applicability for all 93 controls
- [SOC2-TSC-MAPPING.md](docs/compliance/SOC2-TSC-MAPPING.md) – TSC criteria against controls and evidence
- [RISK-REGISTER.md](docs/compliance/RISK-REGISTER.md) – risks with owners and measures
- [ASSET-REGISTER.md](docs/compliance/ASSET-REGISTER.md) – assets and owners
- [DATA-CLASSIFICATION-RETENTION.md](docs/compliance/DATA-CLASSIFICATION-RETENTION.md) – data classes and retention
- [GAP-ANALYSIS.md](docs/compliance/GAP-ANALYSIS.md) – remaining work before an audit
- [EVIDENCE-CHECKLIST.md](docs/compliance/EVIDENCE-CHECKLIST.md) – evidence and collection
- [compliance/policies/](docs/compliance/policies/) – 19 policies; [templates/](docs/compliance/templates/) – 7 templates and logs

**Analysis and decisions**

- [PLATFORM-ANALYSIS.md](docs/PLATFORM-ANALYSIS.md) – the platform compared with the market
- [DECISIONS.md](docs/DECISIONS.md) – choices, limitations and what has been deferred
- [BACKLOG.md](docs/BACKLOG.md) – the only queue for remaining work

**User manual**

- [Norwegian user manual (PDF)](docs/manual/FSM-brukermanual-nb.pdf) – office, technician, administrator
- [English user manual (PDF)](docs/manual/FSM-user-manual-en.pdf) – same structure
- [manual/README.md](docs/manual/README.md) – Markdown sources and `npm run manual:build`

## Security

- Passwords are hashed with bcrypt, and sign-in, upload, search and comments are
  rate limited.
- All authorisation is checked on the server; work orders are department-scoped,
  and customer portal users only see their own customer's data.
- Uploaded files have per-file access control, and sessions are invalidated when
  password, role, permissions or 2FA change.
- 2FA (TOTP) can be required for selected roles. Signed reports are frozen with
  a snapshot, and PDFs are sanitised before being displayed in the app.
- Form fields are sanitised on the server, and responses get security headers.
  See [`SECURITY.md`](SECURITY.md) for reporting.

## License

The software is available under the **Business Source License 1.1 (BSL 1.1)** –
a source-available licence, not an OSI-approved open source licence. Without an
additional usage right, all production use requires a separate commercial
agreement with the licensor. From the change date 2030-10-19, Apache License
2.0 applies to that version. See [LICENSE](LICENSE) for the full text.
