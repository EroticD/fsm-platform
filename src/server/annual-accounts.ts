// i18n-ignore-file: revisjonshandlinger er lagrede driftsdata, ikke UI-tekst.
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import {
  annualReportPdfFileName,
  buildAnnualReportSnapshot,
  normalizeAnnualReportNotes,
  parseAnnualReportNotes,
  parseAnnualReportSnapshot,
  serializeAnnualReportNotes,
  type AnnualReportNotes,
  type AnnualReportSnapshot,
} from "@/lib/annual-accounts";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";

/**
 * Årsregnskapsmodulen (13B).
 *
 * Tjenesten eier beregning av resultat og balanse per regnskapsår, redigering
 * av standardnoter, finalisering med uforanderlig snapshot og PDF-eksport.
 * Den rører aldri hovedboken eller regnskapsåret: når regnskapsåret er CLOSED
 * kan årsrapporten fortsatt genereres, men et finalisert snapshot kan ikke
 * endres.
 */

/** Tilgang til årsregnskap: administrator eller regnskapsansvarlig (kontor). */
export function canAccessAnnualAccounts(actor: ServiceActor): boolean {
  if (!actor.isActive) return false;
  return (
    isAdminActor(actor) ||
    can(actor, "customers.manage") ||
    can(actor, "settings.manage")
  );
}

export type FiscalYearSummary = {
  id: string;
  year: number;
  startDate: Date;
  endDate: Date;
  status: string;
  reportStatus: string | null;
};

export async function listFiscalYears(
  actor: ServiceActor,
): Promise<ServiceResult<{ fiscalYears: FiscalYearSummary[] }>> {
  if (!canAccessAnnualAccounts(actor)) return fail("forbidden");

  const rows = await prisma.fiscalYear.findMany({
    orderBy: { year: "desc" },
    select: {
      id: true,
      year: true,
      startDate: true,
      endDate: true,
      status: true,
      annualReport: { select: { status: true } },
    },
  });

  return ok({
    fiscalYears: rows.map((row) => ({
      id: row.id,
      year: row.year,
      startDate: row.startDate,
      endDate: row.endDate,
      status: row.status,
      reportStatus: row.annualReport?.status ?? null,
    })),
  });
}

export type AnnualAccountsView = {
  fiscalYear: {
    id: string;
    year: number;
    startDate: Date;
    endDate: Date;
    status: string;
  };
  report: {
    id: string;
    status: string;
    generatedAt: Date;
    generatedByName: string | null;
  } | null;
  notes: AnnualReportNotes;
  snapshot: AnnualReportSnapshot;
  finalized: boolean;
  editable: boolean;
  balanced: boolean;
};

async function companyName(): Promise<string> {
  const branding = await prisma.branding.findFirst({
    select: { companyName: true },
  });
  return branding?.companyName?.trim() || "FSM";
}

async function loadLedger(fiscalYearId: string) {
  const [accounts, lines] = await Promise.all([
    prisma.ledgerAccount.findMany({
      select: {
        id: true,
        accountNumber: true,
        name: true,
        type: true,
        sortOrder: true,
      },
      orderBy: [{ sortOrder: "asc" }, { accountNumber: "asc" }],
    }),
    prisma.journalEntryLine.findMany({
      where: {
        entry: {
          fiscalYearId,
          status: "POSTED",
        },
      },
      select: { accountId: true, debit: true, credit: true },
    }),
  ]);
  return { accounts, lines };
}

/**
 * Beregner (eller leser finalisert) årsregnskap for et regnskapsår.
 *
 * Utkast beregnes alltid på nytt fra hovedboken, slik at forhåndsvisningen
 * gjenspeiler siste postering. Et finalisert år leses fra snapshotet og er
 * uforanderlig selv om hovedboken senere skulle bli endret.
 */
