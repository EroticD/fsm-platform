// i18n-ignore-file: bilagsbeskrivelser og feilkoder er domenedata.
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { todayUtc } from "@/lib/dates";
import {
  ACCOUNTS,
  ACCOUNTING_MODULE,
  groupVatFromLines,
  normalizeLedgerDate,
  roundMoney,
  toDecimal,
  toNok,
} from "@/lib/ledger";
import { buildVatReturn, parseVatTerm, vatTermRange, type VatSourceEntry } from "@/lib/ledger-mva";
import { generateKidFromInvoice } from "@/lib/ledger-kid";
import { moduleEnabled } from "./modules";
import {
  createJournalEntry,
  SYSTEM_ACTOR,
  withLedgerTx,
  type JournalEntryWithLines,
  type LedgerClient,
} from "./accounting-ledger";
import { fail, ok, type ServiceActor, type ServiceResult } from "./actor";

/**
 * Bokføringsfunksjoner for forretningshendelser. Hver funksjon er idempotent
 * på kildetype + kilde-id + bilagstype, slik at gjentatte kall (retry, dobbel
 * webhook, ny synk) aldri gir dobbelt bokføring. Alle kall går i én
 * transaksjon der kilden leses og bilaget skrives.
 */

export type PostingResult = {
  entry: JournalEntryWithLines | null;
  created: boolean;
  skipped?: string;
};

function moduleDisabled(): ServiceResult<PostingResult> {
  return ok({ entry: null, created: false, skipped: "moduleDisabled" });
}

async function accountingEnabled(): Promise<boolean> {
  return moduleEnabled(ACCOUNTING_MODULE);
}

type InvoiceForPosting = {
  id: string;
  invoiceNumber: string | null;
  issueDate: Date | null;
  createdAt: Date;
  currency: string;
  exchangeRate: Prisma.Decimal | number | string;
  subtotal: Prisma.Decimal;
  vatTotal: Prisma.Decimal;
  total: Prisma.Decimal;
  vatRate: Prisma.Decimal | number | string;
  kid: string | null;
  lines: Array<{
    description: string;
    vatRate: Prisma.Decimal;
    taxRateId: string | null;
    lineTotal: Prisma.Decimal;
    lineVat: Prisma.Decimal;
  }>;
};

/**
 * Bokfører en utstedt faktura: debet kundefordringer, kredit salgsinntekt per
 * MVA-sats og kredit utgående MVA. Setter KID på fakturaen hvis den mangler.
 */
export async function postInvoiceIssued(
  invoiceId: string,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const cleanId = String(invoiceId ?? "").trim();
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const invoice = (await tx.invoice.findUnique({
      where: { id: cleanId },
      include: { lines: { orderBy: { sortOrder: "asc" } } },
    })) as InvoiceForPosting | null;
    if (!invoice) return fail("not_found");
    if (!invoice.invoiceNumber) {
      return fail("conflict", { ledgerError: "invoiceNotIssued" });
    }

    const date = normalizeLedgerDate(invoice.issueDate ?? invoice.createdAt) ?? todayUtc();
    const exchangeRate = invoice.exchangeRate ?? 1;
    const total = toNok(toDecimal(invoice.total), exchangeRate);
    const vatTotal = toNok(toDecimal(invoice.vatTotal), exchangeRate);
    const net = roundMoney(total.sub(vatTotal));

    const groups = groupVatFromLines(
      invoice.lines.map((line) => ({
        vatRate: line.vatRate,
        lineTotal: toNok(toDecimal(line.lineTotal), exchangeRate),
        lineVat: toNok(toDecimal(line.lineVat), exchangeRate),
        taxRateId: line.taxRateId,
      })),
      invoice.vatRate,
      net,
      vatTotal,
    );

    const lines: Array<Record<string, unknown>> = [
      {
        accountNumber: ACCOUNTS.RECEIVABLES,
        debit: total,
        description: `Faktura ${invoice.invoiceNumber}`,
        sortOrder: 0,
      },
    ];
    let sortOrder = 1;
    for (const group of groups) {
      lines.push({
        accountNumber: ACCOUNTS.SALES_INCOME,
        credit: group.base,
        vatRate: group.vatRate,
        taxRateId: group.taxRateId,
        description: `Salgsinntekt ${group.vatRate.toFixed(0)} %`,
        sortOrder: sortOrder++,
      });
    }
    for (const group of groups) {
      if (group.vat.lte(0)) continue;
      lines.push({
        accountNumber: ACCOUNTS.OUTPUT_VAT,
        credit: group.vat,
        vatRate: group.vatRate,
        taxRateId: group.taxRateId,
        description: `Utgående MVA ${group.vatRate.toFixed(0)} %`,
        sortOrder: sortOrder++,
      });
    }

    const result = await createJournalEntry(
      SYSTEM_ACTOR,
      {
        date,
        description: `Faktura ${invoice.invoiceNumber}`,
        type: "INVOICE",
        sourceType: "Invoice",
        sourceId: invoice.id,
        sourceReference: invoice.invoiceNumber,
        lines,
      },
      tx,
    );
    if (!result.ok) return result;

    if (result.data.created && !invoice.kid) {
      try {
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { kid: generateKidFromInvoice(invoice.invoiceNumber) },
        });
      } catch {
        // KID er en bekvemmelighet for avstemming; en kollisjon skal ikke
        // velte selve bokføringen.
      }
    }

    return ok({ entry: result.data.entry, created: result.data.created });
  });
}

