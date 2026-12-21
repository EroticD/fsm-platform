// i18n-ignore-file: testhjelper for regnskapstester.
import { Prisma } from "@prisma/client";

/**
 * Liten in-memory Prisma-lignende klient for enhetstester av regnskaps-
 * tjenestene. Den dekker bare metodene tjenestene bruker, slik at testene
 * kjører uten database og uten å mokke hver enkelt spørring.
 */

type Row = Record<string, any>;

export type LedgerFake = {
  state: {
    accounts: Row[];
    fiscalYears: Row[];
    entries: Row[];
    entryLines: Row[];
    bankAccounts: Row[];
    bankTransactions: Row[];
    invoices: Row[];
    invoiceLines: Row[];
    creditNotes: Row[];
    creditNoteLines: Row[];
    payments: Row[];
    refunds: Row[];
    seq: number;
  };
  client: Row;
};

function matchesEntry(entry: Row, where: Row | undefined, state: { fiscalYears: Row[] }): boolean {
  if (!where) return true;
  if (where.id && entry.id !== where.id) return false;
  if (where.entryNumber) {
    if (typeof where.entryNumber === "string" && entry.entryNumber !== where.entryNumber) return false;
    if (where.entryNumber.startsWith && !entry.entryNumber.startsWith(where.entryNumber.startsWith)) {
      return false;
    }
  }
  if (where.sourceType !== undefined && entry.sourceType !== where.sourceType) return false;
  if (where.sourceId !== undefined && entry.sourceId !== where.sourceId) return false;
  if (where.type !== undefined) {
    if (typeof where.type === "string" && entry.type !== where.type) return false;
    if (where.type?.not && entry.type === where.type.not) return false;
    if (where.type?.notIn && where.type.notIn.includes(entry.type)) return false;
  }
  if (where.status !== undefined) {
    if (typeof where.status === "string" && entry.status !== where.status) return false;
    if (where.status?.not && entry.status === where.status.not) return false;
    if (where.status?.in && !where.status.in.includes(entry.status)) return false;
  }
  if (where.reversalOfId && entry.reversalOfId !== where.reversalOfId) return false;
  if (where.fiscalYearId && entry.fiscalYearId !== where.fiscalYearId) return false;
  if (where.fiscalYear?.year) {
    const fiscalYear = state.fiscalYears.find((row) => row.id === entry.fiscalYearId);
    if (fiscalYear?.year !== where.fiscalYear.year) return false;
  }
  if (where.date) {
    const time = new Date(entry.date).getTime();
    if (where.date.gte && time < new Date(where.date.gte).getTime()) return false;
    if (where.date.lte && time > new Date(where.date.lte).getTime()) return false;
  }
  return true;
}

