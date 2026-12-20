// i18n-ignore-file: loggmeldinger ved lagringsfeil for rapport-PDF; ikke UI-tekst.
import crypto from "node:crypto";
import prisma from "@/lib/prisma";
import {
  loadReportPdf,
  reportFileNameForWorkOrder,
  type ReportPdfRenderOptions,
  type ReportPdfResult,
} from "@/lib/report-pdf";
import { withRenderSlot } from "@/lib/render-queue";
import { normalizePdfLocale } from "@/lib/pdf-labels";
import {
  deleteUploadFile,
  readUploadFile,
  writeUploadFile,
} from "@/lib/uploads";
import { storedNameFromUploadUrl } from "@/lib/storage";
import { releaseUpload } from "@/lib/upload-cleanup";
import {
  commitUploadQuota,
  releaseUploadQuota,
  reserveUploadQuota,
} from "@/lib/upload-quota";

/**
 * Mellomlagring av genererte rapport-PDF-er.
 *
 * Rendering er den dyreste delen av PDF-nedlastingen. Hver gang en rapport
 * endres får den ny `updatedAt`, og da blir hashen ulik og PDF-en lages på
 * nytt. Så lenge innholdet er uendret, leses filen rett fra opplastingsmappen.
 *
 * PDF-en registreres også som en vanlig `Upload`, slik at `/uploads/...` kan
 * bruke samme tilgangskontroll som alle andre filer.
 */

/**
 * Metadata utenfor selve rapportraden som PDF-en viser. PDF-en må lages på
 * nytt når kundenavn/adresse, oppdragets tittel/ordrenummer/datoer eller
 * merkevaren endres – ellers ville en offisiell PDF fortsatt vist gamle data.
 */
export type ReportPdfContext = {
  workOrder?: {
    title?: string | null;
    orderNumber?: string | null;
    scheduledFor?: Date | string | null;
    scheduledTo?: Date | string | null;
    updatedAt?: Date | string | null;
  } | null;
  customer?: {
    name?: string | null;
    customerNumber?: string | null;
    orgNumber?: string | null;
    address?: string | null;
    postalCode?: string | null;
    city?: string | null;
    phone?: string | null;
    email?: string | null;
    updatedAt?: Date | string | null;
  } | null;
  branding?: {
    companyName?: string | null;
    logoUrl?: string | null;
    primaryColor?: string | null;
    updatedAt?: Date | string | null;
  } | null;
  /** Språket etikettene i PDF-en rendres på (nb/en). Inngår i cachenøkkelen. */
  locale?: string | null;
};

export type ReportPdfHashInput = {
  id: string;
  updatedAt: Date | string;
  comments?: string | null;
  technicianSignatureUrl?: string | null;
  customerSignatureUrl?: string | null;
  technicianName?: string | null;
  customerName?: string | null;
  lockedByName?: string | null;
  templateId?: string | null;
  name?: string | null;
  reportNumber?: string | null;
  requiresUnits?: boolean | null;
  templateSnapshotJson?: string | null;
  units?: ReadonlyArray<{
    id?: string;
    label?: string | null;
    status?: string | null;
    answersJson?: string | null;
    comment?: string | null;
    sortOrder?: number | null;
  }> | null;
};

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

/** Kanonisk beskrivelse av det PDF-innholdet faktisk avhenger av. */
function canonicalReport(report: ReportPdfHashInput, context?: ReportPdfContext) {
  const updatedAt =
    report.updatedAt instanceof Date
      ? report.updatedAt.toISOString()
      : new Date(report.updatedAt).toISOString();

  return {
    // Økes når PDF-renderingen eller hash-innholdet endres, slik at gamle,
    // ufullstendige PDF-er ikke gjenbrukes fra cachen.
    rendererVersion: 9,
    locale: context?.locale ?? "nb",
    id: report.id,
    updatedAt,
    comments: report.comments ?? null,
    technicianSignatureUrl: report.technicianSignatureUrl ?? null,
    customerSignatureUrl: report.customerSignatureUrl ?? null,
    technicianName: report.technicianName ?? null,
    customerName: report.customerName ?? null,
    lockedByName: report.lockedByName ?? null,
    templateId: report.templateId ?? null,
    name: report.name ?? null,
    reportNumber: report.reportNumber ?? null,
    requiresUnits: report.requiresUnits !== false,
    templateSnapshot: report.templateSnapshotJson ?? null,
    unitCount: report.units?.length ?? 0,
    units: (report.units ?? []).map((unit) => ({
      id: unit.id ?? null,
      label: unit.label ?? null,
      status: unit.status ?? null,
      answers: unit.answersJson ?? null,
      comment: unit.comment ?? null,
      sortOrder: unit.sortOrder ?? null,
    })),
    // Metadata som PDF-en skriver ut, men som ligger utenfor rapportraden.
    workOrder: context?.workOrder
      ? {
          title: context.workOrder.title ?? null,
          orderNumber: context.workOrder.orderNumber ?? null,
          scheduledFor: isoOrNull(context.workOrder.scheduledFor),
          scheduledTo: isoOrNull(context.workOrder.scheduledTo),
          updatedAt: isoOrNull(context.workOrder.updatedAt),
        }
      : null,
    customer: context?.customer
      ? {
          name: context.customer.name ?? null,
          customerNumber: context.customer.customerNumber ?? null,
          orgNumber: context.customer.orgNumber ?? null,
          address: context.customer.address ?? null,
          postalCode: context.customer.postalCode ?? null,
          city: context.customer.city ?? null,
          phone: context.customer.phone ?? null,
          email: context.customer.email ?? null,
          updatedAt: isoOrNull(context.customer.updatedAt),
        }
      : null,
    branding: context?.branding
      ? {
          companyName: context.branding.companyName ?? null,
          logoUrl: context.branding.logoUrl ?? null,
          primaryColor: context.branding.primaryColor ?? null,
          updatedAt: isoOrNull(context.branding.updatedAt),
        }
      : null,
  };
}

