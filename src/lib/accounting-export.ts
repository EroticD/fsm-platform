// i18n-ignore-file: eksportkolonner og arkivnavn er domenedata.
import { toCsv } from "@/lib/csv";
import { createZip, sha256Hex, type ZipEntryInput } from "@/lib/zip";
import type { VatReturnReport } from "@/lib/ledger-mva";
import { vatReportToCsv } from "@/lib/ledger-mva";

/**
 * Revisjonspakke: bygger hovedbok, kontoplan, MVA, bank, fakturaer,
 * kreditnotaer og revisjonslogg som CSV/JSON/ZIP med sjekksummanifest.
 *
 * Alle funksjoner her er rene og tar vanlige objekter, slik at de kan testes
 * uten database. `src/server/accounting-ledger.ts` henter data og kaller dem.
 */

export type AuditPackageEntryLine = {
  accountNumber: string;
  accountName: string;
  accountType: string;
  description: string | null;
  debit: string;
  credit: string;
  vatRate: string | null;
  taxRateId: string | null;
};

export type AuditPackageEntry = {
  entryNumber: string;
  date: string;
  description: string;
  type: string;
  status: string;
  sourceType: string | null;
  sourceId: string | null;
  sourceReference: string | null;
  reversalOfId: string | null;
  createdByName: string | null;
  postedAt: string | null;
  lines: AuditPackageEntryLine[];
};

export type AuditPackageAccount = {
  accountNumber: string;
  name: string;
  type: string;
  isActive: boolean;
};

export type AuditPackageBankTransaction = {
  id: string;
  transactionDate: string;
  valueDate: string | null;
  bankAccount: string;
  description: string;
  reference: string | null;
  kid: string | null;
  amount: string;
  currency: string;
  status: string;
  matchedInvoiceId: string | null;
  matchedPaymentId: string | null;
  matchedEntryId: string | null;
  note: string | null;
};

export type AuditPackageInvoice = {
  id: string;
  invoiceNumber: string | null;
  status: string;
  issueDate: string | null;
  dueDate: string | null;
  customerName: string;
  customerOrgNumber: string | null;
  currency: string;
  subtotal: string;
  vatTotal: string;
  total: string;
  paidTotal: string;
  creditedTotal: string;
  outstanding: string;
  kid: string | null;
};

export type AuditPackageCreditNote = {
  id: string;
  creditNoteNumber: string;
  invoiceNumber: string | null;
  customerName: string;
  issuedAt: string;
  currency: string;
  amount: string;
  vatAmount: string;
  total: string;
  reason: string | null;
};

export type AuditPackageAuditRow = {
  id: string;
  seq: number;
  createdAt: string;
  entityType: string;
  entityId: string;
  action: string;
  actionCode: string | null;
  userName: string | null;
  actorId: string | null;
  metadata: unknown;
};

export type AuditPackageData = {
  from: string;
  to: string;
  generatedAt: string;
  generatedBy: string | null;
  entries: readonly AuditPackageEntry[];
  accounts: readonly AuditPackageAccount[];
  vatReports: readonly VatReturnReport[];
  bankTransactions: readonly AuditPackageBankTransaction[];
  invoices: readonly AuditPackageInvoice[];
  creditNotes: readonly AuditPackageCreditNote[];
  auditLog: readonly AuditPackageAuditRow[];
};

export type AuditPackageFile = {
  path: string;
  contentType: string;
  data: Buffer;
  sha256: string;
  rows: number;
};

function csvBuffer(text: string): Buffer {
  return Buffer.from(text, "utf8");
}

export function buildChartCsv(accounts: readonly AuditPackageAccount[]): string {
  return toCsv(
    ["Kontonummer", "Kontonavn", "Type", "Aktiv"],
    accounts.map((account) => [
      account.accountNumber,
      account.name,
      account.type,
      account.isActive ? "ja" : "nei",
    ]),
  );
}

export function buildLedgerCsv(entries: readonly AuditPackageEntry[]): string {
  const rows: unknown[][] = [];
  for (const entry of entries) {
    for (const line of entry.lines) {
      rows.push([
        entry.entryNumber,
        entry.date,
        entry.type,
        entry.status,
        entry.description,
        entry.sourceType ?? "",
        entry.sourceId ?? "",
        entry.sourceReference ?? "",
        line.accountNumber,
        line.accountName,
        line.accountType,
        line.description ?? "",
        line.debit,
        line.credit,
        line.vatRate ?? "",
        entry.createdByName ?? "",
        entry.postedAt ?? "",
      ]);
    }
  }
  return toCsv(
    [
      "Bilagsnummer",
      "Dato",
      "Type",
      "Status",
      "Bilagsbeskrivelse",
      "Kildetype",
      "Kildeid",
      "Kildereferanse",
      "Kontonummer",
      "Kontonavn",
      "Kontotype",
      "Linjebeskrivelse",
      "Debet",
      "Kredit",
      "MVA-sats",
      "Opprettet av",
      "Bokført tidspunkt",
    ],
    rows,
  );
}

