// i18n-ignore-file: revisjonshandlinger og driftsstatus er lagrede data, ikke UI-tekst.
import { Prisma, type AccountingSyncStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { toDateOnly, todayUtc } from "@/lib/dates";
import {
  accountingProviderInfo,
  getAccountingProvider,
  resolveAccountingProviderName,
} from "@/lib/accounting/provider";
import {
  AccountingError,
  type AccountingProviderName,
  type AccountingSyncResult,
} from "@/lib/accounting/types";
import { assertModule } from "./modules";
import { invoiceScopeFor, registerPayment } from "./invoices";
import {
  can,
  fail,
  isAdminActor,
  ok,
  toAuditActor,
  type ServiceActor,
  type ServiceResult,
} from "./actor";
import type { ErrorCode } from "@/lib/error-codes";

/**
 * Regnskapssynk mot Fiken, Tripletex, PowerOffice Go eller CSV.
 *
 * Hver faktura har én `AccountingSync`-rad per leverandør med en stabil
 * idempotensnøkkel. En vellykket fakturasynk gjenbrukes, men nye betalinger
 * synkes inkrementelt og feilede betalinger prøves på nytt. Kreditnotaer har
 * egne `AccountingCreditNoteSync`-rader og refusjoner egne idempotente
 * `AccountingPayment`-rader. Tjenesten later aldri som et eksternt kall lyktes.
 */

export const ACCOUNTING_SYSTEM_ACTOR: ServiceActor = {
  id: "system:accounting",
  name: "Regnskapssynk",
  email: null,
  role: "ADMIN",
  isActive: true,
  departmentId: null,
  permissionsCustomized: true,
  permissions: ["customers.manage", "settings.manage"],
  roleDefinition: null,
};

export async function getAccountingSettings() {
  const existing = await prisma.accountingSettings.findUnique({ where: { id: "default" } });
  if (existing) return existing;
  return prisma.accountingSettings.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default", provider: resolveAccountingProviderName(), enabled: false },
  });
}

export type AccountingSettingsInput = {
  enabled?: unknown;
  backgroundSync?: unknown;
  vatMappingJson?: unknown;
};

function parseEnabled(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    if (["true", "1", "on", "yes"].includes(text)) return true;
    if (["false", "0", "off", "no"].includes(text)) return false;
  }
  return fallback;
}

function normalizeVatMapping(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    return JSON.stringify(value);
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const clean: Record<string, string> = {};
    for (const [key, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof entry === "string" && entry.trim()) {
        clean[key.trim()] = entry.trim();
      }
    }
    return JSON.stringify(clean);
  } catch {
    return null;
  }
}

export async function updateAccountingSettings(
  actor: ServiceActor,
  input: AccountingSettingsInput,
): Promise<ServiceResult<{ enabled: boolean; provider: AccountingProviderName }>> {
  await assertModule("invoicing");
  if (!isAdminActor(actor) || !can(actor, "settings.manage")) return fail("forbidden");
  const provider = resolveAccountingProviderName();
  const current = await getAccountingSettings();
  const enabled = parseEnabled(input.enabled, current.enabled);
  const backgroundSync = parseEnabled(
    input.backgroundSync,
    current.backgroundSync ?? false,
  );
  const vatMappingJson = normalizeVatMapping(input.vatMappingJson);

  await prisma.$transaction(async (tx) => {
    await tx.accountingSettings.upsert({
      where: { id: "default" },
      update: {
        enabled,
        backgroundSync,
        provider,
        ...(vatMappingJson !== undefined ? { vatMappingJson } : {}),
        updatedById: actor.id,
      },
      create: {
        id: "default",
        enabled,
        backgroundSync,
        provider,
        vatMappingJson: vatMappingJson ?? null,
        updatedById: actor.id,
      },
    });
    await audit(tx, {
      entityType: "AccountingSettings",
      entityId: "default",
      action: enabled ? "Slå på regnskapssynk" : "Slå av regnskapssynk",
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: { enabled, backgroundSync, provider },
    });
  });
  return ok({ enabled, provider });
}

export type AccountingAdminView = {
  settings: {
    provider: string;
    enabled: boolean;
    backgroundSync: boolean;
    lastTestedAt: Date | null;
    lastTestOk: boolean | null;
    lastTestError: string | null;
    lastSyncAt: Date | null;
    lastSyncError: string | null;
    lastReconcileAt: Date | null;
    lastReconcileError: string | null;
  };
  info: ReturnType<typeof accountingProviderInfo>;
  recent: Array<{
    id: string;
    status: AccountingSyncStatus;
    provider: string;
    attemptCount: number;
    lastAttemptAt: Date | null;
    lastError: string | null;
    externalInvoiceId: string | null;
    externalInvoiceNumber: string | null;
    invoice: { id: string; invoiceNumber: string | null; customerName: string };
  }>;
  failedCount: number;
};

/** Leser administratorpanelets status. Krever full innstillingsrett. */
export async function getAccountingAdminView(
  actor: ServiceActor,
): Promise<ServiceResult<AccountingAdminView>> {
  await assertModule("invoicing");
  if (!isAdminActor(actor) || !can(actor, "settings.manage")) return fail("forbidden");
  const settings = await getAccountingSettings();
  const [recent, failedCount] = await Promise.all([
    prisma.accountingSync.findMany({
      orderBy: [{ lastAttemptAt: "desc" }, { createdAt: "desc" }],
      take: 20,
      select: {
        id: true,
        status: true,
        provider: true,
        attemptCount: true,
        lastAttemptAt: true,
        lastError: true,
        externalInvoiceId: true,
        externalInvoiceNumber: true,
        invoice: {
          select: { id: true, invoiceNumber: true, customer: { select: { name: true } } },
        },
      },
    }),
    prisma.accountingSync.count({ where: { status: "FAILED" } }),
  ]);
  return ok({
    settings: {
      provider: settings.provider,
      enabled: settings.enabled,
      backgroundSync: settings.backgroundSync ?? false,
      lastTestedAt: settings.lastTestedAt,
      lastTestOk: settings.lastTestOk,
      lastTestError: settings.lastTestError,
      lastSyncAt: settings.lastSyncAt,
      lastSyncError: settings.lastSyncError,
      lastReconcileAt: settings.lastReconcileAt ?? null,
      lastReconcileError: settings.lastReconcileError ?? null,
    },
    info: accountingProviderInfo(),
    recent: recent.map((row) => ({
      ...row,
      invoice: {
        id: row.invoice.id,
        invoiceNumber: row.invoice.invoiceNumber,
        customerName: row.invoice.customer.name,
      },
    })),
    failedCount,
  });
}

