"use client";

import { useActionState, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import {
  requestContactUpdateAction,
  type PortalFormState,
} from "@/app/kundeportal/report-actions";
import Button from "@/components/ui/Button";
import { Field, Textarea } from "@/components/ui";
import { errorNotice, successNotice } from "./portalStyles";

const INITIAL_STATE: PortalFormState = { status: "idle" };

const ERROR_KEYS: Record<string, string> = {
  forbidden: "p3.portalReports.updateForbidden",
  not_found: "p3.portalReports.updateError",
  error: "p3.portalReports.updateError",
};

/** Kontaktoppdatering med kvittering, feilmelding og tømming ved suksess. */
export default function ContactUpdateForm() {
  const t = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    requestContactUpdateAction,
    INITIAL_STATE,
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="mt-4 space-y-3 border-t border-line pt-4"
    >
      <Field
        id="contact-update-message"
        label={t("p3.portalReports.requestUpdate")}
        hint={t("p3.portalReports.requestUpdateExplain")}
      >
        <Textarea
          id="contact-update-message"
          name="message"
          rows={2}
          placeholder={t("p3.portalReports.requestUpdatePlaceholder")}
        />
      </Field>

      {state.status === "success" && (
        <p role="status" className={successNotice}>
          {t("p3.portalReports.requestUpdateSuccess")}
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className={errorNotice}>
          {t(ERROR_KEYS[state.reason] ?? "p3.portalReports.requestUpdateError")}
        </p>
      )}

      <Button type="submit" variant="secondary" pending={pending}>
        {pending
          ? t("p3.portalReports.requestUpdateSending")
          : t("p3.portalReports.requestUpdateButton")}
      </Button>
    </form>
  );
}
