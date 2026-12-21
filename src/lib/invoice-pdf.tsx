// i18n-ignore-file: PDF-etiketter er lokale data keyet på språk.
import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import {
  partyAddressLines,
  type DocumentSnapshot,
  type SnapshotParty,
} from "@/lib/invoice-snapshot";

export type InvoicePdfLabels = {
  invoice: string;
  creditNote: string;
  invoiceNumber: string;
  creditNoteNumber: string;
  issueDate: string;
  dueDate: string;
  originalInvoice: string;
  seller: string;
  buyer: string;
  orgNumber: string;
  vatNumber: string;
  email: string;
  phone: string;
  bankAccount: string;
  iban: string;
  bic: string;
  kid: string;
  reference: string;
  quote: string;
  order: string;
  workOrder: string;
  report: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  vatRate: string;
  vatCode: string;
  lineTotal: string;
  subtotal: string;
  discountTotal: string;
  vatTotal: string;
  total: string;
  totalNok: string;
  vatBreakdown: string;
  taxable: string;
  vat: string;
  notes: string;
  reason: string;
  generated: string;
  currency: string;
  exchangeRate: string;
  paymentTerms: string;
};

const LABELS: Record<string, InvoicePdfLabels> = {
  nb: {
    invoice: "Faktura",
    creditNote: "Kreditnota",
    invoiceNumber: "Fakturanummer",
    creditNoteNumber: "Kreditnotanummer",
    issueDate: "Fakturadato",
    dueDate: "Forfallsdato",
    originalInvoice: "Originalfaktura",
    seller: "Selger",
    buyer: "Kjøper",
    orgNumber: "Org.nr.",
    vatNumber: "MVA-nr.",
    email: "E-post",
    phone: "Telefon",
    bankAccount: "Bankkonto",
    iban: "IBAN",
    bic: "BIC",
    kid: "KID",
    reference: "Referanse",
    quote: "Tilbud",
    order: "Ordre",
    workOrder: "Oppdrag",
    report: "Rapport",
    description: "Beskrivelse",
    quantity: "Antall",
    unitPrice: "Pris",
    discount: "Rabatt",
    vatRate: "MVA",
    vatCode: "MVA-kode",
    lineTotal: "Sum",
    subtotal: "Netto",
    discountTotal: "Rabatt totalt",
    vatTotal: "MVA totalt",
    total: "Totalt",
    totalNok: "Totalt i NOK",
    vatBreakdown: "MVA-spesifikasjon",
    taxable: "Grunnlag",
    vat: "MVA",
    notes: "Notater",
    reason: "Årsak",
    generated: "Generert",
    currency: "Valuta",
    exchangeRate: "Kurs til NOK",
    paymentTerms: "Betaling",
  },
  en: {
    invoice: "Invoice",
    creditNote: "Credit note",
    invoiceNumber: "Invoice number",
    creditNoteNumber: "Credit note number",
    issueDate: "Issue date",
    dueDate: "Due date",
    originalInvoice: "Original invoice",
    seller: "Seller",
    buyer: "Buyer",
    orgNumber: "Org. no.",
    vatNumber: "VAT no.",
    email: "E-mail",
    phone: "Phone",
    bankAccount: "Bank account",
    iban: "IBAN",
    bic: "BIC",
    kid: "KID",
    reference: "Reference",
    quote: "Quote",
    order: "Order",
    workOrder: "Work order",
    report: "Report",
    description: "Description",
    quantity: "Quantity",
    unitPrice: "Price",
    discount: "Discount",
    vatRate: "VAT",
    vatCode: "VAT code",
    lineTotal: "Total",
    subtotal: "Net",
    discountTotal: "Total discount",
    vatTotal: "Total VAT",
    total: "Total",
    totalNok: "Total in NOK",
    vatBreakdown: "VAT specification",
    taxable: "Taxable",
    vat: "VAT",
    notes: "Notes",
    reason: "Reason",
    generated: "Generated",
    currency: "Currency",
    exchangeRate: "Rate to NOK",
    paymentTerms: "Payment",
  },
  pl: {
    invoice: "Faktura",
    creditNote: "Faktura korygująca",
    invoiceNumber: "Numer faktury",
    creditNoteNumber: "Numer korekty",
    issueDate: "Data wystawienia",
    dueDate: "Termin płatności",
    originalInvoice: "Pierwotna faktura",
    seller: "Sprzedawca",
    buyer: "Nabywca",
    orgNumber: "Nr org.",
    vatNumber: "Nr VAT",
    email: "E-mail",
    phone: "Telefon",
    bankAccount: "Konto bankowe",
    iban: "IBAN",
    bic: "BIC",
    kid: "KID",
    reference: "Referencja",
    quote: "Oferta",
    order: "Zamówienie",
    workOrder: "Zlecenie",
    report: "Raport",
    description: "Opis",
    quantity: "Ilość",
    unitPrice: "Cena",
    discount: "Rabat",
    vatRate: "VAT",
    vatCode: "Kod VAT",
    lineTotal: "Suma",
    subtotal: "Netto",
    discountTotal: "Rabat łącznie",
    vatTotal: "VAT łącznie",
    total: "Razem",
    totalNok: "Razem w NOK",
    vatBreakdown: "Specyfikacja VAT",
    taxable: "Podstawa",
    vat: "VAT",
    notes: "Uwagi",
    reason: "Powód",
    generated: "Wygenerowano",
    currency: "Waluta",
    exchangeRate: "Kurs do NOK",
    paymentTerms: "Płatność",
  },
  de: {
    invoice: "Rechnung",
    creditNote: "Gutschrift",
    invoiceNumber: "Rechnungsnummer",
    creditNoteNumber: "Gutschriftnummer",
    issueDate: "Rechnungsdatum",
    dueDate: "Fälligkeitsdatum",
    originalInvoice: "Originalrechnung",
    seller: "Verkäufer",
    buyer: "Käufer",
    orgNumber: "Org.-Nr.",
    vatNumber: "USt-IdNr.",
    email: "E-Mail",
    phone: "Telefon",
    bankAccount: "Bankkonto",
    iban: "IBAN",
    bic: "BIC",
    kid: "KID",
    reference: "Referenz",
    quote: "Angebot",
    order: "Auftrag",
    workOrder: "Arbeitsauftrag",
    report: "Bericht",
    description: "Beschreibung",
    quantity: "Menge",
    unitPrice: "Preis",
    discount: "Rabatt",
    vatRate: "MwSt.",
    vatCode: "MwSt.-Code",
    lineTotal: "Summe",
    subtotal: "Netto",
    discountTotal: "Rabatt gesamt",
    vatTotal: "MwSt. gesamt",
    total: "Gesamt",
    totalNok: "Gesamt in NOK",
    vatBreakdown: "MwSt.-Aufstellung",
    taxable: "Bemessung",
    vat: "MwSt.",
    notes: "Notizen",
    reason: "Grund",
    generated: "Erstellt",
    currency: "Währung",
    exchangeRate: "Kurs zu NOK",
    paymentTerms: "Zahlung",
  },
};

