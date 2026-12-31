import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useLocale: () => "nb",
  useTranslations: () => {
    const translate = (
      key: string,
      values?: Record<string, string | number>,
    ) => (values ? `${key} ${JSON.stringify(values)}` : key);
    return translate;
  },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("./actions", () => ({
  saveDraft: vi.fn(),
  submitReport: vi.fn(),
}));
vi.mock("@/lib/offline/draft-outbox", () => ({
  loadDraftLocally: vi.fn(async () => null),
  queueDraftForRetry: vi.fn(),
  removeOutboxForReport: vi.fn(),
  saveDraftLocally: vi.fn(),
}));
vi.mock("@/components/MarkdownEditor", () => ({ default: () => null }));
vi.mock("@/components/ImageUploadField", () => ({
  default: () => null,
  // Providere må sende barna videre, ellers forsvinner hele skjemaet.
  ReportImageScope: ({ children }: { children?: unknown }) => children,
}));
vi.mock("@/components/SignaturePad", () => ({ default: () => null }));
vi.mock("@/components/ConfirmDialog", () => ({ default: () => null }));
vi.mock("@/components/ErrorBanner", () => ({ default: () => null }));

import ReportForm, {
  collectAllOkTargets,
  dropUnitEntries,
  okChoiceValue,
  revertAllOkAnswers,
  withoutErrorParam,
  type InitialReport,
} from "./ReportForm";
import type { TemplateField } from "./FieldInput";

const fields: TemplateField[] = [
  { id: "f1", type: "TEXT", label: "Tilstand" },
  { id: "f2", type: "IMAGE", label: "Bilde" },
];

function render(
  overrides: Partial<Parameters<typeof ReportForm>[0]> = {},
) {
  return renderToStaticMarkup(
    createElement(ReportForm, {
      workOrderId: "wo-1",
      userId: "user-1",
      templateId: "tpl-1",
      fields,
      customerUnits: [],
      defaultUnitId: null,
      requiresUnits: true,
      workOrderStatus: "IN_PROGRESS",
      technicianName: "Ola Montør",
      defaultCustomerName: "Kari Kontakt",
      returnTo: "/mine-oppdrag/wo-1",
      ...overrides,
    }),
  );
}

function report(overrides: Partial<InitialReport> = {}): InitialReport {
  return {
    notes: "",
    technicianSignatureUrl: null,
    technicianName: null,
    customerSignatureUrl: null,
    customerName: null,
    units: [
      {
        productId: "",
        label: "Port Nord",
        serialNumber: "",
        location: "",
        status: "UNASSESSED",
        comment: "",
        answers: {},
      },
    ],
    ...overrides,
  };
}