/** Bokfører en kreditnota: reverserer inntekt og MVA, krediterer fordringen. */
export async function postCreditNoteIssued(
  creditNoteId: string,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const cleanId = String(creditNoteId ?? "").trim();
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const creditNote = await tx.creditNote.findUnique({
      where: { id: cleanId },
      include: {
        lines: { orderBy: { sortOrder: "asc" } },
        invoice: { select: { id: true, invoiceNumber: true, vatRate: true, exchangeRate: true } },
      },
    });
    if (!creditNote) return fail("not_found");

    const date =
      normalizeLedgerDate(creditNote.issuedAt ?? creditNote.createdAt) ?? todayUtc();
    const exchangeRate = creditNote.exchangeRate ?? creditNote.invoice?.exchangeRate ?? 1;
    const total = toNok(toDecimal(creditNote.total), exchangeRate);
    const vatAmount = toNok(toDecimal(creditNote.vatAmount), exchangeRate);
    const net = roundMoney(total.sub(vatAmount));

    const groups = groupVatFromLines(
      (creditNote.lines ?? []).map((line) => ({
        vatRate: line.vatRate,
        lineTotal: toNok(toDecimal(line.lineTotal), exchangeRate),
        lineVat: toNok(toDecimal(line.lineVat), exchangeRate),
        taxRateId: line.taxRateId,
      })),
      creditNote.invoice?.vatRate ?? 25,
      net,
      vatAmount,
    );

    const invoiceRef = creditNote.invoice?.invoiceNumber ?? creditNote.invoiceId;
    const lines: Array<Record<string, unknown>> = [];
    let sortOrder = 0;
    for (const group of groups) {
      lines.push({
        accountNumber: ACCOUNTS.SALES_INCOME,
        debit: group.base,
        vatRate: group.vatRate,
        taxRateId: group.taxRateId,
        description: `Kreditnota salgsinntekt ${group.vatRate.toFixed(0)} %`,
        sortOrder: sortOrder++,
      });
    }
    for (const group of groups) {
      if (group.vat.lte(0)) continue;
      lines.push({
        accountNumber: ACCOUNTS.OUTPUT_VAT,
        debit: group.vat,
        vatRate: group.vatRate,
        taxRateId: group.taxRateId,
        description: `Kreditnota utgående MVA ${group.vatRate.toFixed(0)} %`,
        sortOrder: sortOrder++,
      });
    }
    lines.push({
      accountNumber: ACCOUNTS.RECEIVABLES,
      credit: total,
      description: `Kreditnota ${creditNote.creditNoteNumber}`,
      sortOrder: sortOrder++,
    });

    const result = await createJournalEntry(
      SYSTEM_ACTOR,
      {
        date,
        description: `Kreditnota ${creditNote.creditNoteNumber} (faktura ${invoiceRef})`,
        type: "CREDIT_NOTE",
        sourceType: "CreditNote",
        sourceId: creditNote.id,
        sourceReference: creditNote.creditNoteNumber,
        lines,
      },
      tx,
    );
    if (!result.ok) return result;
    return ok({ entry: result.data.entry, created: result.data.created });
  });
}

