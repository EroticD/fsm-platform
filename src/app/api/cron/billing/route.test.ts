import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  moduleEnabled: vi.fn(),
  expireQuotes: vi.fn(async () => 2),
  markOverdueInvoices: vi.fn(async () => 3),
  runDunningSweep: vi.fn(async () => ({
    skipped: null,
    reminders: 1,
    collectionNotices: 0,
    failures: 0,
    events: [],
  })),
  runAccountingBackgroundSync: vi.fn(async () => ({
    skipped: null,
    invoices: 0,
    creditNotes: 0,
    refunds: 0,
    failures: 0,
  })),
  reconcileAccounting: vi.fn(async () => ({
    skipped: null,
    checked: 0,
    updated: 0,
    payments: 0,
    failures: 0,
  })),
}));

vi.mock("@/server/modules", () => ({ moduleEnabled: mocks.moduleEnabled }));
vi.mock("@/server/quotes", () => ({ expireQuotes: mocks.expireQuotes }));
vi.mock("@/server/invoices", () => ({ markOverdueInvoices: mocks.markOverdueInvoices }));
vi.mock("@/server/dunning", () => ({ runDunningSweep: mocks.runDunningSweep }));
vi.mock("@/server/accounting", () => ({
  runAccountingBackgroundSync: mocks.runAccountingBackgroundSync,
  reconcileAccounting: mocks.reconcileAccounting,
}));

import { GET } from "./route";

const originalSecret = process.env.CRON_SECRET;

beforeEach(() => {
  process.env.CRON_SECRET = "cron-secret";
  mocks.moduleEnabled.mockImplementation(async (key: string) => key !== "accounting");
  mocks.expireQuotes.mockClear();
  mocks.markOverdueInvoices.mockClear();
  mocks.runDunningSweep.mockClear();
  mocks.runAccountingBackgroundSync.mockClear();
  mocks.reconcileAccounting.mockClear();
});

afterEach(() => {
  process.env.CRON_SECRET = originalSecret;
});

describe("/api/cron/billing", () => {
  it("avviser manglende eller feil hemmelighet", async () => {
    const missing = await GET(new Request("http://localhost/api/cron/billing"));
    expect(missing.status).toBe(401);
    const wrong = await GET(
      new Request("http://localhost/api/cron/billing", {
        headers: { authorization: "Bearer feil" },
      }),
    );
    expect(wrong.status).toBe(401);
    expect(mocks.expireQuotes).not.toHaveBeenCalled();
  });

  it("kjører idempotente jobber inkludert purring når modulene er på", async () => {
    const response = await GET(
      new Request("http://localhost/api/cron/billing", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      ok: true,
      expiredQuotes: 2,
      overdueInvoices: 3,
      dunning: { reminders: 1, collectionNotices: 0, failures: 0, skipped: null },
      accounting: { background: null, reconcile: null },
    });
    expect(mocks.runDunningSweep).toHaveBeenCalledTimes(1);
  });

  it("kjører regnskapsbakgrunn når regnskapsmodulen er på", async () => {
    mocks.moduleEnabled.mockResolvedValue(true);
    const response = await GET(
      new Request("http://localhost/api/cron/billing", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.accounting.background).toMatchObject({ invoices: 0 });
    expect(body.accounting.reconcile).toMatchObject({ checked: 0 });
    expect(mocks.runAccountingBackgroundSync).toHaveBeenCalledTimes(1);
    expect(mocks.reconcileAccounting).toHaveBeenCalledTimes(1);
  });

  it("gir 404 når begge modulene er av", async () => {
    mocks.moduleEnabled.mockResolvedValue(false);
    const response = await GET(
      new Request("http://localhost/api/cron/billing", {
        headers: { authorization: "Bearer cron-secret" },
      }),
    );
    expect(response.status).toBe(404);
    expect(mocks.expireQuotes).not.toHaveBeenCalled();
    expect(mocks.markOverdueInvoices).not.toHaveBeenCalled();
    expect(mocks.runDunningSweep).not.toHaveBeenCalled();
  });
});