export function invoicePdfLabels(locale?: string | null): InvoicePdfLabels {
  const key = String(locale ?? "").toLowerCase();
  return LABELS[key] ?? LABELS.nb;
}

const UNSUPPORTED =
  /[^\t\n\r\u0020-\u007e\u00a0-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]/g;

const pdfText = (value: unknown): string =>
  String(value ?? "").replace(UNSUPPORTED, "");

function money(value: string, currency: string): string {
  const number = Number(String(value).replace(",", "."));
  if (!Number.isFinite(number)) return pdfText(value);
  try {
    return new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(number);
  } catch {
    return `${value} ${currency}`;
  }
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingHorizontal: 36,
    paddingBottom: 48,
    fontSize: 9.5,
    fontFamily: "Helvetica",
    color: "#101310",
    lineHeight: 1.35,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottomWidth: 2,
    borderBottomColor: "#101310",
    paddingBottom: 12,
    marginBottom: 14,
  },
  kind: {
    fontSize: 8,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: "#62685f",
  },
  title: { fontSize: 21, fontFamily: "Helvetica-Bold", marginTop: 2 },
  headerRight: { alignItems: "flex-end" },
  company: { fontSize: 11, fontFamily: "Helvetica-Bold", textAlign: "right" },
  muted: { color: "#62685f", fontSize: 8 },
  section: { marginBottom: 12 },
  sectionTitle: {
    fontSize: 8,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: "#62685f",
    marginBottom: 4,
    fontFamily: "Helvetica-Bold",
  },
  partyGrid: { flexDirection: "row", gap: 18 },
  partyColumn: { flex: 1 },
  partyName: { fontFamily: "Helvetica-Bold", fontSize: 10 },
  metaGrid: { flexDirection: "row", gap: 18, marginTop: 10 },
  metaBlock: { flex: 1 },
  row: { flexDirection: "row", marginBottom: 1.5 },
  label: { width: 104, color: "#62685f", fontSize: 8.5 },
  value: { flex: 1, fontSize: 8.5 },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#101310",
    paddingBottom: 3,
    marginBottom: 3,
    fontFamily: "Helvetica-Bold",
    fontSize: 7.5,
    textTransform: "uppercase",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#dedcd1",
    paddingVertical: 3.5,
  },
  colDesc: { flex: 3, paddingRight: 4 },
  colQty: { width: 48, textAlign: "right", paddingRight: 4 },
  colPrice: { width: 66, textAlign: "right", paddingRight: 4 },
  colDiscount: { width: 54, textAlign: "right", paddingRight: 4 },
  colVat: { width: 44, textAlign: "right", paddingRight: 4 },
  colTotal: { width: 68, textAlign: "right" },
  totalsWrap: { flexDirection: "row", justifyContent: "flex-end", marginTop: 8 },
  totals: { width: 240 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  totalLabel: { color: "#3d423c" },
  totalValue: { fontFamily: "Helvetica-Bold" },
  grandTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#101310",
    paddingTop: 3,
    marginTop: 2,
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
  },
  note: {
    marginTop: 8,
    padding: 7,
    backgroundColor: "#f2efe6",
    borderLeftWidth: 3,
    borderLeftColor: "#101310",
    fontSize: 8,
  },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 36,
    right: 36,
    fontSize: 7.5,
    color: "#62685f",
    borderTopWidth: 0.5,
    borderTopColor: "#dedcd1",
    paddingTop: 6,
  },
});

