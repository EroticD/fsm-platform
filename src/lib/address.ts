import type { Customer } from "@prisma/client";

type AddressParts = Pick<Customer, "address" | "postalCode" | "city">;

/** Et oppdrag med eget arbeidssted, og kunden som fallback. */
export type WorkOrderAddressInput = Partial<AddressParts> & {
  /** Kunden, brukt når oppdraget ikke har egen adresse. */
  customer?: Partial<AddressParts> | null;
  /** Kundested (site) som mellomledd mellom oppdragets adresse og kunden. */
  site?: Partial<AddressParts> | null;
};

export type WorkOrderAddress = {
  address: string | null;
  postalCode: string | null;
  city: string | null;
  source: "workOrder" | "site" | "customer";
};

/**
 * Formaterer en kundeadresse til én linje, f.eks. «Storgata 1, 6002 Ålesund».
 *
 * Returnerer en tom streng når kunden mangler adresse, slik at kallstedene kan
 * velge å skjule adresselinjen helt.
 */
export function formatAddress(customer?: Partial<AddressParts> | null): string {
  if (!customer) return "";

  const street = customer.address?.trim() || "";
  const cityLine = [customer.postalCode, customer.city]
    .map((part) => part?.trim() || "")
    .filter(Boolean)
    .join(" ");

  return [street, cityLine].filter(Boolean).join(", ");
}

function clean(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Velger adressen som skal vises for et oppdrag.
 *
 * Oppdragets egne felter vinner feltvis, med kundens adresse som fallback.
 * Har oppdraget egen gateadresse, hentes postnummer og by bare fra oppdraget:
 * kundens poststed brukes ikke, slik at en halv oppdragsadresse ikke blandes
 * med kundens. Mangler oppdraget gateadresse, faller hvert felt tilbake til
 * kunden.
 */
export function workOrderAddress(
  workOrder?: WorkOrderAddressInput | null,
): WorkOrderAddress {
  if (!workOrder) {
    return { address: null, postalCode: null, city: null, source: "customer" };
  }

  const site = workOrder.site;
  const customer = workOrder.customer;
  const ownStreet = clean(workOrder.address);
  const ownPostalCode = clean(workOrder.postalCode);
  const ownCity = clean(workOrder.city);

  // Rekkefølge: oppdragets egne felter, deretter kundestedet, deretter kunden.
  // Har oppdraget gateadresse, brukes bare oppdragets postnummer og by, slik
  // at en halv oppdragsadresse ikke blandes med et annet poststed.
  const address = ownStreet ?? clean(site?.address) ?? clean(customer?.address);
  const postalCode = ownStreet
    ? ownPostalCode
    : (clean(site?.postalCode) ?? clean(customer?.postalCode));
  const city = ownStreet ? ownCity : (clean(site?.city) ?? clean(customer?.city));

  return {
    address,
    postalCode,
    city,
    source:
      ownStreet || ownPostalCode || ownCity
        ? "workOrder"
        : site?.address || site?.postalCode || site?.city
          ? "site"
          : "customer",
  };
}
