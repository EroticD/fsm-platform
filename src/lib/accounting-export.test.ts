import { describe, expect, it } from "vitest";
import { readZip } from "./zip";
import { buildVatReturn, vatTermRange } from "./ledger-mva";
import {
  buildAuditPackageCsv,
  buildAuditPackageFiles,
  buildAuditPackageJson,
  buildAuditPackageManifest,
  buildAuditPackageZip,
  type AuditPackageData,
} from "./accounting-export";

const data: AuditPackageData = {
  from: "2026-01-01",
  to: "2026-12-31",
  generatedAt: "2026-12-31T23:00:00.000Z",
  generatedBy: "Kari",
  entries: [
    {
      entryNumber: "B-2026-00001",
      date: "2026-05-01",
      description: "Faktura F-2026-00001",
      type: "INVOICE",
      status: "POSTED",
      sourceType: "Invoice",
      sourceId: "inv-1",
      sourceReference: "F-2026-00001",
      reversalOfId: null,
      createdByName: "System",
      postedAt: "2026-05-01T10:00:00.000Z",
      lines: [
        {
          accountNumber: "1500",
          accountName: "Kundefordringer",
          accountType: "ASSET",
          description: "Faktura F-2026-00001",
          debit: "1250.00",
          credit: "0.00",
          vatRate: null,
          taxRateId: null,
        },
        {
          accountNumber: "3000",
          accountName: "Salgsinntekt",
          accountType: "INCOME",
          description: "Salgsinntekt 25 %",
          debit: "0.00",
          credit: "1000.00",
          vatRate: "25.00",
          taxRateId: null,
        },
      ],
    },
  ],
  accounts: [
    { accountNumber: "1500", name: "Kundefordringer", type: "ASSET", isActive: true },
    { accountNumber: "3000", name: "Salgsinntekt", type: "INCOME", isActive: true },
  ],
  vatReports: [
    buildVatReturn({
      year: 2026,
      term: 3,
      ...vatTermRange(2026, 3),
      entries: [],
    }),
  ],
  bankTransactions: [
    {
      id: "btx-1",
      transactionDate: "2026-05-05",
      valueDate: null,
      bankAccount: "1920",
      description: "Betaling",
      reference: "F-2026-00001",
      kid: "123456789012345",
      amount: "1250.00",
      currency: "NOK",
      status: "MATCHED",
      matchedInvoiceId: "inv-1",
      matchedPaymentId: "pay-1",
      matchedEntryId: "je-1",
      note: null,
    },
  ],
  invoices: [
    {
      id: "inv-1",
      invoiceNumber: "F-2026-00001",
      status: "PAID",
      issueDate: "2026-05-01",
      dueDate: "2026-05-15",
      customerName: "Kunde AS",
      customerOrgNumber: "999888777",
      currency: "NOK",
      subtotal: "1000.00",
      vatTotal: "250.00",
      total: "1250.00",
      paidTotal: "1250.00",
      creditedTotal: "0.00",
      outstanding: "0.00",
      kid: "123456789012345",
    },
  ],
  creditNotes: [
    {
      id: "cn-1",
      creditNoteNumber: "K-2026-0001",
      invoiceNumber: "F-2026-00001",
      customerName: "Kunde AS",
      issuedAt: "2026-05-10",
      currency: "NOK",
      amount: "100.00",
      vatAmount: "25.00",
      total: "125.00",
      reason: "Rabatt",
    },
  ],
  auditLog: [
    {
      id: "aud-1",
      seq: 1,
      createdAt: "2026-05-01T10:00:00.000Z",
      entityType: "JournalEntry",
      entityId: "je-1",
      action: "Bokførte bilag B-2026-00001",
      actionCode: "ledger.entry.posted",
      userName: "Kari",
      actorId: "user-1",
      metadata: { entryNumber: "B-2026-00001" },
    },
  ],
};

describe("revisjonspakke", () => {
  it("bygger alle CSV-filene med forventede rader", () => {
    const files = buildAuditPackageFiles(data);
    const paths = files.map((file) => file.path);
    expect(paths).toEqual([
      "kontoplan.csv",
      "hovedbok.csv",
      "mva.csv",
      "bank.csv",
      "fakturaer.csv",
      "kreditnotaer.csv",
      "revisjonslogg.csv",
    ]);
    const ledger = files.find((file) => file.path === "hovedbok.csv")!.data.toString("utf8");
    expect(ledger).toContain("B-2026-00001");
    expect(ledger).toContain("Kundefordringer");
    expect(ledger).toContain("1250.00");
    const invoices = files.find((file) => file.path === "fakturaer.csv")!.data.toString("utf8");
    expect(invoices).toContain("F-2026-00001");
    expect(invoices).toContain("Kunde AS");
    const audit = files.find((file) => file.path === "revisjonslogg.csv")!.data.toString("utf8");
    expect(audit).toContain("ledger.entry.posted");
    for (const file of files) {
      expect(file.sha256).toHaveLength(64);
    }
  });

  it("lager manifest med antall og sjekksummer", () => {
    const manifest = buildAuditPackageManifest(data);
    expect(manifest.counts).toEqual({
      journalEntries: 1,
      journalLines: 2,
      accounts: 2,
      vatTerms: 1,
      bankTransactions: 1,
      invoices: 1,
      creditNotes: 1,
      auditLog: 1,
    });
    expect(manifest.files).toHaveLength(7);
    expect(manifest.files.find((file) => file.path === "hovedbok.csv")?.sha256).toHaveLength(64);
  });

  it("bygger JSON med manifest og data", () => {
    const parsed = JSON.parse(buildAuditPackageJson(data));
    expect(parsed.manifest.counts.journalEntries).toBe(1);
    expect(parsed.invoices[0].invoiceNumber).toBe("F-2026-00001");
  });

  it("bygger ZIP med alle filer og manifest", () => {
    const zip = buildAuditPackageZip(data);
    const entries = readZip(zip);
    const names = entries.map((entry) => entry.path).sort();
    expect(names).toContain("hovedbok.csv");
    expect(names).toContain("manifest.json");
    expect(names).toContain("revisjonslogg.csv");
    expect(names).toHaveLength(8);
    const manifest = JSON.parse(
      entries.find((entry) => entry.path === "manifest.json")!.data.toString("utf8"),
    );
    expect(manifest.counts.journalEntries).toBe(1);
  });

  it("kan eksportere én CSV-type om gangen", () => {
    expect(buildAuditPackageCsv(data, "kontoplan")).toContain("Kontonummer");
    expect(buildAuditPackageCsv(data, "bank")).toContain("btx-1");
    expect(buildAuditPackageCsv(data, "mva")).toContain("Netto merverdiavgift");
    expect(buildAuditPackageCsv(data, "hovedbok")).toContain("B-2026-00001");
  });
});
