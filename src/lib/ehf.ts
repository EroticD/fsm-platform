// i18n-ignore-file: EHF-generatoren har interne enhetsforkortelser, ikke UI-tekst.
import { Prisma } from "@prisma/client";

/**
 * EHF Billing 3.0 / Peppol BIS 3.0 XML for faktura og kreditnota.
 *
 * Generatoren er en ren funksjon fra et snapshot av parter, linjer og
 * MVA-informasjon. Den leser aldri databasen og bruker ingen tidstempel, slik
 * at samme dokument alltid gir samme XML-bytes. Beløp regnes med desimaltall og
 * rundes til øre; MVA oppsummeres per sats og kategori.
 */

export const EHF_INVOICE_NAMESPACE =
  "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2";
export const EHF_CREDIT_NOTE_NAMESPACE =
  "urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2";
export const EHF_CAC_NAMESPACE =
  "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";
export const EHF_CBC_NAMESPACE =
  "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";

export const PEPPOL_BILLING_CUSTOMIZATION_ID =
  "urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0";
export const PEPPOL_BILLING_PROFILE_ID =
  "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0";

export const EHF_VAT_CATEGORIES = ["S", "E", "Z", "AE", "G", "K"] as const;
export type EhfVatCategory = (typeof EHF_VAT_CATEGORIES)[number];

const VAT_CATEGORY_SET = new Set<string>(EHF_VAT_CATEGORIES);

export type DecimalLike =
  | { toString(): string; toFixed?: (digits: number) => string }
  | string
  | number
  | null
  | undefined;

export type EhfParty = {
  name: string;
  orgNumber?: string | null;
  vatNumber?: string | null;
  vatRegistered?: boolean | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  country?: string | null;
  email?: string | null;
  phone?: string | null;
  contactName?: string | null;
  bankAccount?: string | null;
  iban?: string | null;
  bic?: string | null;
};

export type EhfLine = {
  description: string;
  quantity: DecimalLike;
  unit?: string | null;
  unitPrice: DecimalLike;
  discountPercent?: DecimalLike;
  discountAmount?: DecimalLike;
  vatRate: DecimalLike;
  vatCode?: string | null;
  lineTotal?: DecimalLike;
  lineVat?: DecimalLike;
};

export type EhfDocumentBase = {
  seller: EhfParty;
  buyer: EhfParty;
  currency: string;
  issueDate: string | Date;
  lines: EhfLine[];
  kid?: string | null;
  reference?: string | null;
  buyerReference?: string | null;
  notes?: string | null;
  paymentTerms?: string | null;
};

export type EhfInvoiceInput = EhfDocumentBase & {
  invoiceNumber: string;
  dueDate?: string | Date | null;
};

export type EhfCreditNoteInput = EhfDocumentBase & {
  creditNoteNumber: string;
  originalInvoiceNumber: string;
  originalInvoiceDate?: string | Date | null;
  reason?: string | null;
};

type ComputedLine = {
  description: string;
  quantity: Prisma.Decimal;
  unit: string;
  unitCode: string;
  unitPrice: Prisma.Decimal;
  gross: Prisma.Decimal;
  net: Prisma.Decimal;
  vat: Prisma.Decimal;
  allowance: Prisma.Decimal;
  vatRate: Prisma.Decimal;
  vatCode: EhfVatCategory;
};

type ComputedDocument = {
  lines: ComputedLine[];
  groups: Array<{
    vatCode: EhfVatCategory;
    rate: Prisma.Decimal;
    taxable: Prisma.Decimal;
    tax: Prisma.Decimal;
  }>;
  lineExtension: Prisma.Decimal;
  allowanceTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  taxInclusive: Prisma.Decimal;
};

function dec(value: DecimalLike): Prisma.Decimal {
  if (value === null || value === undefined || value === "") {
    return new Prisma.Decimal(0);
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    return new Prisma.Decimal(0);
  }
  try {
    const parsed = new Prisma.Decimal(
      typeof value === "number" ? value : value.toString(),
    );
    return parsed.isFinite() ? parsed : new Prisma.Decimal(0);
  } catch {
    return new Prisma.Decimal(0);
  }
}

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function money(value: Prisma.Decimal): string {
  return roundMoney(value).toFixed(2);
}

