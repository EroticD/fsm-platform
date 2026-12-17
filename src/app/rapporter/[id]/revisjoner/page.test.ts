import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => {
    const translate = (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key;
    return translate;
  }),
  getLocale: vi.fn(async () => "nb"),
}));

import { RevisionSnapshot } from "./page";
import type { ReportRevisionSnapshot } from "@/server/report-revisions";

type Collected = { text: string[]; srcs: string[] };

function collect(node: unknown, result: Collected = { text: [], srcs: [] }): Collected {
  if (node == null || typeof node === "boolean") return result;
  if (typeof node === "string" || typeof node === "number") {
    result.text.push(String(node));
    return result;
  }
  if (Array.isArray(node)) {
    for (const child of node) collect(child, result);
    return result;
  }
  if (typeof node === "object" && "props" in node) {
    const props = (node as { props?: Record<string, unknown> }).props;
    if (typeof props?.src === "string") result.srcs.push(props.src);
    collect(props?.children, result);
  }
  return result;
}

function snapshot(
  overrides: Partial<ReportRevisionSnapshot> = {},
): ReportRevisionSnapshot {
  return {
    id: "rev1",
    revision: 2,
    reason: "Rettet feil",
    createdAt: new Date("2026-01-03T10:00:00Z"),
    actorName: "Ola",
    name: "Servicerapport",
    templateTitle: "Maltittel",
    reportNumber: "1001",
    requiresUnits: false,
    completedAt: new Date("2026-01-02T10:00:00Z"),
    unitCount: 0,
    deviationCount: 0,
    hasTechnicianSignature: true,
    hasCustomerSignature: true,
    customerAcknowledgedAt: null,
    customerAcknowledgedBy: null,
    customerAcknowledgedComment: null,
    report: {
      id: "rep1",
      name: "Servicerapport",
      templateTitle: "Maltittel",
      reportNumber: "1001",
      requiresUnits: false,
      revision: 3,
      completedAt: new Date("2026-01-02T10:00:00Z"),
      isLocked: true,
      legalHold: false,
    },
    workOrder: {
      id: "wo1",
      title: "Serviceoppdrag",
      orderNumber: "ORD-42",
      status: "COMPLETED",
      customerName: "Kunde AS",
      scheduledFor: new Date("2026-01-02T00:00:00Z"),
    },
    dataJson: JSON.stringify({ status: "UTEN_ENHET", answers: {} }),
    comments: null,
    templateSnapshotJson: "[]",
    technicianSignatureUrl: "/uploads/tekniker.png",
    technicianName: "Kari",
    customerSignatureUrl: "/uploads/kunde.png",
    customerName: "Kunde",
    signaturesRedacted: false,
    units: [],
    ...overrides,
  };
}

describe("RevisionSnapshot – signaturer etter feltpolicy", () => {
  it("viser signaturbilder når de er synlige", async () => {
    const tree = await RevisionSnapshot({
      revision: snapshot(),
      reportName: "Servicerapport",
    });
    const { srcs } = collect(tree);

    expect(srcs).toContain("/uploads/tekniker.png");
    expect(srcs).toContain("/uploads/kunde.png");
  });

  it("viser ikke-tilgjengelig-tilstand uten bilde når signaturene er maskert", async () => {
    const tree = await RevisionSnapshot({
      revision: snapshot({
        technicianSignatureUrl: null,
        customerSignatureUrl: null,
        signaturesRedacted: true,
        hasTechnicianSignature: false,
        hasCustomerSignature: false,
      }),
      reportName: "Servicerapport",
    });
    const { text, srcs } = collect(tree);

    expect(srcs).toEqual([]);
    expect(text.join(" | ")).toContain(
      "orders.detail.report.reportNoAccess",
    );
    expect(text.join(" | ")).toContain("Kari");
    expect(text.join(" | ")).toContain("Kunde");
  });
});
