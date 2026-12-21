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
import prisma from "@/lib/prisma";
import type {
  AnnualReportSnapshot,
  StatementLine,
} from "@/lib/annual-accounts";

export type AnnualReportPdfLabels = {
  title: string;
  reportFor: string;
  period: string;
  incomeStatement: string;
  balanceSheet: string;
  notes: string;
  account: string;
  amount: string;
  income: string;
  expenses: string;
  totalIncome: string;
  totalExpenses: string;
  result: string;
  assets: string;
  liabilities: string;
  equity: string;
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  annualResult: string;
  totalEquityAndLiabilities: string;
  balanced: string;
  unbalanced: string;
  difference: string;
  noteAccountingPrinciples: string;
  noteGoingConcern: string;
  noteEmployees: string;
  noteEventsAfterBalanceDate: string;
  signatures: string;
  signatureHint: string;
  chair: string;
  boardMember: string;
  ceo: string;
  dateSignature: string;
  generated: string;
  noLines: string;
  statusFinalized: string;
  statusDraft: string;
  statuses: Record<string, string>;
};

const LABELS: Record<string, AnnualReportPdfLabels> = {
  nb: {
    title: "Årsrapport",
    reportFor: "Årsregnskap",
    period: "Regnskapsperiode",
    incomeStatement: "Resultatregnskap",
    balanceSheet: "Balanse",
    notes: "Noter",
    account: "Konto",
    amount: "Beløp",
    income: "Inntekter",
    expenses: "Kostnader",
    totalIncome: "Sum inntekter",
    totalExpenses: "Sum kostnader",
    result: "Årsresultat",
    assets: "Eiendeler",
    liabilities: "Gjeld",
    equity: "Egenkapital",
    totalAssets: "Sum eiendeler",
    totalLiabilities: "Sum gjeld",
    totalEquity: "Sum egenkapital",
    annualResult: "Årsresultat",
    totalEquityAndLiabilities: "Sum gjeld og egenkapital",
    balanced: "Balanse balanserer",
    unbalanced: "Balanse balanserer ikke",
    difference: "Avvik",
    noteAccountingPrinciples: "Regnskapsprinsipper",
    noteGoingConcern: "Fortsett drift",
    noteEmployees: "Ansatte",
    noteEventsAfterBalanceDate: "Hendelser etter balansedagen",
    signatures: "Signaturer",
    signatureHint:
      "Årsregnskapet signeres av styret og daglig leder. Dato og underskrift settes ved signering.",
    chair: "Styreleder",
    boardMember: "Styremedlem",
    ceo: "Daglig leder",
    dateSignature: "Dato / signatur",
    generated: "Generert",
    noLines: "Ingen posteringer",
    statusFinalized: "Finalisert",
    statusDraft: "Utkast",
    statuses: {
      DRAFT: "Utkast",
      FINALIZED: "Finalisert",
      OPEN: "Åpen",
      CLOSED: "Lukket",
    },
  },
  en: {
    title: "Annual Report",
    reportFor: "Annual accounts",
    period: "Financial period",
    incomeStatement: "Income statement",
    balanceSheet: "Balance sheet",
    notes: "Notes",
    account: "Account",
    amount: "Amount",
    income: "Income",
    expenses: "Expenses",
    totalIncome: "Total income",
    totalExpenses: "Total expenses",
    result: "Net result",
    assets: "Assets",
    liabilities: "Liabilities",
    equity: "Equity",
    totalAssets: "Total assets",
    totalLiabilities: "Total liabilities",
    totalEquity: "Total equity",
    annualResult: "Net result",
    totalEquityAndLiabilities: "Total liabilities and equity",
    balanced: "Balance sheet balances",
    unbalanced: "Balance sheet does not balance",
    difference: "Difference",
    noteAccountingPrinciples: "Accounting principles",
    noteGoingConcern: "Going concern",
    noteEmployees: "Employees",
    noteEventsAfterBalanceDate: "Events after the balance sheet date",
    signatures: "Signatures",
    signatureHint:
      "The annual accounts are signed by the board and the managing director. Date and signature are added at signing.",
    chair: "Chair of the board",
    boardMember: "Board member",
    ceo: "Managing director",
    dateSignature: "Date / signature",
    generated: "Generated",
    noLines: "No entries",
    statusFinalized: "Finalized",
    statusDraft: "Draft",
    statuses: {
      DRAFT: "Draft",
      FINALIZED: "Finalized",
      OPEN: "Open",
      CLOSED: "Closed",
    },
  },
  pl: {
    title: "Sprawozdanie roczne",
    reportFor: "Roczne sprawozdanie finansowe",
    period: "Okres obrachunkowy",
    incomeStatement: "Rachunek wyników",
    balanceSheet: "Bilans",
    notes: "Noty",
    account: "Konto",
    amount: "Kwota",
    income: "Przychody",
    expenses: "Koszty",
    totalIncome: "Suma przychodów",
    totalExpenses: "Suma kosztów",
    result: "Wynik roku",
    assets: "Aktywa",
    liabilities: "Zobowiązania",
    equity: "Kapitał własny",
    totalAssets: "Suma aktywów",
    totalLiabilities: "Suma zobowiązań",
    totalEquity: "Suma kapitału własnego",
    annualResult: "Wynik roku",
    totalEquityAndLiabilities: "Suma zobowiązań i kapitału własnego",
    balanced: "Bilans się równoważy",
    unbalanced: "Bilans się nie równoważy",
    difference: "Różnica",
    noteAccountingPrinciples: "Zasady rachunkowości",
    noteGoingConcern: "Kontynuacja działalności",
    noteEmployees: "Pracownicy",
    noteEventsAfterBalanceDate: "Zdarzenia po dniu bilansowym",
    signatures: "Podpisy",
    signatureHint:
      "Sprawozdanie roczne podpisuje zarząd i prezes. Data i podpis są dodawane przy podpisywaniu.",
    chair: "Przewodniczący zarządu",
    boardMember: "Członek zarządu",
    ceo: "Prezes zarządu",
    dateSignature: "Data / podpis",
    generated: "Wygenerowano",
    noLines: "Brak zapisów",
    statusFinalized: "Zatwierdzone",
    statusDraft: "Projekt",
    statuses: {
      DRAFT: "Projekt",
      FINALIZED: "Zatwierdzone",
      OPEN: "Otwarty",
      CLOSED: "Zamknięty",
    },
  },
  de: {
    title: "Jahresabschluss",
    reportFor: "Jahresrechnung",
    period: "Rechnungsperiode",
    incomeStatement: "Erfolgsrechnung",
    balanceSheet: "Bilanz",
    notes: "Anhang",
    account: "Konto",
    amount: "Betrag",
    income: "Erträge",
    expenses: "Aufwendungen",
    totalIncome: "Summe Erträge",
    totalExpenses: "Summe Aufwendungen",
    result: "Jahresergebnis",
    assets: "Aktiven",
    liabilities: "Verbindlichkeiten",
    equity: "Eigenkapital",
    totalAssets: "Summe Aktiven",
    totalLiabilities: "Summe Verbindlichkeiten",
    totalEquity: "Summe Eigenkapital",
    annualResult: "Jahresergebnis",
    totalEquityAndLiabilities: "Summe Verbindlichkeiten und Eigenkapital",
    balanced: "Bilanz ist ausgeglichen",
    unbalanced: "Bilanz ist nicht ausgeglichen",
    difference: "Differenz",
    noteAccountingPrinciples: "Rechnungslegungsgrundsätze",
    noteGoingConcern: "Fortführung der Unternehmenstätigkeit",
    noteEmployees: "Mitarbeiter",
    noteEventsAfterBalanceDate: "Ereignisse nach dem Bilanzstichtag",
    signatures: "Unterschriften",
    signatureHint:
      "Der Jahresabschluss wird vom Verwaltungsrat und der Geschäftsleitung unterzeichnet. Datum und Unterschrift werden bei der Unterzeichnung ergänzt.",
    chair: "Verwaltungsratspräsident",
    boardMember: "Verwaltungsratsmitglied",
    ceo: "Geschäftsleitung",
    dateSignature: "Datum / Unterschrift",
    generated: "Erstellt",
    noLines: "Keine Buchungen",
    statusFinalized: "Finalisiert",
    statusDraft: "Entwurf",
    statuses: {
      DRAFT: "Entwurf",
      FINALIZED: "Finalisiert",
      OPEN: "Offen",
      CLOSED: "Geschlossen",
    },
  },
};