/** SHA-256 over innholdet i én rapport. */
export function computeReportPdfHash(
  report: ReportPdfHashInput,
  context?: ReportPdfContext,
): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalReport(report, context)))
    .digest("hex");
}

/**
 * Hash for hele PDF-en. En PDF kan inneholde flere rapporter (én per mal), og
 * da må alle inngå – ellers ville en endring i en av dem ikke ført til ny PDF.
 */
export function computeReportPdfHashForReports(
  reports: ReportPdfHashInput[],
  context?: ReportPdfContext,
): string {
  if (reports.length === 1) return computeReportPdfHash(reports[0], context);

  const hash = crypto.createHash("sha256");
  for (const report of reports) hash.update(computeReportPdfHash(report, context));
  return hash.digest("hex");
}

/**
 * Oversetter `/uploads/<fil>` til en lagringsnøkkel. Bare filer helt øverst i
 * opplastingsroten kan være PDF-cache – samme regel som /uploads-ruten bruker.
 */
function cachedPdfKey(pdfUrl: string): string | null {
  const storedName = storedNameFromUploadUrl(pdfUrl);
  if (!storedName || storedName === "." || storedName === "..") return null;
  return storedName;
}

function defaultBaseUrl(): string | undefined {
  // Aldri stol på X-Forwarded-Host: den kan settes av klienten. Den offentlige
  // adressen må komme fra konfigurasjonen.
  return process.env.APP_URL || process.env.NEXTAUTH_URL || undefined;
}

type StorePdfParams = {
  workOrderId: string;
  reportId: string;
  departmentId: string;
  customerId: string | null;
  pdfHash: string;
  pdf: ReportPdfResult;
};

/**
 * Skriver PDF-en til opplastingsmappen og registrerer den. Returnerer
 * `/uploads/...`, eller null når lagringen feiler (da skal filen ikke bli
 * liggende igjen på disken).
 */
async function storeReportPdf({
  workOrderId,
  reportId,
  departmentId,
  customerId,
  pdfHash,
  pdf,
}: StorePdfParams): Promise<string | null> {
  const storedName = `${crypto.randomUUID()}.pdf`;
  const url = `/uploads/${storedName}`;
  let reservationId: string | null = null;

  try {
    // PDF-cachen er også en opplasting og skal belaste kundekvoten på samme
    // atomiske måte som alle andre skriveveier. Den har ingen bruker, så
    // brukerkvoten hoppes over.
    const reservation = await reserveUploadQuota({
      userId: null,
      customerId,
      size: pdf.buffer.length,
    });
    if (!reservation.allowed) {
      console.error(
        `Kunne ikke lagre PDF for rapport ${reportId}: opplastingskvoten er full`,
      );
      return null;
    }
    reservationId = reservation.reservationId;

    await writeUploadFile(storedName, pdf.buffer, "application/pdf");

    const committed = await prisma.$transaction(async (tx) => {
      const result = await commitUploadQuota({
        reservationId: reservationId!,
        size: pdf.buffer.length,
        upload: {
          storedName,
          originalName: `${pdf.fileName}.pdf`,
          mimeType: "application/pdf",
          ownerType: "WORK_ORDER",
          ownerId: workOrderId,
          departmentId,
          customerId,
          uploadedById: null,
        },
        tx,
      });
      if (!result.ok) return result;

      await tx.report.update({
        where: { id: reportId },
        data: {
          pdfUrl: url,
          pdfHash,
          pdfGeneratedAt: new Date(),
        },
      });
      return result;
    });

    if (!committed.ok) {
      console.error(
        `Kunne ikke lagre PDF for rapport ${reportId}: kvoten ble avvist`,
      );
      await deleteUploadFile(storedName).catch(() => {});
      return null;
    }

    return url;
  } catch (error) {
    console.error(`Kunne ikke lagre PDF for rapport ${reportId}:`, error);
    await deleteUploadFile(storedName).catch(() => {});
    return null;
  } finally {
    // Idempotent: etter vellykket commit er reservasjonen allerede slettet.
    if (reservationId) {
      await releaseUploadQuota(reservationId).catch(() => undefined);
    }
  }
}

