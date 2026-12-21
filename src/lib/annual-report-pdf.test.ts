import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDFParse } from "pdf-parse";

const mocks = vi.hoisted(() => ({
  branding: { findFirst: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks }));

import { buildAnnualReportSnapshot } from "./annual-accounts";
import {
  annualReportPdfLabels,
  renderAnnualReportPdf,
} from "./annual-report-pdf";

const snapshot = buildAnnualReportSnapshot({
  year: 2026,
  startDate: "2026-01-01",
  endDate: "2026-12-31",
  fiscalYearStatus: "CLOSED",
  companyName: "Test Service AS",
  generatedAt: "2027-03-01T10:00:00.000Z",
  generatedByName: "Regnskap",
  accounts: [
    { id: "a-bank", accountNumber: "1920", name: "Bankinnskudd", type: "ASSET" },
    { id: "a-recv", accountNumber: "1500", name: "Kundefordringer", type: "ASSET" },
    { id: "a-vat", accountNumber: "2700", name: "Utgående mva", type: "LIABILITY" },
    { id: "a-eq", accountNumber: "2050", name: "Egenkapital", type: "EQUITY" },
    { id: "a-income", accountNumber: "3000", name: "Salgsinntekter", type: "INCOME" },
    { id: "a-expense", accountNumber: "4000", name: "Varekjøp", type: "EXPENSE" },
  ],
  lines: [
    { accountId: "a-bank", debit: 5000, credit: 400 },
    { accountId: "a-recv", debit: 1250, credit: 0 },
    { accountId: "a-vat", debit: 0, credit: 250 },
    { accountId: "a-eq", debit: 0, credit: 5000 },
    { accountId: "a-income", debit: 0, credit: 1000 },
    { accountId: "a-expense", debit: 400, credit: 0 },
  ],
  notes: {
    accountingPrinciples: "Årsregnskapet følger regnskapsloven.",
    goingConcern: "Fortsett drift er lagt til grunn.",
    employees: "Antall ansatte: 4.",
    eventsAfterBalanceDate: "Ingen vesentlige hendelser.",
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.branding.findFirst.mockResolvedValue({
    companyName: "Test Service AS",
    primaryColor: "#101310",
  });
});

async function pdfText(locale: string): Promise<string> {
  const buffer = await renderAnnualReportPdf(snapshot, locale);
  const parser = new PDFParse({ data: buffer });
  try {
    const { text } = await parser.getText();
    return text;
  } finally {
    await parser.destroy();
  }
}

describe("annual-report-pdf", () => {
  it("har etiketter for alle fire språk med norsk fallback", () => {
    for (const locale of ["nb", "en", "pl", "de"]) {
      const labels = annualReportPdfLabels(locale);
      expect(labels.title.length).toBeGreaterThan(0);
      expect(labels.signatures.length).toBeGreaterThan(0);
      expect(labels.noteGoingConcern.length).toBeGreaterThan(0);
    }
    expect(annualReportPdfLabels("uk").title).toBe("Årsrapport");
  });

  it("rendrer en gyldig PDF", async () => {
    const buffer = await renderAnnualReportPdf(snapshot, "nb");
    expect(buffer.length).toBeGreaterThan(1000);
    expect(buffer.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("inneholder resultat, balanse, noter og signaturfelt", async () => {
    const text = await pdfText("nb");
    const compact = text.replace(/\s+/g, "").toLowerCase();
    expect(text).toContain("Test Service AS");
    expect(text).toContain("Årsrapport 2026");
    expect(compact).toContain("resultatregnskap");
    expect(text).toContain("Salgsinntekter");
    expect(text).toContain("Varekjøp");
    expect(text).toMatch(/600,00/);
    expect(compact).toContain("balanse");
    expect(text).toContain("Bankinnskudd");
    expect(text).toContain("Egenkapital");
    expect(compact).toContain("noter");
    expect(text).toContain("Regnskapsprinsipper");
    expect(text).toContain("Årsregnskapet følger regnskapsloven.");
    expect(text).toContain("Hendelser etter balansedagen");
    expect(compact).toContain("signaturer");
    expect(text).toContain("Styreleder");
    expect(text).toContain("Daglig leder");
  });

  it("rendrer på engelsk", async () => {
    const text = await pdfText("en");
    const compact = text.replace(/\s+/g, "").toLowerCase();
    expect(text).toContain("Annual Report 2026");
    expect(compact).toContain("incomestatement");
    expect(compact).toContain("signatures");
  });
});
