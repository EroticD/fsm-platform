import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));

import FieldPolicyMatrixEditor from "./FieldPolicyMatrixEditor";
import { FIELD_POLICY_MATRIX } from "@/lib/field-rbac";
import type { FieldPolicyActionState } from "@/app/innstillinger/field-policy-actions";

const idleAction = async (): Promise<FieldPolicyActionState> => ({ status: "idle" });

describe("FieldPolicyMatrixEditor", () => {
  it("viser en select per celle og fargebadger for nivåene", () => {
    const html = renderToStaticMarkup(
      createElement(FieldPolicyMatrixEditor, {
        matrix: FIELD_POLICY_MATRIX,
        action: idleAction,
      }),
    );

    // 4 feltgrupper × 5 roller = 20 celler, hver med sin select.
    expect(html.match(/<select/g)?.length).toBe(20);
    expect(html).toContain("settings.fieldPolicy.full");
    expect(html).toContain("settings.fieldPolicy.own");
    expect(html).toContain("settings.fieldPolicy.none");
    expect(html).toContain("settings.fieldPolicy.fields.customerContact");
    expect(html).toContain("settings.fieldPolicy.helpText");
  });

  it("låser ADMIN-kolonnen til full", () => {
    const html = renderToStaticMarkup(
      createElement(FieldPolicyMatrixEditor, {
        matrix: FIELD_POLICY_MATRIX,
        action: idleAction,
      }),
    );

    // Fire ADMIN-celler (én per feltgruppe) er deaktiverte.
    expect(html.match(/disabled=""/g)?.length).toBe(4);
    expect(html).toContain('name="level.customerContact.ADMIN"');
    expect(html).toContain("settings.fieldPolicy.lockedAdmin");
  });

  it("hindrer at CUSTOMER og USER kan settes høyere enn standardnivået", () => {
    const html = renderToStaticMarkup(
      createElement(FieldPolicyMatrixEditor, {
        matrix: FIELD_POLICY_MATRIX,
        action: idleAction,
      }),
    );

    // billingAmounts.USER er «none» og kan bare velges mellom own og none –
    // «full» skal ikke finnes som alternativ i den cellen.
    const start = html.indexOf('name="level.billingAmounts.USER"');
    const cell = html.slice(start, html.indexOf("</td>", start));
    expect(cell).not.toContain('value="full"');
    expect(cell).toContain('value="own"');
    expect(cell).toContain('value="none"');
    expect(html).toContain("settings.fieldPolicy.lockedRole");
  });

  it("viser lagre- og nullstillknapp samt hjelpetekst", () => {
    const html = renderToStaticMarkup(
      createElement(FieldPolicyMatrixEditor, {
        matrix: FIELD_POLICY_MATRIX,
        action: idleAction,
      }),
    );

    expect(html).toContain("settings.fieldPolicy.save");
    expect(html).toContain("settings.fieldPolicy.reset");
    expect(html).toContain("settings.fieldPolicy.helpText");
  });
});