/** Bokfører en mottatt betaling: debet bank, kredit kundefordringer. */
export async function postPaymentReceived(
  paymentId: string,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const cleanId = String(paymentId ?? "").trim();
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: cleanId },
      include: {
        invoice: { select: { id: true, invoiceNumber: true, exchangeRate: true } },
      },
    });
    if (!payment) return fail("not_found");

    const date = normalizeLedgerDate(payment.paidAt ?? payment.createdAt) ?? todayUtc();
    const exchangeRate = payment.invoice?.exchangeRate ?? 1;
    const amount = toNok(toDecimal(payment.amount), exchangeRate);
    const invoiceRef = payment.invoice?.invoiceNumber ?? payment.invoiceId;

    const result = await createJournalEntry(
      SYSTEM_ACTOR,
      {
        date,
        description: `Betaling faktura ${invoiceRef}`,
        type: "PAYMENT",
        sourceType: "Payment",
        sourceId: payment.id,
        sourceReference: invoiceRef,
        lines: [
          {
            accountNumber: ACCOUNTS.BANK,
            debit: amount,
            description: payment.reference ?? `Betaling ${invoiceRef}`,
            sortOrder: 0,
          },
          {
            accountNumber: ACCOUNTS.RECEIVABLES,
            credit: amount,
            description: `Faktura ${invoiceRef}`,
            sortOrder: 1,
          },
        ],
      },
      tx,
    );
    if (!result.ok) return result;
    return ok({ entry: result.data.entry, created: result.data.created });
  });
}

/** Bokfører reversering av en betaling: debet fordringer, kredit bank. */
export async function postPaymentReversed(
  paymentId: string,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const cleanId = String(paymentId ?? "").trim();
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: cleanId },
      include: {
        invoice: { select: { id: true, invoiceNumber: true, exchangeRate: true } },
      },
    });
    if (!payment) return fail("not_found");
    if (!payment.reversedAt) {
      return ok({ entry: null, created: false, skipped: "notReversed" });
    }

    const date = normalizeLedgerDate(payment.reversedAt) ?? todayUtc();
    const exchangeRate = payment.invoice?.exchangeRate ?? 1;
    const amount = toNok(toDecimal(payment.amount), exchangeRate);
    const invoiceRef = payment.invoice?.invoiceNumber ?? payment.invoiceId;

    const result = await createJournalEntry(
      SYSTEM_ACTOR,
      {
        date,
        description: `Reversering av betaling på faktura ${invoiceRef}`,
        type: "PAYMENT",
        sourceType: "PaymentReversal",
        sourceId: payment.id,
        sourceReference: invoiceRef,
        lines: [
          {
            accountNumber: ACCOUNTS.RECEIVABLES,
            debit: amount,
            description: `Reversert betaling ${invoiceRef}`,
            sortOrder: 0,
          },
          {
            accountNumber: ACCOUNTS.BANK,
            credit: amount,
            description: payment.reversalReason ?? `Reversering ${invoiceRef}`,
            sortOrder: 1,
          },
        ],
      },
      tx,
    );
    if (!result.ok) return result;
    return ok({ entry: result.data.entry, created: result.data.created });
  });
}

