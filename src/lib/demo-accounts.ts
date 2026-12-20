/**
 * Offentlige demokontoer for demomiljøet (test.eqal.no).
 *
 * Modulen er bevisst ren: ingen Next-importer og ingen database, slik at både
 * appen og seed-skriptene kan importere de samme kanoniske kontoene. Passordene
 * er ikke hemmeligheter – de er ment å vises på innloggingssiden når
 * DEMO_MODE er slått på.
 */

export type DemoRole = "ADMIN" | "OFFICE" | "TECHNICIAN" | "CUSTOMER";

export type DemoAccount = {
  email: string;
  password: string;
  role: DemoRole;
  name: string;
};

/** Rekkefølgen speiler rollene fra mest til minst privilegert. */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    email: "admin@demo.eqal.no",
    password: "Demo1234!",
    role: "ADMIN",
    name: "Demo Admin",
  },
  {
    email: "office@demo.eqal.no",
    password: "Demo1234!",
    role: "OFFICE",
    name: "Demo Office",
  },
  {
    email: "tech@demo.eqal.no",
    password: "Demo1234!",
    role: "TECHNICIAN",
    name: "Demo Technician",
  },
  {
    email: "customer@demo.eqal.no",
    password: "Demo1234!",
    role: "CUSTOMER",
    name: "Demo Customer",
  },
];

/**
 * Demomodus er av som standard. Bare en eksplisitt `DEMO_MODE=true` (trimmet,
 * uten hensyn til store/små bokstaver) slår den på, slik at produksjon aldri
 * viser demokontoer ved en tilfeldighet.
 */
export function isDemoMode(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.DEMO_MODE?.trim().toLowerCase() === "true";
}
