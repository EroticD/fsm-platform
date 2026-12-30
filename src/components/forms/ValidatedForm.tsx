"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormHTMLAttributes,
  type ReactNode,
} from "react";
import { useTranslations } from "next-intl";
import {
  cancelPendingFormIssueScroll,
  focusFormIssue,
  validateFormControls,
  type FormIssue,
} from "@/components/forms/form-validation";

/**
 * Felles skjemavalidering med feltspesifikke meldinger.
 *
 * Nettleserens egne valideringsmeldinger er ofte korte og på nettleserens
 * språk. Denne komponenten bruker de samme begrensningene (`required`, `type`,
 * `min`, `max`, `minLength`, `maxLength`, `pattern`), men viser en samlet
 * oppsummering på appens språk, lenker til hvert felt, fokuserer første feil
 * og setter en tydelig melding rett under feltet.
 *
 * Serveren validerer fortsatt alt på nytt. Komponenten er bare et raskere og
 * tydeligere første hinder.
 */
export default function ValidatedForm({
  children,
  labels,
  className = "",
  ...props
}: FormHTMLAttributes<HTMLFormElement> & {
  labels?: Record<string, string>;
  children: ReactNode;
}) {
  const t = useTranslations("common");
  const formRef = useRef<HTMLFormElement>(null);
  const prefix = useId().replace(/[^a-zA-Z0-9_-]+/g, "");
  const [issues, setIssues] = useState<FormIssue[]>([]);

  // En utsatt korreksjonsrulling skal ikke leve videre etter at skjemaet er
  // borte (navigasjon).
  useEffect(() => () => cancelPendingFormIssueScroll(), []);

  return (
    <form
      {...props}
      ref={formRef}
      className={className}
      noValidate
      onSubmit={(event) => {
        const form = event.currentTarget;
        const found = validateFormControls(form, { prefix, labels, t });
        setIssues(found);
        if (found.length > 0) {
          event.preventDefault();
          focusFormIssue(form, found[0]);
        }
        props.onSubmit?.(event);
      }}
    >
      {issues.length > 0 && (
        <div
          role="alert"
          aria-live="assertive"
          className="rounded-2xl border-2 border-[var(--risk,#f04427)] bg-[var(--risk-surface,#fdf4f2)] px-4 py-3 text-sm text-[var(--risk-text,#b42318)]"
        >
          <p className="font-bold">
            {t("components.formErrors.summary", { count: issues.length })}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {issues.map((issue) => (
              <li key={issue.fieldId}>
                <a
                  href={`#${issue.anchorId}`}
                  className="font-bold underline decoration-2 underline-offset-2"
                  onClick={(event) => {
                    event.preventDefault();
                    if (formRef.current) {
                      focusFormIssue(formRef.current, issue);
                    }
                  }}
                >
                  {issue.message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
    </form>
  );
}