/** Tester forbindelsen uten å skrive fakturaer. Hemmeligheter logges ikke. */
export async function testAccountingConnection(
  actor: ServiceActor,
): Promise<ServiceResult<{ ok: boolean; message: string; detail: string | null }>> {
  await assertModule("invoicing");
  if (!isAdminActor(actor) || !can(actor, "settings.manage")) return fail("forbidden");
  const provider = getAccountingProvider();
  const now = new Date();
  if (!provider.configured()) {
    await prisma.$transaction(async (tx) => {
      await tx.accountingSettings.upsert({
        where: { id: "default" },
        update: {
          provider: provider.name,
          lastTestedAt: now,
          lastTestOk: false,
          lastTestError: "not_configured",
          updatedById: actor.id,
        },
        create: {
          id: "default",
          provider: provider.name,
          enabled: false,
          lastTestedAt: now,
          lastTestOk: false,
          lastTestError: "not_configured",
          updatedById: actor.id,
        },
      });
      await audit(tx, {
        entityType: "AccountingSettings",
        entityId: "default",
        action: `Testet regnskapsforbindelsen (${provider.name})`,
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: { provider: provider.name, ok: false, reason: "not_configured" },
      });
    });
    return fail("conflict", { code: "accounting.notConfigured" satisfies ErrorCode });
  }

  let result: Awaited<ReturnType<typeof provider.testConnection>>;
  try {
    result = await provider.testConnection();
  } catch (error) {
    result = {
      ok: false,
      message: "connection_failed",
      detail: error instanceof AccountingError ? error.code : "provider_error",
    };
  }
  const errorText = result.ok ? null : (result.detail ?? result.message).slice(0, 200);
  await prisma.$transaction(async (tx) => {
    await tx.accountingSettings.upsert({
      where: { id: "default" },
      update: {
        provider: provider.name,
        lastTestedAt: now,
        lastTestOk: result.ok,
        lastTestError: errorText,
        updatedById: actor.id,
      },
      create: {
        id: "default",
        provider: provider.name,
        enabled: false,
        lastTestedAt: now,
        lastTestOk: result.ok,
        lastTestError: errorText,
        updatedById: actor.id,
      },
    });
    await audit(tx, {
      entityType: "AccountingSettings",
      entityId: "default",
      action: `Testet regnskapsforbindelsen (${provider.name})`,
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: { provider: provider.name, ok: result.ok, ...(errorText ? { detail: errorText } : {}) },
    });
  });
  return ok({ ok: result.ok, message: result.message, detail: errorText });
}

export type SyncInvoiceResult = {
  provider: AccountingProviderName;
  status: AccountingSyncStatus;
  externalInvoiceId: string | null;
  externalInvoiceNumber: string | null;
  alreadySynced: boolean;
  paymentsSynced: number;
  paymentFailures: number;
};

type SyncInvoiceRow = {
  id: string;
  invoiceNumber: string | null;
  issueDate: Date | null;
  dueDate: Date | null;
  currency: string;
  exchangeRate: Prisma.Decimal | number | string;
  notes: string | null;
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal | number | string;
  vatTotal: Prisma.Decimal;
  total: Prisma.Decimal;
  customer: {
    id: string;
    name: string;
    orgNumber: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    postalCode: string | null;
    city: string | null;
  };
  lines: Array<{
    description: string;
    quantity: Prisma.Decimal;
    unit: string;
    unitPrice: Prisma.Decimal;
    discountPercent?: Prisma.Decimal | number | string;
    discountAmount?: Prisma.Decimal | number | string;
    vatRate: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
    lineVat: Prisma.Decimal;
    taxRate?: { code: string; vatCode: string; externalCode: string | null } | null;
  }>;
  payments: Array<{
    id: string;
    amount: Prisma.Decimal;
    paidAt: Date;
    method: string;
    reference: string | null;
    reversedAt?: Date | null;
  }>;
};

async function loadInvoiceForSync(
  actor: ServiceActor,
  invoiceId: string,
): Promise<SyncInvoiceRow | null> {
  return prisma.invoice.findFirst({
    where: { id: invoiceId, AND: [invoiceScopeFor(actor)] },
    select: {
      id: true,
      invoiceNumber: true,
      issueDate: true,
      dueDate: true,
      currency: true,
      exchangeRate: true,
      notes: true,
      subtotal: true,
      discountTotal: true,
      vatTotal: true,
      total: true,
      customer: {
        select: {
          id: true,
          name: true,
          orgNumber: true,
          email: true,
          phone: true,
          address: true,
          postalCode: true,
          city: true,
        },
      },
      lines: {
        orderBy: { sortOrder: "asc" },
        select: {
          description: true,
          quantity: true,
          unit: true,
          unitPrice: true,
          discountPercent: true,
          discountAmount: true,
          vatRate: true,
          lineTotal: true,
          lineVat: true,
          taxRate: { select: { code: true, vatCode: true, externalCode: true } },
        },
      },
      payments: {
        where: { reversedAt: null },
        orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          amount: true,
          paidAt: true,
          method: true,
          reference: true,
          reversedAt: true,
        },
      },
    },
  }) as Promise<SyncInvoiceRow | null>;
}

