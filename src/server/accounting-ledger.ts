// i18n-ignore-file: revisjonshandlinger, kontonavn og feilkoder er domenedata.
import { Prisma, type LedgerAccountType, type JournalEntryStatus, type JournalEntryType } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit, auditStandalone, auditRequestContext } from "@/lib/audit";
import { toDateOnly, todayUtc } from "@/lib/dates";
import {
  ACCOUNTS,
  ACCOUNTING_MODULE,
  CHART_OF_ACCOUNTS,
  fiscalYearForDate,
  groupVatFromLines,
  isJournalEntryType,
  isLedgerAccountType,
  normalizeJournalLines,
  normalizeLedgerDate,
  roundMoney,
  toDecimal,
  toNok,
} from "@/lib/ledger";
import {
  buildVatReturn,
  parseVatTerm,
  vatReportToCsv,
  vatTermRange,
  type VatReturnReport,
  type VatSourceEntry,
} from "@/lib/ledger-mva";
import {
  chooseInvoiceMatch,
  parseBankImport,
  type BankImportRow,
  type MatchableInvoice,
} from "@/lib/ledger-bank";
import {
  buildAuditPackageCsv,
  buildAuditPackageJson,
  buildAuditPackageManifest,
  buildAuditPackageZip,
  AUDIT_PACKAGE_CSV_TYPES,
  type AuditPackageCsvType,
  type AuditPackageData,
} from "@/lib/accounting-export";
import { deriveInvoiceStatus, payableAmount, type InvoiceMoneyState } from "@/lib/billing";
import { assertModule } from "./modules";
import { can, fail, isAdminActor, ok, toAuditActor, type ServiceActor, type ServiceResult } from "./actor";

/**
 * Regnskapsmodulen (11C): kontoplan, hovedbok/bilag, MVA, bankavstemming og
 * revisjonspakke. All forretningslogikk og autorisasjon ligger her; sider,
 * server actions og API-ruter er tynne lag.
 */

export type LedgerClient = Prisma.TransactionClient | typeof prisma;

export const SYSTEM_ACTOR: ServiceActor = {
  id: "system",
  name: "System",
  email: null,
  role: "ADMIN",
  isActive: true,
  departmentId: null,
};

export async function withLedgerTx<T>(
  client: LedgerClient,
  fn: (tx: LedgerClient) => Promise<T>,
): Promise<T> {
  const maybe = client as unknown as {
    $transaction?: (callback: (tx: LedgerClient) => Promise<T>) => Promise<T>;
  };
  if (typeof maybe.$transaction === "function") {
    return maybe.$transaction((tx) => fn(tx));
  }
  return fn(client);
}

function canViewAccounting(actor: ServiceActor): boolean {
  if (!actor.isActive) return false;
  return isAdminActor(actor) || can(actor, "customers.view") || can(actor, "customers.manage");
}

function canManageAccounting(actor: ServiceActor): boolean {
  if (!actor.isActive) return false;
  return isAdminActor(actor) || can(actor, "customers.manage");
}

function requireView(actor: ServiceActor) {
  if (!canViewAccounting(actor)) return fail("forbidden");
  return null;
}

function requireManage(actor: ServiceActor) {
  if (!canManageAccounting(actor)) return fail("forbidden");
  return null;
}

function text(value: unknown, maxLength = 500): string {
  if (value === null || value === undefined) return "";
  return String(value).trim().slice(0, maxLength);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

function decimalString(value: unknown): string {
  return roundMoney(toDecimal(value, 0)).toFixed(2);
}

function isoDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return toDateOnly(date);
}

function isoDateTime(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

// ---------------------------------------------------------------------------
// Kontoplan og standardoppsett
// ---------------------------------------------------------------------------

export type LedgerDefaults = {
  accountsCreated: number;
  fiscalYear: { id: string; year: number; status: string };
  bankAccountCreated: boolean;
};

/**
 * Idempotent standardoppsett: NS-tilnærmet kontoplan, inneværende regnskapsår
 * og én driftskonto knyttet til 1920. Eksisterende rader og brukerens endringer
 * beholdes.
 */
export async function ensureLedgerDefaults(
  client: LedgerClient = prisma,
): Promise<LedgerDefaults> {
  return withLedgerTx(client, async (tx) => {
    const created = await tx.ledgerAccount.createMany({
      data: CHART_OF_ACCOUNTS.map((account) => ({
        accountNumber: account.accountNumber,
        name: account.name,
        type: account.type,
        sortOrder: account.sortOrder,
      })),
      skipDuplicates: true,
    });

    const { year, startDate, endDate } = fiscalYearForDate(new Date());
    let fiscalYear = await tx.fiscalYear.findUnique({ where: { year } });
    if (!fiscalYear) {
      try {
        fiscalYear = await tx.fiscalYear.create({
          data: { year, startDate, endDate, status: "OPEN" },
        });
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        fiscalYear = await tx.fiscalYear.findUnique({ where: { year } });
      }
    }
    if (!fiscalYear) throw new Error("Kunne ikke opprette regnskapsår");

    let bankAccountCreated = false;
    const bankCount = await tx.bankAccount.count();
    if (bankCount === 0) {
      const bankLedger = await tx.ledgerAccount.findUnique({
        where: { accountNumber: ACCOUNTS.BANK },
        select: { id: true },
      });
      if (bankLedger) {
        await tx.bankAccount.create({
          data: {
            name: "Driftskonto",
            accountNumber: ACCOUNTS.BANK,
            ledgerAccountId: bankLedger.id,
            currency: "NOK",
          },
        });
        bankAccountCreated = true;
      }
    }

    return {
      accountsCreated: created.count ?? 0,
      fiscalYear: { id: fiscalYear.id, year: fiscalYear.year, status: fiscalYear.status },
      bankAccountCreated,
    };
  });
}

export async function listLedgerAccounts(client: LedgerClient = prisma) {
  await ensureLedgerDefaults(client);
  return client.ledgerAccount.findMany({
    orderBy: [{ accountNumber: "asc" }],
  });
}

export type LedgerAccountInput = {
  id?: unknown;
  accountNumber?: unknown;
  name?: unknown;
  type?: unknown;
  isActive?: unknown;
};

export async function saveLedgerAccount(
  actor: ServiceActor,
  input: LedgerAccountInput,
): Promise<ServiceResult<{ id: string; accountNumber: string; created: boolean }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const accountNumber = text(input.accountNumber, 20);
  if (!/^\d{4,8}$/.test(accountNumber)) {
    return fail("invalid", { ledgerError: "invalidAccountNumber" });
  }
  const name = text(input.name, 120);
  if (name.length < 2) return fail("invalid", { ledgerError: "missingName" });
  const typeValue = text(input.type, 20).toUpperCase();
  if (!isLedgerAccountType(typeValue)) {
    return fail("invalid", { ledgerError: "invalidAccountType" });
  }
  const isActive =
    input.isActive === undefined
      ? true
      : !(input.isActive === false || input.isActive === "false" || input.isActive === "0");

  return prisma.$transaction(async (tx) => {
    const existing = await tx.ledgerAccount.findUnique({ where: { accountNumber } });
    const account = existing
      ? await tx.ledgerAccount.update({
          where: { id: existing.id },
          data: { name, type: typeValue as LedgerAccountType, isActive },
        })
      : await tx.ledgerAccount.create({
          data: {
            accountNumber,
            name,
            type: typeValue as LedgerAccountType,
            isActive,
            sortOrder: Number(accountNumber),
          },
        });
    await audit(tx, {
      entityType: "LedgerAccount",
      entityId: account.id,
      action: `${existing ? "Oppdaterte" : "Opprettet"} konto ${accountNumber} ${name}`,
      actor: toAuditActor(actor),
      actionCode: existing ? "ledger.account.updated" : "ledger.account.created",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { accountNumber, name, type: typeValue, isActive },
    });
    return ok({ id: account.id, accountNumber, created: !existing });
  });
}