describe("ReportForm – stegstripe og live telling", () => {
  it("gir en fast 3-stegsstripe med anker, aktivt steg og ekte telling", () => {
    const html = render({
      initialReport: report({
        units: [
          {
            productId: "",
            label: "Port Nord",
            serialNumber: "",
            location: "",
            status: "GODKJENT",
            comment: "",
            answers: {
              f1: "OK",
              f2: JSON.stringify(["/uploads/a.jpg", "/uploads/b.jpg"]),
            },
          },
        ],
      }),
    });

    expect(html).toContain('href="#sjekkpunkter"');
    expect(html).toContain('href="#bilder"');
    expect(html).toContain('href="#signer"');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain(
      'orders.reportForm.stepProgress {&quot;answered&quot;:2,&quot;total&quot;:2}',
    );
    expect(html).toContain(
      'title="orders.imageUpload.uploaded {&quot;count&quot;:2}"',
    );
    expect(html).toContain("0/2");
  });

  it("viser avvik, kladdestatus med tid og ingen forhåndsgodkjenning", () => {
    const html = render({
      initialDraft: report({
        units: [
          {
            productId: "",
            label: "Port Nord",
            serialNumber: "",
            location: "",
            status: "AVVIK",
            comment: "Må følges opp",
            answers: { f1: "Avvik" },
          },
        ],
      }),
      draftUpdatedAt: "2026-10-30T10:05:00.000Z",
    });

    expect(html).toContain(
      "orders.reportForm.stepDeviations {&quot;count&quot;:1}",
    );
    expect(html).toContain("orders.reportForm.stepDraftSaved");
    expect(html).toMatch(/\d{2}:\d{2}/);
  });

  it("starter enhetene som ikke vurdert – ingen stille forhåndsgodkjenning", () => {
    const html = render({ initialReport: report() });

    expect(html).toContain("orders.reportForm.overallUnassessed");
    expect(html).toContain("orders.reportForm.unassessed");
    expect(html).not.toContain("orders.reportForm.overallApproved");
  });

  it("tilbyr ikke en registrert enhet som allerede er valgt i en annen rad", () => {
    const customerUnits = [
      { id: "prod-1", model: "Port Nord", serialNumber: "SN-1", location: "Bygg A" },
      { id: "prod-2", model: "Port Sør", serialNumber: "SN-2", location: "Bygg B" },
    ];
    const html = render({
      customerUnits,
      initialReport: report({
        units: [
          {
            productId: "prod-1",
            label: "Port Nord",
            serialNumber: "SN-1",
            location: "Bygg A",
            status: "UNASSESSED",
            comment: "",
            answers: {},
          },
          {
            productId: "",
            label: "Ny enhet",
            serialNumber: "",
            location: "",
            status: "UNASSESSED",
            comment: "",
            answers: {},
          },
        ],
      }),
    });

    // Første rad beholder sitt eget valg. Andre rad får ikke tilbud om det.
    expect((html.match(/value="prod-1"/g) ?? []).length).toBe(1);
    expect((html.match(/value="prod-2"/g) ?? []).length).toBe(2);
    expect(html).toContain("orders.reportForm.unitUniqueHint");
  });

  it("rydder eldre dupliserte enhetsvalg og viser en tydelig melding", () => {
    const customerUnits = [
      { id: "prod-1", model: "Port Nord", serialNumber: "SN-1", location: "Bygg A" },
    ];
    const html = render({
      customerUnits,
      initialReport: report({
        units: [
          {
            productId: "prod-1",
            label: "Port Nord",
            serialNumber: "SN-1",
            location: "Bygg A",
            status: "UNASSESSED",
            comment: "",
            answers: {},
          },
          {
            productId: "prod-1",
            label: "Port Nord",
            serialNumber: "SN-1",
            location: "Bygg A",
            status: "UNASSESSED",
            comment: "",
            answers: {},
          },
        ],
      }),
    });

    expect((html.match(/value="prod-1"/g) ?? []).length).toBe(1);
    expect(html).toContain(
      "orders.reportForm.duplicateProductsCleared {&quot;count&quot;:1}",
    );
  });
});
describe("ReportForm – registrert enhet", () => {
  it("holder enhetsdetaljene åpne slik at registrert utstyr kan velges", () => {
    const html = render({
      customerUnits: [
        {
          id: "prod-1",
          model: "Port Nord",
          serialNumber: "PN-1",
          location: "Resepsjon",
        },
      ],
    });

    expect(html).toContain("<details open");
    expect(html).toContain('id="');
    expect(html).toContain("prod-1");
    expect(html).toContain("orders.reportForm.fromCustomerEquipment");
    expect(html.indexOf("orders.reportForm.fromCustomerEquipment")).toBeLessThan(
      html.indexOf("orders.reportForm.unitResult"),
    );
  });
});

describe("ReportForm – mobil hurtigfullføring", () => {
  it("viser sveipeflate, hint og en vanlig knapp på minst 48 px", () => {
    const html = render();

    expect(html).toContain('data-swipe-complete="true"');
    expect(html).toContain("touch-action:pan-y");
    expect(html).toContain("orders.reportForm.swipeCompleteHint");
    expect(html).toContain("orders.reportForm.completeUnit");
    expect(html).toContain("min-h-12");
  });

  it("skjuler sveipingen på desktop og beholder den vanlige enhetstittelen", () => {
    const html = render();

    // Mobilhodet ligger i en `sm:hidden`-beholder, mens desktopraden er
    // `hidden ... sm:flex`. Begge har fjern-knappen, men bare én vises av gangen.
    expect(html).toContain("sm:hidden");
    expect(html).toContain("hidden justify-between items-center gap-3 sm:flex");
    expect(html.match(/orders\.reportForm\.removeUnit</g)?.length).toBe(2);
  });

  it("tilbyr ikke fullføring når enheten allerede er godkjent", () => {
    const html = render({
      initialReport: report({
        units: [
          {
            productId: "",
            label: "Port Nord",
            serialNumber: "",
            location: "",
            status: "GODKJENT",
            comment: "",
            answers: {},
          },
        ],
      }),
    });

    expect(html).not.toContain("orders.reportForm.completeUnit");
    expect(html).toContain("orders.reportForm.approved");
  });
});