export function buildVatPackageCsv(reports: readonly VatReturnReport[]): string {
  const rows: unknown[][] = [];
  for (const report of reports) {
    for (const line of report.lines) {
      rows.push([
        report.year,
        report.term,
        report.from,
        report.to,
        line.code,
        line.description,
        line.rate.toFixed(2),
        line.base,
        line.vat,
      ]);
    }
    rows.push([
      report.year,
      report.term,
      report.from,
      report.to,
      "SUM",
      "Netto merverdiavgift",
      "",
      "",
      report.totals.netVat,
    ]);
  }
  return toCsv(
    ["År", "Termin", "Fra", "Til", "Kode", "Beskrivelse", "Sats", "Grunnlag", "Avgift"],
    rows,
  );
}

export function buildBankCsv(transactions: readonly AuditPackageBankTransaction[]): string {
  return toCsv(
    [
      "Id",
      "Dato",
      "Verdidato",
      "Bankkonto",
      "Beskrivelse",
      "Referanse",
      "KID",
      "Beløp",
      "Valuta",
      "Status",
      "Faktura",
      "Betaling",
      "Bilag",
      "Notat",
    ],
    transactions.map((tx) => [
      tx.id,
      tx.transactionDate,
      tx.valueDate ?? "",
      tx.bankAccount,
      tx.description,
      tx.reference ?? "",
      tx.kid ?? "",
      tx.amount,
      tx.currency,
      tx.status,
      tx.matchedInvoiceId ?? "",
      tx.matchedPaymentId ?? "",
      tx.matchedEntryId ?? "",
      tx.note ?? "",
    ]),
  );
}

export function buildInvoiceCsv(invoices: readonly AuditPackageInvoice[]): string {
  return toCsv(
    [
      "Id",
      "Fakturanummer",
      "Status",
      "Fakturadato",
      "Forfallsdato",
      "Kunde",
      "Org.nr",
      "Valuta",
      "Netto",
      "MVA",
      "Total",
      "Betalt",
      "Kreditert",
      "Utestående",
      "KID",
    ],
    invoices.map((invoice) => [
      invoice.id,
      invoice.invoiceNumber ?? "",
      invoice.status,
      invoice.issueDate ?? "",
      invoice.dueDate ?? "",
      invoice.customerName,
      invoice.customerOrgNumber ?? "",
      invoice.currency,
      invoice.subtotal,
      invoice.vatTotal,
      invoice.total,
      invoice.paidTotal,
      invoice.creditedTotal,
      invoice.outstanding,
      invoice.kid ?? "",
    ]),
  );
}

export function buildCreditNoteCsv(notes: readonly AuditPackageCreditNote[]): string {
  return toCsv(
    [
      "Id",
      "Kreditnotanummer",
      "Fakturanummer",
      "Kunde",
      "Dato",
      "Valuta",
      "Netto",
      "MVA",
      "Total",
      "Årsak",
    ],
    notes.map((note) => [
      note.id,
      note.creditNoteNumber,
      note.invoiceNumber ?? "",
      note.customerName,
      note.issuedAt,
      note.currency,
      note.amount,
      note.vatAmount,
      note.total,
      note.reason ?? "",
    ]),
  );
}

export function buildAuditLogCsv(rows: readonly AuditPackageAuditRow[]): string {
  return toCsv(
    [
      "Id",
      "Sekvens",
      "Tidspunkt",
      "Entitetstype",
      "Entitetsid",
      "Handling",
      "Handlingskode",
      "Bruker",
      "Aktør-id",
      "Metadata",
    ],
    rows.map((row) => [
      row.id,
      row.seq,
      row.createdAt,
      row.entityType,
      row.entityId,
      row.action,
      row.actionCode ?? "",
      row.userName ?? "",
      row.actorId ?? "",
      row.metadata === null || row.metadata === undefined ? "" : JSON.stringify(row.metadata),
    ]),
  );
}