async function ensureCustomerMapping(
  providerName: AccountingProviderName,
  customer: SyncInvoiceRow["customer"],
): Promise<string> {
  const existing = await prisma.accountingCustomer.findUnique({
    where: { customerId_provider: { customerId: customer.id, provider: providerName } },
    select: { externalId: true },
  });
  if (existing) return existing.externalId;

  const provider = getAccountingProvider(providerName);
  const result = await provider.syncCustomer({
    id: customer.id,
    name: customer.name,
    orgNumber: customer.orgNumber,
    email: customer.email,
    phone: customer.phone,
    address: customer.address,
    postalCode: customer.postalCode,
    city: customer.city,
  });
  if (!result.externalId) {
    throw new AccountingError("Provider returned no customer id", "provider_error", true);
  }
  await prisma.accountingCustomer.create({
    data: {
      customerId: customer.id,
      provider: providerName,
      externalId: result.externalId,
    },
  });
  return result.externalId;
}

function parseVatMapping(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) map[key] = value.trim();
    }
    return map;
  } catch {
    return {};
  }
}

function externalVatCodeFor(
  line: SyncInvoiceRow["lines"][number],
  vatMapping: Record<string, string>,
): string | null {
  if (line.taxRate?.externalCode) return line.taxRate.externalCode;
  if (line.taxRate?.code && vatMapping[line.taxRate.code]) return vatMapping[line.taxRate.code];
  const rate = line.vatRate.toFixed(2);
  if (vatMapping[rate]) return vatMapping[rate];
  const shortRate = String(Number(rate));
  if (vatMapping[shortRate]) return vatMapping[shortRate];
  return null;
}

function mapInvoiceLines(
  lines: SyncInvoiceRow["lines"],
  vatMapping: Record<string, string>,
) {
  return lines.map((line) => ({
    description: line.description,
    quantity: line.quantity.toFixed(2),
    unit: line.unit,
    unitPrice: line.unitPrice.toFixed(2),
    vatRate: line.vatRate.toFixed(2),
    lineTotal: line.lineTotal.toFixed(2),
    lineVat: line.lineVat.toFixed(2),
    vatCode: line.taxRate?.vatCode ?? null,
    externalVatCode: externalVatCodeFor(line, vatMapping),
    taxRateCode: line.taxRate?.code ?? null,
    discountPercent: line.discountPercent ? Number(line.discountPercent.toString()).toFixed(2) : "0.00",
    discountAmount: line.discountAmount ? Number(line.discountAmount.toString()).toFixed(2) : "0.00",
  }));
}

function invoiceInput(
  invoice: SyncInvoiceRow,
  externalCustomerId: string,
  vatMapping: Record<string, string> = {},
) {
  return {
    id: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    issueDate: toDateOnly(invoice.issueDate ?? todayUtc()) ?? toDateOnly(todayUtc())!,
    dueDate: toDateOnly(invoice.dueDate ?? invoice.issueDate ?? todayUtc()) ??
      toDateOnly(todayUtc())!,
    currency: invoice.currency || "NOK",
    externalCustomerId,
    customer: invoice.customer,
    lines: mapInvoiceLines(invoice.lines, vatMapping),
    subtotal: invoice.subtotal.toFixed(2),
    vatTotal: invoice.vatTotal.toFixed(2),
    total: invoice.total.toFixed(2),
    notes: invoice.notes,
  };
}

async function recordSyncFailure(
  actor: ServiceActor,
  syncId: string,
  invoiceId: string,
  providerName: AccountingProviderName,
  reason: string,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.accountingSync.update({
      where: { id: syncId },
      data: { status: "FAILED", lastError: reason.slice(0, 200), lastAttemptAt: new Date() },
    });
    await tx.accountingSettings.update({
      where: { id: "default" },
      data: { lastSyncAt: new Date(), lastSyncError: reason.slice(0, 200) },
    });
    await audit(tx, {
      entityType: "Invoice",
      entityId: invoiceId,
      action: `Regnskapssynk feilet (${providerName})`,
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: { provider: providerName, reason: reason.slice(0, 200), retryable: true },
    });
  });
}

async function syncInvoicePayments(
  actor: ServiceActor,
  providerName: AccountingProviderName,
  syncId: string,
  invoice: SyncInvoiceRow,
  externalInvoiceId: string,
): Promise<{ paymentsSynced: number; paymentFailures: number }> {
  const provider = getAccountingProvider(providerName);
  let paymentsSynced = 0;
  let paymentFailures = 0;
  for (const payment of invoice.payments) {
    if (payment.reversedAt) continue;
    const existingPayment = await prisma.accountingPayment.findUnique({
      where: { syncId_paymentId: { syncId, paymentId: payment.id } },
      select: { id: true, status: true },
    });
    if (existingPayment?.status === "SYNCED" || existingPayment?.status === "EXPORTED") {
      continue;
    }
    const paymentRow = existingPayment
      ? await prisma.accountingPayment.update({
          where: { id: existingPayment.id },
          data: {
            status: "PENDING",
            attemptCount: { increment: 1 },
            lastAttemptAt: new Date(),
            lastError: null,
          },
        })
      : await prisma.accountingPayment.create({
          data: {
            syncId,
            paymentId: payment.id,
            provider: providerName,
            status: "PENDING",
            idempotencyKey: `accounting-payment:${providerName}:${payment.id}`,
            attemptCount: 1,
            lastAttemptAt: new Date(),
          },
        });
    try {
      const paymentResult = await provider.recordPayment({
        id: payment.id,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        externalInvoiceId,
        amount: payment.amount.toFixed(2),
        currency: invoice.currency || "NOK",
        paidAt: toDateOnly(payment.paidAt) ?? toDateOnly(todayUtc())!,
        reference: payment.reference,
        method: payment.method,
      });
      await prisma.accountingPayment.update({
        where: { id: paymentRow.id },
        data: {
          status: paymentResult.mode === "export" ? "EXPORTED" : "SYNCED",
          externalId: paymentResult.externalId,
          lastError: null,
          lastAttemptAt: new Date(),
        },
      });
      paymentsSynced += 1;
    } catch (error) {
      paymentFailures += 1;
      await prisma.accountingPayment.update({
        where: { id: paymentRow.id },
        data: {
          status: "FAILED",
          lastError: (error instanceof AccountingError ? error.code : "provider_error").slice(0, 200),
          lastAttemptAt: new Date(),
        },
      });
    }
  }
  if (paymentsSynced > 0 || paymentFailures > 0) {
    await prisma.$transaction(async (tx) => {
      await audit(tx, {
        entityType: "Invoice",
        entityId: invoice.id,
        action: `Synkroniserte betalinger til ${providerName}`.slice(0, 200),
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          provider: providerName,
          syncId,
          paymentsSynced,
          paymentFailures,
        },
      });
    });
  }
  return { paymentsSynced, paymentFailures };
}

