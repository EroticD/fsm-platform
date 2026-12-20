import { getRequestConfig } from "next-intl/server";
import { cookies } from "next/headers";
import { locales, LOCALE_COOKIE, type Locale } from "@/i18n";
import { resolveDefaultLocale } from "@/lib/default-locale";
import { messages } from "@/i18n/messages";

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value;

  // Demomiljøet kan styre standardspråket med DEFAULT_LOCALE (f.eks. en);
  // uten variabelen er standarden fortsatt norsk.
  const locale: Locale =
    cookieLocale && (locales as readonly string[]).includes(cookieLocale)
      ? (cookieLocale as Locale)
      : resolveDefaultLocale();

  return {
    locale,
    messages: messages[locale],
  };
});