function PartyBlock({
  party,
  labels,
  title,
}: {
  party: SnapshotParty;
  labels: InvoicePdfLabels;
  title: string;
}) {
  const address = partyAddressLines(party);
  return (
    <View style={styles.partyColumn}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.partyName}>{pdfText(party.name)}</Text>
      {party.orgNumber ? (
        <Text style={styles.value}>
          {labels.orgNumber}: {pdfText(party.orgNumber)}
        </Text>
      ) : null}
      {party.vatNumber ? (
        <Text style={styles.value}>
          {labels.vatNumber}: {pdfText(party.vatNumber)}
        </Text>
      ) : null}
      {address.map((line) => (
        <Text key={line} style={styles.value}>
          {pdfText(line)}
        </Text>
      ))}
      {party.email ? (
        <Text style={styles.value}>
          {labels.email}: {pdfText(party.email)}
        </Text>
      ) : null}
      {party.phone ? (
        <Text style={styles.value}>
          {labels.phone}: {pdfText(party.phone)}
        </Text>
      ) : null}
      {party.bankAccount ? (
        <Text style={styles.value}>
          {labels.bankAccount}: {pdfText(party.bankAccount)}
        </Text>
      ) : null}
      {party.iban ? (
        <Text style={styles.value}>
          {labels.iban}: {pdfText(party.iban)}
        </Text>
      ) : null}
      {party.bic ? (
        <Text style={styles.value}>
          {labels.bic}: {pdfText(party.bic)}
        </Text>
      ) : null}
    </View>
  );
}