/** Bokfører en utbetalt refusjon: debet fordringer, kredit bank. */
export async function postRefundPaid(
  refundId: string,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const cleanId = String(refundId ?? "").trim();
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const refund = await tx.refund.findUnique({
      where: { id: cleanId },
      include: {
        invoice: { select: { id: true, invoiceNumber: true, exchangeRate: true } },
        creditNote: { select: { creditNoteNumber: true } },
      },
    });
    if (!refund) return fail("not_found");
    if (refund.status !== "PAID") {
      return ok({ entry: null, created: false, skipped: "notPaid" });
    }

    const date =
      normalizeLedgerDate(refund.paidAt ?? refund.updatedAt ?? refund.createdAt) ?? todayUtc();
    const exchangeRate = refund.invoice?.exchangeRate ?? 1;
    const amount = toNok(toDecimal(refund.amount), exchangeRate);
    const invoiceRef = refund.invoice?.invoiceNumber ?? refund.invoiceId;

    const result = await createJournalEntry(
      SYSTEM_ACTOR,
      {
        date,
        description: `Refusjon kreditnota ${refund.creditNote?.creditNoteNumber ?? refund.creditNoteId} (faktura ${invoiceRef})`,
        type: "REFUND",
        sourceType: "Refund",
        sourceId: refund.id,
        sourceReference: refund.reference ?? refund.creditNote?.creditNoteNumber ?? invoiceRef,
        lines: [
          {
            accountNumber: ACCOUNTS.RECEIVABLES,
            debit: amount,
            description: `Refusjon ${invoiceRef}`,
            sortOrder: 0,
          },
          {
            accountNumber: ACCOUNTS.BANK,
            credit: amount,
            description: refund.reference ?? `Refusjon ${invoiceRef}`,
            sortOrder: 1,
          },
        ],
      },
      tx,
    );
    if (!result.ok) return result;
    return ok({ entry: result.data.entry, created: result.data.created });
  });
}

export type StockAdjustmentInput = {
  sourceId?: unknown;
  date?: unknown;
  amount?: unknown;
  direction?: unknown;
  description?: unknown;
  reason?: unknown;
  inventoryAccount?: unknown;
  counterAccount?: unknown;
  actor?: ServiceActor;
};

/**
 * Bokfører en lagerjustering (positiv = økt varelager, negativ = svinn).
 * Kalles av varetellingsflyten med tellingens id som `sourceId`.
 */
export async function postStockAdjustment(
  input: StockAdjustmentInput,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const sourceId = String(input.sourceId ?? "").trim();
  if (!sourceId) return fail("invalid", { ledgerError: "missingSourceId" });
  const rawAmount = toDecimal(input.amount, 0);
  if (rawAmount.isZero()) return ok({ entry: null, created: false, skipped: "zeroAmount" });
  const directionText = String(input.direction ?? "").toUpperCase();
  const increase =
    directionText === "INCREASE" || directionText === "INN"
      ? true
      : directionText === "DECREASE" || directionText === "UT"
        ? false
        : rawAmount.gt(0);
  const amount = roundMoney(rawAmount.abs());
  if (amount.lte(0)) return ok({ entry: null, created: false, skipped: "zeroAmount" });
  const date = normalizeLedgerDate(input.date) ?? todayUtc();
  const inventoryAccount = String(input.inventoryAccount ?? ACCOUNTS.INVENTORY);
  const counterAccount = String(input.counterAccount ?? ACCOUNTS.COST_OF_GOODS);
  const reason = String(input.reason ?? "").trim().slice(0, 200);
  const description =
    String(input.description ?? "").trim().slice(0, 400) ||
    `Lagerjustering${reason ? `: ${reason}` : ""}`;
  const actor = input.actor ?? SYSTEM_ACTOR;

  return withLedgerTx(client, async (tx) => {
    const lines = increase
      ? [
          { accountNumber: inventoryAccount, debit: amount, description, sortOrder: 0 },
          { accountNumber: counterAccount, credit: amount, description, sortOrder: 1 },
        ]
      : [
          { accountNumber: counterAccount, debit: amount, description, sortOrder: 0 },
          { accountNumber: inventoryAccount, credit: amount, description, sortOrder: 1 },
        ];
    const result = await createJournalEntry(
      actor,
      {
        date,
        description,
        type: "STOCK_ADJUSTMENT",
        sourceType: "StockAdjustment",
        sourceId,
        sourceReference: reason || sourceId,
        lines,
      },
      tx,
    );
    if (!result.ok) return result;
    return ok({ entry: result.data.entry, created: result.data.created });
  });
}