describe("ReportForm – «Sett alle til OK»", () => {
  const statusFields: TemplateField[] = [
    { id: "s1", type: "STATUS", label: "Lås", required: true },
    { id: "s2", type: "STATUS", label: "Hengsler", required: true },
    { id: "s3", type: "STATUS", label: "Terskel", options: ["OK", "Avvik"] },
  ];

  it("fyller bare tomme tilstandsfelt og lar avvik stå", () => {
    const targets = collectAllOkTargets(statusFields, { s2: "Avvik" });

    expect(targets).toEqual([
      { fieldId: "s1", value: "OK" },
      { fieldId: "s3", value: "OK" },
    ]);
  });

  it("hopper over skjulte betingede felt, felt uten OK-valg og felt som krever kommentar", () => {
    const mixed: TemplateField[] = [
      { id: "a", type: "STATUS", label: "A" },
      {
        id: "b",
        type: "STATUS",
        label: "B",
        conditionalFieldId: "a",
        conditionalValue: "Avvik",
      },
      { id: "c", type: "STATUS", label: "C", options: ["Ja", "Nei"] },
      {
        id: "d",
        type: "STATUS",
        label: "D",
        options: ["OK", "Avvik"],
        commentOptions: ["OK"],
      },
      { id: "e", type: "TEXT", label: "Tekst" },
    ];

    expect(collectAllOkTargets(mixed, {}).map((t) => t.fieldId)).toEqual(["a"]);
    // Blir det betingede feltet synlig, kommer det med – men det besvarte
    // kildefeltet står urørt.
    expect(collectAllOkTargets(mixed, { a: "Avvik" }).map((t) => t.fieldId)).toEqual(
      ["b"],
    );
  });

  it("bruker malens egen skrivemåte for OK-valget", () => {
    expect(
      okChoiceValue({ id: "x", type: "STATUS", label: "X", options: ["ok", "Avvik"] }),
    ).toBe("ok");
    expect(
      okChoiceValue({
        id: "x",
        type: "STATUS",
        label: "X",
        options: ["OK – i orden", "Avvik"],
      }),
    ).toBe("OK – i orden");
    expect(
      okChoiceValue({
        id: "x",
        type: "STATUS",
        label: "X",
        options: ["Godkjent", "Avvik"],
      }),
    ).toBeNull();
    expect(okChoiceValue({ id: "x", type: "TEXT", label: "X" })).toBeNull();
  });

  it("angre gjenoppretter verdiene og fjerner det knappen fylte", () => {
    const before: Record<string, unknown> = { s2: "Utbedres" };
    const targets = collectAllOkTargets(statusFields, before);
    const filled: Record<string, unknown> = { ...before };
    const previous: Record<string, unknown> = {};
    for (const target of targets) {
      previous[target.fieldId] = before[target.fieldId];
      filled[target.fieldId] = target.value;
    }

    // Avviket blir stående – bare de tomme feltene fylles.
    expect(filled).toEqual({ s2: "Utbedres", s1: "OK", s3: "OK" });
    const restored = revertAllOkAnswers(filled, previous);
    expect(restored).toEqual({ s2: "Utbedres" });
    expect("s1" in restored).toBe(false);
    expect("s3" in restored).toBe(false);
  });

  it("viser knappen per enhet bare når minst to felt har et OK-valg", () => {
    const html = render({
      fields: statusFields,
      initialReport: report({
        units: [
          {
            productId: "",
            label: "Port Nord",
            serialNumber: "",
            location: "",
            status: "UNASSESSED",
            comment: "",
            answers: { s2: "Avvik" },
          },
        ],
      }),
    });

    expect(html).toContain("orders.reportForm.allOk");
    // Knappen ligger rett over sjekkpunktene, ikke inne i dem.
    expect(html.indexOf("orders.reportForm.allOk")).toBeLessThan(
      html.indexOf("orders.reportForm.checkpoints"),
    );
    // Kvitteringen vises ikke før knappen er brukt.
    expect(html).not.toContain("orders.reportForm.allOkDone");
  });

  it("tilbyr ingen hurtigknapp når enheten har færre enn to OK-felt", () => {
    const html = render({
      fields: [statusFields[0]],
      initialReport: report(),
    });

    expect(html).not.toContain("orders.reportForm.allOk");
    expect(html).not.toContain("orders.reportForm.allOkUndo");
  });
});

describe("ReportForm – lukker oppdraget bare når det er valgt", () => {
  it("sender completeWorkOrder=0 som standard", () => {
    const html = render({ workOrderStatus: "IN_PROGRESS" });

    expect(html).toContain('name="completeWorkOrder" value="0"');
    expect(html).not.toContain('name="completeWorkOrder" value="1"');
  });
});

describe("ReportForm – stegstripen uten bildefelt", () => {
  it("viser bare sjekkpunkter og signaturer når malen ikke har bilder", () => {
    const html = render({
      fields: [{ id: "f1", type: "TEXT", label: "Tilstand" }],
    });

    expect(html).not.toContain('href="#bilder"');
    expect(html).not.toContain("orders.reportForm.stepPhotos");
    expect(html).toContain('href="#signer"');
    expect(html).toContain(
      "orders.reportForm.stepNumber {&quot;number&quot;:2}",
    );
  });
});