/**
 * Synkroniserer kunde + faktura + betalinger. Idempotent: en fullført
 * fakturasynk gjenbrukes, men nye betalinger synkes inkrementelt og feilede
 * betalinger prøves på nytt uten å opprette fakturaen på nytt.
 */
export async function syncInvoiceToAccounting(
  actor: ServiceActor,
  invoiceId: string,
): Promise<ServiceResult<SyncInvoiceResult>> {
  await assertModule("invoicing");
  if (!(actor.isActive && (isAdminActor(actor) || can(actor, "customers.manage")))) {
    return fail("forbidden");
  }
  const settings = await getAccountingSettings();
  if (!settings.enabled) return fail("conflict", { code: "accounting.disabled" satisfies ErrorCode });

  const providerName = resolveAccountingProviderName();
  const provider = getAccountingProvider(providerName);
  if (!provider.configured()) return fail("conflict", { code: "accounting.notConfigured" satisfies ErrorCode });

  const cleanId = String(invoiceId ?? "").trim();
  if (!cleanId) return fail("not_found");
  const invoice = await loadInvoiceForSync(actor, cleanId);
  if (!invoice) return fail("not_found");
  if (!invoice.invoiceNumber) return fail("conflict", { code: "invoice.notDraft" satisfies ErrorCode });

  const key = `accounting:${providerName}:${invoice.id}`;
  const existing = await prisma.accountingSync.findUnique({
    where: { invoiceId_provider: { invoiceId: invoice.id, provider: providerName } },
  });
  const alreadySynced =
    existing?.status === "SYNCED" || existing?.status === "EXPORTED";

  let sync = existing;
  let status: AccountingSyncStatus = existing?.status ?? "PENDING";
  let externalInvoiceId: string | null = existing?.externalInvoiceId ?? null;
  let externalInvoiceNumber: string | null = existing?.externalInvoiceNumber ?? null;

  if (!alreadySynced) {
    if (sync) {
      sync = await prisma.accountingSync.update({
        where: { id: sync.id },
        data: {
          status: "PENDING",
          attemptCount: { increment: 1 },
          lastAttemptAt: new Date(),
          lastError: null,
        },
      });
    } else {
      try {
        sync = await prisma.accountingSync.create({
          data: {
            invoiceId: invoice.id,
            provider: providerName,
            status: "PENDING",
            idempotencyKey: key,
            attemptCount: 1,
            lastAttemptAt: new Date(),
          },
        });
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          (error as { code?: string }).code === "P2002"
        ) {
          return fail("conflict", { code: "accounting.concurrent" satisfies ErrorCode });
        }
        throw error;
      }
    }

    if (!sync) return fail("error", { code: "accounting.syncFailed" satisfies ErrorCode, retryable: true });

    const vatMapping = parseVatMapping(settings.vatMappingJson ?? null);
    let customerExternalId: string;
    let invoiceResult: AccountingSyncResult;
    try {
      customerExternalId = await ensureCustomerMapping(providerName, invoice.customer);
      invoiceResult = await provider.syncInvoice(
        invoiceInput(invoice, customerExternalId, vatMapping),
      );
    } catch (error) {
      const reason = error instanceof AccountingError ? error.code : "provider_error";
      await recordSyncFailure(actor, sync.id, invoice.id, providerName, reason);
      if (error instanceof AccountingError && error.code === "not_configured") {
        return fail("conflict", { code: "accounting.notConfigured" satisfies ErrorCode });
      }
      return fail("error", {
        code: "accounting.syncFailed" satisfies ErrorCode,
        retryable: error instanceof AccountingError ? error.retryable : true,
        provider: providerName,
      });
    }

    status = invoiceResult.mode === "export" ? "EXPORTED" : "SYNCED";
    externalInvoiceId = invoiceResult.externalId;
    externalInvoiceNumber = invoiceResult.externalNumber;
    const updated = await prisma.accountingSync.update({
      where: { id: sync.id },
      data: {
        status,
        externalCustomerId: customerExternalId,
        externalInvoiceId: invoiceResult.externalId,
        externalInvoiceNumber: invoiceResult.externalNumber,
        lastError: null,
        lastAttemptAt: new Date(),
      },
    });
    sync = updated;
  }

  if (!sync) return fail("error", { code: "accounting.syncFailed" satisfies ErrorCode, retryable: true });

  // Betalinger synkes alltid inkrementelt, også når fakturaen allerede er
  // synkronisert. Feilede betalingsrader prøves på nytt her.
  const { paymentsSynced, paymentFailures } = await syncInvoicePayments(
    actor,
    providerName,
    sync.id,
    invoice,
    externalInvoiceId ?? "",
  );

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.accountingSettings.update({
      where: { id: "default" },
      data: {
        lastSyncAt: now,
        lastSyncError: paymentFailures > 0 ? "payment_sync_failed" : null,
      },
    });
    if (!alreadySynced || paymentsSynced > 0 || paymentFailures > 0) {
      await audit(tx, {
        entityType: "Invoice",
        entityId: invoice.id,
        action: (alreadySynced
          ? `Synkroniserte betalinger til ${providerName}`
          : `Synkroniserte faktura til ${providerName}`).slice(0, 200),
        actor: toAuditActor(actor),
        retentionClass: "ACCOUNTING_5Y",
        metadata: {
          provider: providerName,
          syncId: sync.id,
          status,
          ...(externalInvoiceId ? { externalInvoiceId } : {}),
          alreadySynced,
          paymentsSynced,
          paymentFailures,
        },
      });
    }
  });

  return ok({
    provider: providerName,
    status,
    externalInvoiceId,
    externalInvoiceNumber,
    alreadySynced,
    paymentsSynced,
    paymentFailures,
  });
}

