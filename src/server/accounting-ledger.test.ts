import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { ServiceActor } from "./actor";
import { createLedgerFake, type LedgerFake } from "./ledger-test-fake";

vi.mock("@/lib/prisma", () => ({ default: {} }));
vi.mock("@/lib/audit", () => ({
  audit: vi.fn(async () => undefined),
  auditStandalone: vi.fn(async () => undefined),
  auditRequestContext: vi.fn(async () => ({})),
}));
vi.mock("./modules", () => ({
  assertModule: vi.fn(async () => undefined),
  moduleEnabled: vi.fn(async () => true),
}));

import {
  createJournalEntry,
  ensureLedgerDefaults,
  matchBankTransaction,
  reverseJournalEntry,
} from "./accounting-ledger";

const actor: ServiceActor = {
  id: "user-1",
  name: "Kari",
  email: "kari@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: "dep-1",
  permissions: ["customers.view", "customers.manage"],
  permissionsCustomized: true,
};

let fake: LedgerFake;

beforeEach(async () => {
  fake = createLedgerFake();
  await ensureLedgerDefaults(fake.client as never);
});

function dec(value: string | number) {
  return new Prisma.Decimal(value);
}

function seedInvoice(overrides: Record<string, unknown> = {}) {
  const invoice = {
    id: "inv-1",
    invoiceNumber: "F-2026-00001",
    status: "SENT",
    total: dec(1250),
    paidTotal: dec(0),
    creditedTotal: dec(0),
    outstanding: dec(1250),
    dueDate: new Date("2026-05-15T00:00:00Z"),
    issueDate: new Date("2026-05-01T00:00:00Z"),
    kid: "123456789012345",
    currency: "NOK",
    exchangeRate: dec(1),
    ...overrides,
  };
  fake.state.invoices.push(invoice);
  return invoice;
}

describe("ensureLedgerDefaults", () => {
  it("seeder norsk kontoplan, regnskapsår og driftskonto idempotent", async () => {
    const local = createLedgerFake();
    const first = await ensureLedgerDefaults(local.client as never);
    expect(first.accountsCreated).toBeGreaterThanOrEqual(20);
    expect(first.fiscalYear.year).toBe(new Date().getUTCFullYear());
    expect(first.bankAccountCreated).toBe(true);

    const numbers = new Set(local.state.accounts.map((account) => account.accountNumber));
    for (const number of ["1500", "1920", "2050", "2400", "2600", "2700", "3000", "4300", "5000", "6000", "6300", "8800"]) {
      expect(numbers.has(number), `mangler ${number}`).toBe(true);
    }
    expect(local.state.bankAccounts).toHaveLength(1);

    const second = await ensureLedgerDefaults(local.client as never);
    expect(second.accountsCreated).toBe(0);
    expect(second.bankAccountCreated).toBe(false);
    expect(local.state.accounts).toHaveLength(first.accountsCreated);
    expect(local.state.fiscalYears).toHaveLength(1);
  });
});