function percent(value: Prisma.Decimal): string {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}

function quantity(value: Prisma.Decimal): string {
  const fixed = value.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP).toFixed(3);
  const trimmed = fixed.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed === "" || trimmed === "-0" ? "0" : trimmed;
}

function isProvided(value: DecimalLike): boolean {
  return value !== null && value !== undefined && String(value) !== "";
}

/** Escaper tekst og attributter for XML 1.0. Kontrolltegn fjernes. */
export function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Dato på EHF-formatet `YYYY-MM-DD`. */
export function formatEhfDate(
  value: string | Date | null | undefined,
): string {
  if (!value) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? ""
      : value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  if (match) return match[1];
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime())
    ? ""
    : parsed.toISOString().slice(0, 10);
}

const UNIT_CODES: Record<string, string> = {
  stk: "C62",
  stykk: "C62",
  piece: "C62",
  pcs: "C62",
  time: "HUR",
  timer: "HUR",
  hour: "HUR",
  hours: "HUR",
  dag: "DAY",
  dager: "DAY",
  day: "DAY",
  uke: "WEE",
  uker: "WEE",
  week: "WEE",
  måned: "MON",
  maned: "MON",
  mnd: "MON",
  month: "MON",
  m: "MTR",
  meter: "MTR",
  m2: "MTK",
  "m²": "MTK",
  kg: "KGM",
  l: "LTR",
  liter: "LTR",
  km: "KMT",
  pakke: "PA",
  sett: "SET",
  punkt: "C62",
};

/** UN/ECE-enhetskode for vanlige norske enheter. Ukjent enhet blir stk. */
export function ehfUnitCode(unit: string | null | undefined): string {
  const key = String(unit ?? "").trim().toLowerCase();
  return UNIT_CODES[key] ?? "C62";
}

/**
 * MVA-kategori fra `TaxRate.vatCode`. Ukjent eller manglende kode faller
 * tilbake til `Z` for nullsats og `S` for standard-/redusert sats.
 */
export function resolveVatCode(
  vatCode: string | null | undefined,
  vatRate: DecimalLike,
): EhfVatCategory {
  const normalized =
    typeof vatCode === "string" ? vatCode.trim().toUpperCase() : "";
  if (VAT_CATEGORY_SET.has(normalized)) return normalized as EhfVatCategory;
  return dec(vatRate).lessThanOrEqualTo(0) ? "Z" : "S";
}

function orgDigits(value: string | null | undefined): string {
  return String(value ?? "").replace(/\D/g, "");
}

function countryCode(party: EhfParty): string {
  const code = String(party.country ?? "NO").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "NO";
}

function vatNumberFor(party: EhfParty): string | null {
  if (party.vatRegistered === false) return null;
  const explicit = String(party.vatNumber ?? "").trim();
  if (explicit) return explicit;
  const org = orgDigits(party.orgNumber);
  if (!org) return null;
  const country = countryCode(party);
  return country === "NO" ? `NO${org}MVA` : `${country}${org}`;
}

