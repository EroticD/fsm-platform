"use client";

import { useRef, useState, type FormEvent } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import SubmitButton from "@/components/SubmitButton";

/**
 * Tidskontrollene i felt (pause, fortsett, avbryt kjøring/tidskontroll og
 * gjenopptak/ny økt) går alltid mot serveren. Uten nett skal forsøket aldri
 * sendes i det stille: skjemaet stopper innsendingen og viser en tydelig feil.
 */
export function isVisitTimeOffline(online: boolean | undefined): boolean {
  return online === false;
}

export default function FieldTimeActionForm({
  action,
  workOrderId,
  visitId,
  label,
  pendingLabel,
  offlineMessage,
  className,
  confirmTitle,
  confirmMessage,
  confirmLabel,
  danger = false,
}: {
  action: (formData: FormData) => void | Promise<void>;
  workOrderId: string;
  visitId: string;
  label: string;
  pendingLabel: string;
  offlineMessage: string;
  className?: string;
  confirmTitle?: string;
  confirmMessage?: string;
  confirmLabel?: string;
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  const confirmed = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (
      typeof navigator !== "undefined" &&
      isVisitTimeOffline(navigator.onLine)
    ) {
      event.preventDefault();
      setOffline(true);
      return;
    }
    setOffline(false);
    if (confirmed.current) {
      confirmed.current = false;
      return;
    }
    if (!confirmMessage) return;
    event.preventDefault();
    setOpen(true);
  }

  function onConfirm() {
    confirmed.current = true;
    setOpen(false);
    formRef.current?.requestSubmit();
  }

  return (
    <>
      <form
        ref={formRef}
        action={action}
        onSubmit={onSubmit}
        className="flex flex-wrap items-center gap-2"
      >
        <input type="hidden" name="workOrderId" value={workOrderId} />
        <input type="hidden" name="visitId" value={visitId} />
        <SubmitButton
          pendingLabel={pendingLabel}
          className={className}
          disabled={open}
        >
          {label}
        </SubmitButton>
        {offline && (
          <p
            role="alert"
            aria-live="assertive"
            className="basis-full text-xs font-bold text-alarm"
          >
            {offlineMessage}
          </p>
        )}
      </form>
      {confirmMessage && (
        <ConfirmDialog
          open={open}
          title={confirmTitle || label}
          description={confirmMessage}
          confirmLabel={confirmLabel}
          danger={danger}
          onCancel={() => setOpen(false)}
          onConfirm={onConfirm}
        />
      )}
    </>
  );
}
