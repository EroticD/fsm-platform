"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import SectionCard from "@/components/SectionCard";
import Button from "@/components/ui/Button";
import { Field, Input } from "@/components/ui";
import {
  calendarFeedAction,
  type CalendarFeedActionState,
} from "@/app/innstillinger/calendar-actions";

/**
 * Kalenderlenken er en hemmelighet. Derfor finnes den bare i klienttilstanden
 * rett etter at den ble opprettet eller rotert – aldri i server-rendret HTML.
 */
export default function CalendarFeedSettingsForm({
  initialActive,
  baseUrl,
}: {
  initialActive: boolean;
  baseUrl: string;
}) {
  const t = useTranslations("common");
  const [state, action, pending] = useActionState<CalendarFeedActionState, FormData>(
    calendarFeedAction,
    { token: null, active: initialActive },
  );

  const feedUrl = state.token
    ? `${baseUrl.replace(/\/$/, "")}/api/kalender/ical?token=${state.token}`
    : null;

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <Icon name="calendar" className="h-4 w-4 shrink-0" />
          {t("p3.calendarFeed.title")}
        </span>
      }
      description={t("p3.calendarFeed.description")}
    >
      <div className="space-y-3">
        {feedUrl && (
          <>
            <Field id="calendar-feed-url" label={t("p3.calendarFeed.link")}>
              <Input
                id="calendar-feed-url"
                readOnly
                value={feedUrl}
                onFocus={(event) => event.currentTarget.select()}
                className="font-mono text-sm"
              />
            </Field>
            <p className="type-meta flex items-center gap-1.5 text-[var(--warning-text,#7a4f0c)]">
              <Icon name="alert" className="h-3.5 w-3.5 shrink-0" />
              {t("p3.calendarFeed.once")}
            </p>
          </>
        )}

        {state.active && !feedUrl && (
          <p className="type-ui flex items-center gap-1.5 text-[var(--ink,#101310)]">
            <Icon name="check" className="h-4 w-4 shrink-0" />
            {t("p3.calendarFeed.active")}
          </p>
        )}

        <form action={action} className="flex flex-wrap gap-2">
          {!state.active && (
            <Button type="submit" name="intent" value="create" pending={pending}>
              {t("p3.calendarFeed.create")}
            </Button>
          )}

          {state.active && (
            <>
              <Button
                type="submit"
                name="intent"
                value="regenerate"
                variant="secondary"
                pending={pending}
              >
                {t("p3.calendarFeed.regenerate")}
              </Button>
              <Button
                type="submit"
                name="intent"
                value="revoke"
                variant="danger-outline"
                pending={pending}
              >
                {t("p3.calendarFeed.revoke")}
              </Button>
            </>
          )}
        </form>
      </div>
    </SectionCard>
  );
}
