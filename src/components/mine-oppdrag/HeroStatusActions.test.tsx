import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/kalender/dispatch/actions", () => ({
  updateVisitStatusAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

import HeroStatusActions, {
  HERO_STATUS_STEPS,
  HeroStatusActionsView,
  heroStepState,
  heroWorkOrderStatusLabel,
  type HeroStatusLabels,
} from "./HeroStatusActions";

const labels: HeroStatusLabels = {
  title: "Status",
  enRoute: "På vei",
  onSite: "På stedet",
  done: "Fullført",
  pending: "Oppdaterer …",
  error: "Statusen kunne ikke oppdateres. Prøv igjen.",
  current: "Allerede registrert",
  locked: "Kan ikke settes ennå",
};

function renderView(
  overrides: Partial<Parameters<typeof HeroStatusActionsView>[0]> = {},
) {
  return renderToStaticMarkup(
    createElement(HeroStatusActionsView, {
      labels,
      status: "PLANNED",
      canUpdate: true,
      pendingStep: null,
      error: null,
      onSelect: () => {},
      ...overrides,
    }),
  );
}

/** Henter åpningstaggen til knappen for et steg, uten resten av HTML-en. */
function buttonTag(html: string, step: string): string {
  const match = html.match(new RegExp(`<button[^>]*data-status="${step}"[^>]*>`));
  return match?.[0] ?? "";
}

/** `disabled`-attributtet, ikke klassen «disabled:cursor-not-allowed». */
function hasDisabledAttr(tag: string): boolean {
  return /\sdisabled(?:\s|=|>)/.test(tag);
}

describe("HeroStatusActions – hvilke handlinger som vises", () => {
  it("skjuler alle statusknapper uten workorders.update", () => {
    expect(renderView({ canUpdate: false })).toBe("");
  });

  it("viser alle tre stegene, men bare lovlige overganger er trykkbare", () => {
    const html = renderView({ status: "PLANNED" });

    expect(HERO_STATUS_STEPS).toHaveLength(3);
    expect(html).toContain("På vei");
    expect(html).toContain("På stedet");
    expect(html).toContain("Fullført");

    expect(hasDisabledAttr(buttonTag(html, "EN_ROUTE"))).toBe(false);
    expect(buttonTag(html, "EN_ROUTE")).toContain('data-state="next"');
    expect(hasDisabledAttr(buttonTag(html, "ON_SITE"))).toBe(true);
    expect(hasDisabledAttr(buttonTag(html, "DONE"))).toBe(true);
  });

  it("uthever og deaktiverer steg som allerede er satt", () => {
    const html = renderView({ status: "ON_SITE" });

    expect(buttonTag(html, "EN_ROUTE")).toContain('data-state="done"');
    expect(hasDisabledAttr(buttonTag(html, "EN_ROUTE"))).toBe(true);
    expect(buttonTag(html, "EN_ROUTE")).toContain('aria-pressed="true"');
    expect(buttonTag(html, "ON_SITE")).toContain('data-state="done"');
    expect(buttonTag(html, "DONE")).toContain('data-state="next"');
    expect(hasDisabledAttr(buttonTag(html, "DONE"))).toBe(false);
    // Stegene har 44 px trykkflate (min-h-11 = 2.75rem).
    expect(html.match(/min-h-11/g)).toHaveLength(3);
  });

  it("viser ingen trykkbare steg når økten er fullført", () => {
    const html = renderView({ status: "DONE" });

    for (const step of HERO_STATUS_STEPS) {
      expect(buttonTag(html, step)).toContain('data-state="done"');
      expect(hasDisabledAttr(buttonTag(html, step))).toBe(true);
    }
  });
});

describe("HeroStatusActions – tilstand og feil", () => {
  it("viser pending-tekst og låser alle knappene mens kallet kjører", () => {
    const html = renderView({ status: "EN_ROUTE", pendingStep: "ON_SITE" });

    expect(html).toContain(labels.pending);
    expect(html).not.toContain(">På stedet<");
    expect(html).toContain('aria-busy="true"');
    for (const step of HERO_STATUS_STEPS) {
      expect(hasDisabledAttr(buttonTag(html, step))).toBe(true);
    }
  });

  it("viser en kort, lokalisert feilmelding i kortet – ikke rå exception", () => {
    const html = renderView({ status: "EN_ROUTE", error: labels.error });

    expect(html).toContain('role="alert"');
    expect(html).toContain(labels.error);
    expect(html).not.toContain("Error:");
    expect(html).not.toContain("exception");
  });
});

describe("heroStepState – tilstandsmaskinen for stegene", () => {
  it("følger PLANNED → EN_ROUTE → ON_SITE → DONE", () => {
    expect(heroStepState("PLANNED", "EN_ROUTE")).toBe("next");
    expect(heroStepState("PLANNED", "ON_SITE")).toBe("locked");
    expect(heroStepState("EN_ROUTE", "EN_ROUTE")).toBe("done");
    expect(heroStepState("EN_ROUTE", "ON_SITE")).toBe("next");
    expect(heroStepState("ON_SITE", "DONE")).toBe("next");
    expect(heroStepState("DONE", "DONE")).toBe("done");
  });

  it("behandler kansellerte og ukjente statuser uten å kaste", () => {
    expect(heroStepState("CANCELLED", "EN_ROUTE")).toBe("locked");
    expect(heroStepState("UKJENT", "EN_ROUTE")).toBe("next");
    expect(heroStepState("UKJENT", "DONE")).toBe("locked");
  });
});

describe("HeroStatusActions – egendefinert oppdragsstatus", () => {
  it("viser den ferdig beregnede visningsetiketten når den er gitt", () => {
    const html = renderView({ workOrderStatusLabel: "Venter på deler" });

    expect(html).toContain("data-work-order-status-label");
    expect(html).toContain("Venter på deler");
  });

  it("faller tilbake til custom-statusens eget navn", () => {
    const html = renderView({
      customStatus: { label: "Klar for fakturering" },
    });

    expect(html).toContain("Klar for fakturering");
  });

  it("viser ingen egen statuslinje når oppdraget ikke har et eget navn", () => {
    const html = renderView({ customStatus: { label: "   " } });

    expect(html).not.toContain("data-work-order-status-label");
  });

  it("foretrekker den beregnede etiketten over rå custom-status", () => {
    expect(
      heroWorkOrderStatusLabel("Planlagt", { label: "Egendefinert" }),
    ).toBe("Planlagt");
    expect(heroWorkOrderStatusLabel(null, { label: " Egendefinert " })).toBe(
      "Egendefinert",
    );
    expect(heroWorkOrderStatusLabel(null, null)).toBeNull();
  });

  it("sender custom-status videre fra klientkomponenten", () => {
    expect(() =>
      renderToStaticMarkup(
        createElement(HeroStatusActions, {
          workOrderId: "wo-1",
          visitId: "visit-1",
          status: "PLANNED",
          canUpdate: true,
          labels,
          workOrderStatusLabel: "Venter på deler",
          customStatus: { label: "Venter på deler" },
        }),
      ),
    ).not.toThrow();
  });
});

describe("HeroStatusActions – dobbel innsending", () => {
  it("rendrer klientkomponenten uten router-kontekst (heltekortet i test)", () => {
    // page.test rendrer helheten statisk; komponenten må tåle at
    // AppRouterContext er null uten å kaste.
    expect(() =>
      renderToStaticMarkup(
        createElement(HeroStatusActions, {
          workOrderId: "wo-1",
          visitId: "visit-1",
          status: "PLANNED",
          canUpdate: true,
          labels,
        }),
      ),
    ).not.toThrow();
  });
});