// ---------------------------------------------------------------------------
// Regnskapsår og periodelås
// ---------------------------------------------------------------------------

export async function ensureFiscalYear(date: Date, client: LedgerClient = prisma) {
  const { year, startDate, endDate } = fiscalYearForDate(date);
  const existing = await client.fiscalYear.findUnique({ where: { year } });
  if (existing) return existing;
  try {
    return await client.fiscalYear.create({
      data: { year, startDate, endDate, status: "OPEN" },
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const retry = await client.fiscalYear.findUnique({ where: { year } });
    if (!retry) throw error;
    return retry;
  }
}

export async function listFiscalYears(client: LedgerClient = prisma) {
  await ensureLedgerDefaults(client);
  return client.fiscalYear.findMany({ orderBy: { year: "desc" } });
}

export async function closeFiscalYear(
  actor: ServiceActor,
  input: { id?: unknown; year?: unknown },
): Promise<ServiceResult<{ id: string; year: number; status: string }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const id = text(input.id, 100);
  const year = Number(input.year);
  if (!id && !Number.isInteger(year)) return fail("invalid", { ledgerError: "missingFiscalYear" });

  return prisma.$transaction(async (tx) => {
    const fiscalYear = id
      ? await tx.fiscalYear.findUnique({ where: { id } })
      : await tx.fiscalYear.findUnique({ where: { year } });
    if (!fiscalYear) return fail("not_found");
    if (fiscalYear.status === "CLOSED") {
      return ok({ id: fiscalYear.id, year: fiscalYear.year, status: fiscalYear.status });
    }
    const updated = await tx.fiscalYear.update({
      where: { id: fiscalYear.id },
      data: {
        status: "CLOSED",
        closedAt: new Date(),
        closedById: actor.id,
        closedByName: actor.name || actor.email || null,
      },
    });
    await audit(tx, {
      entityType: "FiscalYear",
      entityId: updated.id,
      action: `Lukket regnskapsår ${updated.year}`,
      actor: toAuditActor(actor),
      actionCode: "ledger.fiscalYear.closed",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { year: updated.year },
    });
    return ok({ id: updated.id, year: updated.year, status: updated.status });
  });
}

export async function reopenFiscalYear(
  actor: ServiceActor,
  fiscalYearId: string,
): Promise<ServiceResult<{ id: string; year: number; status: string }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  return prisma.$transaction(async (tx) => {
    const fiscalYear = await tx.fiscalYear.findUnique({ where: { id: fiscalYearId } });
    if (!fiscalYear) return fail("not_found");
    const updated = await tx.fiscalYear.update({
      where: { id: fiscalYear.id },
      data: { status: "OPEN", closedAt: null, closedById: null, closedByName: null },
    });
    await audit(tx, {
      entityType: "FiscalYear",
      entityId: updated.id,
      action: `Gjenåpnet regnskapsår ${updated.year}`,
      actor: toAuditActor(actor),
      actionCode: "ledger.fiscalYear.reopened",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { year: updated.year },
    });
    return ok({ id: updated.id, year: updated.year, status: updated.status });
  });
}

// ---------------------------------------------------------------------------
// Bilag og hovedbok
// ---------------------------------------------------------------------------

export type CreateJournalEntryInput = {
  date?: unknown;
  description?: unknown;
  type?: unknown;
  status?: unknown;
  sourceType?: unknown;
  sourceId?: unknown;
  sourceReference?: unknown;
  reversalOfId?: unknown;
  lines: unknown;
};

export type JournalEntryWithLines = Prisma.JournalEntryGetPayload<{
  include: { lines: true };
}>;

async function allocateEntryNumber(
  client: LedgerClient,
  year: number,
): Promise<string> {
  const prefix = `B-${year}-`;
  const last = await client.journalEntry.findFirst({
    where: { entryNumber: { startsWith: prefix } },
    orderBy: { entryNumber: "desc" },
    select: { entryNumber: true },
  });
  let next = 1;
  if (last?.entryNumber) {
    const parsed = Number(last.entryNumber.slice(prefix.length));
    if (Number.isFinite(parsed) && parsed > 0) next = parsed + 1;
  }
  return `${prefix}${String(next).padStart(5, "0")}`;
}

/**
 * Oppretter et bilag. Balanse (debet = kredit), gyldig dato, åpent regnskapsår
 * og idempotens på `sourceType` + `sourceId` + `type` håndheves her. Kalles
 * inne i en transaksjon fra bokføringsfunksjonene.
 */