function computeDocument(lines: EhfLine[]): ComputedDocument {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw new Error("EHF krever minst én linje");
  }

  const computed: ComputedLine[] = [];
  let lineExtension = new Prisma.Decimal(0);
  let allowanceTotal = new Prisma.Decimal(0);
  let taxTotal = new Prisma.Decimal(0);

  for (const line of lines) {
    const qty = dec(line.quantity);
    const unitPrice = dec(line.unitPrice);
    const vatRate = dec(line.vatRate);
    const gross = roundMoney(qty.mul(unitPrice));

    let net: Prisma.Decimal;
    if (isProvided(line.lineTotal)) {
      net = roundMoney(dec(line.lineTotal));
    } else {
      const discountAmount = dec(line.discountAmount);
      const discountPercent = dec(line.discountPercent);
      const discount = discountAmount.gt(0)
        ? roundMoney(discountAmount)
        : roundMoney(gross.mul(discountPercent).div(100));
      net = roundMoney(gross.sub(discount));
    }

    const vat = roundMoney(net.mul(vatRate).div(100));
    const allowance = gross.gt(net) ? gross.sub(net) : new Prisma.Decimal(0);
    const unit = String(line.unit ?? "").trim() || "stk";

    computed.push({
      description: String(line.description ?? "").trim() || "Vare",
      quantity: qty,
      unit,
      unitCode: ehfUnitCode(unit),
      unitPrice,
      gross,
      net,
      vat,
      allowance,
      vatRate,
      vatCode: resolveVatCode(line.vatCode, vatRate),
    });

    lineExtension = lineExtension.add(net);
    allowanceTotal = allowanceTotal.add(allowance);
    taxTotal = taxTotal.add(vat);
  }

  const roundedLineExtension = roundMoney(lineExtension);
  const roundedAllowance = roundMoney(allowanceTotal);
  const roundedTax = roundMoney(taxTotal);

  const groupMap = new Map<
    string,
    {
      vatCode: EhfVatCategory;
      rate: Prisma.Decimal;
      taxable: Prisma.Decimal;
      tax: Prisma.Decimal;
    }
  >();
  for (const line of computed) {
    const rate = line.vatRate.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const key = `${line.vatCode}|${rate.toFixed(2)}`;
    const existing = groupMap.get(key);
    if (existing) {
      existing.taxable = existing.taxable.add(line.net);
      existing.tax = existing.tax.add(line.vat);
    } else {
      groupMap.set(key, {
        vatCode: line.vatCode,
        rate,
        taxable: line.net,
        tax: line.vat,
      });
    }
  }
  const groups = [...groupMap.values()]
    .map((group) => ({
      ...group,
      taxable: roundMoney(group.taxable),
      tax: roundMoney(group.tax),
    }))
    .sort((a, b) => {
      const byRate = b.rate.comparedTo(a.rate);
      if (byRate !== 0) return byRate;
      return a.vatCode.localeCompare(b.vatCode);
    });

  return {
    lines: computed,
    groups,
    lineExtension: roundedLineExtension,
    allowanceTotal: roundedAllowance,
    taxTotal: roundedTax,
    taxInclusive: roundMoney(roundedLineExtension.add(roundedTax)),
  };
}

