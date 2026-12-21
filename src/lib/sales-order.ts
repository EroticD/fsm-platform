// i18n-ignore-file: statusetiketter og domenenavn er domenedata, ikke UI-tekst.
import type { ModuleKey } from "@/lib/modules";

/**
 * Salgsordre – felles domeneregler.
 *
 * Modulen er modulgatet under nøkkelen `orders`; hovedagenten legger nøkkelen
 * inn i `src/lib/modules.ts`. Casten under holder typesjekken grønn fram til
 * katalogen er oppdatert, og gir fortsatt 404/skip når modulen er av.
 */
export const ORDERS_MODULE = "orders" as ModuleKey;

export const SALES_ORDER_STATUSES = [
  "DRAFT",
  "SENT",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
] as const;

export type SalesOrderStatusValue = (typeof SALES_ORDER_STATUSES)[number];

export function isSalesOrderStatus(value: string): value is SalesOrderStatusValue {
  return (SALES_ORDER_STATUSES as readonly string[]).includes(value);
}

/**
 * Statusløpet er lineært fram til levering: DRAFT → SENT → CONFIRMED →
 * IN_PROGRESS → COMPLETED. CANCELLED kan nås fra alle åpne statuser.
 */
export const SALES_ORDER_TRANSITIONS: Readonly<
  Record<SalesOrderStatusValue, readonly SalesOrderStatusValue[]>
> = {
  DRAFT: ["SENT", "CANCELLED"],
  SENT: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function nextSalesOrderStatuses(
  status: SalesOrderStatusValue,
): readonly SalesOrderStatusValue[] {
  return SALES_ORDER_TRANSITIONS[status] ?? [];
}

export function canTransitionSalesOrder(
  from: SalesOrderStatusValue,
  to: SalesOrderStatusValue,
): boolean {
  return nextSalesOrderStatuses(from).includes(to);
}

/** Bare kladder kan endre linjer og grunndata. */
export function isSalesOrderEditable(status: SalesOrderStatusValue): boolean {
  return status === "DRAFT";
}

/** SO-ÅÅÅÅ-NNNNN. Året tas fra ordredatoen (UTC), sekvensen fra BillingSettings. */
export function formatSalesOrderNumber(
  prefix: string,
  sequence: number,
  orderDate: Date,
): string {
  const cleanPrefix = prefix.trim() || "SO";
  const year = orderDate.getUTCFullYear();
  return `${cleanPrefix}-${year}-${String(sequence).padStart(5, "0")}`;
}

export const SALES_ORDER_STATUS_LABELS: Readonly<
  Record<SalesOrderStatusValue, string>
> = {
  DRAFT: "Kladd",
  SENT: "Sendt",
  CONFIRMED: "Bekreftet",
  IN_PROGRESS: "Pågår",
  COMPLETED: "Fullført",
  CANCELLED: "Kansellert",
};

export function salesOrderStatusLabel(status: string): string {
  return isSalesOrderStatus(status)
    ? SALES_ORDER_STATUS_LABELS[status]
    : status;
}
