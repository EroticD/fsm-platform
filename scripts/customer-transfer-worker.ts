#!/usr/bin/env node
// Egen prosess for kundeoverføringskøen (XFER-01).
//
//   npm run transfer:worker            # langvarig worker-løkke
//   npm run transfer:worker -- --once  # tøm køen én gang og avslutt
//
// Workeren eier DB-køen med lease-lås og kjører uavhengig av app-prosessen.
// Miljøvariabler:
//   CUSTOMER_TRANSFER_WORKER_ID         fast worker-identitet (valgfri)
//   CUSTOMER_TRANSFER_LEASE_MS          leasetid i ms (standard 300000)
//   CUSTOMER_TRANSFER_MAX_ATTEMPTS      maks claim-forsøk før dead-letter (standard 3)
//   CUSTOMER_TRANSFER_WORKER_POLL_MS    poll-intervall i ms (standard 3000)
//   CUSTOMER_TRANSFER_EXPORT_PASSPHRASE passfrase for kryptert eksport
import "dotenv/config";
import prisma from "../src/lib/prisma";
import {
  defaultTransferWorkerId,
  runTransferWorker,
  runTransferWorkerOnce,
} from "../src/lib/customer-transfer/worker";

type CliOptions = {
  once: boolean;
  help: boolean;
  limit?: number;
  workerId?: string;
  pollMs?: number;
  leaseMs?: number;
  maxAttempts?: number;
};

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { once: false, help: false };
  for (const argument of argv) {
    if (argument === "--once") options.once = true;
    else if (argument === "--help" || argument === "-h") options.help = true;
    else if (argument.startsWith("--limit=")) {
      const value = Number.parseInt(argument.slice("--limit=".length), 10);
      if (Number.isFinite(value) && value > 0) options.limit = value;
    } else if (argument.startsWith("--worker-id=")) {
      options.workerId = argument.slice("--worker-id=".length);
    } else if (argument.startsWith("--poll-ms=")) {
      const value = Number.parseInt(argument.slice("--poll-ms=".length), 10);
      if (Number.isFinite(value) && value >= 100) options.pollMs = value;
    } else if (argument.startsWith("--lease-ms=")) {
      const value = Number.parseInt(argument.slice("--lease-ms=".length), 10);
      if (Number.isFinite(value) && value >= 5_000) options.leaseMs = value;
    } else if (argument.startsWith("--max-attempts=")) {
      const value = Number.parseInt(argument.slice("--max-attempts=".length), 10);
      if (Number.isFinite(value) && value >= 1) options.maxAttempts = value;
    }
  }
  return options;
}

function printHelp(): void {
  console.log(`Bruk: npm run transfer:worker -- [valg]

  --once                 Re-kø utløpte leases, tøm køen og avslutt
  --limit=N              Maks jobber i én --once-runde (standard 1000)
  --worker-id=ID         Leasens eier-id (standard vertsnavn-pid-tilfeldig)
  --poll-ms=N            Poll-intervall i langvarig modus (standard 3000)
  --lease-ms=N           Leasetid i ms (standard 300000)
  --max-attempts=N       Maks forsøk før dead-letter (standard 3)
  -h, --help             Vis denne hjelpen

Miljøvariabler: DATABASE_URL, CUSTOMER_TRANSFER_WORKER_ID,
CUSTOMER_TRANSFER_LEASE_MS, CUSTOMER_TRANSFER_MAX_ATTEMPTS,
CUSTOMER_TRANSFER_WORKER_POLL_MS, CUSTOMER_TRANSFER_EXPORT_PASSPHRASE.`);
}

async function main(): Promise<void> {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.help) {
    printHelp();
    return;
  }
  const options = {
    workerId: cli.workerId ?? defaultTransferWorkerId(),
    pollMs: cli.pollMs,
    leaseMs: cli.leaseMs,
    maxAttempts: cli.maxAttempts,
    limit: cli.limit,
  };

  if (cli.once) {
    const result = await runTransferWorkerOnce({ ...options, once: true });
    console.log(
      JSON.stringify(
        {
          mode: "once",
          workerId: result.workerId,
          requeued: result.requeued,
          processed: result.processed,
        },
        null,
        2,
      ),
    );
    return;
  }

  const controller = new AbortController();
  const stop = (signal: string) => {
    if (controller.signal.aborted) return;
    console.log(`Mottok ${signal}; avslutter etter pågående jobb ...`);
    controller.abort();
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));

  console.log(
    `Kundeoverførings-worker startet (${options.workerId}); leasetid ${
      cli.leaseMs ?? "standard"
    } ms.`,
  );
  const result = await runTransferWorker({ ...options, signal: controller.signal });
  console.log(
    JSON.stringify(
      {
        mode: "loop",
        workerId: result.workerId,
        requeued: result.requeued,
        processed: result.processed,
      },
      null,
      2,
    ),
  );
}

void main()
  .catch((error) => {
    console.error(
      "Kundeoverførings-workeren feilet:",
      error instanceof Error ? error.message : String(error),
    );
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect().catch(() => undefined);
  });