describe("createJournalEntry", () => {
  it("avviser bilag som ikke balanserer", async () => {
    const result = await createJournalEntry(
      actor,
      {
        date: "2026-05-01",
        description: "Ubalansert",
        type: "MANUAL",
        lines: [
          { accountNumber: "1920", debit: "100" },
          { accountNumber: "3000", credit: "90" },
        ],
      },
      fake.client as never,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("invalid");
      expect(result.details).toMatchObject({ ledgerError: "unbalanced" });
    }
    expect(fake.state.entries).toHaveLength(0);
  });

  it("bokfører balansert bilag med B-ÅÅÅÅ-NNNNN og økende nummer", async () => {
    const first = await createJournalEntry(
      actor,
      {
        date: "2026-05-01",
        description: "Husleie mai",
        type: "MANUAL",
        lines: [
          { accountNumber: "6300", debit: "10000" },
          { accountNumber: "1920", credit: "10000" },
        ],
      },
      fake.client as never,
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.created).toBe(true);
    expect(first.data.entry.entryNumber).toBe("B-2026-00001");
    expect(first.data.entry.status).toBe("POSTED");
    expect(first.data.entry.lines).toHaveLength(2);

    const second = await createJournalEntry(
      actor,
      {
        date: "2026-05-02",
        description: "Lønn mai",
        type: "MANUAL",
        lines: [
          { accountNumber: "5000", debit: "20000" },
          { accountNumber: "1920", credit: "20000" },
        ],
      },
      fake.client as never,
    );
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.data.entry.entryNumber).toBe("B-2026-00002");
  });

  it("er idempotent på kildetype + kilde-id + type", async () => {
    const input = {
      date: "2026-05-01",
      description: "Faktura F-2026-00001",
      type: "INVOICE" as const,
      sourceType: "Invoice",
      sourceId: "inv-1",
      lines: [
        { accountNumber: "1500", debit: "1250" },
        { accountNumber: "3000", credit: "1000" },
        { accountNumber: "2600", credit: "250" },
      ],
    };
    const first = await createJournalEntry(actor, input, fake.client as never);
    const second = await createJournalEntry(actor, input, fake.client as never);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(first.data.created).toBe(true);
    expect(second.data.created).toBe(false);
    expect(second.data.entry.id).toBe(first.data.entry.id);
    expect(fake.state.entries).toHaveLength(1);
  });

  it("avviser bokføring i et lukket regnskapsår (periodelås)", async () => {
    await ensureLedgerDefaults(fake.client as never);
    fake.state.fiscalYears[0].status = "CLOSED";
    const result = await createJournalEntry(
      actor,
      {
        date: "2026-05-01",
        description: "Låst år",
        type: "MANUAL",
        lines: [
          { accountNumber: "6800", debit: "100" },
          { accountNumber: "1920", credit: "100" },
        ],
      },
      fake.client as never,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("conflict");
      expect(result.details).toMatchObject({ ledgerError: "fiscalYearClosed" });
    }
    expect(fake.state.entries).toHaveLength(0);
  });

  it("avviser ukjent konto", async () => {
    await ensureLedgerDefaults(fake.client as never);
    const result = await createJournalEntry(
      actor,
      {
        date: "2026-05-01",
        description: "Ukjent konto",
        type: "MANUAL",
        lines: [
          { accountNumber: "9999", debit: "100" },
          { accountNumber: "1920", credit: "100" },
        ],
      },
      fake.client as never,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.details).toMatchObject({ ledgerError: "accountNotFound" });
  });
});