export async function createJournalEntry(
  actor: ServiceActor,
  input: CreateJournalEntryInput,
  client: LedgerClient = prisma,
): Promise<ServiceResult<{ entry: JournalEntryWithLines; created: boolean }>> {
  return withLedgerTx(client, async (tx) => {
    const description = text(input.description, 500);
    if (description.length < 2) return fail("invalid", { ledgerError: "missingDescription" });
    const date = normalizeLedgerDate(input.date);
    if (!date) return fail("invalid", { ledgerError: "invalidDate" });

    const typeValue = text(input.type, 30).toUpperCase() || "MANUAL";
    if (!isJournalEntryType(typeValue)) {
      return fail("invalid", { ledgerError: "invalidEntryType" });
    }
    const type = typeValue as JournalEntryType;

    const statusValue = text(input.status, 20).toUpperCase() || "POSTED";
    if (statusValue !== "POSTED" && statusValue !== "DRAFT") {
      return fail("invalid", { ledgerError: "invalidStatus" });
    }
    const status = statusValue as JournalEntryStatus;

    const sourceType = text(input.sourceType, 60) || null;
    const sourceId = text(input.sourceId, 120) || null;
    const sourceReference = text(input.sourceReference, 200) || null;
    const reversalOfId = text(input.reversalOfId, 120) || null;

    if (sourceType && sourceId) {
      const existing = await tx.journalEntry.findFirst({
        where: { sourceType, sourceId, type },
        include: { lines: true },
        orderBy: { createdAt: "asc" },
      });
      if (existing) return ok({ entry: existing, created: false });
    }

    const normalized = normalizeJournalLines(input.lines);
    if (!normalized.ok) {
      return fail("invalid", { ledgerError: normalized.error });
    }

    // Slå opp alle kontoer i én spørring.
    const accountNumbers = [
      ...new Set(
        normalized.lines
          .map((line) => line.accountNumber)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const accountIds = [
      ...new Set(
        normalized.lines
          .map((line) => line.accountId)
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const accounts = await tx.ledgerAccount.findMany({
      where: {
        OR: [
          ...(accountNumbers.length ? [{ accountNumber: { in: accountNumbers } }] : []),
          ...(accountIds.length ? [{ id: { in: accountIds } }] : []),
        ],
      },
      select: { id: true, accountNumber: true, isActive: true },
    });
    const byNumber = new Map(accounts.map((account) => [account.accountNumber, account]));
    const byId = new Map(accounts.map((account) => [account.id, account]));

    const resolvedLines: Array<{
      accountId: string;
      description: string | null;
      debit: Prisma.Decimal;
      credit: Prisma.Decimal;
      taxRateId: string | null;
      vatRate: Prisma.Decimal | null;
      departmentId: string | null;
      sortOrder: number;
    }> = [];
    for (const line of normalized.lines) {
      const account = line.accountId
        ? byId.get(line.accountId)
        : line.accountNumber
          ? byNumber.get(line.accountNumber)
          : undefined;
      if (!account) {
        return fail("invalid", {
          ledgerError: "accountNotFound",
          account: line.accountNumber ?? line.accountId ?? null,
        });
      }
      resolvedLines.push({
        accountId: account.id,
        description: line.description,
        debit: line.debit,
        credit: line.credit,
        taxRateId: line.taxRateId,
        vatRate: line.vatRate,
        departmentId: line.departmentId,
        sortOrder: line.sortOrder,
      });
    }

    const fiscalYear = await ensureFiscalYear(date, tx);
    if (fiscalYear.status === "CLOSED") {
      return fail("conflict", { ledgerError: "fiscalYearClosed", year: fiscalYear.year });
    }

    let entryNumber = await allocateEntryNumber(tx, fiscalYear.year);
    let entry: JournalEntryWithLines | null = null;
    for (let attempt = 0; attempt < 3 && !entry; attempt += 1) {
      try {
        entry = await tx.journalEntry.create({
          data: {
            entryNumber,
            fiscalYearId: fiscalYear.id,
            date,
            description,
            type,
            status,
            sourceType,
            sourceId,
            sourceReference,
            reversalOfId,
            postedAt: status === "POSTED" ? new Date() : null,
            createdById: actor.id,
            createdByName: actor.name || actor.email || null,
            lines: {
              create: resolvedLines.map((line) => ({
                accountId: line.accountId,
                description: line.description,
                debit: line.debit,
                credit: line.credit,
                taxRateId: line.taxRateId,
                vatRate: line.vatRate,
                departmentId: line.departmentId,
                sortOrder: line.sortOrder,
              })),
            },
          },
          include: { lines: true },
        });
      } catch (error) {
        if (!isUniqueViolation(error) || attempt >= 2) throw error;
        entryNumber = await allocateEntryNumber(tx, fiscalYear.year);
      }
    }
    if (!entry) return fail("error", { ledgerError: "entryNumberConflict" });

    await audit(tx, {
      entityType: "JournalEntry",
      entityId: entry.id,
      action:
        status === "DRAFT"
          ? `Opprettet utkast til bilag ${entryNumber}`
          : `Bokførte bilag ${entryNumber}`,
      actor: toAuditActor(actor),
      actionCode: status === "DRAFT" ? "ledger.entry.draft" : "ledger.entry.posted",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        entryNumber,
        date: toDateOnly(date),
        type,
        status,
        totalDebit: normalized.totalDebit.toFixed(2),
        lines: resolvedLines.length,
        ...(sourceType ? { sourceType } : {}),
        ...(sourceId ? { sourceId } : {}),
      },
    });

    return ok({ entry, created: true });
  });
}

export async function reverseJournalEntry(
  actor: ServiceActor,
  entryId: string,
  options: { date?: unknown; reason?: unknown } = {},
  client: LedgerClient = prisma,
): Promise<ServiceResult<{ entry: JournalEntryWithLines; created: boolean }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = text(entryId, 120);
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const original = await tx.journalEntry.findUnique({
      where: { id: cleanId },
      include: { lines: true },
    });
    if (!original) return fail("not_found");
    if (original.status === "REVERSED") {
      const existing = await tx.journalEntry.findFirst({
        where: { reversalOfId: original.id },
        include: { lines: true },
        orderBy: { createdAt: "desc" },
      });
      if (existing) return ok({ entry: existing, created: false });
      return fail("conflict", { ledgerError: "alreadyReversed" });
    }
    if (original.status !== "POSTED") {
      return fail("conflict", { ledgerError: "entryNotPosted" });
    }

    const reason = text(options.reason, 300);
    const date = normalizeLedgerDate(options.date) ?? todayUtc();
    const result = await createJournalEntry(
      actor,
      {
        date,
        description: `Reversering av ${original.entryNumber}${reason ? `: ${reason}` : ""}`,
        type: original.type,
        sourceType: "Reversal",
        sourceId: original.id,
        sourceReference: original.entryNumber,
        reversalOfId: original.id,
        lines: original.lines.map((line, index) => ({
          accountId: line.accountId,
          description: line.description,
          debit: line.credit,
          credit: line.debit,
          taxRateId: line.taxRateId,
          vatRate: line.vatRate,
          departmentId: line.departmentId,
          sortOrder: index,
        })),
      },
      tx,
    );
    if (!result.ok) return result;

    if (result.data.created) {
      await tx.journalEntry.update({
        where: { id: original.id },
        data: { status: "REVERSED" },
      });
      await audit(tx, {
        entityType: "JournalEntry",
        entityId: original.id,
        action: `Reverserte bilag ${original.entryNumber}`,
        actor: toAuditActor(actor),
        actionCode: "ledger.entry.reversed",
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          entryNumber: original.entryNumber,
          reversalId: result.data.entry.id,
          reversalNumber: result.data.entry.entryNumber,
          ...(reason ? { reason } : {}),
        },
      });
    }
    return result;
  });
}

export type JournalEntryListFilters = {
  from?: unknown;
  to?: unknown;
  year?: unknown;
  type?: unknown;
  status?: unknown;
  search?: unknown;
  page?: number;
  pageSize?: number;
};

export async function listJournalEntries(
  actor: ServiceActor,
  filters: JournalEntryListFilters = {},
): Promise<
  ServiceResult<{
    entries: Array<
      Prisma.JournalEntryGetPayload<{
        include: {
          lines: { include: { account: { select: { accountNumber: true; name: true } } } };
          fiscalYear: { select: { year: true; status: true } };
        };
      }>
    >;
    total: number;
    page: number;
    pageSize: number;
  }>
> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireView(actor);
  if (denied) return denied;

  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.trunc(filters.pageSize ?? 50)));
  const where: Prisma.JournalEntryWhereInput = {};
  const from = normalizeLedgerDate(filters.from);
  const to = normalizeLedgerDate(filters.to);
  if (from || to) {
    where.date = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }
  const year = Number(filters.year);
  if (Number.isInteger(year) && year > 1900) {
    where.fiscalYear = { year };
  }
  const typeValue = text(filters.type, 30).toUpperCase();
  if (typeValue && isJournalEntryType(typeValue)) {
    where.type = typeValue as JournalEntryType;
  }
  const statusValue = text(filters.status, 20).toUpperCase();
  if (statusValue === "POSTED" || statusValue === "DRAFT" || statusValue === "REVERSED") {
    where.status = statusValue as JournalEntryStatus;
  }
  const search = text(filters.search, 100);
  if (search) {
    where.OR = [
      { entryNumber: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
      { sourceReference: { contains: search, mode: "insensitive" } },
    ];
  }

  const [entries, total] = await Promise.all([
    prisma.journalEntry.findMany({
      where,
      include: {
        lines: {
          orderBy: { sortOrder: "asc" },
          include: { account: { select: { accountNumber: true, name: true } } },
        },
        fiscalYear: { select: { year: true, status: true } },
      },
      orderBy: [{ date: "desc" }, { entryNumber: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.journalEntry.count({ where }),
  ]);

  return ok({ entries, total, page, pageSize });
}

export async function getJournalEntry(actor: ServiceActor, entryId: string) {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireView(actor);
  if (denied) return denied;
  const entry = await prisma.journalEntry.findUnique({
    where: { id: text(entryId, 120) },
    include: {
      lines: {
        orderBy: { sortOrder: "asc" },
        include: { account: true },
      },
      fiscalYear: true,
      reversalOf: { select: { id: true, entryNumber: true } },
      reversals: { select: { id: true, entryNumber: true, date: true } },
    },
  });
  if (!entry) return fail("not_found");
  return ok({ entry });
}

export type TrialBalanceRow = {
  accountId: string;
  accountNumber: string;
  accountName: string;
  accountType: string;
  debit: string;
  credit: string;
  balance: string;
};

export async function getTrialBalance(
  from: Date,
  to: Date,
  client: LedgerClient = prisma,
): Promise<{ rows: TrialBalanceRow[]; totalDebit: string; totalCredit: string }> {
  const lines = await client.journalEntryLine.findMany({
    where: {
      entry: {
        status: { in: ["POSTED", "REVERSED"] },
        date: { gte: from, lte: to },
      },
    },
    select: {
      debit: true,
      credit: true,
      account: { select: { id: true, accountNumber: true, name: true, type: true } },
    },
  });
  const map = new Map<string, TrialBalanceRow & { debitD: Prisma.Decimal; creditD: Prisma.Decimal }>();
  for (const line of lines) {
    const account = line.account;
    const row =
      map.get(account.id) ??
      {
        accountId: account.id,
        accountNumber: account.accountNumber,
        accountName: account.name,
        accountType: account.type,
        debit: "0.00",
        credit: "0.00",
        balance: "0.00",
        debitD: new Prisma.Decimal(0),
        creditD: new Prisma.Decimal(0),
      };
    row.debitD = row.debitD.add(toDecimal(line.debit));
    row.creditD = row.creditD.add(toDecimal(line.credit));
    map.set(account.id, row);
  }
  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);
  const rows = [...map.values()]
    .map((row) => {
      totalDebit = totalDebit.add(row.debitD);
      totalCredit = totalCredit.add(row.creditD);
      return {
        accountId: row.accountId,
        accountNumber: row.accountNumber,
        accountName: row.accountName,
        accountType: row.accountType,
        debit: roundMoney(row.debitD).toFixed(2),
        credit: roundMoney(row.creditD).toFixed(2),
        balance: roundMoney(row.debitD.sub(row.creditD)).toFixed(2),
      };
    })
    .sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));
  return {
    rows,
    totalDebit: roundMoney(totalDebit).toFixed(2),
    totalCredit: roundMoney(totalCredit).toFixed(2),
  };
}

export async function getLedgerDashboard() {
  await ensureLedgerDefaults();
  const year = new Date().getUTCFullYear();
  const fiscalYear = await prisma.fiscalYear.findUnique({ where: { year } });
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year, 11, 31));
  const [accountsCount, entriesCount, trialBalance, unmatchedBank, recentEntries] =
    await Promise.all([
      prisma.ledgerAccount.count(),
      prisma.journalEntry.count({ where: { fiscalYear: { year } } }),
      getTrialBalance(from, to),
      prisma.bankTransaction.count({ where: { status: "UNMATCHED" } }),
      prisma.journalEntry.findMany({
        orderBy: [{ date: "desc" }, { entryNumber: "desc" }],
        take: 8,
        include: { lines: { select: { debit: true, credit: true } } },
      }),
    ]);
  return {
    year,
    fiscalYear,
    accountsCount,
    entriesCount,
    unmatchedBank,
    trialBalance,
    recentEntries: recentEntries.map((entry) => ({
      id: entry.id,
      entryNumber: entry.entryNumber,
      date: entry.date,
      type: entry.type,
      status: entry.status,
      description: entry.description,
      total: roundMoney(
        entry.lines.reduce((sum, line) => sum.add(toDecimal(line.debit)), new Prisma.Decimal(0)),
      ).toFixed(2),
    })),
  };
}

// ---------------------------------------------------------------------------
// Bankavstemming
// ---------------------------------------------------------------------------

export async function listBankAccounts(client: LedgerClient = prisma) {
  await ensureLedgerDefaults(client);
  return client.bankAccount.findMany({
    include: { ledgerAccount: { select: { id: true, accountNumber: true, name: true } } },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });
}

export async function createBankAccount(
  actor: ServiceActor,
  input: { name?: unknown; accountNumber?: unknown; ledgerAccountNumber?: unknown; currency?: unknown },
): Promise<ServiceResult<{ id: string }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const name = text(input.name, 120);
  if (name.length < 2) return fail("invalid", { ledgerError: "missingName" });
  const accountNumber = text(input.accountNumber, 40) || null;
  const ledgerNumber = text(input.ledgerAccountNumber, 20) || ACCOUNTS.BANK;
  const currency = (text(input.currency, 3) || "NOK").toUpperCase();

  return prisma.$transaction(async (tx) => {
    const ledgerAccount = await tx.ledgerAccount.findUnique({
      where: { accountNumber: ledgerNumber },
      select: { id: true },
    });
    if (!ledgerAccount) return fail("invalid", { ledgerError: "accountNotFound" });
    const created = await tx.bankAccount.create({
      data: {
        name,
        accountNumber,
        ledgerAccountId: ledgerAccount.id,
        currency,
      },
      select: { id: true },
    });
    await audit(tx, {
      entityType: "BankAccount",
      entityId: created.id,
      action: `Opprettet bankkonto ${name}`,
      actor: toAuditActor(actor),
      actionCode: "ledger.bankAccount.created",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { name, accountNumber, ledgerAccountNumber: ledgerNumber, currency },
    });
    return ok({ id: created.id });
  });
}

export type BankTransactionFilters = {
  bankAccountId?: unknown;
  status?: unknown;
  from?: unknown;
  to?: unknown;
  page?: number;
  pageSize?: number;
};

