// i18n-ignore-file: PDF-etiketter er lokale data keyet på språk. react-pdf har
// ikke tilgang til next-intl-konteksten, så alle fire språk ligger her.
import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";

export type QuotePdfParty = {
  name: string;
  orgNumber?: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  country?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  bankAccount?: string | null;
  iban?: string | null;
  bic?: string | null;
  vatRegistered?: boolean | null;
};

export type QuotePdfLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  vatRate: string;
  discountPercent: string;
  discountAmount: string;
  lineTotal: string;
  lineVat: string;
};

export type QuotePdfVatEntry = {
  vatRate: string;
  taxableAmount: string;
  vatAmount: string;
};

export type QuotePdfData = {
  quoteNumber: string | null;
  title: string;
  status: string;
  version: number;
  seller: QuotePdfParty;
  buyer: QuotePdfParty;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  departmentName?: string | null;
  currency: string;
  exchangeRate: string;
  subtotal: string;
  discountPercent: string;
  discountAmount: string;
  discountTotal: string;
  vatTotal: string;
  total: string;
  totalNok: string;
  vatRate: string;
  validUntil: string | null;
  notes: string | null;
  termsFooter?: string | null;
  lines: QuotePdfLine[];
  vatBreakdown: QuotePdfVatEntry[];
  acceptedBy?: string | null;
  acceptedComment?: string | null;
  acceptedAt?: string | null;
  rejectedBy?: string | null;
  rejectedReason?: string | null;
  rejectedAt?: string | null;
};

export type QuotePdfLabels = {
  title: string;
  quoteNumber: string;
  version: string;
  status: string;
  seller: string;
  buyer: string;
  orgNumber: string;
  address: string;
  email: string;
  phone: string;
  contact: string;
  department: string;
  validUntil: string;
  currency: string;
  exchangeRate: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  vatRate: string;
  lineTotal: string;
  subtotal: string;
  discountTotal: string;
  vatTotal: string;
  total: string;
  totalNok: string;
  vatBreakdown: string;
  taxableAmount: string;
  vatAmount: string;
  notes: string;
  terms: string;
  termsText: string;
  acceptedBy: string;
  acceptedComment: string;
  rejectedBy: string;
  rejectedReason: string;
  noDate: string;
  generated: string;
  statuses: Record<string, string>;
};