export async function getAnnualAccounts(
  actor: ServiceActor,
  fiscalYearId: string,
): Promise<ServiceResult<AnnualAccountsView>> {
  if (!canAccessAnnualAccounts(actor)) return fail("forbidden");
  const id = fiscalYearId?.trim();
  if (!id) return fail("invalid");

  const fiscalYear = await prisma.fiscalYear.findUnique({
    where: { id },
    select: {
      id: true,
      year: true,
      startDate: true,
      endDate: true,
      status: true,
      annualReport: {
        select: {
          id: true,
          status: true,
          generatedAt: true,
          generatedByName: true,
          snapshotJson: true,
          notesJson: true,
        },
      },
    },
  });
  if (!fiscalYear) return fail("not_found");

  const report = fiscalYear.annualReport;
  const finalized = report?.status === "FINALIZED";
  const notes = parseAnnualReportNotes(
    report?.notesJson ?? (finalized ? null : undefined),
    fiscalYear.year,
  );

  let snapshot: AnnualReportSnapshot;
  if (finalized) {
    const stored = parseAnnualReportSnapshot(report?.snapshotJson);
    snapshot = stored ?? (await buildLiveSnapshotForId(fiscalYear, notes, report?.generatedByName ?? null, report?.generatedAt));
  } else {
    snapshot = await buildLiveSnapshotForId(
      fiscalYear,
      notes,
      report?.generatedByName ?? null,
      report?.generatedAt ?? new Date(),
    );
  }

  return ok({
    fiscalYear: {
      id: fiscalYear.id,
      year: fiscalYear.year,
      startDate: fiscalYear.startDate,
      endDate: fiscalYear.endDate,
      status: fiscalYear.status,
    },
    report: report
      ? {
          id: report.id,
          status: report.status,
          generatedAt: report.generatedAt,
          generatedByName: report.generatedByName,
        }
      : null,
    notes,
    snapshot,
    finalized,
    editable: !finalized,
    balanced: snapshot.balanceSheet.balanced,
  });
}

type FiscalYearRow = {
  id: string;
  year: number;
  startDate: Date;
  endDate: Date;
  status: string;
};

async function buildLiveSnapshotForId(
  fiscalYear: FiscalYearRow,
  notes: AnnualReportNotes,
  generatedByName: string | null,
  generatedAt = new Date(),
): Promise<AnnualReportSnapshot> {
  const [name, ledger] = await Promise.all([
    companyName(),
    loadLedger(fiscalYear.id),
  ]);
  return buildAnnualReportSnapshot({
    year: fiscalYear.year,
    startDate: fiscalYear.startDate,
    endDate: fiscalYear.endDate,
    fiscalYearStatus: fiscalYear.status,
    companyName: name,
    generatedAt,
    generatedByName,
    accounts: ledger.accounts,
    lines: ledger.lines,
    notes,
  });
}

/**
 * Lagrer redigerbare standardnoter. Krever at årsrapporten ikke er finalisert.
 * Et lukket regnskapsår kan fortsatt få oppdaterte noter før finalisering,
 * fordi hovedboken ikke endres.
 */
export async function saveAnnualReportNotes(
  actor: ServiceActor,
  fiscalYearId: string,
  input: unknown,
): Promise<ServiceResult<{ notes: AnnualReportNotes }>> {
  if (!canAccessAnnualAccounts(actor)) return fail("forbidden");
  const id = fiscalYearId?.trim();
  if (!id) return fail("invalid");

  const fiscalYear = await prisma.fiscalYear.findUnique({
    where: { id },
    select: {
      id: true,
      year: true,
      startDate: true,
      endDate: true,
      status: true,
      annualReport: {
        select: {
          id: true,
          status: true,
          generatedAt: true,
          generatedByName: true,
        },
      },
    },
  });
  if (!fiscalYear) return fail("not_found");
  if (fiscalYear.annualReport?.status === "FINALIZED") {
    return fail("conflict", { finalized: true });
  }

  const notes = normalizeAnnualReportNotes(input, fiscalYear.year);
  const notesJson = serializeAnnualReportNotes(notes);
  const now = new Date();
  const snapshot = await buildLiveSnapshotForId(
    fiscalYear,
    notes,
    actor.name,
    now,
  );

  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.annualReport.upsert({
      where: { fiscalYearId: fiscalYear.id },
      update: {
        notesJson,
        snapshotJson: JSON.stringify(snapshot),
        generatedAt: now,
        generatedById: actor.id,
        generatedByName: actor.name,
      },
      create: {
        fiscalYearId: fiscalYear.id,
        status: "DRAFT",
        generatedAt: now,
        generatedById: actor.id,
        generatedByName: actor.name,
        snapshotJson: JSON.stringify(snapshot),
        notesJson,
      },
    });
    await audit(tx, {
      entityType: "AnnualReport",
      entityId: row.id,
      action: "Lagret noter til årsregnskap",
      actor: toAuditActor(actor),
      metadata: { fiscalYearId: fiscalYear.id, year: fiscalYear.year },
      retentionClass: "ACCOUNTING_5Y",
    });
    return row;
  });

  return ok({ notes: parseAnnualReportNotes(saved.notesJson, fiscalYear.year) });
}