export function createLedgerFake(): LedgerFake {
  const state: LedgerFake["state"] = {
    accounts: [],
    fiscalYears: [],
    entries: [],
    entryLines: [],
    bankAccounts: [],
    bankTransactions: [],
    invoices: [],
    invoiceLines: [],
    creditNotes: [],
    creditNoteLines: [],
    payments: [],
    refunds: [],
    seq: 0,
  };
  const nextId = (prefix: string) => `${prefix}-${(state.seq += 1)}`;
  const accountById = (id: string) => state.accounts.find((account) => account.id === id);
  const fiscalYearById = (id: string) => state.fiscalYears.find((fy) => fy.id === id);

  const withEntryLines = (entry: Row, include?: Row) => {
    const lines = state.entryLines
      .filter((line) => line.entryId === entry.id)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((line) => {
        const account = accountById(line.accountId);
        return include?.lines?.include?.account
          ? { ...line, account }
          : { ...line, ...(include?.lines?.include ? { account } : {}) };
      });
    const result: Row = { ...entry, ...(include?.lines ? { lines } : {}) };
    if (include?.fiscalYear) result.fiscalYear = fiscalYearById(entry.fiscalYearId);
    return result;
  };

  const withInvoiceLines = (invoice: Row, include?: Row) => {
    if (!include?.lines) return { ...invoice };
    return {
      ...invoice,
      lines: state.invoiceLines
        .filter((line) => line.invoiceId === invoice.id)
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    };
  };

  const client: Row = {
    ledgerAccount: {
      createMany: async ({ data, skipDuplicates }: Row) => {
        let count = 0;
        for (const row of data as Row[]) {
          if (state.accounts.some((account) => account.accountNumber === row.accountNumber)) {
            if (!skipDuplicates) throw new Error("duplicate account");
            continue;
          }
          state.accounts.push({
            id: nextId("acc"),
            isActive: true,
            sortOrder: Number(row.accountNumber),
            createdAt: new Date(),
            updatedAt: new Date(),
            ...row,
          });
          count += 1;
        }
        return { count };
      },
      findUnique: async ({ where }: Row) => {
        if (where.accountNumber) {
          return state.accounts.find((account) => account.accountNumber === where.accountNumber) ?? null;
        }
        if (where.id) return accountById(where.id) ?? null;
        return null;
      },
      findMany: async ({ where }: Row = {}) => {
        let rows = [...state.accounts];
        if (where?.OR) {
          const numbers = where.OR.flatMap((clause: Row) => clause.accountNumber?.in ?? []);
          const ids = where.OR.flatMap((clause: Row) => clause.id?.in ?? []);
          rows = rows.filter((account) => numbers.includes(account.accountNumber) || ids.includes(account.id));
        }
        return rows.sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));
      },
      count: async () => state.accounts.length,
      update: async ({ where, data }: Row) => {
        const account = accountById(where.id);
        if (!account) throw new Error("account not found");
        Object.assign(account, data);
        return { ...account };
      },
      create: async ({ data }: Row) => {
        const account = {
          id: nextId("acc"),
          isActive: true,
          sortOrder: Number(data.accountNumber),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.accounts.push(account);
        return { ...account };
      },
    },
    fiscalYear: {
      findUnique: async ({ where }: Row) => {
        if (where.year !== undefined) {
          return state.fiscalYears.find((fy) => fy.year === where.year) ?? null;
        }
        return fiscalYearById(where.id) ?? null;
      },
      findMany: async () =>
        [...state.fiscalYears].sort((a, b) => b.year - a.year),
      create: async ({ data }: Row) => {
        const fy = {
          id: nextId("fy"),
          status: "OPEN",
          closedAt: null,
          closedById: null,
          closedByName: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.fiscalYears.push(fy);
        return { ...fy };
      },
      update: async ({ where, data }: Row) => {
        const fy = fiscalYearById(where.id);
        if (!fy) throw new Error("fiscal year not found");
        Object.assign(fy, data);
        return { ...fy };
      },
    },
    journalEntry: {
      findFirst: async ({ where, include }: Row) => {
        const entry = state.entries.find((row) => matchesEntry(row, where, state));
        return entry ? withEntryLines(entry, include) : null;
      },
      findMany: async ({ where, include, select, skip, take }: Row = {}) => {
        let rows = state.entries.filter((row) => matchesEntry(row, where, state));
        rows = rows.sort((a, b) => {
          const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
          if (dateDiff !== 0) return dateDiff;
          return a.entryNumber.localeCompare(b.entryNumber);
        });
        if (skip) rows = rows.slice(skip);
        if (take) rows = rows.slice(0, take);
        const effectiveInclude =
          include ?? (select?.lines ? { lines: { include: { account: true } } } : undefined);
        return rows.map((row) => withEntryLines(row, effectiveInclude));
      },
      findUnique: async ({ where, include }: Row) => {
        const entry = state.entries.find((row) => row.id === where.id);
        return entry ? withEntryLines(entry, include) : null;
      },
      create: async ({ data, include }: Row) => {
        const { lines, ...rest } = data;
        const entry = {
          id: nextId("je"),
          status: "POSTED",
          createdAt: new Date(),
          updatedAt: new Date(),
          ...rest,
        };
        state.entries.push(entry);
        for (const line of lines?.create ?? []) {
          state.entryLines.push({
            id: nextId("jel"),
            entryId: entry.id,
            ...line,
          });
        }
        return withEntryLines(entry, include);
      },
      update: async ({ where, data }: Row) => {
        const entry = state.entries.find((row) => row.id === where.id);
        if (!entry) throw new Error("entry not found");
        Object.assign(entry, data);
        return { ...entry };
      },
      count: async ({ where }: Row = {}) =>
        state.entries.filter((row) => matchesEntry(row, where, state)).length,
    },
    journalEntryLine: {
      findMany: async ({ where }: Row = {}) => {
        const entryWhere = where?.entry;
        const entries = state.entries.filter((row) => matchesEntry(row, entryWhere, state));
        const ids = new Set(entries.map((entry) => entry.id));
        return state.entryLines
          .filter((line) => ids.has(line.entryId))
          .map((line) => ({
            ...line,
            account: accountById(line.accountId),
            entry: state.entries.find((entry) => entry.id === line.entryId),
          }));
      },
    },
    bankAccount: {
      count: async () => state.bankAccounts.length,
      create: async ({ data, select }: Row) => {
        const account = {
          id: nextId("bank"),
          isActive: true,
          currency: "NOK",
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.bankAccounts.push(account);
        return select ? { id: account.id } : { ...account };
      },
      findUnique: async ({ where, include }: Row) => {
        const account = state.bankAccounts.find((row) => row.id === where.id);
        if (!account) return null;
        const result: Row = { ...account };
        if (include?.ledgerAccount) {
          result.ledgerAccount = accountById(account.ledgerAccountId);
        }
        return result;
      },
      findMany: async ({ include }: Row = {}) =>
        state.bankAccounts.map((account) => ({
          ...account,
          ...(include?.ledgerAccount ? { ledgerAccount: accountById(account.ledgerAccountId) } : {}),
        })),
    },
    bankTransaction: {
      findUnique: async ({ where, include }: Row) => {
        const tx = state.bankTransactions.find((row) => row.id === where.id);
        if (!tx) return null;
        const result: Row = { ...tx };
        if (include?.bankAccount) {
          const bankAccount = state.bankAccounts.find((row) => row.id === tx.bankAccountId);
          result.bankAccount = bankAccount
            ? {
                ...bankAccount,
                ...(include.bankAccount.include?.ledgerAccount
                  ? { ledgerAccount: accountById(bankAccount.ledgerAccountId) }
                  : {}),
              }
            : null;
        }
        return result;
      },
      findFirst: async ({ where }: Row) => {
        const tx = state.bankTransactions.find((row) => {
          if (where.id && row.id !== where.id) return false;
          if (where.bankAccountId && row.bankAccountId !== where.bankAccountId) return false;
          if (where.description && row.description !== where.description) return false;
          if (where.reference && row.reference !== where.reference) return false;
          if (where.transactionDate && new Date(row.transactionDate).getTime() !== new Date(where.transactionDate).getTime()) {
            return false;
          }
          if (where.amount && !new Prisma.Decimal(row.amount).equals(new Prisma.Decimal(where.amount))) return false;
          return true;
        });
        return tx ? { ...tx } : null;
      },
      findMany: async ({ where, take }: Row = {}) => {
        let rows = state.bankTransactions.filter((row) => {
          if (where?.status && row.status !== where.status) return false;
          if (where?.bankAccountId && row.bankAccountId !== where.bankAccountId) return false;
          return true;
        });
        if (take) rows = rows.slice(0, take);
        return rows.map((row) => ({ ...row }));
      },
      count: async ({ where }: Row = {}) =>
        state.bankTransactions.filter((row) => !where?.status || row.status === where.status).length,
      create: async ({ data }: Row) => {
        const tx = {
          id: nextId("btx"),
          status: "UNMATCHED",
          importedAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.bankTransactions.push(tx);
        return { ...tx };
      },
      update: async ({ where, data }: Row) => {
        const tx = state.bankTransactions.find((row) => row.id === where.id);
        if (!tx) throw new Error("bank transaction not found");
        Object.assign(tx, data);
        return { ...tx };
      },
    },
    invoice: {
      findUnique: async ({ where, include }: Row) => {
        const invoice = state.invoices.find((row) => row.id === where.id);
        return invoice ? withInvoiceLines(invoice, include) : null;
      },
      findFirst: async ({ where }: Row) => {
        const invoice = state.invoices.find((row) => {
          if (where.id && row.id !== where.id) return false;
          if (where.kid && row.kid !== where.kid) return false;
          if (where.invoiceNumber && row.invoiceNumber !== where.invoiceNumber) return false;
          return true;
        });
        return invoice ? { ...invoice } : null;
      },
      findMany: async ({ where, take }: Row = {}) => {
        let rows = state.invoices.filter((row) => {
          if (where?.status?.in && !where.status.in.includes(row.status)) return false;
          if (where?.id && row.id !== where.id) return false;
          return true;
        });
        if (take) rows = rows.slice(0, take);
        return rows.map((row) => ({ ...row }));
      },
      update: async ({ where, data }: Row) => {
        const invoice = state.invoices.find((row) => row.id === where.id);
        if (!invoice) throw new Error("invoice not found");
        Object.assign(invoice, data);
        return { ...invoice };
      },
      count: async () => state.invoices.length,
    },
    creditNote: {
      findUnique: async ({ where, include }: Row) => {
        const note = state.creditNotes.find((row) => row.id === where.id);
        if (!note) return null;
        const result: Row = { ...note };
        if (include?.lines) {
          result.lines = state.creditNoteLines
            .filter((line) => line.creditNoteId === note.id)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        }
        if (include?.invoice) {
          result.invoice = state.invoices.find((invoice) => invoice.id === note.invoiceId) ?? null;
        }
        return result;
      },
    },
    payment: {
      create: async ({ data, select }: Row) => {
        const payment = {
          id: nextId("pay"),
          createdAt: new Date(),
          ...data,
        };
        state.payments.push(payment);
        return select ? { id: payment.id } : { ...payment };
      },
      findUnique: async ({ where, include }: Row) => {
        const payment = state.payments.find((row) => row.id === where.id);
        if (!payment) return null;
        const result: Row = { ...payment };
        if (include?.invoice) {
          result.invoice = state.invoices.find((invoice) => invoice.id === payment.invoiceId) ?? null;
        }
        return result;
      },
    },
    refund: {
      findUnique: async ({ where, include }: Row) => {
        const refund = state.refunds.find((row) => row.id === where.id);
        if (!refund) return null;
        const result: Row = { ...refund };
        if (include?.invoice) {
          result.invoice = state.invoices.find((invoice) => invoice.id === refund.invoiceId) ?? null;
        }
        if (include?.creditNote) {
          result.creditNote =
            state.creditNotes.find((note) => note.id === refund.creditNoteId) ?? null;
        }
        return result;
      },
    },
  };

  client.$transaction = async (callback: (tx: Row) => Promise<unknown>) => callback(client);
  return { state, client };
}
