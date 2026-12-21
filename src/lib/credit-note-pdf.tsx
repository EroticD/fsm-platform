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

export type CreditNotePdfLabels = {
  title: string;
  number: string;
  issueDate: string;
  originalInvoice: string;
  seller: string;
  buyer: string;
  orgNumber: string;
  vatNumber: string;
  email: string;
  phone: string;
  description: string;
  quantity: string;
  unitPrice: string;
  vatRate: string;
  vatCode: string;
  lineTotal: string;
  subtotal: string;
  vatTotal: string;
  total: string;
  totalNok: string;
  vatBreakdown: string;
  taxable: string;
  vat: string;
  reason: string;
  generated: string;
  currency: string;
  exchangeRate: string;
};

const LABELS: Record<string, CreditNotePdfLabels> = {
  nb: {
    title: "Kreditnota",
    number: "Kreditnotanummer",
    issueDate: "Kreditnotadato",
    originalInvoice: "Originalfaktura",
    seller: "Selger",
    buyer: "Kjøper",
    orgNumber: "Org.nr.",
    vatNumber: "MVA-nr.",
    email: "E-post",
    phone: "Telefon",
    description: "Beskrivelse",
    quantity: "Antall",
    unitPrice: "Pris",
    vatRate: "MVA",
    vatCode: "MVA-kode",
    lineTotal: "Sum",
    subtotal: "Netto",
    vatTotal: "MVA",
    total: "Totalt",
    totalNok: "Totalt i NOK",
    vatBreakdown: "MVA-spesifikasjon",
    taxable: "Grunnlag",
    vat: "MVA",
    reason: "Årsak",
    generated: "Generert",
    currency: "Valuta",
    exchangeRate: "Kurs til NOK",
  },
  en: {
    title: "Credit note",
    number: "Credit note number",
    issueDate: "Credit note date",
    originalInvoice: "Original invoice",
    seller: "Seller",
    buyer: "Buyer",
    orgNumber: "Org. no.",
    vatNumber: "VAT no.",
    email: "E-mail",
    phone: "Phone",
    description: "Description",
    quantity: "Quantity",
    unitPrice: "Price",
    vatRate: "VAT",
    vatCode: "VAT code",
    lineTotal: "Total",
    subtotal: "Net",
    vatTotal: "VAT",
    total: "Total",
    totalNok: "Total in NOK",
    vatBreakdown: "VAT specification",
    taxable: "Taxable",
    vat: "VAT",
    reason: "Reason",
    generated: "Generated",
    currency: "Currency",
    exchangeRate: "Rate to NOK",
  },
  pl: {
    title: "Faktura korygująca",
    number: "Numer korekty",
    issueDate: "Data korekty",
    originalInvoice: "Pierwotna faktura",
    seller: "Sprzedawca",
    buyer: "Nabywca",
    orgNumber: "Nr org.",
    vatNumber: "Nr VAT",
    email: "E-mail",
    phone: "Telefon",
    description: "Opis",
    quantity: "Ilość",
    unitPrice: "Cena",
    vatRate: "VAT",
    vatCode: "Kod VAT",
    lineTotal: "Suma",
    subtotal: "Netto",
    vatTotal: "VAT",
    total: "Razem",
    totalNok: "Razem w NOK",
    vatBreakdown: "Specyfikacja VAT",
    taxable: "Podstawa",
    vat: "VAT",
    reason: "Powód",
    generated: "Wygenerowano",
    currency: "Waluta",
    exchangeRate: "Kurs do NOK",
  },
  de: {
    title: "Gutschrift",
    number: "Gutschriftnummer",
    issueDate: "Gutschriftdatum",
    originalInvoice: "Originalrechnung",
    seller: "Verkäufer",
    buyer: "Käufer",
    orgNumber: "Org.-Nr.",
    vatNumber: "USt-IdNr.",
    email: "E-Mail",
    phone: "Telefon",
    description: "Beschreibung",
    quantity: "Menge",
    unitPrice: "Preis",
    vatRate: "MwSt.",
    vatCode: "MwSt.-Code",
    lineTotal: "Summe",
    subtotal: "Netto",
    vatTotal: "MwSt.",
    total: "Gesamt",
    totalNok: "Gesamt in NOK",
    vatBreakdown: "MwSt.-Aufstellung",
    taxable: "Bemessung",
    vat: "MwSt.",
    reason: "Grund",
    generated: "Erstellt",
    currency: "Währung",
    exchangeRate: "Kurs zu NOK",
  },
};

export function creditNotePdfLabels(locale?: string | null): CreditNotePdfLabels {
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
  value: { fontSize: 8.5 },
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
  colQty: { width: 52, textAlign: "right", paddingRight: 4 },
  colPrice: { width: 70, textAlign: "right", paddingRight: 4 },
  colVat: { width: 46, textAlign: "right", paddingRight: 4 },
  colTotal: { width: 74, textAlign: "right" },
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
  labels: CreditNotePdfLabels;
  title: string;
}) {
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
      {partyAddressLines(party).map((line) => (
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
    </View>
  );
}

export function CreditNotePdfDocument({
  snapshot,
  locale,
}: {
  snapshot: DocumentSnapshot;
  locale?: string | null;
}) {
  const labels = creditNotePdfLabels(locale);
  const currency = snapshot.currency || "NOK";
  return (
    <Document
      title={`${labels.title} ${snapshot.documentNumber}`}
      author={snapshot.seller.name}
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View>
            <Text style={styles.kind}>{labels.title}</Text>
            <Text style={styles.title}>{pdfText(snapshot.documentNumber)}</Text>
            <Text style={styles.muted}>
              {labels.issueDate}: {pdfText(snapshot.issueDate)}
            </Text>
            {snapshot.creditNote?.invoiceNumber ? (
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
          {currency !== "NOK" ? (
            <Text style={styles.muted}>
              {labels.currency}: {pdfText(currency)} · {labels.exchangeRate}:{" "}
              {pdfText(snapshot.exchangeRate)}
            </Text>
          ) : null}
        </View>

        <View style={styles.section}>
          <View style={styles.tableHeader}>
            <Text style={styles.colDesc}>{labels.description}</Text>
            <Text style={styles.colQty}>{labels.quantity}</Text>
            <Text style={styles.colPrice}>{labels.unitPrice}</Text>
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

        {snapshot.creditNote?.reason ? (
          <View style={styles.note}>
            <Text>
              {labels.reason}: {pdfText(snapshot.creditNote.reason)}
            </Text>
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

export async function renderCreditNotePdf(
  snapshot: DocumentSnapshot,
  locale?: string | null,
): Promise<Buffer> {
  return renderToBuffer(
    <CreditNotePdfDocument snapshot={snapshot} locale={locale} />,
  );
}