/**
 * Henter rapport-PDF-en for et oppdrag, og lager den bare når den mangler
 * eller rapporten er endret siden forrige gang.
 *
 * Uten `reportId` inneholder PDF-en alle rapportene på oppdraget (slik den
 * alltid har gjort). Med `reportId` rendres bare den valgte sjekklisten, og
 * PDF-cachen lagres på nettopp den rapporten.
 */
export async function getOrRenderReportPdf(
  workOrderId: string,
  baseUrl?: string,
  reportId?: string,
  options?: ReportPdfRenderOptions,
): Promise<ReportPdfResult | null> {
  const reportsWhere = reportId
    ? { deletedAt: null, id: reportId }
    : { deletedAt: null };
  const workOrder = await prisma.workOrder.findFirst({
    where: { id: workOrderId, deletedAt: null },
    include: {
      customer: true,
      reports: {
        where: reportsWhere,
        include: { units: { orderBy: { sortOrder: "asc" } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!workOrder || workOrder.reports.length === 0) return null;

  const reports = workOrder.reports;
  const latest = reports[reports.length - 1];
  const fileName = reportFileNameForWorkOrder(
    workOrder,
    reports.length === 1 ? latest.name : null,
  );

  // En maskert PDF (uten signaturbilder) avhenger av aktørens feltpolicy og
  // deles ikke av alle. Den skal derfor aldri leses fra eller skrives til
  // rapportens felles PDF-cache: rendrer on-the-fly og returnerer uten `url`.
  if (options?.redactSignatures === true) {
    const pdf = await withRenderSlot(() =>
      loadReportPdf(workOrderId, baseUrl || defaultBaseUrl(), reportId, {
        redactSignatures: true,
        locale: options.locale,
      }),
    );
    return pdf;
  }

  const branding = await prisma.branding
    .findFirst({
      select: {
        companyName: true,
        logoUrl: true,
        primaryColor: true,
        updatedAt: true,
      },
    })
    .catch(() => null);

  const pdfHash = computeReportPdfHashForReports(reports, {
    workOrder: {
      title: workOrder.title,
      orderNumber: workOrder.orderNumber,
      scheduledFor: workOrder.scheduledFor,
      scheduledTo: workOrder.scheduledTo,
      updatedAt: workOrder.updatedAt,
    },
    customer: workOrder.customer,
    branding,
    locale: normalizePdfLocale(options?.locale),
  });

  // Uendret innhold og filen finnes fortsatt: bruk mellomlagringen.
  //
  // En rapport som er personvernbehandlet har `customerDataRedactedAt`, men
  // den signerte PDF-en er bevisst bevart som tjenestebevis. Da skal cachen
  // brukes selv om rapportens strukturerte felt er endret, slik at neste
  // visning ikke stille regenererer en ny PDF og sletter originalen.
  if (
    latest.pdfUrl &&
    (latest.customerDataRedactedAt || latest.pdfHash === pdfHash)
  ) {
    const key = cachedPdfKey(latest.pdfUrl);
    if (key) {
      try {
        const buffer = await readUploadFile(key);
        return { buffer, fileName, url: latest.pdfUrl };
      } catch {
        // Filen er borte (for eksempel etter et bytte av volum). Da lages den
        // på nytt under, og den gamle raden overskrives.
      }
    }
  }

  const pdf = await withRenderSlot(() =>
    loadReportPdf(workOrderId, baseUrl || defaultBaseUrl(), reportId, {
      locale: options?.locale,
    }),
  );
  if (!pdf) return null;

  const previousPdfUrl = latest.pdfUrl;
  const url = await storeReportPdf({
    workOrderId,
    reportId: latest.id,
    departmentId: workOrder.departmentId,
    customerId: workOrder.customerId,
    pdfHash,
    pdf,
  });

  // Den forrige PDF-cachen er ikke lenger referert fra rapporten. Frigjør den
  // når den nye er lagret; filen blir liggende hvis den også brukes andre
  // steder (for eksempel av en revisjon).
  if (url && previousPdfUrl && previousPdfUrl !== url) {
    await releaseUpload(previousPdfUrl);
  }

  return url ? { ...pdf, url } : pdf;
}
