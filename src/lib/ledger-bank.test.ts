import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  chooseInvoiceMatch,
  parseBankAmount,
  parseBankCsv,
  parseBankImport,
} from "./ledger-bank";
import { generateKidFromInvoice } from "./ledger-kid";

function dec(value: string | number) {
  return new Prisma.Decimal(value);
}

describe("bankbeløp", () => {
  it("tolker norske og engelske beløpsformater", () => {
    expect(parseBankAmount("1 234,56")?.toFixed(2)).toBe("1234.56");
    expect(parseBankAmount("1.234,56")?.toFixed(2)).toBe("1234.56");
    expect(parseBankAmount("1234.56")?.toFixed(2)).toBe("1234.56");
    expect(parseBankAmount("-250,50")?.toFixed(2)).toBe("-250.50");
    expect(parseBankAmount("(250,50)")?.toFixed(2)).toBe("-250.50");
    expect(parseBankAmount("kr 1.000,00")?.toFixed(2)).toBe("1000.00");
    expect(parseBankAmount("ikke tall")).toBeNull();
  });
});

describe("bank-CSV med KID", () => {
  const kid = generateKidFromInvoice("F-2026-00001");

  it("leser semikolonseparert CSV med norske kolonneoverskrifter", () => {
    const csv = [
      "Dato;Beskrivelse;Referanse;KID;Beløp;Valuta",
      `01.05.2026;Betaling F-2026-00001;F-2026-00001;${kid};1 250,00;NOK`,
      "2026-05-02;Kortkjøp;kvittering;;-250,50;NOK",
    ].join("\n");
    const result = parseBankCsv(csv);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].transactionDate.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    expect(result.rows[0].amount.toFixed(2)).toBe("1250.00");
    expect(result.rows[0].kid).toBe(kid);
    expect(result.rows[0].reference).toBe("F-2026-00001");
    expect(result.rows[0].currency).toBe("NOK");
    expect(result.rows[1].amount.toFixed(2)).toBe("-250.50");
    expect(result.rows[1].kid).toBeNull();
  });

  it("finner KID i beskrivelsen når KID-kolonnen mangler", () => {
    const csv = `Dato;Beskrivelse;Beløp\n2026-05-03;Innbetaling KID: ${kid};1250,00`;
    const result = parseBankCsv(csv);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].kid).toBe(kid);
  });

  it("rapporterer linjer med ugyldig dato eller beløp", () => {
    const result = parseBankCsv("Dato;Beskrivelse;Beløp\nugyldig;Test;100,00\n2026-05-01;Test;abc");
    expect(result.rows).toHaveLength(0);
    expect(result.errors).toHaveLength(2);
  });

  it("parser OCR-linjer med KID og beløp", () => {
    const result = parseBankImport(`KID: ${kid} Beløp: 1 250,00`, {
      format: "ocr",
      fallbackDate: new Date("2026-05-05T00:00:00Z"),
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].kid).toBe(kid);
    expect(result.rows[0].amount.toFixed(2)).toBe("1250.00");
    expect(result.rows[0].transactionDate.toISOString()).toBe("2026-05-05T00:00:00.000Z");
  });
});

describe("faktura-matching", () => {
  const kid = generateKidFromInvoice("F-2026-00001");
  const invoices = [
    {
      id: "inv-1",
      invoiceNumber: "F-2026-00001",
      kid,
      status: "SENT",
      total: dec(1250),
      paidTotal: dec(0),
      creditedTotal: dec(0),
      dueDate: new Date("2026-05-15T00:00:00Z"),
    },
    {
      id: "inv-2",
      invoiceNumber: "F-2026-00002",
      kid: generateKidFromInvoice("F-2026-00002"),
      status: "SENT",
      total: dec(500),
      paidTotal: dec(0),
      creditedTotal: dec(0),
      dueDate: new Date("2026-05-10T00:00:00Z"),
    },
    {
      id: "inv-3",
      invoiceNumber: "F-2026-00003",
      kid: generateKidFromInvoice("F-2026-00003"),
      status: "PAID",
      total: dec(300),
      paidTotal: dec(300),
      creditedTotal: dec(0),
      dueDate: new Date("2026-04-01T00:00:00Z"),
    },
  ];

  it("matcher på KID først", () => {
    expect(chooseInvoiceMatch({ kid, amount: dec(500) }, invoices)).toEqual({
      invoiceId: "inv-1",
      reason: "kid",
    });
  });

  it("matcher på fakturanummer når KID ikke finnes", () => {
    expect(chooseInvoiceMatch({ reference: " f-2026-00002 ", amount: dec(1) }, invoices)).toEqual({
      invoiceId: "inv-2",
      reason: "reference",
    });
  });

  it("matcher på eksakt utestående beløp og hopper over betalte fakturaer", () => {
    expect(chooseInvoiceMatch({ amount: dec(500) }, invoices)).toEqual({
      invoiceId: "inv-2",
      reason: "amount",
    });
    expect(chooseInvoiceMatch({ amount: dec(300) }, invoices)).toBeNull();
  });

  it("velger eldste forfalte faktura ved like beløp", () => {
    const twins = [
      { ...invoices[1], id: "inv-b", dueDate: new Date("2026-06-01T00:00:00Z") },
      { ...invoices[1], id: "inv-a", dueDate: new Date("2026-05-01T00:00:00Z") },
    ];
    expect(chooseInvoiceMatch({ amount: dec(500) }, twins)?.invoiceId).toBe("inv-a");
  });

  it("returnerer null når ingenting matcher", () => {
    expect(
      chooseInvoiceMatch({ kid: "999999999999999", reference: "ukjent", amount: dec(999) }, invoices),
    ).toBeNull();
    expect(chooseInvoiceMatch({ amount: dec(-100) }, invoices)).toBeNull();
  });
});