/**
 * Finaliserer årsrapporten: fryser resultat, balanse og noter i snapshotJson
 * og markerer rapporten FINALIZED. Balansen må balansere før den kan
 * finaliseres. Kan kjøres også når regnskapsåret er CLOSED.
 */
export async function finalizeAnnualReport(
  actor: ServiceActor,
  fiscalYearId: string,
): Promise<
  ServiceResult<{
    id: string;
    status: string;
    snapshot: AnnualReportSnapshot;
  }>
> {
  if (!canAccessAnnualAccounts(actor)) return fail("forbidden");
  const id = fiscalYearId?.trim();
  if (!id) return fail("invalid");

  const fiscalYear = await prisma.fiscalYear.findUnique({
    where: { id },
    select: {
      id: true,
      year: true,
      startDate: true,
      endDate: true,
      status: true,
      annualReport: {
        select: { id: true, status: true, notesJson: true },
      },
    },
  });
  if (!fiscalYear) return fail("not_found");
  if (fiscalYear.annualReport?.status === "FINALIZED") {
    return fail("conflict", { finalized: true });
  }

  const notes = parseAnnualReportNotes(
    fiscalYear.annualReport?.notesJson,
    fiscalYear.year,
  );
  const now = new Date();
  const snapshot = await buildLiveSnapshotForId(
    fiscalYear,
    notes,
    actor.name,
    now,
  );
  if (!snapshot.balanceSheet.balanced) {
    return fail("conflict", {
      unbalanced: true,
      difference: snapshot.balanceSheet.difference,
    });
  }

  const snapshotJson = JSON.stringify(snapshot);
  const notesJson = serializeAnnualReportNotes(notes);

  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.annualReport.upsert({
      where: { fiscalYearId: fiscalYear.id },
      update: {
        status: "FINALIZED",
        generatedAt: now,
        generatedById: actor.id,
        generatedByName: actor.name,
        snapshotJson,
        notesJson,
        pdfPath: null,
        pdfHash: null,
      },
      create: {
        fiscalYearId: fiscalYear.id,
        status: "FINALIZED",
        generatedAt: now,
        generatedById: actor.id,
        generatedByName: actor.name,
        snapshotJson,
        notesJson,
      },
    });
    await audit(tx, {
      entityType: "AnnualReport",
      entityId: row.id,
      action: "Finaliserte årsregnskap",
      actor: toAuditActor(actor),
      metadata: {
        fiscalYearId: fiscalYear.id,
        year: fiscalYear.year,
        result: snapshot.incomeStatement.result,
        totalAssets: snapshot.balanceSheet.totalAssets,
      },
      retentionClass: "ACCOUNTING_5Y",
    });
    return row;
  });

  return ok({
    id: saved.id,
    status: saved.status,
    snapshot,
  });
}

/**
 * Henter PDF for årsrapporten. Finaliserte år bruker det frosne snapshotet;
 * utkast rendres fra beregnet forhåndsvisning. PDF-en lagres ikke på disk –
 * den genereres på nytt fra snapshotet ved hver nedlasting.
 */
export async function getAnnualReportPdf(
  actor: ServiceActor,
  fiscalYearId: string,
  locale = "nb",
): Promise<
  ServiceResult<{
    buffer: Buffer;
    fileName: string;
    year: number;
    finalized: boolean;
  }>
> {
  const view = await getAnnualAccounts(actor, fiscalYearId);
  if (!view.ok) return view;
  const { renderAnnualReportPdf } = await import("@/lib/annual-report-pdf");
  const buffer = await renderAnnualReportPdf(view.data.snapshot, locale);
  return ok({
    buffer,
    fileName: annualReportPdfFileName(view.data.fiscalYear.year),
    year: view.data.fiscalYear.year,
    finalized: view.data.finalized,
  });
}

// Behold en intern hjelper for kallere som allerede har en FiscalYear-rad.
// (Eksportert for tester.)
export async function buildAnnualReportSnapshotForYear(
  fiscalYear: FiscalYearRow,
  notes: AnnualReportNotes,
  generatedByName: string | null,
): Promise<AnnualReportSnapshot> {
  return buildLiveSnapshotForId(fiscalYear, notes, generatedByName);
}