const LABELS: Record<string, QuotePdfLabels> = {
  nb: {
    title: "Tilbud",
    quoteNumber: "Tilbudsnummer",
    version: "Versjon",
    status: "Status",
    seller: "Selger",
    buyer: "Kjøper",
    orgNumber: "Org.nr",
    address: "Adresse",
    email: "E-post",
    phone: "Telefon",
    contact: "Kontaktperson",
    department: "Avdeling",
    validUntil: "Gyldig til",
    currency: "Valuta",
    exchangeRate: "Kurs til NOK",
    description: "Beskrivelse",
    quantity: "Antall",
    unitPrice: "Pris",
    discount: "Rabatt",
    vatRate: "MVA %",
    lineTotal: "Sum",
    subtotal: "Netto",
    discountTotal: "Rabatt",
    vatTotal: "MVA",
    total: "Totalt",
    totalNok: "Totalt i NOK",
    vatBreakdown: "MVA-spesifikasjon",
    taxableAmount: "Grunnlag",
    vatAmount: "MVA",
    notes: "Notater",
    terms: "Vilkår",
    termsText: "Dette er et tilbud, ikke en faktura. Tilbudet er gyldig til {date}.",
    acceptedBy: "Godkjent av",
    acceptedComment: "Kommentar",
    rejectedBy: "Avslått av",
    rejectedReason: "Årsak",
    noDate: "Ikke satt",
    generated: "Generert",
    statuses: {
      DRAFT: "Utkast",
      SENT: "Sendt",
      ACCEPTED: "Godkjent",
      REJECTED: "Avslått",
      EXPIRED: "Utløpt",
    },
  },
  en: {
    title: "Quote",
    quoteNumber: "Quote number",
    version: "Version",
    status: "Status",
    seller: "Seller",
    buyer: "Buyer",
    orgNumber: "Org. no.",
    address: "Address",
    email: "Email",
    phone: "Phone",
    contact: "Contact",
    department: "Department",
    validUntil: "Valid until",
    currency: "Currency",
    exchangeRate: "Rate to NOK",
    description: "Description",
    quantity: "Quantity",
    unitPrice: "Price",
    discount: "Discount",
    vatRate: "VAT %",
    lineTotal: "Total",
    subtotal: "Net",
    discountTotal: "Discount",
    vatTotal: "VAT",
    total: "Total",
    totalNok: "Total in NOK",
    vatBreakdown: "VAT breakdown",
    taxableAmount: "Taxable",
    vatAmount: "VAT",
    notes: "Notes",
    terms: "Terms",
    termsText: "This is a quote, not an invoice. The quote is valid until {date}.",
    acceptedBy: "Accepted by",
    acceptedComment: "Comment",
    rejectedBy: "Rejected by",
    rejectedReason: "Reason",
    noDate: "Not set",
    generated: "Generated",
    statuses: {
      DRAFT: "Draft",
      SENT: "Sent",
      ACCEPTED: "Accepted",
      REJECTED: "Rejected",
      EXPIRED: "Expired",
    },
  },
  pl: {
    title: "Oferta",
    quoteNumber: "Numer oferty",
    version: "Wersja",
    status: "Status",
    seller: "Sprzedawca",
    buyer: "Nabywca",
    orgNumber: "NIP",
    address: "Adres",
    email: "E-mail",
    phone: "Telefon",
    contact: "Osoba kontaktowa",
    department: "Dział",
    validUntil: "Ważna do",
    currency: "Waluta",
    exchangeRate: "Kurs do NOK",
    description: "Opis",
    quantity: "Ilość",
    unitPrice: "Cena",
    discount: "Rabat",
    vatRate: "VAT %",
    lineTotal: "Suma",
    subtotal: "Netto",
    discountTotal: "Rabat",
    vatTotal: "VAT",
    total: "Razem",
    totalNok: "Razem w NOK",
    vatBreakdown: "Specyfikacja VAT",
    taxableAmount: "Podstawa",
    vatAmount: "VAT",
    notes: "Notatki",
    terms: "Warunki",
    termsText: "To jest oferta, a nie faktura. Oferta jest ważna do {date}.",
    acceptedBy: "Zaakceptowana przez",
    acceptedComment: "Komentarz",
    rejectedBy: "Odrzucona przez",
    rejectedReason: "Powód",
    noDate: "Nie ustawiono",
    generated: "Wygenerowano",
    statuses: {
      DRAFT: "Szkic",
      SENT: "Wysłana",
      ACCEPTED: "Zaakceptowana",
      REJECTED: "Odrzucona",
      EXPIRED: "Wygasła",
    },
  },
  de: {
    title: "Angebot",
    quoteNumber: "Angebotsnummer",
    version: "Version",
    status: "Status",
    seller: "Verkäufer",
    buyer: "Käufer",
    orgNumber: "Org.-Nr.",
    address: "Adresse",
    email: "E-Mail",
    phone: "Telefon",
    contact: "Kontaktperson",
    department: "Abteilung",
    validUntil: "Gültig bis",
    currency: "Währung",
    exchangeRate: "Kurs zu NOK",
    description: "Beschreibung",
    quantity: "Menge",
    unitPrice: "Preis",
    discount: "Rabatt",
    vatRate: "MwSt. %",
    lineTotal: "Summe",
    subtotal: "Netto",
    discountTotal: "Rabatt",
    vatTotal: "MwSt.",
    total: "Gesamt",
    totalNok: "Gesamt in NOK",
    vatBreakdown: "MwSt.-Aufschlüsselung",
    taxableAmount: "Bemessungsgrundlage",
    vatAmount: "MwSt.",
    notes: "Notizen",
    terms: "Bedingungen",
    termsText: "Dies ist ein Angebot, keine Rechnung. Das Angebot ist gültig bis {date}.",
    acceptedBy: "Angenommen von",
    acceptedComment: "Kommentar",
    rejectedBy: "Abgelehnt von",
    rejectedReason: "Grund",
    noDate: "Nicht gesetzt",
    generated: "Erstellt",
    statuses: {
      DRAFT: "Entwurf",
      SENT: "Gesendet",
      ACCEPTED: "Angenommen",
      REJECTED: "Abgelehnt",
      EXPIRED: "Abgelaufen",
    },
  },
};