/**
 * Bokfører årsavslutning: alle inntekts- og kostnadskontoer nulles mot 8800
 * Årsresultat. Idempotent per regnskapsår.
 */
export async function postClosingEntries(
  fiscalYearId: string,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const cleanId = String(fiscalYearId ?? "").trim();
  if (!cleanId) return fail("not_found");

  return withLedgerTx(client, async (tx) => {
    const fiscalYear = await tx.fiscalYear.findUnique({ where: { id: cleanId } });
    if (!fiscalYear) return fail("not_found");

    const existing = await tx.journalEntry.findFirst({
      where: { sourceType: "Closing", sourceId: cleanId, type: "CLOSING" },
      include: { lines: true },
      orderBy: { createdAt: "asc" },
    });
    if (existing) return ok({ entry: existing, created: false });

    const lines = await tx.journalEntryLine.findMany({
      where: {
        entry: {
          fiscalYearId: cleanId,
          status: "POSTED",
          type: { not: "CLOSING" },
        },
      },
      select: {
        debit: true,
        credit: true,
        account: { select: { id: true, accountNumber: true, type: true } },
      },
    });

    const balances = new Map<
      string,
      { accountId: string; accountNumber: string; type: string; debit: Prisma.Decimal; credit: Prisma.Decimal }
    >();
    for (const line of lines) {
      const account = line.account;
      if (account.type !== "INCOME" && account.type !== "EXPENSE") continue;
      const current =
        balances.get(account.id) ??
        {
          accountId: account.id,
          accountNumber: account.accountNumber,
          type: account.type,
          debit: new Prisma.Decimal(0),
          credit: new Prisma.Decimal(0),
        };
      current.debit = current.debit.add(toDecimal(line.debit));
      current.credit = current.credit.add(toDecimal(line.credit));
      balances.set(account.id, current);
    }

    const entryLines: Array<Record<string, unknown>> = [];
    let sortOrder = 0;
    let totalIncome = new Prisma.Decimal(0);
    let totalExpense = new Prisma.Decimal(0);
    for (const balance of balances.values()) {
      if (balance.type === "INCOME") {
        const amount = roundMoney(balance.credit.sub(balance.debit));
        if (amount.abs().lte("0.005")) continue;
        if (amount.gt(0)) {
          totalIncome = totalIncome.add(amount);
          entryLines.push({
            accountId: balance.accountId,
            debit: amount,
            description: `Årsavslutning konto ${balance.accountNumber}`,
            sortOrder: sortOrder++,
          });
        } else {
          totalIncome = totalIncome.add(amount);
          entryLines.push({
            accountId: balance.accountId,
            credit: amount.abs(),
            description: `Årsavslutning konto ${balance.accountNumber}`,
            sortOrder: sortOrder++,
          });
        }
      } else {
        const amount = roundMoney(balance.debit.sub(balance.credit));
        if (amount.abs().lte("0.005")) continue;
        if (amount.gt(0)) {
          totalExpense = totalExpense.add(amount);
          entryLines.push({
            accountId: balance.accountId,
            credit: amount,
            description: `Årsavslutning konto ${balance.accountNumber}`,
            sortOrder: sortOrder++,
          });
        } else {
          totalExpense = totalExpense.add(amount);
          entryLines.push({
            accountId: balance.accountId,
            debit: amount.abs(),
            description: `Årsavslutning konto ${balance.accountNumber}`,
            sortOrder: sortOrder++,
          });
        }
      }
    }

    if (entryLines.length === 0) {
      return ok({ entry: null, created: false, skipped: "noBalances" });
    }

    const result = roundMoney(totalIncome.sub(totalExpense));
    if (result.gt(0)) {
      entryLines.push({
        accountNumber: ACCOUNTS.RETAINED_RESULT,
        credit: result,
        description: "Årsresultat",
        sortOrder: sortOrder++,
      });
    } else if (result.lt(0)) {
      entryLines.push({
        accountNumber: ACCOUNTS.RETAINED_RESULT,
        debit: result.abs(),
        description: "Årsresultat",
        sortOrder: sortOrder++,
      });
    }

    const created = await createJournalEntry(
      SYSTEM_ACTOR,
      {
        date: fiscalYear.endDate,
        description: `Årsavslutning ${fiscalYear.year}`,
        type: "CLOSING",
        sourceType: "Closing",
        sourceId: cleanId,
        sourceReference: String(fiscalYear.year),
        lines: entryLines,
      },
      tx,
    );
    if (!created.ok) return created;
    return ok({ entry: created.data.entry, created: created.data.created });
  });
}