function partyXml(
  wrapper: "AccountingSupplierParty" | "AccountingCustomerParty",
  party: EhfParty,
  indent: number,
): string[] {
  const out: string[] = [];
  const pad = " ".repeat(indent);
  const name = String(party.name ?? "").trim() || "Ukjent";
  const org = orgDigits(party.orgNumber);
  const country = countryCode(party);
  const vatNumber = vatNumberFor(party);

  out.push(`${pad}<cac:${wrapper}>`);
  out.push(`${pad}  <cac:Party>`);
  if (org) {
    out.push(
      `${pad}    <cbc:EndpointID schemeID="0192">${escapeXml(org)}</cbc:EndpointID>`,
    );
  }
  out.push(`${pad}    <cac:PartyName>`);
  out.push(`${pad}      <cbc:Name>${escapeXml(name)}</cbc:Name>`);
  out.push(`${pad}    </cac:PartyName>`);
  out.push(`${pad}    <cac:PostalAddress>`);
  if (party.address) {
    out.push(
      `${pad}      <cbc:StreetName>${escapeXml(party.address)}</cbc:StreetName>`,
    );
  }
  if (party.city) {
    out.push(`${pad}      <cbc:CityName>${escapeXml(party.city)}</cbc:CityName>`);
  }
  if (party.postalCode) {
    out.push(
      `${pad}      <cbc:PostalZone>${escapeXml(party.postalCode)}</cbc:PostalZone>`,
    );
  }
  out.push(`${pad}      <cac:Country>`);
  out.push(
    `${pad}        <cbc:IdentificationCode>${escapeXml(country)}</cbc:IdentificationCode>`,
  );
  out.push(`${pad}      </cac:Country>`);
  out.push(`${pad}    </cac:PostalAddress>`);
  if (vatNumber) {
    out.push(`${pad}    <cac:PartyTaxScheme>`);
    out.push(`${pad}      <cbc:CompanyID>${escapeXml(vatNumber)}</cbc:CompanyID>`);
    out.push(`${pad}      <cac:TaxScheme>`);
    out.push(`${pad}        <cbc:ID>VAT</cbc:ID>`);
    out.push(`${pad}      </cac:TaxScheme>`);
    out.push(`${pad}    </cac:PartyTaxScheme>`);
  }
  out.push(`${pad}    <cac:PartyLegalEntity>`);
  out.push(`${pad}      <cbc:RegistrationName>${escapeXml(name)}</cbc:RegistrationName>`);
  if (org) {
    out.push(
      `${pad}      <cbc:CompanyID schemeID="0192">${escapeXml(org)}</cbc:CompanyID>`,
    );
  }
  out.push(`${pad}    </cac:PartyLegalEntity>`);
  if (party.contactName || party.email || party.phone) {
    out.push(`${pad}    <cac:Contact>`);
    if (party.contactName) {
      out.push(
        `${pad}      <cbc:Name>${escapeXml(party.contactName)}</cbc:Name>`,
      );
    }
    if (party.phone) {
      out.push(
        `${pad}      <cbc:Telephone>${escapeXml(party.phone)}</cbc:Telephone>`,
      );
    }
    if (party.email) {
      out.push(
        `${pad}      <cbc:ElectronicMail>${escapeXml(party.email)}</cbc:ElectronicMail>`,
      );
    }
    out.push(`${pad}    </cac:Contact>`);
  }
  out.push(`${pad}  </cac:Party>`);
  out.push(`${pad}</cac:${wrapper}>`);
  return out;
}

function paymentMeansXml(
  input: EhfDocumentBase,
  indent: number,
): string[] {
  const out: string[] = [];
  const pad = " ".repeat(indent);
  const bankAccount =
    String(input.seller.bankAccount ?? "").trim() ||
    String(input.seller.iban ?? "").trim();
  const bic = String(input.seller.bic ?? "").trim();
  const paymentId =
    String(input.kid ?? "").trim() || String(input.reference ?? "").trim();

  if (!bankAccount && !paymentId) return out;

  out.push(`${pad}<cac:PaymentMeans>`);
  out.push(`${pad}  <cbc:PaymentMeansCode>30</cbc:PaymentMeansCode>`);
  if (paymentId) {
    out.push(`${pad}  <cbc:PaymentID>${escapeXml(paymentId)}</cbc:PaymentID>`);
  }
  if (bankAccount) {
    out.push(`${pad}  <cac:PayeeFinancialAccount>`);
    out.push(`${pad}    <cbc:ID>${escapeXml(bankAccount)}</cbc:ID>`);
    out.push(`${pad}    <cbc:Name>${escapeXml(input.seller.name || "Selger")}</cbc:Name>`);
    if (bic) {
      out.push(`${pad}    <cac:FinancialInstitutionBranch>`);
      out.push(`${pad}      <cbc:ID>${escapeXml(bic)}</cbc:ID>`);
      out.push(`${pad}    </cac:FinancialInstitutionBranch>`);
    }
    out.push(`${pad}  </cac:PayeeFinancialAccount>`);
  }
  out.push(`${pad}</cac:PaymentMeans>`);
  return out;
}

function paymentTermsXml(input: EhfDocumentBase, indent: number): string[] {
  const terms = String(input.paymentTerms ?? "").trim();
  if (!terms) return [];
  const pad = " ".repeat(indent);
  return [
    `${pad}<cac:PaymentTerms>`,
    `${pad}  <cbc:Note>${escapeXml(terms)}</cbc:Note>`,
    `${pad}</cac:PaymentTerms>`,
  ];
}