export async function listBankTransactions(
  actor: ServiceActor,
  filters: BankTransactionFilters = {},
) {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireView(actor);
  if (denied) return denied;
  const page = Math.max(1, Math.trunc(filters.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.trunc(filters.pageSize ?? 100)));
  const where: Prisma.BankTransactionWhereInput = {};
  const bankAccountId = text(filters.bankAccountId, 120);
  if (bankAccountId) where.bankAccountId = bankAccountId;
  const status = text(filters.status, 20).toUpperCase();
  if (status === "UNMATCHED" || status === "MATCHED" || status === "IGNORED") {
    where.status = status;
  }
  const from = normalizeLedgerDate(filters.from);
  const to = normalizeLedgerDate(filters.to);
  if (from || to) {
    where.transactionDate = {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    };
  }
  const [transactions, total] = await Promise.all([
    prisma.bankTransaction.findMany({
      where,
      include: { bankAccount: { select: { id: true, name: true, accountNumber: true } } },
      orderBy: [{ transactionDate: "desc" }, { importedAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.bankTransaction.count({ where }),
  ]);
  return ok({ transactions, total, page, pageSize });
}

export async function importBankTransactions(
  actor: ServiceActor,
  input: { bankAccountId?: unknown; text?: unknown; format?: unknown; fallbackDate?: unknown },
): Promise<ServiceResult<{ imported: number; skipped: number; total: number; errors: string[] }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const bankAccountId = text(input.bankAccountId, 120);
  if (!bankAccountId) return fail("invalid", { ledgerError: "missingBankAccount" });
  const content = String(input.text ?? "");
  if (!content.trim()) return fail("invalid", { ledgerError: "emptyImport" });
  const formatValue = text(input.format, 10).toLowerCase();
  const format = formatValue === "csv" || formatValue === "ocr" ? formatValue : "auto";
  const fallbackDate = normalizeLedgerDate(input.fallbackDate) ?? todayUtc();
  const parsed = parseBankImport(content, { format, fallbackDate });
  if (parsed.rows.length === 0) {
    return fail("invalid", { ledgerError: "noRows", errors: parsed.errors.slice(0, 10) });
  }

  return prisma.$transaction(async (tx) => {
    const bankAccount = await tx.bankAccount.findUnique({ where: { id: bankAccountId } });
    if (!bankAccount) return fail("not_found");
    let imported = 0;
    let skipped = 0;
    for (const row of parsed.rows) {
      const duplicate = await tx.bankTransaction.findFirst({
        where: {
          bankAccountId,
          transactionDate: row.transactionDate,
          amount: row.amount,
          description: row.description,
          ...(row.reference ? { reference: row.reference } : {}),
        },
        select: { id: true },
      });
      if (duplicate) {
        skipped += 1;
        continue;
      }
      await tx.bankTransaction.create({
        data: {
          bankAccountId,
          transactionDate: row.transactionDate,
          valueDate: row.valueDate,
          description: row.description,
          reference: row.reference,
          kid: row.kid,
          amount: row.amount,
          currency: row.currency,
          status: "UNMATCHED",
          rawJson: JSON.stringify({ ...row.raw, kid: row.kid, amount: row.amount.toFixed(2) }),
        },
      });
      imported += 1;
    }
    await audit(tx, {
      entityType: "BankAccount",
      entityId: bankAccountId,
      action: `Importerte ${imported} banktransaksjoner`,
      actor: toAuditActor(actor),
      actionCode: "ledger.bank.imported",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        bankAccountId,
        imported,
        skipped,
        total: parsed.rows.length,
        errors: parsed.errors.length,
      },
    });
    return ok({ imported, skipped, total: parsed.rows.length, errors: parsed.errors });
  });
}

export type MatchBankInput = {
  mode?: unknown;
  invoiceId?: unknown;
  entryId?: unknown;
  note?: unknown;
  reason?: unknown;
};

export async function matchBankTransaction(
  actor: ServiceActor,
  transactionId: string,
  input: MatchBankInput = {},
  client: LedgerClient = prisma,
): Promise<
  ServiceResult<{
    transactionId: string;
    status: string;
    invoiceId: string | null;
    paymentId: string | null;
    entryId: string | null;
    reason: string | null;
  }>
> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const cleanId = text(transactionId, 120);
  if (!cleanId) return fail("not_found");
  const mode = text(input.mode, 20).toLowerCase() || "auto";
  const note = text(input.note, 500) || null;
  const requestedInvoiceId = text(input.invoiceId, 120) || null;
  const requestedEntryId = text(input.entryId, 120) || null;

  return withLedgerTx(client, async (tx) => {
    const transaction = await tx.bankTransaction.findUnique({
      where: { id: cleanId },
      include: {
        bankAccount: { include: { ledgerAccount: { select: { accountNumber: true } } } },
      },
    });
    if (!transaction) return fail("not_found");
    if (transaction.status !== "UNMATCHED") {
      return fail("conflict", { ledgerError: "transactionAlreadyHandled" });
    }

    if (mode === "ignore") {
      const updated = await tx.bankTransaction.update({
        where: { id: transaction.id },
        data: { status: "IGNORED", note },
      });
      await audit(tx, {
        entityType: "BankTransaction",
        entityId: transaction.id,
        action: `Ignorerte banktransaksjon ${transaction.description}`.slice(0, 200),
        actor: toAuditActor(actor),
        actionCode: "ledger.bank.ignored",
        retentionClass: "ACCOUNTING_5Y",
        metadata: { amount: transaction.amount.toString(), ...(note ? { note } : {}) },
      });
      return ok({
        transactionId: updated.id,
        status: updated.status,
        invoiceId: null,
        paymentId: null,
        entryId: null,
        reason: "ignored",
      });
    }

    if (mode === "manual") {
      let matchedEntryId: string | null = null;
      if (requestedEntryId) {
        const entry = await tx.journalEntry.findUnique({
          where: { id: requestedEntryId },
          select: { id: true },
        });
        if (!entry) return fail("invalid", { ledgerError: "entryNotFound" });
        matchedEntryId = entry.id;
      }
      const updated = await tx.bankTransaction.update({
        where: { id: transaction.id },
        data: {
          status: "MATCHED",
          note: note ?? "Manuell avstemming",
          matchedEntryId,
        },
      });
      await audit(tx, {
        entityType: "BankTransaction",
        entityId: transaction.id,
        action: `Avstemte banktransaksjon manuelt: ${transaction.description}`.slice(0, 200),
        actor: toAuditActor(actor),
        actionCode: "ledger.bank.manualMatch",
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          amount: transaction.amount.toString(),
          matchedEntryId,
          ...(note ? { note } : {}),
        },
      });
      return ok({
        transactionId: updated.id,
        status: updated.status,
        invoiceId: null,
        paymentId: null,
        entryId: matchedEntryId,
        reason: "manual",
      });
    }

    // Auto eller eksplisitt faktura.
    let invoice: {
      id: string;
      invoiceNumber: string | null;
      status: string;
      total: Prisma.Decimal;
      paidTotal: Prisma.Decimal;
      creditedTotal: Prisma.Decimal;
      dueDate: Date | null;
      issueDate: Date | null;
      kid: string | null;
    } | null = null;
    let matchReason: string | null = null;

    if (requestedInvoiceId) {
      invoice = await tx.invoice.findUnique({
        where: { id: requestedInvoiceId },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          total: true,
          paidTotal: true,
          creditedTotal: true,
          dueDate: true,
          issueDate: true,
          kid: true,
        },
      });
      if (!invoice) return fail("not_found");
      matchReason = "manualInvoice";
    } else {
      const select = {
        id: true,
        invoiceNumber: true,
        status: true,
        total: true,
        paidTotal: true,
        creditedTotal: true,
        dueDate: true,
        issueDate: true,
        kid: true,
      } as const;
      if (transaction.kid) {
        const byKid = await tx.invoice.findFirst({
          where: { kid: transaction.kid },
          select,
        });
        if (byKid) {
          invoice = byKid;
          matchReason = "kid";
        }
      }
      if (!invoice && transaction.reference) {
        const byReference = await tx.invoice.findFirst({
          where: { invoiceNumber: transaction.reference.trim() },
          select,
        });
        if (byReference) {
          invoice = byReference;
          matchReason = "reference";
        }
      }
      if (!invoice) {
        const candidates = await tx.invoice.findMany({
          where: { status: { in: ["SENT", "PARTIALLY_PAID", "OVERDUE"] } },
          select,
          orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }],
          take: 100,
        });
        const chosen = chooseInvoiceMatch(transaction, candidates as MatchableInvoice[]);
        if (chosen) {
          invoice = candidates.find((candidate) => candidate.id === chosen.invoiceId) ?? null;
          matchReason = chosen.reason;
        }
      }
    }

    if (!invoice) return fail("not_found", { ledgerError: "noInvoiceMatch" });

    if (!["SENT", "PARTIALLY_PAID", "OVERDUE"].includes(invoice.status)) {
      return fail("conflict", { ledgerError: "invoiceNotPayable", invoiceId: invoice.id });
    }
    const amount = roundMoney(toDecimal(transaction.amount, 0));
    if (amount.lte(0)) {
      return fail("invalid", { ledgerError: "nonPositiveAmount" });
    }
    const moneyState: InvoiceMoneyState = {
      total: invoice.total,
      paidTotal: invoice.paidTotal,
      creditedTotal: invoice.creditedTotal,
      dueDate: invoice.dueDate,
      issueDate: invoice.issueDate,
    };
    const outstanding = payableAmount(moneyState);
    if (amount.gt(outstanding)) {
      return fail("conflict", {
        ledgerError: "amountTooHigh",
        invoiceId: invoice.id,
        outstanding: outstanding.toFixed(2),
      });
    }

    const payment = await tx.payment.create({
      data: {
        invoiceId: invoice.id,
        amount,
        paidAt: transaction.transactionDate,
        method: "BANK_TRANSFER",
        reference: transaction.kid ?? transaction.reference ?? transaction.description.slice(0, 100),
        note: `Bankavstemming ${transaction.id}`,
        idempotencyKey: `bank:${transaction.id}`,
        createdById: actor.id,
      },
      select: { id: true },
    });

    const paidTotal = roundMoney(invoice.paidTotal.add(amount));
    const outstandingAfter = roundMoney(invoice.total.sub(paidTotal).sub(invoice.creditedTotal));
    const nextStatus = deriveInvoiceStatus(
      {
        total: invoice.total,
        paidTotal,
        creditedTotal: invoice.creditedTotal,
        dueDate: invoice.dueDate,
        issueDate: invoice.issueDate,
      },
      invoice.status,
      transaction.transactionDate,
    );
    await tx.invoice.update({
      where: { id: invoice.id },
      data: {
        paidTotal,
        outstanding: outstandingAfter.isNegative() ? new Prisma.Decimal(0) : outstandingAfter,
        status: nextStatus,
        paidAt: nextStatus === "PAID" ? new Date() : null,
      },
    });

    const bankAccountNumber =
      transaction.bankAccount?.ledgerAccount?.accountNumber ?? ACCOUNTS.BANK;
    const entryResult = await createJournalEntry(
      actor,
      {
        date: transaction.transactionDate,
        description: `Betaling faktura ${invoice.invoiceNumber ?? invoice.id}`,
        type: "PAYMENT",
        sourceType: "Payment",
        sourceId: payment.id,
        sourceReference: invoice.invoiceNumber ?? transaction.id,
        lines: [
          {
            accountNumber: bankAccountNumber,
            debit: amount,
            description: transaction.description,
          },
          {
            accountNumber: ACCOUNTS.RECEIVABLES,
            credit: amount,
            description: invoice.invoiceNumber ?? invoice.id,
          },
        ],
      },
      tx,
    );
    if (!entryResult.ok) return entryResult;

    const updated = await tx.bankTransaction.update({
      where: { id: transaction.id },
      data: {
        status: "MATCHED",
        matchedInvoiceId: invoice.id,
        matchedPaymentId: payment.id,
        matchedEntryId: entryResult.data.entry.id,
        note: note ?? `Matchet ${matchReason ?? "auto"}`,
      },
    });

    await audit(tx, {
      entityType: "BankTransaction",
      entityId: transaction.id,
      action: `Matchet banktransaksjon mot faktura ${invoice.invoiceNumber ?? invoice.id}`.slice(0, 200),
      actor: toAuditActor(actor),
      actionCode: "ledger.bank.matched",
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        invoiceId: invoice.id,
        paymentId: payment.id,
        entryId: entryResult.data.entry.id,
        amount: amount.toFixed(2),
        reason: matchReason,
      },
    });

    return ok({
      transactionId: updated.id,
      status: updated.status,
      invoiceId: invoice.id,
      paymentId: payment.id,
      entryId: entryResult.data.entry.id,
      reason: matchReason,
    });
  });
}