describe("ReportForm – påkrevde sjekkpunkter", () => {
  const approvedUnit = {
    productId: "",
    label: "Port Nord",
    serialNumber: "",
    location: "",
    status: "GODKJENT" as const,
    comment: "",
    answers: {},
  };

  it("stopper innsending og viser hva som mangler når et påkrevd bildefelt er tomt", () => {
    const html = render({
      fields: [{ id: "img", type: "IMAGE", label: "Bilde", required: true }],
      initialReport: report({ units: [approvedUnit] }),
    });

    expect(html).toContain('id="report-submit-reason"');
    expect(html).toContain("orders.reportForm.missingRequired");
    // Send-knappen viser til forklaringen, og er deaktivert.
    expect(html).toContain('aria-describedby="report-submit-reason"');
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it("lister alle sperregrunnene samtidig, ikke bare den første", () => {
    const html = render({
      fields: [{ id: "img", type: "IMAGE", label: "Bilde", required: true }],
      initialReport: report({
        units: [{ ...approvedUnit, status: "UNASSESSED" }],
      }),
    });

    expect(html).toContain("orders.reportForm.missingAssessment");
    expect(html).toContain("orders.reportForm.missingRequired");
    // Vurderingsgrunnen navngir også hvilken enhet som mangler vurdering.
    expect(html).toContain(
      "orders.reportForm.missingAssessment orders.reportForm.unitName {&quot;number&quot;:1}",
    );
  });

  it("navngir hvilken enhet som mangler svar når flere enheter deler malen", () => {
    const html = render({
      fields: [{ id: "s1", type: "STATUS", label: "Lås", required: true }],
      initialReport: report({
        units: [approvedUnit, { ...approvedUnit, label: "Port Sør" }],
      }),
    });

    expect(html).toContain("unitName {\\&quot;number\\&quot;:1}: Lås");
    expect(html).toContain("unitName {\\&quot;number\\&quot;:2}: Lås");
  });
  it("legger sendeseksjonen i bunnen av skjemaet med snarveier, uten flytende posisjonering", () => {
    const html = render({
      fields: [{ id: "s1", type: "STATUS", label: "Lås", required: true }],
      initialReport: report({ units: [approvedUnit] }),
    });

    expect(html).not.toContain("report-sticky-submit");
    expect(html).not.toContain("sticky bottom-0");
    expect(html).toContain('id="report-submit"');
    expect(html.indexOf('id="signer"')).toBeLessThan(
      html.indexOf('id="report-submit"'),
    );
    expect(html).toContain("orders.reportForm.jumpToMissing");
    expect(html).toMatch(/href="#[^"]*-s1"/);
  });

  it("gir snarvei til enhetsvurderingen når enheten mangler resultat", () => {
    const html = render({
      fields: [{ id: "s1", type: "STATUS", label: "Lås", required: true }],
      initialReport: report({
        units: [{ ...approvedUnit, status: "UNASSESSED" }],
      }),
    });

    expect(html).toContain("orders.reportForm.jumpToMissing");
    expect(html).toMatch(/href="#[^"]*-result"/);
    expect(html).toContain("orders.reportForm.unitResult");
  });
});

describe("withoutErrorParam", () => {
  it("fjerner bare error-parameteren og beholder resten av adressen", () => {
    expect(
      withoutErrorParam("https://fsm.test/f?returnTo=%2Fa&error=locked"),
    ).toBe("https://fsm.test/f?returnTo=%2Fa");
  });

  it("returnerer samme streng når error ikke finnes", () => {
    const href = "https://fsm.test/f?returnTo=%2Fa";
    expect(withoutErrorParam(href)).toBe(href);
  });
});

describe("ReportForm – bildeanker", () => {
  it("gir bare første synlige enhet ankeret bilder", () => {
    const unitEntry = {
      productId: "",
      label: "Port Nord",
      serialNumber: "",
      location: "",
      status: "UNASSESSED" as const,
      comment: "",
      answers: {},
    };
    const html = render({
      initialReport: report({ units: [unitEntry, { ...unitEntry, label: "Port Sør" }] }),
    });

    expect((html.match(/id="bilder"/g) ?? []).length).toBe(1);
    expect(html).toContain('href="#bilder"');
  });
});

describe("ReportForm – opprydding av enhetslokal tilstand", () => {
  it("fjerner enhetsnøkkelen og prefiksede nøkler, og beholder andre rader", () => {
    const entries = {
      "unit-0": 1,
      "unit-0:s1": 2,
      "unit-1": 3,
      "unit-1:s1": 4,
    };

    expect(dropUnitEntries(entries, "unit-0")).toEqual({
      "unit-1": 3,
      "unit-1:s1": 4,
    });
  });

  it("returnerer samme objekt når ingenting hører til enheten", () => {
    const entries = { "unit-1": 3 };

    expect(dropUnitEntries(entries, "unit-0")).toBe(entries);
  });
});