export type SyncCreditNoteResult = {
  provider: AccountingProviderName;
  status: AccountingSyncStatus;
  externalId: string | null;
  alreadySynced: boolean;
  refundsSynced: number;
  refundFailures: number;
};

async function syncRefundRow(
  actor: ServiceActor,
  providerName: AccountingProviderName,
  invoiceSyncId: string,
  refund: {
    id: string;
    creditNoteId: string;
    invoiceId: string;
    amount: Prisma.Decimal;
    method: string;
    reference: string | null;
    paidAt: Date | null;
    creditNote?: { creditNoteNumber: string | null } | null;
    invoice?: { invoiceNumber: string | null; currency: string } | null;
  },
  externalInvoiceId: string,
): Promise<"synced" | "failed" | "skipped"> {
  const provider = getAccountingProvider(providerName);
  const idempotencyKey = `accounting-refund:${providerName}:${refund.id}`;
  const existing = await prisma.accountingPayment.findUnique({
    where: { idempotencyKey },
    select: { id: true, status: true },
  });
  if (existing?.status === "SYNCED" || existing?.status === "EXPORTED") return "skipped";
  const row = existing
    ? await prisma.accountingPayment.update({
        where: { id: existing.id },
        data: {
          status: "PENDING",
          attemptCount: { increment: 1 },
          lastAttemptAt: new Date(),
          lastError: null,
        },
      })
    : await prisma.accountingPayment.create({
        data: {
          syncId: invoiceSyncId,
          paymentId: null,
          provider: providerName,
          status: "PENDING",
          idempotencyKey,
          attemptCount: 1,
          lastAttemptAt: new Date(),
        },
      });
  try {
    if (!provider.recordRefund) {
      throw new AccountingError("Provider does not support refunds", "unsupported");
    }
    const result = await provider.recordRefund({
      id: refund.id,
      creditNoteId: refund.creditNoteId,
      creditNoteNumber: refund.creditNote?.creditNoteNumber ?? null,
      invoiceId: refund.invoiceId,
      invoiceNumber: refund.invoice?.invoiceNumber ?? null,
      externalInvoiceId,
      amount: refund.amount.toFixed(2),
      currency: refund.invoice?.currency || "NOK",
      paidAt: toDateOnly(refund.paidAt ?? todayUtc()) ?? toDateOnly(todayUtc())!,
      method: refund.method,
      reference: refund.reference,
    });
    await prisma.accountingPayment.update({
      where: { id: row.id },
      data: {
        status: result.mode === "export" ? "EXPORTED" : "SYNCED",
        externalId: result.externalId,
        lastError: null,
        lastAttemptAt: new Date(),
      },
    });
    await audit(prisma as unknown as Prisma.TransactionClient, {
      entityType: "CreditNote",
      entityId: refund.creditNoteId,
      action: `Synkroniserte refusjon ${refund.id} til ${providerName}`.slice(0, 200),
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: { refundId: refund.id, provider: providerName, externalId: result.externalId },
    }).catch(() => undefined);
    return "synced";
  } catch (error) {
    await prisma.accountingPayment.update({
      where: { id: row.id },
      data: {
        status: "FAILED",
        lastError: (error instanceof AccountingError ? error.code : "provider_error").slice(0, 200),
        lastAttemptAt: new Date(),
      },
    });
    return "failed";
  }
}

