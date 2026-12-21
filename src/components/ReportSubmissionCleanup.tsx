"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import Button, { buttonClassName } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { clearOfflinePage } from "@/lib/offline/cache";
import {
  clearDraftLocally,
  OUTBOX_CHANGED_EVENT,
  removeOutboxForReport,
} from "@/lib/offline/draft-outbox";
import {
  clearOfflineImagesForReport,
  offlineReportId,
} from "@/lib/offline/image-outbox";

/**
 * Rydder lokal kladd og ventende outbox-oppføringer etter en vellykket
 * innsending, og viser en varig kvittering til montøren.
 *
 * Rapporten er signert på serveren, og en gammel lokal kladd må aldri kunne
 * gjenopprettes eller replayes over den. `?reportSubmitted` blir stående til
 * brukeren lukker kvitteringen, slik at en refresh viser den samme bekreftelsen.
 * Selve parameteren fjernes først ved lukking – da er ryddingen allerede gjort.
 *
 * `showReceipt={false}` brukes når ryddingen gjelder rapporten som nettopp ble
 * sendt, men siden som vises er det *neste* oppdraget. Da skal kvitteringen
 * fortsatt være toasten for neste oppdrag, ikke et kort for det forrige.
 */
export default function ReportSubmissionCleanup({
  userId,
  workOrderId,
  templateId,
  verified,
  showReceipt = true,
}: {
  userId: string;
  workOrderId: string;
  templateId: string;
  /**
   * Må være bekreftet av serveren: en låst rapport for denne malen finnes på
   * oppdraget. Query-parameteren alene er ikke nok.
   */
  verified: boolean;
  /** Skjuler kvitteringskortet, men rydder lokal data som vanlig. */
  showReceipt?: boolean;
}) {
  const t = useTranslations("common");
  const pathname = usePathname();
  const [visible, setVisible] = useState(true);
  // Oppdragssiden finnes både i feltportalen og på kontoret. Velg riktig
  // returmål ut fra hvor kvitteringen vises.
  const workOrderHref = pathname?.startsWith("/oppdrag/")
    ? `/oppdrag/${workOrderId}`
    : `/mine-oppdrag/${workOrderId}`;
  // Feltportalen har en egen liste over neste oppdrag. Kontoret har ikke det
  // samme feltløpet, så der vises bare oppdraget og PDF-en.
  const isFieldPortal = pathname?.startsWith("/mine-oppdrag") ?? false;

  useEffect(() => {
    if (!verified) return;
    let active = true;
    void (async () => {
      try {
        await clearDraftLocally({ userId, workOrderId, templateId });
        await removeOutboxForReport({ workOrderId, templateId });
        // Bilder som fortsatt ventet på nett, hører til denne rapporten og
        // skal ikke lastes opp etter at den er signert og låst.
        await clearOfflineImagesForReport(
          offlineReportId(workOrderId, templateId),
          { userId },
        );
        // Bare det innsendte skjemaet skal bort. Andre cached forms og
        // oppdragssider må fortsatt kunne åpnes offline.
        await clearOfflinePage(
          userId,
          `/mine-oppdrag/${workOrderId}/skjema/${templateId}`,
        );
      } catch {
        // IndexedDB er utilgjengelig – serveren er uansett autoritativ.
      } finally {
        if (active) window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT));
      }
    })();

    return () => {
      active = false;
    };
  }, [templateId, userId, verified, workOrderId]);

  const dismiss = () => {
    setVisible(false);
    const url = new URL(window.location.href);
    if (url.searchParams.get("reportSubmitted") === templateId) {
      url.searchParams.delete("reportSubmitted");
      window.history.replaceState(
        null,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  };

  if (!verified) return null;
  // Ryddingen er allerede kjørt i effekten over; her avgjøres bare om
  // kvitteringskortet skal vises.
  if (!showReceipt || !visible) return null;

  return (
    <Card role="status" aria-live="polite" className="p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--signal,#d8ff3e)] text-[var(--ink,#101310)]">
              <Icon name="check" className="h-5 w-5" strokeWidth={2.4} />
            </span>
            {t("orders.reportForm.submittedTitle")}
          </p>
          <p className="type-body text-[var(--ink,#101310)]">
            {t("orders.reportForm.submittedText")}
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {isFieldPortal && (
              <Link
                href="/mine-oppdrag"
                className={buttonClassName({ variant: "primary" })}
              >
                {t("orders.reportForm.submittedNextAssignment")}
              </Link>
            )}
            <Link
              href={`/rapporter/${workOrderId}`}
              className={buttonClassName({
                variant: isFieldPortal ? "secondary" : "primary",
              })}
            >
              {t("orders.reportForm.submittedOpenPdf")}
            </Link>
            <Link
              href={workOrderHref}
              className={buttonClassName({ variant: "secondary" })}
            >
              {t("orders.reportForm.submittedOpenWorkOrder")}
            </Link>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={dismiss}
          className="shrink-0 whitespace-nowrap"
        >
          {t("orders.reportForm.submittedDismiss")}
        </Button>
      </div>
    </Card>
  );
}