export async function ignoreBankTransaction(
  actor: ServiceActor,
  transactionId: string,
  note?: string,
): Promise<ServiceResult<{ transactionId: string; status: string; invoiceId: null; paymentId: null; entryId: null; reason: string }>> {
  const result = await matchBankTransaction(actor, transactionId, { mode: "ignore", note });
  if (!result.ok) return result;
  return ok({
    transactionId: result.data.transactionId,
    status: result.data.status,
    invoiceId: null,
    paymentId: null,
    entryId: null,
    reason: "ignored",
  });
}

export async function autoMatchBankTransactions(
  actor: ServiceActor,
  bankAccountId?: string,
): Promise<ServiceResult<{ matched: number; failed: number; remaining: number }>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireManage(actor);
  if (denied) return denied;
  const where: Prisma.BankTransactionWhereInput = { status: "UNMATCHED" };
  if (bankAccountId) where.bankAccountId = bankAccountId;
  const transactions = await prisma.bankTransaction.findMany({
    where,
    select: { id: true },
    orderBy: [{ transactionDate: "asc" }, { importedAt: "asc" }],
    take: 500,
  });
  let matched = 0;
  let failed = 0;
  for (const transaction of transactions) {
    const result = await matchBankTransaction(actor, transaction.id, { mode: "auto" });
    if (result.ok) matched += 1;
    else failed += 1;
  }
  const remaining = await prisma.bankTransaction.count({ where });
  return ok({ matched, failed, remaining });
}

