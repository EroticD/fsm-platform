/**
 * Serverfeil fra ordrehandlingene kommer som stabile koder. Oversett dem til
 * oversettelsesnøkler i stedet for den generiske «Handlingen kunne ikke
 * fullføres», slik at brukeren ser hva som faktisk gikk galt på sitt språk.
 */
const ORDER_ERROR_MESSAGE_KEYS: Record<string, string> = {
  forbidden: "ordersMinimum.errors.forbidden",
  invalid: "ordersMinimum.errors.invalid",
  not_found: "ordersMinimum.errors.notFound",
  conflict: "ordersMinimum.errors.conflict",
  error: "ordersMinimum.errors.unknown",
};

export function orderErrorMessageKey(code?: string | null): string | null {
  if (!code) return null;
  return ORDER_ERROR_MESSAGE_KEYS[code] ?? ORDER_ERROR_MESSAGE_KEYS.error;
}

/** Query-flagget fra redirectene etter en vellykket ordrehandling. */
export function orderSuccessMessageKey(params: {
  saved?: string;
  status?: string;
  linked?: string;
  unlinked?: string;
  workorder?: string;
}): string | null {
  if (params.saved) return "ordersMinimum.success.saved";
  if (params.status) return "ordersMinimum.success.status";
  if (params.linked) return "ordersMinimum.success.linked";
  if (params.unlinked) return "ordersMinimum.success.unlinked";
  if (params.workorder) return "ordersMinimum.success.workOrder";
  return null;
}

/** Statuskoder fra domenelaget → katalog nøkler. */
export const ORDER_STATUS_KEYS: Record<string, string> = {
  DRAFT: "ordersMinimum.status.DRAFT",
  SENT: "ordersMinimum.status.SENT",
  CONFIRMED: "ordersMinimum.status.CONFIRMED",
  IN_PROGRESS: "ordersMinimum.status.IN_PROGRESS",
  COMPLETED: "ordersMinimum.status.COMPLETED",
  CANCELLED: "ordersMinimum.status.CANCELLED",
};

export function orderStatusKey(status: string): string | null {
  return ORDER_STATUS_KEYS[status] ?? null;
}