export function InvoicePdfDocument({
  snapshot,
  locale,
}: {
  snapshot: DocumentSnapshot;
  locale?: string | null;
}) {
  const labels = invoicePdfLabels(locale);
  const isCredit = snapshot.kind === "credit_note";
  const title = isCredit ? labels.creditNote : labels.invoice;
  const currency = snapshot.currency || "NOK";
  const references = snapshot.references;

  return (
    <Document title={`${title} ${snapshot.documentNumber}`} author={snapshot.seller.name}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.kind}>{title}</Text>
            <Text style={styles.title}>{pdfText(snapshot.documentNumber)}</Text>
            <Text style={styles.muted}>
              {labels.issueDate}: {pdfText(snapshot.issueDate)}
            </Text>
            {snapshot.dueDate ? (
              <Text style={styles.muted}>
                {labels.dueDate}: {pdfText(snapshot.dueDate)}
              </Text>
            ) : null}
            {isCredit && snapshot.creditNote?.invoiceNumber ? (
              <Text style={styles.muted}>
                {labels.originalInvoice}: {pdfText(snapshot.creditNote.invoiceNumber)}
                {snapshot.creditNote.invoiceDate
                  ? ` (${pdfText(snapshot.creditNote.invoiceDate)})`
                  : ""}
              </Text>
            ) : null}
          </View>
          <View style={styles.headerRight}>
            <Text style={styles.company}>{pdfText(snapshot.seller.name)}</Text>
            {snapshot.seller.orgNumber ? (
              <Text style={styles.muted}>
                {labels.orgNumber}: {pdfText(snapshot.seller.orgNumber)}
              </Text>
            ) : null}
            {snapshot.seller.vatRegistered !== false && snapshot.seller.orgNumber ? (
              <Text style={styles.muted}>
                {labels.vatNumber}: {pdfText(`NO${snapshot.seller.orgNumber}MVA`)}
              </Text>
            ) : null}
            {partyAddressLines(snapshot.seller).map((line) => (
              <Text key={line} style={styles.muted}>
                {pdfText(line)}
              </Text>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.partyGrid}>
            <PartyBlock party={snapshot.seller} labels={labels} title={labels.seller} />
            <PartyBlock party={snapshot.buyer} labels={labels} title={labels.buyer} />
          </View>
          <View style={styles.metaGrid}>
            <View style={styles.metaBlock}>
              {snapshot.contactName ? (
                <Text style={styles.value}>{pdfText(snapshot.contactName)}</Text>
              ) : null}
              {snapshot.kid ? (
                <Text style={styles.value}>
                  {labels.kid}: {pdfText(snapshot.kid)}
                </Text>
              ) : null}
              {currency !== "NOK" ? (
                <Text style={styles.value}>
                  {labels.currency}: {pdfText(currency)} · {labels.exchangeRate}:{" "}
                  {pdfText(snapshot.exchangeRate)}
                </Text>
              ) : null}
            </View>
            <View style={styles.metaBlock}>
              {references.quoteNumber ? (
                <Text style={styles.value}>
                  {labels.quote}: {pdfText(references.quoteNumber)}
                </Text>
              ) : null}
              {references.orderNumber ? (
                <Text style={styles.value}>
                  {labels.order}: {pdfText(references.orderNumber)}
                </Text>
              ) : null}
              {references.workOrderReference ? (
                <Text style={styles.value}>
                  {labels.workOrder}: {pdfText(references.workOrderReference)}
                </Text>
              ) : null}
              {references.reportNumber ? (
                <Text style={styles.value}>
                  {labels.report}: {pdfText(references.reportNumber)}
                </Text>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.tableHeader}>
            <Text style={styles.colDesc}>{labels.description}</Text>
            <Text style={styles.colQty}>{labels.quantity}</Text>
            <Text style={styles.colPrice}>{labels.unitPrice}</Text>
            <Text style={styles.colDiscount}>{labels.discount}</Text>
            <Text style={styles.colVat}>{labels.vatRate}</Text>
            <Text style={styles.colTotal}>{labels.lineTotal}</Text>
          </View>
          {snapshot.lines.map((line, index) => (
            <View key={`${index}-${line.description}`} style={styles.tableRow}>
              <View style={styles.colDesc}>
                <Text>{pdfText(line.description)}</Text>
                {line.vatCode ? (
                  <Text style={styles.muted}>
                    {labels.vatCode}: {pdfText(line.vatCode)}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.colQty}>
                {pdfText(line.quantity)} {pdfText(line.unit)}
              </Text>
              <Text style={styles.colPrice}>{money(line.unitPrice, currency)}</Text>
              <Text style={styles.colDiscount}>
                {Number(line.lineDiscount) > 0
                  ? money(line.lineDiscount, currency)
                  : "–"}
              </Text>
              <Text style={styles.colVat}>{pdfText(line.vatRate)} %</Text>
              <Text style={styles.colTotal}>{money(line.lineTotal, currency)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.totalsWrap}>
          <View style={styles.totals}>
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>{labels.subtotal}</Text>
              <Text style={styles.totalValue}>{money(snapshot.subtotal, currency)}</Text>
            </View>
            {Number(snapshot.discountTotal) > 0 ? (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>{labels.discountTotal}</Text>
                <Text style={styles.totalValue}>
                  {money(snapshot.discountTotal, currency)}
                </Text>
              </View>
            ) : null}
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>{labels.vatTotal}</Text>
              <Text style={styles.totalValue}>{money(snapshot.vatTotal, currency)}</Text>
            </View>
            <View style={styles.grandTotal}>
              <Text>{labels.total}</Text>
              <Text>{money(snapshot.total, currency)}</Text>
            </View>
            {currency !== "NOK" ? (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>{labels.totalNok}</Text>
                <Text style={styles.totalValue}>{money(snapshot.totalNok, "NOK")}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {snapshot.vatBreakdown.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{labels.vatBreakdown}</Text>
            <View style={styles.tableHeader}>
              <Text style={styles.colDesc}>{labels.vatRate}</Text>
              <Text style={styles.colPrice}>{labels.taxable}</Text>
              <Text style={styles.colPrice}>{labels.vat}</Text>
              <Text style={styles.colVat}>{labels.vatCode}</Text>
            </View>
            {snapshot.vatBreakdown.map((entry) => (
              <View key={entry.vatRate} style={styles.tableRow}>
                <Text style={styles.colDesc}>{pdfText(entry.vatRate)} %</Text>
                <Text style={styles.colPrice}>
                  {money(entry.taxableAmount, currency)}
                </Text>
                <Text style={styles.colPrice}>{money(entry.vatAmount, currency)}</Text>
                <Text style={styles.colVat}>{pdfText(entry.vatCode ?? "")}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {isCredit && snapshot.creditNote?.reason ? (
          <View style={styles.note}>
            <Text>
              {labels.reason}: {pdfText(snapshot.creditNote.reason)}
            </Text>
          </View>
        ) : null}

        {snapshot.notes ? (
          <View style={styles.note}>
            <Text>{pdfText(snapshot.notes)}</Text>
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>
            {labels.generated} {pdfText(snapshot.generatedAt)} ·{" "}
            {pdfText(snapshot.seller.name)}
          </Text>
          <Text>{pdfText(snapshot.documentNumber)}</Text>
        </View>
      </Page>
    </Document>
  );
}

export async function renderInvoicePdf(
  snapshot: DocumentSnapshot,
  locale?: string | null,
): Promise<Buffer> {
  return renderToBuffer(
    <InvoicePdfDocument snapshot={snapshot} locale={locale} />,
  );
}