function taxTotalXml(
  doc: ComputedDocument,
  currency: string,
  indent: number,
): string[] {
  const pad = " ".repeat(indent);
  const out: string[] = [];
  out.push(`${pad}<cac:TaxTotal>`);
  out.push(
    `${pad}  <cbc:TaxAmount currencyID="${escapeXml(currency)}">${money(doc.taxTotal)}</cbc:TaxAmount>`,
  );
  for (const group of doc.groups) {
    out.push(`${pad}  <cac:TaxSubtotal>`);
    out.push(
      `${pad}    <cbc:TaxableAmount currencyID="${escapeXml(currency)}">${money(group.taxable)}</cbc:TaxableAmount>`,
    );
    out.push(
      `${pad}    <cbc:TaxAmount currencyID="${escapeXml(currency)}">${money(group.tax)}</cbc:TaxAmount>`,
    );
    out.push(`${pad}    <cac:TaxCategory>`);
    out.push(`${pad}      <cbc:ID>${escapeXml(group.vatCode)}</cbc:ID>`);
    out.push(`${pad}      <cbc:Percent>${percent(group.rate)}</cbc:Percent>`);
    out.push(`${pad}      <cac:TaxScheme>`);
    out.push(`${pad}        <cbc:ID>VAT</cbc:ID>`);
    out.push(`${pad}      </cac:TaxScheme>`);
    out.push(`${pad}    </cac:TaxCategory>`);
    out.push(`${pad}  </cac:TaxSubtotal>`);
  }
  out.push(`${pad}</cac:TaxTotal>`);
  return out;
}

function legalMonetaryTotalXml(
  doc: ComputedDocument,
  currency: string,
  indent: number,
): string[] {
  const pad = " ".repeat(indent);
  const cur = escapeXml(currency);
  return [
    `${pad}<cac:LegalMonetaryTotal>`,
    `${pad}  <cbc:LineExtensionAmount currencyID="${cur}">${money(doc.lineExtension)}</cbc:LineExtensionAmount>`,
    `${pad}  <cbc:TaxExclusiveAmount currencyID="${cur}">${money(doc.lineExtension)}</cbc:TaxExclusiveAmount>`,
    `${pad}  <cbc:TaxInclusiveAmount currencyID="${cur}">${money(doc.taxInclusive)}</cbc:TaxInclusiveAmount>`,
    `${pad}  <cbc:AllowanceTotalAmount currencyID="${cur}">${money(doc.allowanceTotal)}</cbc:AllowanceTotalAmount>`,
    `${pad}  <cbc:PayableAmount currencyID="${cur}">${money(doc.taxInclusive)}</cbc:PayableAmount>`,
    `${pad}</cac:LegalMonetaryTotal>`,
  ];
}