export function buildAuditPackageFiles(data: AuditPackageData): AuditPackageFile[] {
  const definitions: Array<{ path: string; contentType: string; text: string; rows: number }> = [
    {
      path: "kontoplan.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildChartCsv(data.accounts),
      rows: data.accounts.length,
    },
    {
      path: "hovedbok.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildLedgerCsv(data.entries),
      rows: data.entries.reduce((sum, entry) => sum + entry.lines.length, 0),
    },
    {
      path: "mva.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildVatPackageCsv(data.vatReports),
      rows: data.vatReports.reduce((sum, report) => sum + report.lines.length, 0),
    },
    {
      path: "bank.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildBankCsv(data.bankTransactions),
      rows: data.bankTransactions.length,
    },
    {
      path: "fakturaer.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildInvoiceCsv(data.invoices),
      rows: data.invoices.length,
    },
    {
      path: "kreditnotaer.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildCreditNoteCsv(data.creditNotes),
      rows: data.creditNotes.length,
    },
    {
      path: "revisjonslogg.csv",
      contentType: "text/csv; charset=utf-8",
      text: buildAuditLogCsv(data.auditLog),
      rows: data.auditLog.length,
    },
  ];

  return definitions.map((definition) => {
    const buffer = csvBuffer(definition.text);
    return {
      path: definition.path,
      contentType: definition.contentType,
      data: buffer,
      sha256: sha256Hex(buffer),
      rows: definition.rows,
    };
  });
}

export type AuditPackageManifest = {
  generatedAt: string;
  generatedBy: string | null;
  from: string;
  to: string;
  files: Array<{ path: string; sha256: string; bytes: number; rows: number }>;
  counts: {
    journalEntries: number;
    journalLines: number;
    accounts: number;
    vatTerms: number;
    bankTransactions: number;
    invoices: number;
    creditNotes: number;
    auditLog: number;
  };
};

export function buildAuditPackageManifest(data: AuditPackageData): AuditPackageManifest {
  const files = buildAuditPackageFiles(data);
  return {
    generatedAt: data.generatedAt,
    generatedBy: data.generatedBy,
    from: data.from,
    to: data.to,
    files: files.map((file) => ({
      path: file.path,
      sha256: file.sha256,
      bytes: file.data.length,
      rows: file.rows,
    })),
    counts: {
      journalEntries: data.entries.length,
      journalLines: data.entries.reduce((sum, entry) => sum + entry.lines.length, 0),
      accounts: data.accounts.length,
      vatTerms: data.vatReports.length,
      bankTransactions: data.bankTransactions.length,
      invoices: data.invoices.length,
      creditNotes: data.creditNotes.length,
      auditLog: data.auditLog.length,
    },
  };
}

export function buildAuditPackageJson(data: AuditPackageData): string {
  return JSON.stringify(
    {
      manifest: buildAuditPackageManifest(data),
      ...data,
    },
    null,
    2,
  );
}

export function buildAuditPackageZip(data: AuditPackageData): Buffer {
  const files = buildAuditPackageFiles(data);
  const manifest = buildAuditPackageManifest(data);
  const entries: ZipEntryInput[] = files.map((file) => ({
    path: file.path,
    data: file.data,
  }));
  entries.push({
    path: "manifest.json",
    data: Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
  });
  return createZip(entries);
}

export type AuditPackageCsvType =
  | "hovedbok"
  | "kontoplan"
  | "mva"
  | "bank"
  | "fakturaer"
  | "kreditnotaer"
  | "revisjonslogg";

export const AUDIT_PACKAGE_CSV_TYPES: readonly AuditPackageCsvType[] = [
  "hovedbok",
  "kontoplan",
  "mva",
  "bank",
  "fakturaer",
  "kreditnotaer",
  "revisjonslogg",
];

export function buildAuditPackageCsv(
  data: AuditPackageData,
  type: AuditPackageCsvType = "hovedbok",
): string {
  switch (type) {
    case "kontoplan":
      return buildChartCsv(data.accounts);
    case "mva":
      return buildVatPackageCsv(data.vatReports);
    case "bank":
      return buildBankCsv(data.bankTransactions);
    case "fakturaer":
      return buildInvoiceCsv(data.invoices);
    case "kreditnotaer":
      return buildCreditNoteCsv(data.creditNotes);
    case "revisjonslogg":
      return buildAuditLogCsv(data.auditLog);
    case "hovedbok":
    default:
      return buildLedgerCsv(data.entries);
  }
}

/** Én enkelt CSV for en MVA-termin (samme format som API-eksporten). */
export function vatReportCsv(report: VatReturnReport): string {
  return vatReportToCsv(report);
}
