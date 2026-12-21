// i18n-ignore-file: purretekster og revisjonshandlinger er driftsdata.
import { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { addDaysUtc, toDateOnly } from "@/lib/dates";
import { formatAmount, payableAmount, roundMoney } from "@/lib/billing";
import { enqueueDunningEmail, resolveEmailRecipient } from "./email-outbox";
import { enqueueSms } from "./sms";
import { getBillingSettings } from "./invoices";

/**
 * Innebygd purreserie med inkassovarsel.
 *
 * Sveipet er idempotent: hvert nivå logges i `DunningEvent`, og samme
 * faktura/nivå sendes aldri to ganger. Purringer og inkassovarsel går via
 * e-postutboksen (eller SMS når e-post mangler og kontakten har samtykke).
 * Inkassovarsel har alltid minst 14 dagers betalingsfrist.
 */

export type DunningSweepResult = {
  skipped: string | null;
  reminders: number;
  collectionNotices: number;
  failures: number;
  events: Array<{
    invoiceId: string;
    invoiceNumber: string | null;
    type: "REMINDER" | "COLLECTION_NOTICE";
    level: number;
    channel: "EMAIL" | "SMS";
    amount: string;
  }>;
};

const COLLECTION_MIN_DAYS = 14;

function utcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function daysBetween(from: Date, to: Date): number {
  return Math.floor((utcDay(to).getTime() - utcDay(from).getTime()) / 86_400_000);
}

function textFor(input: {
  type: "REMINDER" | "COLLECTION_NOTICE";
  level: number;
  invoiceNumber: string;
  amount: string;
  dueDate: string;
  deadline: string | null;
  fee: string;
  interest: string;
}): { subject: string; body: string } {
  if (input.type === "COLLECTION_NOTICE") {
    return {
      subject: `Inkassovarsel – faktura ${input.invoiceNumber}`,
      body:
        `Faktura ${input.invoiceNumber} på ${input.amount} er fortsatt ubetalt ` +
        `(forfalt ${input.dueDate}). ` +
        (input.interest !== "0.00" ? `Påløpte renter: ${input.interest}. ` : "") +
        `Dersom betaling ikke er mottatt innen ${input.deadline ?? "14 dager"}, ` +
        `sendes saken til inkasso. Fristen er minst ${COLLECTION_MIN_DAYS} dager fra i dag.`,
    };
  }
  return {
    subject:
      input.level > 1
        ? `Andre purring – faktura ${input.invoiceNumber}`
        : `Purring – faktura ${input.invoiceNumber}`,
    body:
      `Vi minner om faktura ${input.invoiceNumber} på ${input.amount} med forfall ${input.dueDate}. ` +
      (input.fee !== "0.00" ? `Purringsgebyr: ${input.fee}. ` : "") +
      (input.interest !== "0.00" ? `Påløpte renter: ${input.interest}. ` : "") +
      `Vennligst betal snarest.`,
  };
}

export async function runDunningSweep(now = new Date()): Promise<DunningSweepResult> {
  const result: DunningSweepResult = {
    skipped: null,
    reminders: 0,
    collectionNotices: 0,
    failures: 0,
    events: [],
  };
  try {
    const modules = await import("./modules");
    const moduleEnabled = (modules as { moduleEnabled?: (key: string) => Promise<boolean> }).moduleEnabled;
    if (typeof moduleEnabled === "function" && !(await moduleEnabled("invoicing"))) {
      result.skipped = "moduleDisabled";
      return result;
    }
  } catch {
    result.skipped = "moduleDisabled";
    return result;
  }

  const settings = await getBillingSettings();
  if (!settings.dunningEnabled) {
    result.skipped = "disabled";
    return result;
  }

  const today = utcDay(now);
  const firstDays = Math.max(0, settings.firstReminderDays);
  const secondDays = Math.max(firstDays, settings.secondReminderDays);
  const collectionDays = Math.max(COLLECTION_MIN_DAYS, settings.collectionNoticeDays);
  const lateRate = Number(settings.lateInterestRate ?? 0);
  const reminderFee = new Prisma.Decimal(settings.reminderFee ?? 0);

  const candidates = await prisma.invoice.findMany({
    where: {
      status: { in: ["SENT", "PARTIALLY_PAID", "OVERDUE"] },
      dueDate: { lt: today },
      invoiceNumber: { not: null },
    },
    orderBy: { dueDate: "asc" },
    take: 500,
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      total: true,
      paidTotal: true,
      creditedTotal: true,
      dueDate: true,
      issueDate: true,
      currency: true,
      departmentId: true,
      customerId: true,
      contactId: true,
      customer: { select: { name: true, email: true, phone: true } },
      contact: { select: { id: true, name: true, email: true, phone: true, locale: true } },
      dunningEvents: { select: { type: true, level: true } },
    },
  });

  for (const invoice of candidates) {
    const outstanding = payableAmount(invoice);
    if (outstanding.lte(0)) continue;
    const daysOverdue = daysBetween(invoice.dueDate ?? today, today);
    const hasCollection = invoice.dunningEvents.some(
      (event) => event.type === "COLLECTION_NOTICE",
    );
    const hasReminder2 = invoice.dunningEvents.some(
      (event) => event.type === "REMINDER" && event.level >= 2,
    );
    const hasReminder1 = invoice.dunningEvents.some(
      (event) => event.type === "REMINDER" && event.level >= 1,
    );

    let type: "REMINDER" | "COLLECTION_NOTICE" | null = null;
    let level = 1;
    if (daysOverdue >= collectionDays && !hasCollection) {
      type = "COLLECTION_NOTICE";
      level = 1;
    } else if (daysOverdue >= secondDays && !hasReminder2) {
      type = "REMINDER";
      level = 2;
    } else if (daysOverdue >= firstDays && !hasReminder1) {
      type = "REMINDER";
      level = 1;
    }
    if (!type) continue;

    const fee = type === "REMINDER" ? reminderFee : new Prisma.Decimal(0);
    const interest =
      lateRate > 0 && daysOverdue > 0
        ? roundMoney(outstanding.mul(lateRate).div(100).mul(daysOverdue).div(365))
        : new Prisma.Decimal(0);
    const deadline =
      type === "COLLECTION_NOTICE"
        ? addDaysUtc(today, COLLECTION_MIN_DAYS)
        : invoice.dueDate ?? today;
    const invoiceNumber = invoice.invoiceNumber ?? invoice.id;
    const amountText = formatAmount(outstanding, invoice.currency || "NOK");
    const feeText = fee.toFixed(2);
    const interestText = interest.toFixed(2);
    const dueText = invoice.dueDate ? toDateOnly(invoice.dueDate) ?? "" : "";
    const deadlineText = deadline ? toDateOnly(deadline) : null;
    const { subject, body } = textFor({
      type,
      level,
      invoiceNumber,
      amount: amountText,
      dueDate: dueText,
      deadline: deadlineText,
      fee: feeText,
      interest: interestText,
    });

    let channel: "EMAIL" | "SMS" | null = null;
    let recipient: string | null = null;
    const recipientEmail = await resolveEmailRecipient({
      customerId: invoice.customerId,
      contactId: invoice.contactId,
    }).catch(() => null);

    if (recipientEmail) {
      const queued = await enqueueDunningEmail({
        invoiceId: invoice.id,
        invoiceNumber,
        type: type === "COLLECTION_NOTICE" ? "collectionNotice" : "invoiceReminder",
        customerId: invoice.customerId,
        contactId: invoice.contactId,
        customerName: invoice.customer?.name ?? null,
        amount: outstanding,
        currency: invoice.currency,
        dueDate: invoice.dueDate,
        deadline,
        note: body,
        level,
      }).catch(() => ({ queued: false, id: null, reason: "error" as const }));
      if (queued.queued || queued.reason === "duplicate") {
        channel = "EMAIL";
        recipient = recipientEmail.email;
      }
    }

    if (!channel) {
      const phone = invoice.contact?.phone ?? invoice.customer?.phone ?? null;
      if (phone && invoice.contactId) {
        const sms = await enqueueSms({
          to: phone,
          body: `${subject}. ${body}`.slice(0, 1500),
          templateKey: `dunning:${type}:${level}`,
          locale: invoice.contact?.locale ?? "nb",
          contactId: invoice.contactId,
          departmentId: invoice.departmentId,
        }).catch(() => null);
        if (sms?.ok) {
          channel = "SMS";
          recipient = phone;
        }
      }
    }

    if (!channel) {
      result.failures += 1;
      continue;
    }

    try {
      await prisma.$transaction(async (tx) => {
        await tx.dunningEvent.create({
          data: {
            invoiceId: invoice.id,
            type,
            channel,
            level,
            sentAt: now,
            dueDate: deadline,
            fee,
            interest,
            recipient,
            subject,
            body,
            createdById: "system",
            createdByName: "Purring",
          },
        });
        await audit(tx, {
          entityType: "Invoice",
          entityId: invoice.id,
          action:
            type === "COLLECTION_NOTICE"
              ? `Sendte inkassovarsel for faktura ${invoiceNumber}`
              : `Sendte purring nivå ${level} for faktura ${invoiceNumber}`,
          actor: {
            id: "system",
            name: "Purring",
            email: null,
            departmentId: invoice.departmentId,
          },
          retentionClass: "ACCOUNTING_5Y",
          metadata: {
            type,
            level,
            channel,
            amount: outstanding.toFixed(2),
            fee: feeText,
            interest: interestText,
            deadline: deadlineText,
          },
        });
      });
      if (type === "COLLECTION_NOTICE") result.collectionNotices += 1;
      else result.reminders += 1;
      result.events.push({
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        type,
        level,
        channel,
        amount: outstanding.toFixed(2),
      });
    } catch {
      result.failures += 1;
    }
  }

  return result;
}
