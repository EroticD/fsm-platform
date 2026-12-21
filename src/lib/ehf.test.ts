import { describe, expect, it } from "vitest";
import {
  buildCreditNoteEhfXml,
  buildInvoiceEhfXml,
  ehfUnitCode,
  escapeXml,
  formatEhfDate,
  resolveVatCode,
  type EhfInvoiceInput,
} from "./ehf";

const seller = {
  name: "Nordlys Service AS",
  orgNumber: "912 345 678",
  address: "Storgata 1",
  postalCode: "0155",
  city: "Oslo",
  country: "NO",
  email: "faktura@nordlys.test",
  phone: "+47 22 00 00 00",
  bankAccount: "12345678901",
  bic: "DNBANOKKXXX",
};

const buyer = {
  name: "Kunde & Sønn AS",
  orgNumber: "987654321",
  address: "Vei 2",
  postalCode: "5003",
  city: "Bergen",
  country: "NO",
  email: "post@kunde.test",
};

function invoiceInput(overrides: Partial<EhfInvoiceInput> = {}): EhfInvoiceInput {
  return {
    invoiceNumber: "F-2026-0001",
    issueDate: new Date("2026-03-01T00:00:00.000Z"),
    dueDate: new Date("2026-03-15T00:00:00.000Z"),
    currency: "NOK",
    seller,
    buyer,
    kid: "1234567890123",
    notes: "Takk for oppdraget",
    lines: [
      {
        description: "Arbeid",
        quantity: "2",
        unit: "time",
        unitPrice: "1000",
        vatRate: "25",
        vatCode: "S",
        lineTotal: "2000",
      },
      {
        description: "Fyllmasse",
        quantity: "1",
        unit: "stk",
        unitPrice: "100",
        discountPercent: "10",
        vatRate: "15",
      },
    ],
    ...overrides,
  };
}

