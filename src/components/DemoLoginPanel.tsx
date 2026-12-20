"use client";

import { useId } from "react";
import Button from "@/components/ui/Button";
import type { DemoAccount, DemoRole } from "@/lib/demo-accounts";

export type DemoLoginLabels = {
  heading: string;
  description: string;
  credentialsLabel: string;
  /** Mal med `{name}`, f.eks. «Logg inn som {name}». */
  useAccount: string;
  roles: Record<DemoRole, string>;
};

type CredentialInput = {
  value: string;
  focus?: () => void;
  dispatchEvent?: (event: Event) => boolean;
};

export type CredentialDocument = {
  querySelector: (selectors: string) => unknown;
};

/** Kopierbar tekst med én konto per linje (e-post / passord). */
export function demoCredentialsText(accounts: readonly DemoAccount[]): string {
  return accounts
    .map((account) => `${account.email} / ${account.password}`)
    .join("\n");
}

/**
 * Fyller inn e-post- og passordfeltet i innloggingsskjemaet uten å sende det
 * inn. Feltene er ukontrollerte (server-action leser FormData fra DOM-en), så
 * det holder å sette `value` og sende et vanlig input-event.
 */
export function fillDemoCredentials(
  account: DemoAccount,
  doc: CredentialDocument = document,
): boolean {
  const email = doc.querySelector(
    'input[name="email"]',
  ) as CredentialInput | null;
  const password = doc.querySelector(
    'input[name="password"]',
  ) as CredentialInput | null;
  if (!email || !password) return false;

  email.value = account.email;
  password.value = account.password;

  if (typeof Event === "function") {
    const event = new Event("input", { bubbles: true });
    email.dispatchEvent?.(event);
    password.dispatchEvent?.(event);
  }
  email.focus?.();
  return true;
}

/**
 * Offentlig demologin-panel. Vises bare når serverkomponenten har sjekket
 * `isDemoMode()`; komponenten selv kjenner ikke miljøet.
 */
export default function DemoLoginPanel({
  accounts,
  labels,
}: {
  accounts: readonly DemoAccount[];
  labels: DemoLoginLabels;
}) {
  const textareaId = useId();

  return (
    <section
      data-demo-login-panel
      aria-labelledby={`${textareaId}-heading`}
      className="mt-6 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-4 text-left"
    >
      <h2
        id={`${textareaId}-heading`}
        className="type-title-3 text-[var(--ink,#101310)]"
      >
        {labels.heading}
      </h2>
      <p className="type-meta mt-1 leading-5 text-[var(--muted,#62685f)]">
        {labels.description}
      </p>

      <label
        htmlFor={textareaId}
        className="type-eyebrow mt-4 block text-[var(--ink,#101310)]"
      >
        {labels.credentialsLabel}
      </label>
      <textarea
        id={textareaId}
        readOnly
        rows={Math.max(accounts.length, 2)}
        spellCheck={false}
        value={demoCredentialsText(accounts)}
        className="mt-1.5 w-full resize-none rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2 font-mono text-xs leading-6 text-[var(--ink,#101310)]"
      />

      <ul className="mt-3 space-y-2">
        {accounts.map((account) => (
          <li
            key={account.email}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-3 py-2"
          >
            <div className="min-w-0">
              <p className="type-meta font-bold text-[var(--ink,#101310)]">
                {labels.roles[account.role]}
              </p>
              <p className="truncate font-mono text-xs text-[var(--muted,#62685f)]">
                {account.email}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => fillDemoCredentials(account)}
            >
              {labels.useAccount.replace("{name}", account.name)}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