/** Synkroniserer én kreditnota (og utbetalte refusjoner) til regnskapet. */
export async function syncCreditNoteToAccounting(
  actor: ServiceActor,
  creditNoteId: string,
): Promise<ServiceResult<SyncCreditNoteResult>> {
  await assertModule("invoicing");
  if (!(actor.isActive && (isAdminActor(actor) || can(actor, "customers.manage")))) {
    return fail("forbidden");
  }
  const settings = await getAccountingSettings();
  if (!settings.enabled) return fail("conflict", { code: "accounting.disabled" satisfies ErrorCode });
  const providerName = resolveAccountingProviderName();
  const provider = getAccountingProvider(providerName);
  if (!provider.configured()) return fail("conflict", { code: "accounting.notConfigured" satisfies ErrorCode });

  const cleanId = String(creditNoteId ?? "").trim();
  if (!cleanId) return fail("not_found");
  const creditNote = await prisma.creditNote.findFirst({
    where: { id: cleanId, invoice: invoiceScopeFor(actor) },
    select: {
      id: true,
      creditNoteNumber: true,
      invoiceId: true,
      amount: true,
      vatAmount: true,
      total: true,
      reason: true,
      issuedAt: true,
      currency: true,
      exchangeRate: true,
      invoice: {
        select: {
          id: true,
          invoiceNumber: true,
          currency: true,
          customer: {
            select: {
              id: true,
              name: true,
              orgNumber: true,
              email: true,
              phone: true,
              address: true,
              postalCode: true,
              city: true,
            },
          },
        },
      },
      lines: {
        orderBy: { sortOrder: "asc" },
        select: {
          description: true,
          quantity: true,
          unit: true,
          unitPrice: true,
          vatRate: true,
          lineTotal: true,
          lineVat: true,
          taxRate: { select: { code: true, vatCode: true, externalCode: true } },
        },
      },
      refunds: {
        where: { status: "PAID" },
        select: {
          id: true,
          creditNoteId: true,
          invoiceId: true,
          amount: true,
          method: true,
          reference: true,
          paidAt: true,
        },
      },
    },
  });
  if (!creditNote) return fail("not_found");
  if (!creditNote.invoice.invoiceNumber) {
    return fail("conflict", { code: "invoice.notDraft" satisfies ErrorCode });
  }

  let invoiceSync = await prisma.accountingSync.findUnique({
    where: { invoiceId_provider: { invoiceId: creditNote.invoiceId, provider: providerName } },
  });
  if (!invoiceSync || !invoiceSync.externalInvoiceId) {
    const synced = await syncInvoiceToAccounting(actor, creditNote.invoiceId);
    if (!synced.ok) return synced;
    invoiceSync = await prisma.accountingSync.findUnique({
      where: { invoiceId_provider: { invoiceId: creditNote.invoiceId, provider: providerName } },
    });
  }
  const externalInvoiceId = invoiceSync?.externalInvoiceId ?? "";

  const key = `accounting-credit-note:${providerName}:${creditNote.id}`;
  const existing = await prisma.accountingCreditNoteSync.findUnique({
    where: { creditNoteId_provider: { creditNoteId: creditNote.id, provider: providerName } },
  });
  const alreadySynced = existing?.status === "SYNCED" || existing?.status === "EXPORTED";
  let sync = existing;
  let status: AccountingSyncStatus = existing?.status ?? "PENDING";
  let externalId: string | null = existing?.externalId ?? null;

  if (!alreadySynced) {
    if (sync) {
      sync = await prisma.accountingCreditNoteSync.update({
        where: { id: sync.id },
        data: {
          status: "PENDING",
          attemptCount: { increment: 1 },
          lastAttemptAt: new Date(),
          lastError: null,
        },
      });
    } else {
      try {
        sync = await prisma.accountingCreditNoteSync.create({
          data: {
            creditNoteId: creditNote.id,
            provider: providerName,
            status: "PENDING",
            idempotencyKey: key,
            attemptCount: 1,
            lastAttemptAt: new Date(),
          },
        });
      } catch (error) {
        if ((error as { code?: string })?.code === "P2002") {
          return fail("conflict", { code: "accounting.concurrent" satisfies ErrorCode });
        }
        throw error;
      }
    }
    if (!sync) return fail("error", { code: "accounting.syncFailed" satisfies ErrorCode, retryable: true });

    const vatMapping = parseVatMapping(settings.vatMappingJson ?? null);
    let customerExternalId: string;
    try {
      customerExternalId = await ensureCustomerMapping(providerName, creditNote.invoice.customer);
      if (!provider.syncCreditNote) {
        throw new AccountingError("Provider does not support credit notes", "unsupported");
      }
      const result = await provider.syncCreditNote({
        id: creditNote.id,
        creditNoteNumber: creditNote.creditNoteNumber,
        invoiceId: creditNote.invoiceId,
        invoiceNumber: creditNote.invoice.invoiceNumber,
        externalInvoiceId,
        issueDate: toDateOnly(creditNote.issuedAt ?? todayUtc()) ?? toDateOnly(todayUtc())!,
        currency: creditNote.currency || creditNote.invoice.currency || "NOK",
        externalCustomerId: customerExternalId,
        customer: creditNote.invoice.customer,
        lines: mapInvoiceLines(creditNote.lines as SyncInvoiceRow["lines"], vatMapping),
        subtotal: creditNote.amount.toFixed(2),
        vatTotal: creditNote.vatAmount.toFixed(2),
        total: creditNote.total.toFixed(2),
        reason: creditNote.reason,
      });
      status = result.mode === "export" ? "EXPORTED" : "SYNCED";
      externalId = result.externalId;
      sync = await prisma.accountingCreditNoteSync.update({
        where: { id: sync.id },
        data: {
          status,
          externalId: result.externalId,
          lastError: null,
          lastAttemptAt: new Date(),
        },
      });
    } catch (error) {
      const reason = error instanceof AccountingError ? error.code : "provider_error";
      await prisma.accountingCreditNoteSync.update({
        where: { id: sync.id },
        data: { status: "FAILED", lastError: reason.slice(0, 200), lastAttemptAt: new Date() },
      });
      await prisma.accountingSettings.update({
        where: { id: "default" },
        data: { lastSyncAt: new Date(), lastSyncError: reason.slice(0, 200) },
      });
      await prisma.$transaction(async (tx) => {
        await audit(tx, {
          entityType: "CreditNote",
          entityId: creditNote.id,
          action: `Regnskapssynk for kreditnota feilet (${providerName})`,
          actor: toAuditActor(actor),
          retentionClass: "ACCOUNTING_5Y",
          metadata: { provider: providerName, reason: reason.slice(0, 200), retryable: true },
        });
      });
      if (error instanceof AccountingError && error.code === "not_configured") {
        return fail("conflict", { code: "accounting.notConfigured" satisfies ErrorCode });
      }
      return fail("error", {
        code: "accounting.syncFailed" satisfies ErrorCode,
        retryable: error instanceof AccountingError ? error.retryable : true,
        provider: providerName,
      });
    }
  }

  let refundsSynced = 0;
  let refundFailures = 0;
  if (invoiceSync) {
    for (const refund of creditNote.refunds) {
      const outcome = await syncRefundRow(
        actor,
        providerName,
        invoiceSync.id,
        {
          ...refund,
          creditNote: { creditNoteNumber: creditNote.creditNoteNumber },
          invoice: {
            invoiceNumber: creditNote.invoice.invoiceNumber,
            currency: creditNote.invoice.currency || "NOK",
          },
        },
        externalInvoiceId,
      );
      if (outcome === "synced") refundsSynced += 1;
      else if (outcome === "failed") refundFailures += 1;
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.accountingSettings.update({
      where: { id: "default" },
      data: {
        lastSyncAt: new Date(),
        lastSyncError: refundFailures > 0 ? "refund_sync_failed" : null,
      },
    });
    await audit(tx, {
      entityType: "CreditNote",
      entityId: creditNote.id,
      action: (alreadySynced
        ? `Synkroniserte refusjoner for kreditnota ${creditNote.creditNoteNumber}`
        : `Synkroniserte kreditnota ${creditNote.creditNoteNumber} til ${providerName}`).slice(0, 200),
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: {
        provider: providerName,
        creditNoteId: creditNote.id,
        status,
        ...(externalId ? { externalId } : {}),
        alreadySynced,
        refundsSynced,
        refundFailures,
      },
    });
  });

  return ok({
    provider: providerName,
    status,
    externalId,
    alreadySynced,
    refundsSynced,
    refundFailures,
  });
}

