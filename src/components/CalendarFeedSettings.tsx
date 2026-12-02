import { getCurrentUser } from "@/lib/session";
import { getCalendarTokenStatus } from "@/server/calendar-feed";
import CalendarFeedSettingsForm from "@/components/CalendarFeedSettingsForm";
import { publicBaseUrl } from "@/lib/public-url";

/** Lar brukeren abonnere på egne oppdrag i Google Calendar/Outlook. */
export default async function CalendarFeedSettings() {
  const user = await getCurrentUser();
  if (!user) return null;

  const status = await getCalendarTokenStatus(user);
  if (!status.ok) return null;

  // Konfigurert offentlig adresse – aldri containerens interne vert.
  const base = publicBaseUrl();

  // Bare statusen sendes videre – selve tokenet finnes ikke i klartekst.
  return (
    <CalendarFeedSettingsForm
      initialActive={status.data.active}
      baseUrl={base}
    />
  );
}