describe("EHF-faktura", () => {
  it("genererer Peppol BIS 3.0 Invoice med parter, linjer, MVA og totaler", () => {
    const xml = buildInvoiceEhfXml(invoiceInput());

    expect(xml).toContain(
      'xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"',
    );
    expect(xml).toContain(
      "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0",
    );
    expect(xml).toContain("urn:fdc:peppol.eu:2017:poacc:billing:01:1.0");
    expect(xml).toContain("<cbc:ID>F-2026-0001</cbc:ID>");
    expect(xml).toContain("<cbc:IssueDate>2026-03-01</cbc:IssueDate>");
    expect(xml).toContain("<cbc:DueDate>2026-03-15</cbc:DueDate>");
    expect(xml).toContain("<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>");
    expect(xml).toContain("<cbc:DocumentCurrencyCode>NOK</cbc:DocumentCurrencyCode>");
    expect(xml).toContain("<cbc:PaymentID>1234567890123</cbc:PaymentID>");
    expect(xml).toContain("<cbc:ID>12345678901</cbc:ID>");
    expect(xml).toContain("NO912345678MVA");
    expect(xml).toContain("NO987654321MVA");
    expect(xml).toContain("Nordlys Service AS");
    expect(xml).toContain("Kunde &amp; Sønn AS");
    expect(xml).toContain("Storgata 1");
    expect(xml).toContain("Bergen");
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="HUR">2</cbc:InvoicedQuantity>');
    expect(xml).toContain('<cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>');
    expect(xml).toContain("<cbc:AllowanceChargeReason>Rabatt</cbc:AllowanceChargeReason>");
    expect(xml).toContain("<cbc:Amount currencyID=\"NOK\">10.00</cbc:Amount>");
    expect(xml).toContain("<cbc:LineExtensionAmount currencyID=\"NOK\">2090.00</cbc:LineExtensionAmount>");
    expect(xml).toContain("<cbc:AllowanceTotalAmount currencyID=\"NOK\">10.00</cbc:AllowanceTotalAmount>");
    // MVA: 2000 * 25 % = 500, 90 * 15 % = 13.50 -> 513.50
    expect(xml).toContain("<cbc:TaxAmount currencyID=\"NOK\">513.50</cbc:TaxAmount>");
    expect(xml).toContain("<cbc:TaxInclusiveAmount currencyID=\"NOK\">2603.50</cbc:TaxInclusiveAmount>");
    expect(xml).toContain("<cbc:PayableAmount currencyID=\"NOK\">2603.50</cbc:PayableAmount>");
    // To MVA-oppsummeringsrader, én per sats.
    expect(xml.match(/<cac:TaxSubtotal>/g)).toHaveLength(2);
    expect(xml).toContain("<cbc:Percent>25.00</cbc:Percent>");
    expect(xml).toContain("<cbc:Percent>15.00</cbc:Percent>");
  });

  it("bruker vatCode fra TaxRate og faller tilbake til S/Z", () => {
    const xml = buildInvoiceEhfXml(
      invoiceInput({
        lines: [
          {
            description: "Fritatt",
            quantity: "1",
            unitPrice: "100",
            vatRate: "0",
            vatCode: "E",
          },
          {
            description: "Nullsats",
            quantity: "1",
            unitPrice: "100",
            vatRate: "0",
          },
          {
            description: "Standard",
            quantity: "1",
            unitPrice: "100",
            vatRate: "25",
          },
        ],
      }),
    );

    expect(xml).toContain("<cbc:ID>E</cbc:ID>");
    expect(xml).toContain("<cbc:ID>Z</cbc:ID>");
    expect(xml).toContain("<cbc:ID>S</cbc:ID>");
    expect(xml.match(/<cac:TaxSubtotal>/g)).toHaveLength(3);
    expect(resolveVatCode(" ae ", "25")).toBe("AE");
    expect(resolveVatCode("ukjent", "0")).toBe("Z");
    expect(resolveVatCode(null, "12")).toBe("S");
  });

  it("escaper XML i navn, adresser, beskrivelser og notater", () => {
    const xml = buildInvoiceEhfXml(
      invoiceInput({
        seller: { ...seller, name: "Selger <AS> & \"Co\" 'x'" },
        buyer: { ...buyer, name: "Kjøper <script>alert(1)</script>" },
        notes: "Linje 1 <b>fet</b> & mer",
        lines: [
          {
            description: "Vare <img src=x onerror=alert(1)> & co",
            quantity: "1",
            unitPrice: "10",
            vatRate: "25",
          },
        ],
      }),
    );

    expect(xml).not.toContain("<script>");
    expect(xml).not.toContain("<img");
    expect(xml).not.toContain("<b>");
    expect(xml).toContain("Selger &lt;AS&gt; &amp; &quot;Co&quot; &apos;x&apos;");
    expect(xml).toContain("Kjøper &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(xml).toContain("Vare &lt;img src=x onerror=alert(1)&gt; &amp; co");
    expect(escapeXml("a&b<c>\"d'")).toBe("a&amp;b&lt;c&gt;&quot;d&apos;");
  });

  it("er deterministisk for samme input", () => {
    const first = buildInvoiceEhfXml(invoiceInput());
    const second = buildInvoiceEhfXml(invoiceInput());
    expect(first).toBe(second);
  });

  it("avviser manglende linjer og fakturanummer", () => {
    expect(() => buildInvoiceEhfXml(invoiceInput({ lines: [] }))).toThrow();
    expect(() =>
      buildInvoiceEhfXml(invoiceInput({ invoiceNumber: " " })),
    ).toThrow();
    expect(() =>
      buildInvoiceEhfXml(
        invoiceInput({ issueDate: "ikke-en-dato" }),
      ),
    ).toThrow();
  });

  it("håndterer enhetskoder og datoformat", () => {
    expect(ehfUnitCode("time")).toBe("HUR");
    expect(ehfUnitCode("m²")).toBe("MTK");
    expect(ehfUnitCode("ukjent")).toBe("C62");
    expect(formatEhfDate("2026-03-01T12:00:00.000Z")).toBe("2026-03-01");
    expect(formatEhfDate(new Date("2026-03-01T00:00:00.000Z"))).toBe(
      "2026-03-01",
    );
  });
});

describe("EHF-kreditnota", () => {
  it("genererer CreditNote med referanse til originalfaktura", () => {
    const xml = buildCreditNoteEhfXml({
      creditNoteNumber: "K-2026-0001",
      issueDate: new Date("2026-03-20T00:00:00.000Z"),
      originalInvoiceNumber: "F-2026-0001",
      originalInvoiceDate: new Date("2026-03-01T00:00:00.000Z"),
      currency: "NOK",
      seller,
      buyer,
      reason: "Feil fakturert mengde",
      lines: [
        {
          description: "Kreditert arbeid",
          quantity: "1",
          unit: "time",
          unitPrice: "1000",
          vatRate: "25",
          lineTotal: "1000",
        },
      ],
    });

    expect(xml).toContain(
      'xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"',
    );
    expect(xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(xml).toContain("<cbc:ID>K-2026-0001</cbc:ID>");
    expect(xml).toContain("<cac:BillingReference>");
    expect(xml).toContain("<cbc:ID>F-2026-0001</cbc:ID>");
    expect(xml).toContain("<cbc:IssueDate>2026-03-01</cbc:IssueDate>");
    expect(xml).toContain("Feil fakturert mengde");
    expect(xml).toContain("<cac:CreditNoteLine>");
    expect(xml).toContain('<cbc:CreditedQuantity unitCode="HUR">1</cbc:CreditedQuantity>');
    expect(xml).toContain("<cbc:TaxAmount currencyID=\"NOK\">250.00</cbc:TaxAmount>");
    expect(xml).toContain("<cbc:PayableAmount currencyID=\"NOK\">1250.00</cbc:PayableAmount>");
  });

  it("krever referanse til originalfaktura", () => {
    expect(() =>
      buildCreditNoteEhfXml({
        creditNoteNumber: "K-1",
        issueDate: "2026-03-20",
        originalInvoiceNumber: "",
        currency: "NOK",
        seller,
        buyer,
        lines: [
          {
            description: "Vare",
            quantity: "1",
            unitPrice: "10",
            vatRate: "25",
          },
        ],
      }),
    ).toThrow();
  });
});