export function annualReportPdfLabels(locale: string): AnnualReportPdfLabels {
  const base = locale.split("-")[0];
  return LABELS[base] ?? LABELS.nb;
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
  title: { fontSize: 21, fontFamily: "Helvetica-Bold", marginTop: 2 },
  kind: {
    fontSize: 8,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: "#62685f",
  },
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
  subsection: {
    marginTop: 7,
    marginBottom: 2,
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#101310",
    paddingBottom: 3,
    marginBottom: 3,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
    textTransform: "uppercase",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 0.5,
    borderBottomColor: "#dedcd1",
    paddingVertical: 3,
  },
  totalRow: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: "#101310",
    marginTop: 2,
    paddingTop: 4,
    paddingBottom: 2,
    fontFamily: "Helvetica-Bold",
  },
  accountCell: { flex: 1, paddingRight: 5 },
  numberCell: { width: 62, paddingRight: 5 },
  amountCell: { width: 92, textAlign: "right" },
  muted: { color: "#62685f", fontSize: 8 },
  note: {
    marginBottom: 8,
  },
  noteTitle: { fontFamily: "Helvetica-Bold", fontSize: 9, marginBottom: 1.5 },
  noteBody: { fontSize: 9 },
  signatureGrid: {
    flexDirection: "row",
    gap: 18,
    marginTop: 10,
  },
  signatureColumn: { flex: 1 },
  signatureLine: {
    borderBottomWidth: 0.8,
    borderBottomColor: "#101310",
    height: 28,
    marginBottom: 3,
  },
  signatureLabel: { fontSize: 8 },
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