export function quotePdfLabels(locale: string): QuotePdfLabels {
  const key = locale.split("-")[0]?.toLowerCase() ?? "nb";
  return LABELS[key] ?? LABELS.nb;
}

function intlLocale(locale: string): string {
  const key = locale.split("-")[0]?.toLowerCase();
  if (key === "en") return "en-GB";
  if (key === "pl") return "pl-PL";
  if (key === "de") return "de-DE";
  return "nb-NO";
}

function amount(value: string | number | null | undefined, currency: string, locale: string): string {
  if (value === null || value === undefined) return "";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  try {
    return new Intl.NumberFormat(intlLocale(locale), {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch {
    return `${numeric.toFixed(2)} ${currency}`;
  }
}

function numberText(value: string | number | null | undefined, locale: string): string {
  if (value === null || value === undefined) return "";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  return new Intl.NumberFormat(intlLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingHorizontal: 36,
    paddingBottom: 44,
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
    marginBottom: 16,
  },
  company: { fontSize: 15, fontFamily: "Helvetica-Bold" },
  kind: {
    fontSize: 8,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: "#62685f",
  },
  title: { fontSize: 21, fontFamily: "Helvetica-Bold", marginTop: 2 },
  badge: {
    borderWidth: 1,
    borderColor: "#101310",
    paddingHorizontal: 7,
    paddingVertical: 3,
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
  },
  section: { marginBottom: 13 },
  sectionTitle: {
    fontSize: 8,
    letterSpacing: 1,
    textTransform: "uppercase",
    color: "#62685f",
    marginBottom: 4,
    fontFamily: "Helvetica-Bold",
  },
  grid: { flexDirection: "row", gap: 18 },
  column: { flex: 1 },
  row: { flexDirection: "row", gap: 6, marginBottom: 1.5 },
  label: { width: 92, color: "#62685f" },
  value: { flex: 1, fontFamily: "Helvetica-Bold" },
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
  cellDescription: { flex: 2.4, paddingRight: 5 },
  cellQty: { width: 52, paddingRight: 5, textAlign: "right" },
  cellUnit: { width: 38, paddingRight: 5 },
  cellPrice: { width: 66, paddingRight: 5, textAlign: "right" },
  cellDiscount: { width: 56, paddingRight: 5, textAlign: "right" },
  cellVat: { width: 42, paddingRight: 5, textAlign: "right" },
  cellTotal: { width: 72, textAlign: "right", fontFamily: "Helvetica-Bold" },
  summary: { marginTop: 10, marginLeft: "auto", width: 230 },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 1.5,
  },
  summaryLabel: { color: "#62685f" },
  summaryTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#101310",
    marginTop: 3,
    paddingTop: 3,
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
  },
  muted: { color: "#62685f", fontSize: 8 },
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
    borderTopWidth: 0.5,
    borderTopColor: "#dedcd1",
    paddingTop: 5,
    flexDirection: "row",
    justifyContent: "space-between",
    color: "#62685f",
    fontSize: 7.5,
  },
});

