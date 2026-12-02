/**
 * Levetid for innloggingssesjonen.
 *
 * Ligger i en egen modul uten Next-, Prisma- eller next-auth-importer, slik at
 * både `auth-options.ts` (session.maxAge) og `session-token.ts` (cookien som
 * skrives ved innlogging) bruker samme tall. Uten denne samkjøringen blir
 * brukerne logget ut etter den korteste av de to.
 */
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

/** Hvor ofte en aktiv sesjon skrives på nytt med ny utløpstid. */
export const SESSION_UPDATE_AGE_SECONDS = 60 * 60;