function displayNumber(value: number, locale: string): string {
  const intlLocale = locale.startsWith("en")
    ? "en-GB"
    : locale.startsWith("pl")
      ? "pl-PL"
      : locale.startsWith("de")
        ? "de-DE"
        : "nb-NO";
  if (!Number.isFinite(value)) return "";
  return value.toLocaleString(intlLocale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function displayDate(value: string, locale: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const intlLocale = locale.startsWith("en")
    ? "en-GB"
    : locale.startsWith("pl")
      ? "pl-PL"
      : locale.startsWith("de")
        ? "de-DE"
        : "nb-NO";
  return date.toLocaleDateString(intlLocale);
}

function StatementRows({
  lines,
  labels,
  locale,
}: {
  lines: StatementLine[];
  labels: AnnualReportPdfLabels;
  locale: string;
}) {
  if (lines.length === 0) {
    return <Text style={styles.muted}>{labels.noLines}</Text>;
  }
  return (
    <>
      {lines.map((line) => (
        <View
          key={`${line.accountNumber}-${line.name}`}
          style={styles.tableRow}
        >
          <Text style={styles.accountCell}>
            {line.accountNumber} {line.name}
          </Text>
          <Text style={styles.amountCell}>
            {displayNumber(line.amount, locale)}
          </Text>
        </View>
      ))}
    </>
  );
}

function TotalRow({
  label,
  amount,
  locale,
}: {
  label: string;
  amount: number;
  locale: string;
}) {
  return (
    <View style={styles.totalRow}>
      <Text style={styles.accountCell}>{label}</Text>
      <Text style={styles.amountCell}>{displayNumber(amount, locale)}</Text>
    </View>
  );
}

export async function renderAnnualReportPdf(
  snapshot: AnnualReportSnapshot,
  locale = "nb",
): Promise<Buffer> {
  const labels = annualReportPdfLabels(locale);
  const branding = await prisma.branding.findFirst({
    select: { companyName: true, primaryColor: true },
  });
  const companyName =
    snapshot.companyName || branding?.companyName || "FSM";
  const accent = /^#[0-9a-f]{3,8}$/i.test(branding?.primaryColor ?? "")
    ? branding?.primaryColor
    : "#101310";

  const period = `${snapshot.startDate} – ${snapshot.endDate}`;
  const { incomeStatement, balanceSheet, notes } = snapshot;

  const document = (
    <Document
      title={`${labels.title} ${snapshot.year}`}
      author={companyName}
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.company}>{companyName}</Text>
            <Text style={styles.kind}>{labels.reportFor}</Text>
            <Text style={styles.title}>
              {labels.title} {snapshot.year}
            </Text>
            <Text style={styles.muted}>
              {labels.period}: {period}
            </Text>
          </View>
          <Text style={[styles.badge, { borderColor: accent }]}>
            {labels.statuses[snapshot.fiscalYearStatus] ??
              snapshot.fiscalYearStatus}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{labels.incomeStatement}</Text>
          <View style={styles.tableHeader}>
            <Text style={styles.accountCell}>{labels.account}</Text>
            <Text style={styles.amountCell}>{labels.amount}</Text>
          </View>
          <Text style={styles.subsection}>{labels.income}</Text>
          <StatementRows
            lines={incomeStatement.incomeLines}
            labels={labels}
            locale={locale}
          />
          <TotalRow
            label={labels.totalIncome}
            amount={incomeStatement.totalIncome}
            locale={locale}
          />
          <Text style={styles.subsection}>{labels.expenses}</Text>
          <StatementRows
            lines={incomeStatement.expenseLines}
            labels={labels}
            locale={locale}
          />
          <TotalRow
            label={labels.totalExpenses}
            amount={incomeStatement.totalExpenses}
            locale={locale}
          />
          <TotalRow
            label={labels.result}
            amount={incomeStatement.result}
            locale={locale}
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{labels.balanceSheet}</Text>
          <View style={styles.tableHeader}>
            <Text style={styles.accountCell}>{labels.account}</Text>
            <Text style={styles.amountCell}>{labels.amount}</Text>
          </View>
          <Text style={styles.subsection}>{labels.assets}</Text>
          <StatementRows
            lines={balanceSheet.assetLines}
            labels={labels}
            locale={locale}
          />
          <TotalRow
            label={labels.totalAssets}
            amount={balanceSheet.totalAssets}
            locale={locale}
          />
          <Text style={styles.subsection}>{labels.liabilities}</Text>
          <StatementRows
            lines={balanceSheet.liabilityLines}
            labels={labels}
            locale={locale}
          />
          <TotalRow
            label={labels.totalLiabilities}
            amount={balanceSheet.totalLiabilities}
            locale={locale}
          />
          <Text style={styles.subsection}>{labels.equity}</Text>
          <StatementRows
            lines={balanceSheet.equityLines}
            labels={labels}
            locale={locale}
          />
          <View style={styles.tableRow}>
            <Text style={styles.accountCell}>{labels.annualResult}</Text>
            <Text style={styles.amountCell}>
              {displayNumber(balanceSheet.result, locale)}
            </Text>
          </View>
          <TotalRow
            label={labels.totalEquity}
            amount={balanceSheet.totalEquity + balanceSheet.result}
            locale={locale}
          />
          <TotalRow
            label={labels.totalEquityAndLiabilities}
            amount={balanceSheet.totalEquityAndLiabilities}
            locale={locale}
          />
          <Text style={styles.note}>
            {balanceSheet.balanced
              ? labels.balanced
              : `${labels.unbalanced} (${labels.difference}: ${displayNumber(
                  balanceSheet.difference,
                  locale,
                )})`}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{labels.notes}</Text>
          <View style={styles.note}>
            <Text style={styles.noteTitle}>
              {labels.noteAccountingPrinciples}
            </Text>
            <Text style={styles.noteBody}>{notes.accountingPrinciples}</Text>
          </View>
          <View style={styles.note}>
            <Text style={styles.noteTitle}>{labels.noteGoingConcern}</Text>
            <Text style={styles.noteBody}>{notes.goingConcern}</Text>
          </View>
          <View style={styles.note}>
            <Text style={styles.noteTitle}>{labels.noteEmployees}</Text>
            <Text style={styles.noteBody}>{notes.employees}</Text>
          </View>
          <View style={styles.note}>
            <Text style={styles.noteTitle}>
              {labels.noteEventsAfterBalanceDate}
            </Text>
            <Text style={styles.noteBody}>
              {notes.eventsAfterBalanceDate}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{labels.signatures}</Text>
          <Text style={styles.muted}>{labels.signatureHint}</Text>
          <View style={styles.signatureGrid}>
            <View style={styles.signatureColumn}>
              <View style={styles.signatureLine} />
              <Text style={styles.signatureLabel}>{labels.chair}</Text>
              <Text style={styles.muted}>{labels.dateSignature}</Text>
            </View>
            <View style={styles.signatureColumn}>
              <View style={styles.signatureLine} />
              <Text style={styles.signatureLabel}>{labels.boardMember}</Text>
              <Text style={styles.muted}>{labels.dateSignature}</Text>
            </View>
            <View style={styles.signatureColumn}>
              <View style={styles.signatureLine} />
              <Text style={styles.signatureLabel}>{labels.ceo}</Text>
              <Text style={styles.muted}>{labels.dateSignature}</Text>
            </View>
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text>
            {labels.generated}{" "}
            {displayDate(snapshot.generatedAt, locale)} · {companyName}
          </Text>
          <Text>
            {labels.title} {snapshot.year}
          </Text>
        </View>
      </Page>
    </Document>
  );

  return renderToBuffer(document);
}