// ---------------------------------------------------------------------------
// MVA-melding
// ---------------------------------------------------------------------------

export type VatReturnQuery = {
  year?: unknown;
  term?: unknown;
  from?: unknown;
  to?: unknown;
};

export function resolveVatPeriod(query: VatReturnQuery):
  | { ok: true; year: number; term: number; from: Date; to: Date }
  | { ok: false; error: string } {
  const term = parseVatTerm(query.term);
  const yearNumber = Number(query.year);
  if (term && Number.isInteger(yearNumber) && yearNumber >= 2000 && yearNumber <= 2200) {
    const range = vatTermRange(yearNumber, term);
    return { ok: true, year: yearNumber, term, ...range };
  }
  const from = normalizeLedgerDate(query.from);
  const to = normalizeLedgerDate(query.to);
  if (from && to && from.getTime() <= to.getTime()) {
    return { ok: true, year: to.getUTCFullYear(), term: 0, from, to };
  }
  return { ok: false, error: "invalidPeriod" };
}

export async function getVatReturn(
  actor: ServiceActor,
  query: VatReturnQuery,
): Promise<ServiceResult<VatReturnReport>> {
  await assertModule(ACCOUNTING_MODULE);
  const denied = requireView(actor);
  if (denied) return denied;
  const period = resolveVatPeriod(query);
  if (!period.ok) return fail("invalid", { ledgerError: period.error });

  const entries = await prisma.journalEntry.findMany({
    where: {
      status: "POSTED",
      date: { gte: period.from, lte: period.to },
      type: { notIn: ["VAT_SETTLEMENT", "CLOSING"] },
    },
    select: {
      id: true,
      entryNumber: true,
      date: true,
      type: true,
      status: true,
      lines: {
        select: {
          debit: true,
          credit: true,
          vatRate: true,
          account: { select: { accountNumber: true, name: true, type: true } },
        },
      },
    },
    orderBy: [{ date: "asc" }, { entryNumber: "asc" }],
  });

  const source: VatSourceEntry[] = entries.map((entry) => ({
    id: entry.id,
    entryNumber: entry.entryNumber,
    date: entry.date,
    type: entry.type,
    status: entry.status,
    lines: entry.lines.map((line) => ({
      accountNumber: line.account.accountNumber,
      accountName: line.account.name,
      accountType: line.account.type,
      debit: line.debit,
      credit: line.credit,
      vatRate: line.vatRate,
    })),
  }));

  const report = buildVatReturn({
    year: period.year,
    term: period.term,
    from: period.from,
    to: period.to,
    entries: source,
  });
  return ok(report);
}

export async function exportVatReturnCsv(
  actor: ServiceActor,
  query: VatReturnQuery,
): Promise<ServiceResult<{ csv: string; filename: string; report: VatReturnReport }>> {
  const result = await getVatReturn(actor, query);
  if (!result.ok) return result;
  const report = result.data;
  const termLabel = report.term > 0 ? `termin-${report.term}` : `${report.from}_${report.to}`;
  return ok({
    csv: vatReportToCsv(report),
    filename: `mva-melding-${report.year}-${termLabel}.csv`,
    report,
  });
}

// ---------------------------------------------------------------------------
// Revisjonspakke
// ---------------------------------------------------------------------------

export type AuditPackageInput = {
  year?: unknown;
  from?: unknown;
  to?: unknown;
  format?: unknown;
  type?: unknown;
};

