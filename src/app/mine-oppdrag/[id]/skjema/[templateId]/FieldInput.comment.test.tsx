import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/components/ImageUploadField", () => ({ default: () => null }));

import FieldInput from "./FieldInput";

function render(overrides: {
  defaultValue?: unknown;
  defaultComment?: string;
}) {
  return renderToStaticMarkup(
    createElement(FieldInput, {
      field: { id: "s1", type: "STATUS", label: "Lås" },
      name: "answer__unit-0__s1",
      commentName: "linecomment__unit-0__s1",
      ...overrides,
    }),
  );
}

describe("FieldInput – linjekommentar", () => {
  it("viser den lagrede kommentaren når svaret krever kommentar", () => {
    const html = render({ defaultValue: "Avvik", defaultComment: "Må følges opp" });

    expect(html).toContain('name="linecomment__unit-0__s1"');
    expect(html).toContain("Må følges opp");
  });

  it("sender ikke en skjult kommentar med når svaret ikke krever den", () => {
    const html = render({ defaultValue: "OK", defaultComment: "Må følges opp" });

    // Teksten ligger fortsatt i state og kommer tilbake om montøren velger et
    // kommentarpliktig svar igjen, men den skal ikke med i rapporten usett.
    expect(html).toContain('name="linecomment__unit-0__s1" value=""');
    expect(html).not.toContain("Må følges opp");
  });
});