export async function syncRefundToAccounting(
  actor: ServiceActor,
  refundId: string,
): Promise<ServiceResult<{ provider: AccountingProviderName; alreadySynced: boolean; status: AccountingSyncStatus }>> {
  await assertModule("invoicing");
  if (!(actor.isActive && (isAdminActor(actor) || can(actor, "customers.manage")))) {
    return fail("forbidden");
  }
  const settings = await getAccountingSettings();
  if (!settings.enabled) return fail("conflict", { code: "accounting.disabled" satisfies ErrorCode });
  const providerName = resolveAccountingProviderName();
  const provider = getAccountingProvider(providerName);
  if (!provider.configured()) return fail("conflict", { code: "accounting.notConfigured" satisfies ErrorCode });
  const cleanId = String(refundId ?? "").trim();
  if (!cleanId) return fail("not_found");
  const refund = await prisma.refund.findFirst({
    where: { id: cleanId, invoice: invoiceScopeFor(actor) },
    select: {
      id: true,
      creditNoteId: true,
      invoiceId: true,
      amount: true,
      method: true,
      reference: true,
      paidAt: true,
      status: true,
      creditNote: { select: { creditNoteNumber: true } },
      invoice: { select: { invoiceNumber: true, currency: true } },
    },
  });
  if (!refund) return fail("not_found");
  if (refund.status !== "PAID") {
    return fail("conflict", { code: "accounting.syncFailed" satisfies ErrorCode });
  }
  const invoiceSync = await prisma.accountingSync.findUnique({
    where: { invoiceId_provider: { invoiceId: refund.invoiceId, provider: providerName } },
  });
  if (!invoiceSync) {
    return fail("conflict", { code: "accounting.syncFailed" satisfies ErrorCode });
  }
  const idempotencyKey = `accounting-refund:${providerName}:${refund.id}`;
  const existing = await prisma.accountingPayment.findUnique({
    where: { idempotencyKey },
    select: { status: true },
  });
  if (existing?.status === "SYNCED" || existing?.status === "EXPORTED") {
    return ok({ provider: providerName, alreadySynced: true, status: existing.status });
  }
  const outcome = await syncRefundRow(
    actor,
    providerName,
    invoiceSync.id,
    refund,
    invoiceSync.externalInvoiceId ?? "",
  );
  if (outcome === "failed") {
    return fail("error", { code: "accounting.syncFailed" satisfies ErrorCode, retryable: true });
  }
  const row = await prisma.accountingPayment.findUnique({
    where: { idempotencyKey },
    select: { status: true },
  });
  return ok({
    provider: providerName,
    alreadySynced: outcome === "skipped",
    status: row?.status ?? "SYNCED",
  });
}

async function accountingModuleEnabled(): Promise<boolean> {
  try {
    const modules = await import("./modules");
    const moduleEnabled = (modules as { moduleEnabled?: (key: string) => Promise<boolean> }).moduleEnabled;
    if (typeof moduleEnabled !== "function") return false;
    return await moduleEnabled("accounting");
  } catch {
    return false;
  }
}

export type BackgroundSyncResult = {
  skipped: string | null;
  invoices: number;
  creditNotes: number;
  refunds: number;
  failures: number;
};

/**
 * Bakgrunnssynk: sender utestående fakturaer, kreditnotaer og utbetalte
 * refusjoner til regnskapet når `backgroundSync` og regnskapsmodulen er på.
 * Hver rad feiler isolert.
 */
