import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { MaintenanceModeView } from "@/lib/maintenance-mode";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values?: Record<string, string | number>) =>
    values ? `${key}:${Object.values(values).join(",")}` : key,
}));

import MaintenanceTab from "./MaintenanceTab";

const baseView: MaintenanceModeView = {
  enabled: true,
  dbEnabled: true,
  envOverride: false,
  envVariable: "MAINTENANCE_MODE",
  message: "Planlagt oppgradering",
  plannedEndAt: "2030-01-01T12:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  updatedById: "admin-1",
  retryAfterSeconds: 300,
};

describe("MaintenanceTab", () => {
  it("viser advarsel, status og forhåndsutfylte felter", () => {
    const html = renderToStaticMarkup(
      createElement(MaintenanceTab, { initialView: baseView }),
    );
    expect(html).toContain("data-maintenance-settings");
    expect(html).toContain("maintenance.settings.warningTitle");
    expect(html).toContain("maintenance.settings.warning");
    expect(html).toContain("maintenance.settings.effectiveOn");
    expect(html).toContain("maintenance.settings.retryNotice");
    expect(html).toContain("maintenance.settings.toggleLabel");
    expect(html).toContain('id="maintenance-message"');
    expect(html).toContain("Planlagt oppgradering");
    expect(html).toContain('id="maintenance-planned-end"');
    expect(html).toContain("admin-1");
    expect(html).not.toContain("maintenance.settings.envOverrideTitle");
  });

  it("viser tydelig varsel når MAINTENANCE_MODE overstyrer", () => {
    const html = renderToStaticMarkup(
      createElement(MaintenanceTab, {
        initialView: { ...baseView, dbEnabled: false, envOverride: true },
      }),
    );
    expect(html).toContain("maintenance.settings.envOverrideTitle");
    expect(html).toContain("maintenance.settings.envOverride");
    expect(html).toContain("maintenance.settings.envControlled");
    expect(html).toContain("maintenance.settings.effectiveOn");
  });

  it("viser av-status når verken DB eller env er på", () => {
    const html = renderToStaticMarkup(
      createElement(MaintenanceTab, {
        initialView: {
          ...baseView,
          enabled: false,
          dbEnabled: false,
          message: null,
          plannedEndAt: null,
          updatedAt: null,
          updatedById: null,
        },
      }),
    );
    expect(html).toContain("maintenance.settings.effectiveOff");
    expect(html).toContain("maintenance.settings.neverUpdated");
    expect(html).toContain("maintenance.settings.messageHint:500");
  });
});
