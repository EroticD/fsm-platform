"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { Field, Textarea } from "@/components/ui";
import {
  errorNotice,
  successNotice,
  warningNotice,
} from "@/components/portal/portalStyles";
import {
  sendPortalMessageAction,
  type PortalMessageState,
} from "@/app/kundeportal/portal-expansion-actions";

const INITIAL: PortalMessageState = { status: "idle" };

const ERROR_KEYS: Record<string, string> = {
  forbidden: "portal.expansion.messages.errors.forbidden",
  invalid: "portal.expansion.messages.errors.invalid",
  not_found: "portal.expansion.messages.errors.notFound",
  conflict: "portal.expansion.messages.errors.conflict",
  rate_limited: "portal.expansion.messages.errors.rateLimited",
  error: "portal.expansion.messages.errors.generic",
};

export default function PortalMessageForm({
  threadId,
  consent,
}: {
  threadId: string;
  consent: boolean;
}) {
  const t = useTranslations("common");
  const [state, formAction, pending] = useActionState(
    sendPortalMessageAction,
    INITIAL,
  );

  if (!consent) {
    return (
      <p className={warningNotice}>
        {t("portal.expansion.messages.consentMissing")}
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="threadId" value={threadId} />
      <Field
        id={`portal-message-${threadId}`}
        label={t("portal.expansion.messages.sendLabel")}
      >
        <Textarea
          id={`portal-message-${threadId}`}
          name="body"
          required
          maxLength={1600}
          rows={3}
          placeholder={t("portal.expansion.messages.placeholder")}
          className="resize-y"
        />
      </Field>
      {state.status === "success" && (
        <p role="status" className={successNotice}>
          {t("portal.expansion.messages.sent")}
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className={errorNotice}>
          {t(ERROR_KEYS[state.reason] ?? "portal.expansion.messages.errors.generic")}
        </p>
      )}
      <Button type="submit" pending={pending} disabled={pending}>
        {pending
          ? t("portal.expansion.messages.sending")
          : t("portal.expansion.messages.send")}
      </Button>
    </form>
  );
}