function lineXml(
  line: ComputedLine,
  index: number,
  currency: string,
  lineTag: "InvoiceLine" | "CreditNoteLine",
  quantityTag: "InvoicedQuantity" | "CreditedQuantity",
  indent: number,
): string[] {
  const pad = " ".repeat(indent);
  const cur = escapeXml(currency);
  const out: string[] = [];
  out.push(`${pad}<cac:${lineTag}>`);
  out.push(`${pad}  <cbc:ID>${index + 1}</cbc:ID>`);
  out.push(
    `${pad}  <cbc:${quantityTag} unitCode="${escapeXml(line.unitCode)}">${quantity(line.quantity)}</cbc:${quantityTag}>`,
  );
  out.push(
    `${pad}  <cbc:LineExtensionAmount currencyID="${cur}">${money(line.net)}</cbc:LineExtensionAmount>`,
  );
  if (line.allowance.gt(0)) {
    out.push(`${pad}  <cac:AllowanceCharge>`);
    out.push(`${pad}    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>`);
    out.push(`${pad}    <cbc:AllowanceChargeReason>Rabatt</cbc:AllowanceChargeReason>`);
    out.push(
      `${pad}    <cbc:Amount currencyID="${cur}">${money(line.allowance)}</cbc:Amount>`,
    );
    out.push(`${pad}    <cbc:BaseAmount currencyID="${cur}">${money(line.gross)}</cbc:BaseAmount>`);
    out.push(`${pad}  </cac:AllowanceCharge>`);
  }
  out.push(`${pad}  <cac:Item>`);
  out.push(`${pad}    <cbc:Name>${escapeXml(line.description)}</cbc:Name>`);
  out.push(`${pad}    <cac:ClassifiedTaxCategory>`);
  out.push(`${pad}      <cbc:ID>${escapeXml(line.vatCode)}</cbc:ID>`);
  out.push(`${pad}      <cbc:Percent>${percent(line.vatRate)}</cbc:Percent>`);
  out.push(`${pad}      <cac:TaxScheme>`);
  out.push(`${pad}        <cbc:ID>VAT</cbc:ID>`);
  out.push(`${pad}      </cac:TaxScheme>`);
  out.push(`${pad}    </cac:ClassifiedTaxCategory>`);
  out.push(`${pad}  </cac:Item>`);
  out.push(`${pad}  <cac:Price>`);
  out.push(
    `${pad}    <cbc:PriceAmount currencyID="${cur}">${money(line.unitPrice)}</cbc:PriceAmount>`,
  );
  out.push(
    `${pad}    <cbc:BaseQuantity unitCode="${escapeXml(line.unitCode)}">1</cbc:BaseQuantity>`,
  );
  out.push(`${pad}  </cac:Price>`);
  out.push(`${pad}</cac:${lineTag}>`);
  return out;
}

function documentNotes(input: EhfDocumentBase): string[] {
  const notes: string[] = [];
  const note = String(input.notes ?? "").trim();
  if (note) notes.push(note);
  return notes;
}

function rootOpen(
  root: "Invoice" | "CreditNote",
  namespace: string,
): string {
  return (
    `<${root} xmlns="${namespace}" ` +
    `xmlns:cac="${EHF_CAC_NAMESPACE}" xmlns:cbc="${EHF_CBC_NAMESPACE}">`
  );
}

/** Bygger EHF Billing 3.0 XML for en faktura. */
export function buildInvoiceEhfXml(input: EhfInvoiceInput): string {
  const issueDate = formatEhfDate(input.issueDate);
  if (!issueDate) throw new Error("EHF mangler gyldig utstedelsesdato");
  const invoiceNumber = String(input.invoiceNumber ?? "").trim();
  if (!invoiceNumber) throw new Error("EHF mangler fakturanummer");
  const currency = String(input.currency ?? "").trim().toUpperCase() || "NOK";
  const doc = computeDocument(input.lines);
  const lines: string[] = [];

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(rootOpen("Invoice", EHF_INVOICE_NAMESPACE));
  lines.push(`  <cbc:CustomizationID>${escapeXml(PEPPOL_BILLING_CUSTOMIZATION_ID)}</cbc:CustomizationID>`);
  lines.push(`  <cbc:ProfileID>${escapeXml(PEPPOL_BILLING_PROFILE_ID)}</cbc:ProfileID>`);
  lines.push(`  <cbc:ID>${escapeXml(invoiceNumber)}</cbc:ID>`);
  lines.push(`  <cbc:IssueDate>${escapeXml(issueDate)}</cbc:IssueDate>`);
  const dueDate = formatEhfDate(input.dueDate);
  if (dueDate) lines.push(`  <cbc:DueDate>${escapeXml(dueDate)}</cbc:DueDate>`);
  lines.push("  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>");
  for (const note of documentNotes(input)) {
    lines.push(`  <cbc:Note>${escapeXml(note)}</cbc:Note>`);
  }
  lines.push(`  <cbc:DocumentCurrencyCode>${escapeXml(currency)}</cbc:DocumentCurrencyCode>`);
  const buyerReference = String(input.buyerReference ?? "").trim();
  if (buyerReference) {
    lines.push(`  <cbc:BuyerReference>${escapeXml(buyerReference)}</cbc:BuyerReference>`);
  }
  lines.push(...partyXml("AccountingSupplierParty", input.seller, 2));
  lines.push(...partyXml("AccountingCustomerParty", input.buyer, 2));
  lines.push(...paymentMeansXml(input, 2));
  lines.push(...paymentTermsXml(input, 2));
  lines.push(...taxTotalXml(doc, currency, 2));
  lines.push(...legalMonetaryTotalXml(doc, currency, 2));
  doc.lines.forEach((line, index) => {
    lines.push(
      ...lineXml(line, index, currency, "InvoiceLine", "InvoicedQuantity", 2),
    );
  });
  lines.push("</Invoice>");
  return `${lines.join("\n")}\n`;
}

