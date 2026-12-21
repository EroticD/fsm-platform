import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceActor } from "./actor";

const mocks = vi.hoisted(() => ({
  prisma: {
    taxRate: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    currency: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("@/lib/prisma", () => ({ default: mocks.prisma }));

import {
  DEFAULT_CURRENCIES,
  DEFAULT_TAX_RATES,
  ensureBillingDefaults,
  getDefaultTaxRate,
  listCurrencies,
  listTaxRates,
  saveCurrency,
  saveTaxRate,
} from "./billing-config";

function actor(overrides: Partial<ServiceActor> = {}): ServiceActor {
  return {
    id: "admin-1",
    name: "Admin",
    email: "admin@example.test",
    role: "ADMIN",
    isActive: true,
    departmentId: null,
    permissions: [],
    permissionsCustomized: false,
    roleDefinition: { permissions: [] },
    ...overrides,
  };
}

const office = () => actor({ role: "OFFICE" });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.prisma.$transaction.mockImplementation(
    async (callback: (tx: typeof mocks.prisma) => unknown) => callback(mocks.prisma),
  );
  mocks.prisma.auditLog.create.mockResolvedValue({});
  mocks.prisma.taxRate.findUnique.mockResolvedValue(null);
  mocks.prisma.taxRate.update.mockImplementation(async ({ where }: { where: { id: string } }) => ({
    id: where.id,
    code: "NO25",
  }));
  mocks.prisma.taxRate.create.mockResolvedValue({ id: "tax-1", code: "NO25" });
  mocks.prisma.taxRate.updateMany.mockResolvedValue({ count: 0 });
  mocks.prisma.currency.findUnique.mockResolvedValue(null);
  mocks.prisma.currency.create.mockImplementation(async ({ data }: { data: { code: string } }) => ({
    code: data.code,
  }));
  mocks.prisma.currency.update.mockImplementation(async ({ data }: { data: { code: string } }) => ({
    code: data.code,
  }));
});

describe("ensureBillingDefaults", () => {
  it("upserter standard MVA-satser og valutaer idempotent", async () => {
    await ensureBillingDefaults();
    await ensureBillingDefaults();

    expect(mocks.prisma.taxRate.upsert).toHaveBeenCalledTimes(DEFAULT_TAX_RATES.length * 2);
    expect(mocks.prisma.currency.upsert).toHaveBeenCalledTimes(DEFAULT_CURRENCIES.length * 2);

    const rateCodes = mocks.prisma.taxRate.upsert.mock.calls.map(
      (call) => (call[0] as { where: { code: string } }).where.code,
    );
    expect(rateCodes).toEqual(["NO25", "NO15", "NO12", "NO0", "NO25", "NO15", "NO12", "NO0"]);

    const currencyCodes = mocks.prisma.currency.upsert.mock.calls.map(
      (call) => (call[0] as { where: { code: string } }).where.code,
    );
    expect(currencyCodes.slice(0, 6)).toEqual(["NOK", "EUR", "USD", "GBP", "SEK", "DKK"]);

    const nokCall = mocks.prisma.currency.upsert.mock.calls.find(
      (call) => (call[0] as { where: { code: string } }).where.code === "NOK",
    )?.[0] as {
      create: { exchangeRateToNok: { toFixed(n: number): string } };
      update: { exchangeRateToNok: { toFixed(n: number): string } };
    };
    expect(nokCall.create.exchangeRateToNok.toFixed(2)).toBe("1.00");
    expect(nokCall.update.exchangeRateToNok.toFixed(2)).toBe("1.00");

    const defaultRate = mocks.prisma.taxRate.upsert.mock.calls.find(
      (call) => (call[0] as { create: { isDefault: boolean } }).create.isDefault,
    )?.[0] as { where: { code: string }; create: { rate: { toFixed(n: number): string } } };
    expect(defaultRate.where.code).toBe("NO25");
    expect(defaultRate.create.rate.toFixed(2)).toBe("25.00");
  });
});

describe("listing og standardvalg", () => {
  it("lister satser og valutaer sortert, med valgfritt aktivfilter", async () => {
    mocks.prisma.taxRate.findMany.mockResolvedValue([]);
    mocks.prisma.currency.findMany.mockResolvedValue([]);

    await listTaxRates();
    await listTaxRates({ activeOnly: true });
    await listCurrencies();
    await listCurrencies({ activeOnly: true });

    expect(mocks.prisma.taxRate.findMany).toHaveBeenNthCalledWith(1, {
      where: undefined,
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    expect(mocks.prisma.taxRate.findMany).toHaveBeenNthCalledWith(2, {
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
    expect(mocks.prisma.currency.findMany).toHaveBeenNthCalledWith(2, {
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
  });

  it("velger standard MVA-sats og faller tilbake til laveste aktive", async () => {
    mocks.prisma.taxRate.findFirst.mockResolvedValueOnce({ id: "default", isDefault: true });
    await expect(getDefaultTaxRate()).resolves.toEqual({ id: "default", isDefault: true });
    expect(mocks.prisma.taxRate.findFirst).toHaveBeenCalledTimes(1);

    mocks.prisma.taxRate.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "first-active", isDefault: false });
    await expect(getDefaultTaxRate()).resolves.toEqual({ id: "first-active", isDefault: false });
    expect(mocks.prisma.taxRate.findFirst).toHaveBeenNthCalledWith(3, {
      where: { active: true },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    });
  });
});

describe("saveTaxRate", () => {
  it("nekter brukere uten settings.manage", async () => {
    const result = await saveTaxRate(office(), {
      code: "NO25",
      name: "MVA 25 %",
      rate: "25",
    });
    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.taxRate.create).not.toHaveBeenCalled();
  });

  it("oppretter en gyldig sats og revisjonslogger", async () => {
    const result = await saveTaxRate(actor(), {
      code: "no25",
      name: "  MVA 25 %  ",
      rate: "25",
      countryCode: "no",
      vatCode: "s",
      isDefault: "true",
      sortOrder: "0",
    });

    expect(result).toEqual({ ok: true, data: { id: "tax-1" } });
    expect(mocks.prisma.taxRate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        code: "NO25",
        name: "MVA 25 %",
        countryCode: "NO",
        vatCode: "S",
        isDefault: true,
        active: true,
      }),
    });
    expect(mocks.prisma.taxRate.updateMany).toHaveBeenCalledWith({
      where: { isDefault: true, id: { not: "tax-1" } },
      data: { isDefault: false },
    });
    const auditData = (mocks.prisma.auditLog.create.mock.calls[0][0] as {
      data: { entityType: string; action: string };
    }).data;
    expect(auditData.entityType).toBe("TaxRate");
    expect(auditData.action).toContain("Opprettet MVA-sats: NO25");
  });

  it("avviser ugyldig kode, sats og MVA-kategori", async () => {
    expect(await saveTaxRate(actor(), { code: "x", name: "X", rate: "25" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(await saveTaxRate(actor(), { code: "NO25", name: "X", rate: "101" })).toEqual({
      ok: false,
      reason: "invalid",
    });
    expect(
      await saveTaxRate(actor(), { code: "NO25", name: "X", rate: "25", vatCode: "Q" }),
    ).toEqual({ ok: false, reason: "invalid" });
    expect(mocks.prisma.taxRate.create).not.toHaveBeenCalled();
  });

  it("oppdaterer eksisterende sats og avviser ukjent id eller duplikat kode", async () => {
    mocks.prisma.taxRate.findUnique
      .mockResolvedValueOnce({ id: "tax-1" })
      .mockResolvedValueOnce({ id: "tax-1", code: "NO25" });
    const updated = await saveTaxRate(actor(), {
      id: "tax-1",
      code: "NO25",
      name: "MVA 25 %",
      rate: "25",
      isDefault: "false",
    });
    expect(updated).toEqual({ ok: true, data: { id: "tax-1" } });
    expect(mocks.prisma.taxRate.update).toHaveBeenCalledWith({
      where: { id: "tax-1" },
      data: expect.objectContaining({ isDefault: false }),
    });
    expect(mocks.prisma.taxRate.updateMany).not.toHaveBeenCalled();

    mocks.prisma.taxRate.findUnique.mockResolvedValueOnce(null);
    expect(
      await saveTaxRate(actor(), { id: "missing", code: "NO25", name: "X", rate: "25" }),
    ).toEqual({ ok: false, reason: "not_found" });

    mocks.prisma.taxRate.findUnique
      .mockResolvedValueOnce({ id: "tax-1" })
      .mockResolvedValueOnce({ id: "other", code: "NO15" });
    expect(
      await saveTaxRate(actor(), { id: "tax-1", code: "NO15", name: "X", rate: "15" }),
    ).toEqual({ ok: false, reason: "conflict" });
  });
});

describe("saveCurrency", () => {
  it("nekter brukere uten settings.manage", async () => {
    const result = await saveCurrency(office(), {
      code: "EUR",
      name: "Euro",
      symbol: "€",
      exchangeRateToNok: "11.5",
    });
    expect(result).toEqual({ ok: false, reason: "forbidden" });
    expect(mocks.prisma.currency.create).not.toHaveBeenCalled();
  });

  it("oppretter valuta med kurs og revisjonslogger", async () => {
    const result = await saveCurrency(actor(), {
      code: "eur",
      name: "Euro",
      symbol: "€",
      decimals: "2",
      exchangeRateToNok: "11,5",
    });

    expect(result).toEqual({ ok: true, data: { code: "EUR" } });
    expect(mocks.prisma.currency.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        code: "EUR",
        name: "Euro",
        symbol: "€",
        decimals: 2,
        active: true,
      }),
    });
    const created = mocks.prisma.currency.create.mock.calls[0][0] as {
      data: { exchangeRateToNok: { toFixed(n: number): string } };
    };
    expect(created.data.exchangeRateToNok.toFixed(8)).toBe("11.50000000");
    const auditData = (mocks.prisma.auditLog.create.mock.calls[0][0] as {
      data: { entityType: string; action: string };
    }).data;
    expect(auditData.entityType).toBe("Currency");
    expect(auditData.action).toBe("Opprettet valuta: EUR");
  });

  it("tvinger NOK-kurs til 1 og avviser ugyldig kurs", async () => {
    await saveCurrency(actor(), {
      code: "NOK",
      name: "Norske kroner",
      symbol: "kr",
      exchangeRateToNok: "5",
    });
    const nok = mocks.prisma.currency.create.mock.calls[0][0] as {
      data: { exchangeRateToNok: { toFixed(n: number): string } };
    };
    expect(nok.data.exchangeRateToNok.toFixed(8)).toBe("1.00000000");

    expect(
      await saveCurrency(actor(), {
        code: "USD",
        name: "US dollar",
        symbol: "$",
        exchangeRateToNok: "0",
      }),
    ).toEqual({ ok: false, reason: "invalid" });
  });

  it("oppdaterer eksisterende valuta", async () => {
    mocks.prisma.currency.findUnique.mockResolvedValue({ code: "EUR" });
    const result = await saveCurrency(actor(), {
      code: "EUR",
      name: "Euro (oppdatert)",
      symbol: "€",
      exchangeRateToNok: "11.75",
      active: "false",
    });
    expect(result).toEqual({ ok: true, data: { code: "EUR" } });
    expect(mocks.prisma.currency.update).toHaveBeenCalledWith({
      where: { code: "EUR" },
      data: expect.objectContaining({ name: "Euro (oppdatert)", active: false }),
    });
    const auditData = (mocks.prisma.auditLog.create.mock.calls[0][0] as {
      data: { action: string };
    }).data;
    expect(auditData.action).toBe("Oppdaterte valuta: EUR");
  });
});