export async function buildAuditPackageData(
  actor: ServiceActor,
  input: AuditPackageInput,
): Promise<ServiceResult<AuditPackageData>> {
  const denied = requireView(actor);
  if (denied) return denied;

  let from: Date | null = normalizeLedgerDate(input.from);
  let to: Date | null = normalizeLedgerDate(input.to);
  const yearNumber = Number(input.year);
  if ((!from || !to) && Number.isInteger(yearNumber) && yearNumber >= 2000 && yearNumber <= 2200) {
    from = new Date(Date.UTC(yearNumber, 0, 1));
    to = new Date(Date.UTC(yearNumber, 11, 31));
  }
  if (!from || !to) {
    const current = new Date().getUTCFullYear();
    from = new Date(Date.UTC(current, 0, 1));
    to = new Date(Date.UTC(current, 11, 31));
  }
  if (from.getTime() > to.getTime()) {
    return fail("invalid", { ledgerError: "invalidPeriod" });
  }

  const [entries, accounts, bankTransactions, invoices, creditNotes, auditLog] =
    await Promise.all([
      prisma.journalEntry.findMany({
        where: { status: { not: "DRAFT" }, date: { gte: from, lte: to } },
        include: {
          lines: {
            orderBy: { sortOrder: "asc" },
            include: { account: { select: { accountNumber: true, name: true, type: true } } },
          },
        },
        orderBy: [{ date: "asc" }, { entryNumber: "asc" }],
      }),
      prisma.ledgerAccount.findMany({ orderBy: { accountNumber: "asc" } }),
      prisma.bankTransaction.findMany({
        where: { transactionDate: { gte: from, lte: to } },
        include: { bankAccount: { select: { name: true, accountNumber: true } } },
        orderBy: [{ transactionDate: "asc" }, { importedAt: "asc" }],
      }),
      prisma.invoice.findMany({
        where: {
          OR: [
            { issueDate: { gte: from, lte: to } },
            { issueDate: null, createdAt: { gte: from, lte: new Date(to.getTime() + 86_400_000 - 1) } },
          ],
        },
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          issueDate: true,
          dueDate: true,
          currency: true,
          subtotal: true,
          vatTotal: true,
          total: true,
          paidTotal: true,
          creditedTotal: true,
          outstanding: true,
          kid: true,
          customer: { select: { name: true, orgNumber: true } },
        },
        orderBy: [{ issueDate: "asc" }, { createdAt: "asc" }],
      }),
      prisma.creditNote.findMany({
        where: { issuedAt: { gte: from, lte: to } },
        select: {
          id: true,
          creditNoteNumber: true,
          issuedAt: true,
          currency: true,
          amount: true,
          vatAmount: true,
          total: true,
          reason: true,
          invoice: {
            select: {
              invoiceNumber: true,
              customer: { select: { name: true } },
            },
          },
        },
        orderBy: [{ issuedAt: "asc" }, { createdAt: "asc" }],
      }),
      prisma.auditLog.findMany({
        where: {
          createdAt: {
            gte: from,
            lte: new Date(to.getTime() + 86_400_000 - 1),
          },
        },
        orderBy: [{ seq: "asc" }],
        take: 10_000,
        select: {
          id: true,
          seq: true,
          createdAt: true,
          entityType: true,
          entityId: true,
          action: true,
          actionCode: true,
          userName: true,
          actorId: true,
          metadata: true,
        },
      }),
    ]);

  // MVA per termin for hele kalenderåret når perioden dekker et helt år,
  // ellers én samlet rapport for den valgte perioden.
  const wholeYear =
    from.getUTCMonth() === 0 &&
    from.getUTCDate() === 1 &&
    to.getUTCMonth() === 11 &&
    to.getUTCDate() === 31 &&
    from.getUTCFullYear() === to.getUTCFullYear();
  const vatReports: VatReturnReport[] = [];
  if (wholeYear) {
    const year = from.getUTCFullYear();
    for (let term = 1; term <= 6; term += 1) {
      const range = vatTermRange(year, term as 1 | 2 | 3 | 4 | 5 | 6);
      const result = await getVatReturn(actor, { year, term });
      if (result.ok) vatReports.push(result.data);
      else {
        // Tom termin skal fortsatt med i pakken med nuller.
        vatReports.push(
          buildVatReturn({
            year,
            term,
            from: range.from,
            to: range.to,
            entries: [],
          }),
        );
      }
    }
  } else {
    const result = await getVatReturn(actor, {
      from: toDateOnly(from),
      to: toDateOnly(to),
    });
    if (result.ok) vatReports.push(result.data);
  }

  return ok({
    from: toDateOnly(from),
    to: toDateOnly(to),
    generatedAt: new Date().toISOString(),
    generatedBy: actor.name || actor.email || null,
    entries: entries.map((entry) => ({
      entryNumber: entry.entryNumber,
      date: toDateOnly(entry.date),
      description: entry.description,
      type: entry.type,
      status: entry.status,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      sourceReference: entry.sourceReference,
      reversalOfId: entry.reversalOfId,
      createdByName: entry.createdByName,
      postedAt: isoDateTime(entry.postedAt),
      lines: entry.lines.map((line) => ({
        accountNumber: line.account.accountNumber,
        accountName: line.account.name,
        accountType: line.account.type,
        description: line.description,
        debit: decimalString(line.debit),
        credit: decimalString(line.credit),
        vatRate: line.vatRate === null ? null : decimalString(line.vatRate),
        taxRateId: line.taxRateId,
      })),
    })),
    accounts: accounts.map((account) => ({
      accountNumber: account.accountNumber,
      name: account.name,
      type: account.type,
      isActive: account.isActive,
    })),
    vatReports,
    bankTransactions: bankTransactions.map((tx) => ({
      id: tx.id,
      transactionDate: toDateOnly(tx.transactionDate),
      valueDate: isoDate(tx.valueDate),
      bankAccount:
        tx.bankAccount.accountNumber ?? tx.bankAccount.name ?? tx.bankAccountId,
      description: tx.description,
      reference: tx.reference,
      kid: tx.kid,
      amount: decimalString(tx.amount),
      currency: tx.currency,
      status: tx.status,
      matchedInvoiceId: tx.matchedInvoiceId,
      matchedPaymentId: tx.matchedPaymentId,
      matchedEntryId: tx.matchedEntryId,
      note: tx.note,
    })),
    invoices: invoices.map((invoice) => ({
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      issueDate: isoDate(invoice.issueDate),
      dueDate: isoDate(invoice.dueDate),
      customerName: invoice.customer.name,
      customerOrgNumber: invoice.customer.orgNumber,
      currency: invoice.currency,
      subtotal: decimalString(invoice.subtotal),
      vatTotal: decimalString(invoice.vatTotal),
      total: decimalString(invoice.total),
      paidTotal: decimalString(invoice.paidTotal),
      creditedTotal: decimalString(invoice.creditedTotal),
      outstanding: decimalString(invoice.outstanding),
      kid: invoice.kid,
    })),
    creditNotes: creditNotes.map((note) => ({
      id: note.id,
      creditNoteNumber: note.creditNoteNumber,
      invoiceNumber: note.invoice.invoiceNumber,
      customerName: note.invoice.customer.name,
      issuedAt: toDateOnly(note.issuedAt),
      currency: note.currency,
      amount: decimalString(note.amount),
      vatAmount: decimalString(note.vatAmount),
      total: decimalString(note.total),
      reason: note.reason,
    })),
    auditLog: auditLog.map((row) => ({
      id: row.id,
      seq: row.seq,
      createdAt: row.createdAt.toISOString(),
      entityType: row.entityType,
      entityId: row.entityId,
      action: row.action,
      actionCode: row.actionCode,
      userName: row.userName,
      actorId: row.actorId,
      metadata: row.metadata ?? null,
    })),
  });
}

export type AuditPackageExport = {
  format: "zip" | "json" | "csv";
  filename: string;
  contentType: string;
  body: Buffer | string;
  counts: AuditPackageData["entries"] extends readonly unknown[] ? Record<string, number> : never;
  manifest: ReturnType<typeof buildAuditPackageManifest>;
};

export async function exportAuditPackage(
  actor: ServiceActor,
  input: AuditPackageInput,
): Promise<ServiceResult<AuditPackageExport>> {
  await assertModule(ACCOUNTING_MODULE);
  const dataResult = await buildAuditPackageData(actor, input);
  if (!dataResult.ok) return dataResult;
  const data = dataResult.data;
  const formatValue = text(input.format, 10).toLowerCase();
  const format: "zip" | "json" | "csv" =
    formatValue === "json" ? "json" : formatValue === "csv" ? "csv" : "zip";
  const manifest = buildAuditPackageManifest(data);
  const range = `${data.from}_${data.to}`;

  let filename: string;
  let contentType: string;
  let body: Buffer | string;
  if (format === "json") {
    filename = `revisjonspakke-${range}.json`;
    contentType = "application/json; charset=utf-8";
    body = buildAuditPackageJson(data);
  } else if (format === "csv") {
    const typeValue = text(input.type, 40).toLowerCase() as AuditPackageCsvType;
    const csvType = (AUDIT_PACKAGE_CSV_TYPES as readonly string[]).includes(typeValue)
      ? typeValue
      : "hovedbok";
    filename = `revisjonspakke-${range}-${csvType}.csv`;
    contentType = "text/csv; charset=utf-8";
    body = buildAuditPackageCsv(data, csvType);
  } else {
    filename = `revisjonspakke-${range}.zip`;
    contentType = "application/zip";
    body = buildAuditPackageZip(data);
  }

  try {
    await auditStandalone({
      entityType: "JournalEntry",
      entityId: "revisjonspakke",
      action: `Eksporterte revisjonspakke ${data.from}–${data.to} (${format.toUpperCase()})`,
      actor: toAuditActor(actor),
      actionCode: "ledger.auditPackage.exported",
      retentionClass: "ACCOUNTING_5Y",
      metadata: { format, from: data.from, to: data.to, counts: manifest.counts },
      context: await auditRequestContext(),
    });
  } catch {
    // Eksporten er lesende; en loggfeil skal ikke stoppe nedlastingen.
  }

  return ok({
    format,
    filename,
    contentType,
    body,
    counts: manifest.counts as unknown as Record<string, number>,
    manifest,
  });
}

// Re-eksport for bokføringsfunksjonene uten å skape en sirkulær import.
export { groupVatFromLines, toNok };
