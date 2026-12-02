import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  notFound: vi.fn((): never => {
    throw new Error("NOT_FOUND");
  }),
  requireModulePage: vi.fn(async () => undefined),
  redirect: vi.fn((url: string): never => {
    throw new Error(`REDIRECT:${url}`);
  }),
  getCurrentUser: vi.fn(),
  hasPermission: vi.fn(() => true),
  getActiveDepartments: vi.fn(),
  getDefaultDepartmentId: vi.fn(),
  listInventory: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: mocks.redirect,
}));
vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async () => {
    return (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key;
  }),
}));
vi.mock("@/lib/module-guards", () => ({
  requireModulePage: mocks.requireModulePage,
}));
vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/lib/permissions", () => ({
  hasPermission: mocks.hasPermission,
}));
vi.mock("@/lib/departments", () => ({
  getActiveDepartments: mocks.getActiveDepartments,
  getDefaultDepartmentId: mocks.getDefaultDepartmentId,
}));
vi.mock("@/server/inventory", () => ({
  listInventory: mocks.listInventory,
}));
vi.mock("./actions", () => ({
  createInventoryItemAction: vi.fn(),
  createInventoryLocationAction: vi.fn(),
}));

import InventoryPage from "./page";

const admin = {
  id: "admin-1",
  name: "Ada Administrator",
  email: "ada@example.test",
  role: "ADMIN",
  isActive: true,
  departmentId: null,
};

const departments = [
  {
    id: "dep-standard",
    name: "Hovedavdeling",
    isActive: true,
    isDefault: true,
  },
  {
    id: "dep-annet",
    name: "Filial",
    isActive: true,
    isDefault: false,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireModulePage.mockResolvedValue(undefined);
  mocks.getCurrentUser.mockResolvedValue(admin);
  mocks.hasPermission.mockReturnValue(true);
  mocks.getActiveDepartments.mockResolvedValue(departments);
  mocks.getDefaultDepartmentId.mockResolvedValue("dep-standard");
  mocks.listInventory.mockResolvedValue({
    ok: true,
    data: { items: [], locations: [], suggestions: [] },
  });
});

describe("/lager", () => {
  it("gir 404 når inventory-modulen er av", async () => {
    mocks.requireModulePage.mockImplementation(async () => mocks.notFound());

    await expect(
      InventoryPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it("lar administrator uten avdeling velge avdeling med første som standard", async () => {
    const html = renderToStaticMarkup(
      await InventoryPage({ searchParams: Promise.resolve({}) }),
    );

    expect(html).toContain('id="location-create-form"');
    expect(html).toContain('name="departmentId"');
    expect(html).toMatch(/value="dep-standard"[^>]*selected/);
  });

  it("viser serverfeilen i lokasjonsskjemaet", async () => {
    const html = renderToStaticMarkup(
      await InventoryPage({
        searchParams: Promise.resolve({
          feil: "inventory.invalidLocation",
          skjema: "lokasjon",
        }),
      }),
    );

    const formIndex = html.indexOf('id="location-create-form"');
    const alertIndex = html.indexOf('role="alert"');

    expect(formIndex).toBeGreaterThan(-1);
    expect(alertIndex).toBeGreaterThan(formIndex);
    expect(html).toContain("inventory.feedback.error");
  });
});