export type VatSettlementInput = {
  year?: unknown;
  term?: unknown;
  date?: unknown;
  actor?: ServiceActor;
};

/**
 * Bokfører MVA-oppgjør for en termin: 2600 og 2700 nulles mot 2740
 * Merverdiavgiftsoppgjør. Idempotent per år + termin.
 */
export async function postVatSettlement(
  input: VatSettlementInput,
  client: LedgerClient = prisma,
): Promise<ServiceResult<PostingResult>> {
  if (!(await accountingEnabled())) return moduleDisabled();
  const term = parseVatTerm(input.term);
  const year = Number(input.year);
  if (!term || !Number.isInteger(year) || year < 2000 || year > 2200) {
    return fail("invalid", { ledgerError: "invalidPeriod" });
  }
  const range = vatTermRange(year, term);
  const date = normalizeLedgerDate(input.date) ?? range.to;
  const actor = input.actor ?? SYSTEM_ACTOR;

  return withLedgerTx(client, async (tx) => {
    const entries = await tx.journalEntry.findMany({
      where: {
        status: "POSTED",
        date: { gte: range.from, lte: range.to },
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
      year,
      term,
      from: range.from,
      to: range.to,
      entries: source,
    });
    const outgoing = roundMoney(toDecimal(report.totals.outgoingVat));
    const inputVat = roundMoney(toDecimal(report.totals.inputVat));
    const net = roundMoney(outgoing.sub(inputVat));
    if (outgoing.isZero() && inputVat.isZero()) {
      return ok({ entry: null, created: false, skipped: "noVat" });
    }

    const lines: Array<Record<string, unknown>> = [];
    let sortOrder = 0;
    if (outgoing.gt(0)) {
      lines.push({
        accountNumber: ACCOUNTS.OUTPUT_VAT,
        debit: outgoing,
        description: `Avregning utgående MVA termin ${term}`,
        sortOrder: sortOrder++,
      });
    }
    if (inputVat.gt(0)) {
      lines.push({
        accountNumber: ACCOUNTS.INPUT_VAT,
        credit: inputVat,
        description: `Avregning inngående MVA termin ${term}`,
        sortOrder: sortOrder++,
      });
    }
    if (net.gt(0)) {
      lines.push({
        accountNumber: ACCOUNTS.VAT_SETTLEMENT,
        credit: net,
        description: `MVA å betale termin ${term}`,
        sortOrder: sortOrder++,
      });
    } else if (net.lt(0)) {
      lines.push({
        accountNumber: ACCOUNTS.VAT_SETTLEMENT,
        debit: net.abs(),
        description: `MVA til gode termin ${term}`,
        sortOrder: sortOrder++,
      });
    }

    const result = await createJournalEntry(
      actor,
      {
        date,
        description: `MVA-oppgjør ${year} termin ${term}`,
        type: "VAT_SETTLEMENT",
        sourceType: "VatSettlement",
        sourceId: `${year}-${term}`,
        sourceReference: `MVA ${year} T${term}`,
        lines,
      },
      tx,
    );
    if (!result.ok) return result;
    return ok({ entry: result.data.entry, created: result.data.created });
  });
}