export async function runAccountingBackgroundSync(
  _now = new Date(),
): Promise<BackgroundSyncResult> {
  const result: BackgroundSyncResult = {
    skipped: null,
    invoices: 0,
    creditNotes: 0,
    refunds: 0,
    failures: 0,
  };
  if (!(await accountingModuleEnabled())) {
    result.skipped = "moduleDisabled";
    return result;
  }
  const settings = await getAccountingSettings().catch(() => null);
  if (!settings?.enabled || !settings.backgroundSync) {
    result.skipped = "disabled";
    return result;
  }
  const providerName = resolveAccountingProviderName();
  const provider = getAccountingProvider(providerName);
  if (!provider.configured()) {
    result.skipped = "notConfigured";
    return result;
  }
  const actor = ACCOUNTING_SYSTEM_ACTOR;

  try {
    const invoices = await prisma.invoice.findMany({
      where: {
        status: { not: "DRAFT" },
        invoiceNumber: { not: null },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true,
        updatedAt: true,
        accountingSyncs: {
          where: { provider: providerName },
          select: { status: true, updatedAt: true },
        },
      },
    });
    for (const invoice of invoices) {
      const sync = invoice.accountingSyncs[0];
      const needsSync =
        !sync ||
        sync.status === "PENDING" ||
        sync.status === "FAILED" ||
        invoice.updatedAt > sync.updatedAt;
      if (!needsSync) continue;
      const synced = await syncInvoiceToAccounting(actor, invoice.id).catch(() => null);
      if (synced?.ok) result.invoices += 1;
      else result.failures += 1;
    }
  } catch {
    result.failures += 1;
  }

  try {
    const creditNotes = await prisma.creditNote.findMany({
      where: {
        OR: [
          { accountingCreditNoteSyncs: { none: { provider: providerName } } },
          {
            accountingCreditNoteSyncs: {
              some: { provider: providerName, status: { in: ["PENDING", "FAILED"] } },
            },
          },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true },
    });
    for (const creditNote of creditNotes) {
      const synced = await syncCreditNoteToAccounting(actor, creditNote.id).catch(() => null);
      if (synced?.ok) result.creditNotes += 1;
      else result.failures += 1;
    }
  } catch {
    result.failures += 1;
  }

  try {
    const refunds = await prisma.refund.findMany({
      where: { status: "PAID" },
      orderBy: { updatedAt: "desc" },
      take: 50,
      select: { id: true },
    });
    for (const refund of refunds) {
      const existing = await prisma.accountingPayment.findUnique({
        where: { idempotencyKey: `accounting-refund:${providerName}:${refund.id}` },
        select: { status: true },
      });
      if (existing?.status === "SYNCED" || existing?.status === "EXPORTED") continue;
      const synced = await syncRefundToAccounting(actor, refund.id).catch(() => null);
      if (synced?.ok) result.refunds += 1;
      else result.failures += 1;
    }
  } catch {
    result.failures += 1;
  }

  return result;
}

export type ReconcileResult = {
  skipped: string | null;
  checked: number;
  updated: number;
  payments: number;
  failures: number;
};

/**
 * To-veis avstemming: henter status og referanser tilbake fra leverandøren for
 * synkroniserte fakturaer. En faktura som er betalt hos leverandøren registreres
 * som betaling med stabil idempotensnøkkel, slik at gjentatt avstemming ikke
 * dobbeltfører. Feil lagres på innstillingene og isoleres per faktura.
 */
export async function reconcileAccounting(
  now = new Date(),
): Promise<ReconcileResult> {
  const result: ReconcileResult = {
    skipped: null,
    checked: 0,
    updated: 0,
    payments: 0,
    failures: 0,
  };
  if (!(await accountingModuleEnabled())) {
    result.skipped = "moduleDisabled";
    return result;
  }
  const settings = await getAccountingSettings().catch(() => null);
  if (!settings?.enabled) {
    result.skipped = "disabled";
    return result;
  }
  const providerName = resolveAccountingProviderName();
  const provider = getAccountingProvider(providerName);
  if (!provider.configured()) {
    result.skipped = "notConfigured";
    return result;
  }
  if (!provider.reconcileInvoice) {
    result.skipped = "unsupported";
    return result;
  }
  const actor = ACCOUNTING_SYSTEM_ACTOR;
  let lastError: string | null = null;

  try {
    const syncs = await prisma.accountingSync.findMany({
      where: { provider: providerName, status: "SYNCED", externalInvoiceId: { not: null } },
      orderBy: { lastAttemptAt: "asc" },
      take: 100,
      select: {
        id: true,
        invoiceId: true,
        externalInvoiceId: true,
        externalInvoiceNumber: true,
        invoice: {
          select: {
            id: true,
            status: true,
            invoiceNumber: true,
            total: true,
            paidTotal: true,
            creditedTotal: true,
            dueDate: true,
            issueDate: true,
            currency: true,
          },
        },
      },
    });
    for (const sync of syncs) {
      if (!sync.externalInvoiceId) continue;
      result.checked += 1;
      try {
        const remote = await provider.reconcileInvoice!(sync.externalInvoiceId);
        if (!remote.supported) continue;
        let changed = false;
        if (
          remote.externalNumber &&
          remote.externalNumber !== sync.externalInvoiceNumber
        ) {
          await prisma.accountingSync.update({
            where: { id: sync.id },
            data: { externalInvoiceNumber: remote.externalNumber, lastAttemptAt: new Date() },
          });
          changed = true;
        }
        const invoice = sync.invoice;
        if (remote.status === "OVERDUE" && ["SENT", "PARTIALLY_PAID"].includes(invoice.status)) {
          await prisma.invoice.updateMany({
            where: { id: invoice.id, status: { in: ["SENT", "PARTIALLY_PAID"] } },
            data: { status: "OVERDUE" },
          });
          changed = true;
        }
        if (
          remote.status === "PAID" &&
          !["PAID", "CREDITED"].includes(invoice.status)
        ) {
          const outstanding = new Prisma.Decimal(invoice.total)
            .sub(invoice.paidTotal)
            .sub(invoice.creditedTotal);
          const paidAmount = remote.paidAmount
            ? new Prisma.Decimal(remote.paidAmount)
            : outstanding;
          const amount = paidAmount.gt(0) && paidAmount.lte(outstanding)
            ? paidAmount
            : outstanding;
          if (amount.gt(0)) {
            const payment = await registerPayment(actor, invoice.id, {
              amount: amount.toFixed(2),
              paidAt: toDateOnly(now),
              method: "BANK_TRANSFER",
              reference: remote.reference ?? `regnskap:${providerName}`,
              idempotencyKey: `accounting-reconcile:${providerName}:${sync.externalInvoiceId}:${amount.toFixed(2)}`,
            });
            if (payment.ok && !payment.data.duplicate) {
              result.payments += 1;
              changed = true;
            }
          }
        }
        if (changed) result.updated += 1;
      } catch (error) {
        result.failures += 1;
        lastError = error instanceof AccountingError ? error.code : "reconcile_failed";
      }
    }
  } catch (error) {
    result.failures += 1;
    lastError = error instanceof Error ? error.message.slice(0, 200) : "reconcile_failed";
  }

  await prisma.accountingSettings
    .update({
      where: { id: "default" },
      data: {
        lastReconcileAt: now,
        lastReconcileError: lastError,
      },
    })
    .catch(() => undefined);

  return result;
}

/** Markerer en synk som klar for nytt forsøk uten å slette revisjonssporet. */
export async function resetAccountingSync(
  actor: ServiceActor,
  invoiceId: string,
): Promise<ServiceResult<{ reset: true }>> {
  await assertModule("invoicing");
  if (!isAdminActor(actor) || !can(actor, "settings.manage")) return fail("forbidden");
  const providerName = resolveAccountingProviderName();
  const sync = await prisma.accountingSync.findUnique({
    where: { invoiceId_provider: { invoiceId, provider: providerName } },
    select: { id: true },
  });
  if (!sync) return fail("not_found");
  await prisma.$transaction(async (tx) => {
    await tx.accountingSync.update({
      where: { id: sync.id },
      data: { status: "PENDING", lastError: null },
    });
    await audit(tx, {
      entityType: "Invoice",
      entityId: invoiceId,
      action: `Nullstilte regnskapssynk (${providerName})`,
      actor: toAuditActor(actor),
      retentionClass: "ACCOUNTING_5Y",
      metadata: { provider: providerName, syncId: sync.id },
    });
  });
  return ok({ reset: true });
}