describe("reverseJournalEntry", () => {
  it("reverserer med speilede linjer og er idempotent", async () => {
    const created = await createJournalEntry(
      actor,
      {
        date: "2026-05-01",
        description: "Feilføring",
        type: "MANUAL",
        lines: [
          { accountNumber: "6800", debit: "500" },
          { accountNumber: "1920", credit: "500" },
        ],
      },
      fake.client as never,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const originalId = created.data.entry.id;

    const reversed = await reverseJournalEntry(
      actor,
      originalId,
      { date: "2026-05-02", reason: "feil konto" },
      fake.client as never,
    );
    expect(reversed.ok).toBe(true);
    if (!reversed.ok) return;
    expect(reversed.data.created).toBe(true);
    expect(reversed.data.entry.reversalOfId).toBe(originalId);
    expect(reversed.data.entry.entryNumber).toBe("B-2026-00002");
    expect(reversed.data.entry.description).toContain("Reversering");
    const original = fake.state.entries.find((entry) => entry.id === originalId);
    expect(original?.status).toBe("REVERSED");

    const lines = fake.state.entryLines.filter((line) => line.entryId === reversed.data.entry.id);
    const debit = lines.reduce((sum, line) => sum.add(line.debit), dec(0));
    const credit = lines.reduce((sum, line) => sum.add(line.credit), dec(0));
    expect(debit.toFixed(2)).toBe("500.00");
    expect(credit.toFixed(2)).toBe("500.00");
    const debitLine = lines.find((line) => dec(line.debit).gt(0));
    expect(fake.state.accounts.find((account) => account.id === debitLine?.accountId)?.accountNumber).toBe("1920");

    const again = await reverseJournalEntry(actor, originalId, {}, fake.client as never);
    expect(again.ok).toBe(true);
    if (again.ok) {
      expect(again.data.created).toBe(false);
      expect(again.data.entry.id).toBe(reversed.data.entry.id);
    }
  });
});

describe("bankavstemming", () => {
  beforeEach(async () => {
    await ensureLedgerDefaults(fake.client as never);
  });

  function seedBankTransaction(overrides: Record<string, unknown> = {}) {
    const tx = {
      id: "btx-1",
      bankAccountId: fake.state.bankAccounts[0].id,
      transactionDate: new Date("2026-05-05T00:00:00Z"),
      description: "Betaling F-2026-00001",
      reference: "F-2026-00001",
      kid: "123456789012345",
      amount: dec(1250),
      currency: "NOK",
      status: "UNMATCHED",
      matchedInvoiceId: null,
      matchedPaymentId: null,
      matchedEntryId: null,
      note: null,
      importedAt: new Date("2026-05-05T00:00:00Z"),
      updatedAt: new Date("2026-05-05T00:00:00Z"),
      ...overrides,
    };
    fake.state.bankTransactions.push(tx);
    return tx;
  }

  it("matcher på KID, registrerer betaling og bokfører bank mot kundefordringer", async () => {
    seedInvoice();
    const tx = seedBankTransaction();
    const result = await matchBankTransaction(actor, tx.id, { mode: "auto" }, fake.client as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.reason).toBe("kid");
    expect(result.data.invoiceId).toBe("inv-1");
    expect(result.data.paymentId).toBeTruthy();
    expect(result.data.entryId).toBeTruthy();

    const invoice = fake.state.invoices[0];
    expect(dec(invoice.paidTotal).toFixed(2)).toBe("1250.00");
    expect(invoice.status).toBe("PAID");
    expect(fake.state.payments).toHaveLength(1);
    expect(dec(fake.state.payments[0].amount).toFixed(2)).toBe("1250.00");
    expect(fake.state.payments[0].idempotencyKey).toBe(`bank:${tx.id}`);

    const entry = fake.state.entries.find((row) => row.id === result.data.entryId);
    expect(entry?.type).toBe("PAYMENT");
    expect(entry?.sourceType).toBe("Payment");
    const lines = fake.state.entryLines.filter((line) => line.entryId === entry?.id);
    const bankLine = lines.find((line) => dec(line.debit).gt(0));
    expect(fake.state.accounts.find((account) => account.id === bankLine?.accountId)?.accountNumber).toBe("1920");
    const receivableLine = lines.find((line) => dec(line.credit).gt(0));
    expect(fake.state.accounts.find((account) => account.id === receivableLine?.accountId)?.accountNumber).toBe("1500");

    expect(tx.status).toBe("MATCHED");
    expect(tx.matchedInvoiceId).toBe("inv-1");
    expect(tx.matchedPaymentId).toBe(result.data.paymentId);
    expect(tx.matchedEntryId).toBe(result.data.entryId);

    const again = await matchBankTransaction(actor, tx.id, { mode: "auto" }, fake.client as never);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.details).toMatchObject({ ledgerError: "transactionAlreadyHandled" });
  });

  it("matcher på beløp når KID og referanse mangler", async () => {
    seedInvoice({ kid: null, invoiceNumber: "F-2026-00002" });
    const tx = seedBankTransaction({ kid: null, reference: null, description: "Innbetaling" });
    const result = await matchBankTransaction(actor, tx.id, { mode: "auto" }, fake.client as never);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.reason).toBe("amount");
  });

  it("avviser beløp over utestående", async () => {
    seedInvoice();
    const tx = seedBankTransaction({ kid: null, reference: null, amount: dec(2000) });
    const result = await matchBankTransaction(actor, tx.id, { mode: "auto" }, fake.client as never);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.details).toMatchObject({ ledgerError: "noInvoiceMatch" });
    expect(tx.status).toBe("UNMATCHED");
  });

  it("kan ignorere og manuelt avstemme en transaksjon", async () => {
    const ignoredTx = seedBankTransaction({ id: "btx-ignore" });
    const ignored = await matchBankTransaction(actor, ignoredTx.id, { mode: "ignore", note: "privat" }, fake.client as never);
    expect(ignored.ok).toBe(true);
    expect(ignoredTx.status).toBe("IGNORED");
    expect(ignoredTx.note).toBe("privat");

    const manualTx = seedBankTransaction({ id: "btx-manual" });
    const manual = await matchBankTransaction(actor, manualTx.id, { mode: "manual", note: "avstemt" }, fake.client as never);
    expect(manual.ok).toBe(true);
    expect(manualTx.status).toBe("MATCHED");
    expect(manualTx.note).toBe("avstemt");
    if (manual.ok) expect(manual.data.reason).toBe("manual");
  });
});