/** Bygger EHF Billing 3.0 XML for en kreditnota med referanse til fakturaen. */
export function buildCreditNoteEhfXml(input: EhfCreditNoteInput): string {
  const issueDate = formatEhfDate(input.issueDate);
  if (!issueDate) throw new Error("EHF mangler gyldig utstedelsesdato");
  const creditNoteNumber = String(input.creditNoteNumber ?? "").trim();
  if (!creditNoteNumber) throw new Error("EHF mangler kreditnotanummer");
  const originalInvoiceNumber = String(input.originalInvoiceNumber ?? "").trim();
  if (!originalInvoiceNumber) {
    throw new Error("EHF mangler referanse til originalfaktura");
  }
  const currency = String(input.currency ?? "").trim().toUpperCase() || "NOK";
  const doc = computeDocument(input.lines);
  const lines: string[] = [];

  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(rootOpen("CreditNote", EHF_CREDIT_NOTE_NAMESPACE));
  lines.push(`  <cbc:CustomizationID>${escapeXml(PEPPOL_BILLING_CUSTOMIZATION_ID)}</cbc:CustomizationID>`);
  lines.push(`  <cbc:ProfileID>${escapeXml(PEPPOL_BILLING_PROFILE_ID)}</cbc:ProfileID>`);
  lines.push(`  <cbc:ID>${escapeXml(creditNoteNumber)}</cbc:ID>`);
  lines.push(`  <cbc:IssueDate>${escapeXml(issueDate)}</cbc:IssueDate>`);
  lines.push("  <cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
  const reason = String(input.reason ?? "").trim();
  if (reason) lines.push(`  <cbc:Note>${escapeXml(reason)}</cbc:Note>`);
  for (const note of documentNotes(input)) {
    lines.push(`  <cbc:Note>${escapeXml(note)}</cbc:Note>`);
  }
  lines.push(`  <cbc:DocumentCurrencyCode>${escapeXml(currency)}</cbc:DocumentCurrencyCode>`);
  lines.push("  <cac:BillingReference>");
  lines.push("    <cac:InvoiceDocumentReference>");
  lines.push(`      <cbc:ID>${escapeXml(originalInvoiceNumber)}</cbc:ID>`);
  const originalDate = formatEhfDate(input.originalInvoiceDate);
  if (originalDate) {
    lines.push(`      <cbc:IssueDate>${escapeXml(originalDate)}</cbc:IssueDate>`);
  }
  lines.push("    </cac:InvoiceDocumentReference>");
  lines.push("  </cac:BillingReference>");
  lines.push(...partyXml("AccountingSupplierParty", input.seller, 2));
  lines.push(...partyXml("AccountingCustomerParty", input.buyer, 2));
  lines.push(...paymentMeansXml(input, 2));
  lines.push(...paymentTermsXml(input, 2));
  lines.push(...taxTotalXml(doc, currency, 2));
  lines.push(...legalMonetaryTotalXml(doc, currency, 2));
  doc.lines.forEach((line, index) => {
    lines.push(
      ...lineXml(line, index, currency, "CreditNoteLine", "CreditedQuantity", 2),
    );
  });
  lines.push("</CreditNote>");
  return `${lines.join("\n")}\n`;
}

/** Kort alias for kallere som vil ha «generate»-navnet. */
export const generateInvoiceEhfXml = buildInvoiceEhfXml;
export const generateCreditNoteEhfXml = buildCreditNoteEhfXml;
