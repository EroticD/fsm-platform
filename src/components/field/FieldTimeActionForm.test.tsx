import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const confirmProps = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock("@/components/ConfirmDialog", () => ({
  default: (props: Record<string, unknown>) => {
    confirmProps.push(props);
    return null;
  },
}));
vi.mock("@/components/SubmitButton", () => ({
  default: ({ children }: { children?: unknown }) =>
    createElement("button", { type: "submit" }, children as string),
}));

import FieldTimeActionForm, { isVisitTimeOffline } from "./FieldTimeActionForm";

function render(
  overrides: Partial<Parameters<typeof FieldTimeActionForm>[0]> = {},
) {
  return renderToStaticMarkup(
    createElement(FieldTimeActionForm, {
      action: () => {},
      workOrderId: "wo-1",
      visitId: "visit-1",
      label: "Pause",
      pendingLabel: "Oppdaterer …",
      offlineMessage: "Krever nett",
      ...overrides,
    }),
  );
}

describe("FieldTimeActionForm", () => {
  it("sender oppdrags- og visitt-id sammen med handlingen", () => {
    const html = render();

    expect(html).toContain('name="workOrderId" value="wo-1"');
    expect(html).toContain('name="visitId" value="visit-1"');
    expect(html).toContain(">Pause<");
    expect(html).not.toContain('role="alert"');
  });

  it("viser bekreftelsesdialog når handlingen krever bekreftelse", () => {
    confirmProps.length = 0;
    render({
      label: "Avbryt kjøring",
      confirmTitle: "Bekreft",
      confirmMessage: "Avbryte kjøringen?",
      confirmLabel: "Avbryt kjøring",
      danger: true,
    });

    expect(confirmProps[0]).toEqual(
      expect.objectContaining({
        open: false,
        title: "Bekreft",
        description: "Avbryte kjøringen?",
        confirmLabel: "Avbryt kjøring",
        danger: true,
      }),
    );
  });

  it("viser ikke bekreftelsesdialog uten bekreftelsestekst", () => {
    confirmProps.length = 0;
    render();

    expect(confirmProps).toHaveLength(0);
  });

  it("stopper sending og signaliserer at handlingen krever nett når offline", () => {
    expect(isVisitTimeOffline(false)).toBe(true);
    expect(isVisitTimeOffline(true)).toBe(false);
    expect(isVisitTimeOffline(undefined)).toBe(false);
  });
});