function PartyBlock({
  title,
  party,
  labels,
}: {
  title: string;
  party: QuotePdfParty;
  labels: QuotePdfLabels;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.grid}>
        <View style={styles.column}>
          <View style={styles.row}>
            <Text style={styles.value}>{party.name}</Text>
          </View>
          {party.orgNumber ? (
            <View style={styles.row}>
              <Text style={styles.label}>{labels.orgNumber}</Text>
              <Text style={styles.value}>{party.orgNumber}</Text>
            </View>
          ) : null}
          {party.address || party.postalCode || party.city ? (
            <View style={styles.row}>
              <Text style={styles.label}>{labels.address}</Text>
              <Text style={styles.value}>
                {[party.address, [party.postalCode, party.city].filter(Boolean).join(" ")]
                  .filter(Boolean)
                  .join(", ")}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.column}>
          {party.email ? (
            <View style={styles.row}>
              <Text style={styles.label}>{labels.email}</Text>
              <Text style={styles.value}>{party.email}</Text>
            </View>
          ) : null}
          {party.phone ? (
            <View style={styles.row}>
              <Text style={styles.label}>{labels.phone}</Text>
              <Text style={styles.value}>{party.phone}</Text>
            </View>
          ) : null}
          {party.bankAccount ? (
            <View style={styles.row}>
              <Text style={styles.label}>Konto</Text>
              <Text style={styles.value}>{party.bankAccount}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export async function renderQuotePdf(
  data: QuotePdfData,
  locale = "nb",
): Promise<Buffer> {
  const labels = quotePdfLabels(locale);
  const statusLabel = labels.statuses[data.status] ?? data.status;
  const showDiscount = Number(data.discountTotal) > 0;
  const showNok =
    data.currency !== "NOK" ||
    (Number(data.exchangeRate) > 0 && Math.abs(Number(data.exchangeRate) - 1) > 0.0000001);
  const showLineDiscount = data.lines.some(
    (line) => Number(line.discountPercent) > 0 || Number(line.discountAmount) > 0,
  );

  const document = (
    <Document
      title={`${labels.title} ${data.quoteNumber ?? data.title}`}
      author={data.seller.name}
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.company}>{data.seller.name}</Text>
            <Text style={styles.kind}>{labels.title}</Text>
            <Text style={styles.title}>{data.title}</Text>
            <Text style={styles.muted}>
              {labels.quoteNumber}: {data.quoteNumber ?? "—"} · {labels.version} {data.version}
            </Text>
          </View>
          <Text style={styles.badge}>{statusLabel}</Text>
        </View>

        <PartyBlock title={labels.seller} party={data.seller} labels={labels} />
        <PartyBlock title={labels.buyer} party={data.buyer} labels={labels} />

        {data.contactName || data.contactEmail || data.contactPhone ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{labels.contact}</Text>
            <Text style={styles.value}>
              {[data.contactName, data.contactEmail, data.contactPhone]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.grid}>
            <View style={styles.column}>
              <View style={styles.row}>
                <Text style={styles.label}>{labels.validUntil}</Text>
                <Text style={styles.value}>{data.validUntil ?? labels.noDate}</Text>
              </View>
              {data.departmentName ? (
                <View style={styles.row}>
                  <Text style={styles.label}>{labels.department}</Text>
                  <Text style={styles.value}>{data.departmentName}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.column}>
              <View style={styles.row}>
                <Text style={styles.label}>{labels.currency}</Text>
                <Text style={styles.value}>{data.currency}</Text>
              </View>
              {showNok ? (
                <View style={styles.row}>
                  <Text style={styles.label}>{labels.exchangeRate}</Text>
                  <Text style={styles.value}>{data.exchangeRate}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.tableHeader}>
            <Text style={styles.cellDescription}>{labels.description}</Text>
            <Text style={styles.cellQty}>{labels.quantity}</Text>
            <Text style={styles.cellPrice}>{labels.unitPrice}</Text>
            {showLineDiscount ? (
              <Text style={styles.cellDiscount}>{labels.discount}</Text>
            ) : null}
            <Text style={styles.cellVat}>{labels.vatRate}</Text>
            <Text style={styles.cellTotal}>{labels.lineTotal}</Text>
          </View>
          {data.lines.map((line, index) => (
            <View key={index} style={styles.tableRow} wrap={false}>
              <Text style={styles.cellDescription}>{line.description}</Text>
              <Text style={styles.cellQty}>
                {numberText(line.quantity, locale)} {line.unit}
              </Text>
              <Text style={styles.cellPrice}>
                {amount(line.unitPrice, data.currency, locale)}
              </Text>
              {showLineDiscount ? (
                <Text style={styles.cellDiscount}>
                  {Number(line.discountPercent) > 0
                    ? `${numberText(line.discountPercent, locale)} %`
                    : Number(line.discountAmount) > 0
                      ? amount(line.discountAmount, data.currency, locale)
                      : "—"}
                </Text>
              ) : null}
              <Text style={styles.cellVat}>{numberText(line.vatRate, locale)} %</Text>
              <Text style={styles.cellTotal}>
                {amount(line.lineTotal, data.currency, locale)}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.summary}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{labels.subtotal}</Text>
            <Text>{amount(data.subtotal, data.currency, locale)}</Text>
          </View>
          {showDiscount ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>{labels.discountTotal}</Text>
              <Text>-{amount(data.discountTotal, data.currency, locale)}</Text>
            </View>
          ) : null}
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>{labels.vatTotal}</Text>
            <Text>{amount(data.vatTotal, data.currency, locale)}</Text>
          </View>
          <View style={styles.summaryTotal}>
            <Text>{labels.total}</Text>
            <Text>{amount(data.total, data.currency, locale)}</Text>
          </View>
          {showNok ? (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>{labels.totalNok}</Text>
              <Text>{amount(data.totalNok, "NOK", locale)}</Text>
            </View>
          ) : null}
        </View>

        {data.vatBreakdown.length > 0 ? (
          <View style={[styles.section, { marginTop: 14 }]}>
            <Text style={styles.sectionTitle}>{labels.vatBreakdown}</Text>
            <View style={styles.tableHeader}>
              <Text style={styles.cellDescription}>{labels.vatRate}</Text>
              <Text style={styles.cellPrice}>{labels.taxableAmount}</Text>
              <Text style={styles.cellTotal}>{labels.vatAmount}</Text>
            </View>
            {data.vatBreakdown.map((entry) => (
              <View key={entry.vatRate} style={styles.tableRow} wrap={false}>
                <Text style={styles.cellDescription}>
                  {numberText(entry.vatRate, locale)} %
                </Text>
                <Text style={styles.cellPrice}>
                  {amount(entry.taxableAmount, data.currency, locale)}
                </Text>
                <Text style={styles.cellTotal}>
                  {amount(entry.vatAmount, data.currency, locale)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {data.acceptedBy || data.acceptedComment ? (
          <View style={styles.note}>
            {data.acceptedBy ? (
              <Text>
                {labels.acceptedBy}: {data.acceptedBy}
                {data.acceptedAt ? ` (${data.acceptedAt.slice(0, 10)})` : ""}
              </Text>
            ) : null}
            {data.acceptedComment ? (
              <Text>
                {labels.acceptedComment}: {data.acceptedComment}
              </Text>
            ) : null}
          </View>
        ) : null}
        {data.rejectedBy || data.rejectedReason ? (
          <View style={styles.note}>
            {data.rejectedBy ? (
              <Text>
                {labels.rejectedBy}: {data.rejectedBy}
                {data.rejectedAt ? ` (${data.rejectedAt.slice(0, 10)})` : ""}
              </Text>
            ) : null}
            {data.rejectedReason ? (
              <Text>
                {labels.rejectedReason}: {data.rejectedReason}
              </Text>
            ) : null}
          </View>
        ) : null}

        {data.notes ? (
          <View style={styles.note}>
            <Text style={styles.sectionTitle}>{labels.notes}</Text>
            <Text>{data.notes}</Text>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{labels.terms}</Text>
          <Text style={styles.muted}>
            {labels.termsText.replace("{date}", data.validUntil ?? labels.noDate)}
          </Text>
          {data.termsFooter ? (
            <Text style={[styles.muted, { marginTop: 3 }]}>{data.termsFooter}</Text>
          ) : null}
        </View>

        <View style={styles.footer} fixed>
          <Text>{data.seller.name}</Text>
          <Text>
            {data.quoteNumber ?? data.title} · {labels.version} {data.version}
          </Text>
        </View>
      </Page>
    </Document>
  );

  return renderToBuffer(document);
}
