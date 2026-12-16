import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`REDIRECT:${url}`);
  }),
  getCurrentUser: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  addTechnician: vi.fn(),
  locationPingProps: [] as Record<string, unknown>[],
}));

vi.mock("@/components/CalendarFeedSettings", () => ({ default: () => null }));
vi.mock("@/server/modules", () => ({ moduleEnabled: vi.fn(async () => true) }));
vi.mock("@/server/work-order-status-settings", () => ({
  loadWorkOrderStatusConfig: vi.fn(async () => ({
    customStatuses: [],
  })),
  workOrderStatusDisplayLabel: (
    status: string,
    customStatus: { label?: string } | null | undefined,
    translate: (status: string) => string,
  ) => {
    const label = customStatus?.label?.trim();
    return label ? label : translate(status);
  },
}));
vi.mock("@/components/field/LocationPingToggle", () => ({
  default: (props: Record<string, unknown>) => {
    mocks.locationPingProps.push(props);
    return null;
  },
}));
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getLocale: vi.fn(async () => "nb"),
  getTranslations: vi.fn(async () => {
    const translate = (
      key: string,
      values?: Record<string, string | number>,
    ) => (values ? `${key} ${JSON.stringify(values)}` : key);
    return translate;
  }),
}));
vi.mock("@/lib/session", () => ({
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock("@/lib/prisma", () => ({
  default: {
    workOrder: {
      findMany: mocks.findMany,
      count: mocks.count,
      findFirst: vi.fn(),
    },
  },
}));
vi.mock("@/server/work-orders", () => ({
  addTechnician: mocks.addTechnician,
}));
vi.mock("@/components/StatusBadge", () => ({
  default: ({
    status,
    label,
  }: {
    status: string;
    label?: ReactNode;
  }) => `[status:${status}:${String(label ?? "")}]`,
}));
vi.mock("@/components/LogoutButton", () => ({ default: () => null }));
vi.mock("@/components/SubmitButton", () => ({ default: () => null }));
vi.mock("@/components/customer/CustomerToast", () => ({ default: () => null }));
vi.mock("@/components/field/FieldModeStrip", () => ({ default: () => null }));

import TechnicianDashboard from "./page";

const technician = {
  id: "tech-1",
  name: "Ola Montør",
  email: "montor@example.test",
  role: "TECHNICIAN",
  isActive: true,
  departmentId: "dep-1",
  department: { id: "dep-1", name: "Hovedavdeling", isActive: true },
  customerId: null,
  permissions: [],
  permissionsCustomized: false,
  roleDefinition: {
    permissions: [
      "workorders.view",
      "workorders.update",
      "workorders.create",
      "customers.view",
      "reports.view",
      "templates.view",
      "documents.view",
    ],
  },
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "wo-1",
    title: "Service på port",
    orderNumber: "1001",
    status: "PLANNED",
    customStatusId: null,
    customStatus: null,
    department: { trackingEnabled: false },
    address: null,
    postalCode: null,
    city: null,
    scheduledFor: new Date("2026-10-29T00:00:00.000Z"),
    scheduledTo: null,
    customer: {
      id: "cust-1",
      name: "Nordvik AS",
      phone: "70000000",
      address: "Storgata 1",
      postalCode: "6002",
      city: "Ålesund",
    },
    contact: {
      id: "contact-1",
      name: "Kari Kontakt",
      phone: "99999999",
      email: "kari@example.test",
    },
    tags: [],
    visits: [],
    templates: [{ id: "tpl-1", title: "Service" }],
    reportDrafts: [
      {
        templateId: "tpl-1",
        updatedAt: new Date("2026-10-29T12:32:00.000Z"),
      },
    ],
    ...overrides,
  };
}

function queue(
  rows: {
    overdue?: unknown[];
    today?: unknown[];
    later?: unknown[];
    available?: unknown[];
    history?: unknown[];
    route?: unknown[];
  },
  counts: {
    overdue?: number;
    today?: number;
    later?: number;
    available?: number;
    history?: number;
  },
) {
  for (const value of [
    rows.overdue ?? [],
    rows.today ?? [],
    rows.later ?? [],
    rows.available ?? [],
    rows.history ?? [],
    rows.route ?? [],
  ]) {
    mocks.findMany.mockResolvedValueOnce(value);
  }
  for (const value of [
    counts.overdue ?? 0,
    counts.today ?? 0,
    counts.later ?? 0,
    counts.available ?? 0,
    counts.history ?? 0,
  ]) {
    mocks.count.mockResolvedValueOnce(value);
  }
}

async function renderHtml(params: Record<string, string> = {}) {
  const element = await TechnicianDashboard({
    searchParams: Promise.resolve(params),
  });
  return renderToStaticMarkup(element);
}

/** Ingen lenker skal ligge inne i hverandre – det gir dobbel navigasjon. */
function expectNoNestedAnchors(html: string) {
  let depth = 0;
  for (const match of html.matchAll(/<a\b|<\/a>/g)) {
    if (match[0] === "</a>") {
      depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    } else {
      depth += 1;
      expect(depth).toBeLessThanOrEqual(1);
    }
  }
  expect(depth).toBe(0);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locationPingProps.length = 0;
  mocks.getCurrentUser.mockResolvedValue(technician);
});

describe("/mine-oppdrag – feltets I dag", () => {
  it("gjør navnet i helten til en lenke til samme mål som CTA-en", async () => {
    queue(
      {
        today: [row(), row({ id: "wo-2", title: "Andre jobb" })],
      },
      { today: 2 },
    );

    const html = await renderHtml();

    const heroTitleTag =
      html.match(
        /<h2[^>]*>\s*(<a\b[^>]*>)\s*Service på port<\/a>\s*<\/h2>/,
      )?.[1] ?? "";
    const heroTitleHref = heroTitleTag.match(/href="([^"]+)"/)?.[1];
    const ctaTag = html.match(
      /<a\b[^>]*class="[^"]*\bfield-cta\b[^"]*"[^>]*>/,
    )?.[0];
    const ctaHref = ctaTag?.match(/href="([^"]+)"/)?.[1];

    // Helten åpner oppdraget; skjemaet er en egen, sekundær knapp.
    expect(heroTitleHref).toBe("/mine-oppdrag/wo-1");
    expect(ctaHref).toBe(heroTitleHref);
    expect(html).toContain('href="/mine-oppdrag/wo-1/skjema/tpl-1"');
    // Snarveiene i helten skal fortsatt være egne, fungerende lenker.
    expect(html).toContain("tel:99999999");
    expect(html).toContain('href="#forfalt"');
    expectNoNestedAnchors(html);
  });

  it("gjør oppdragsnavnet i listekortet til kortets lenke", async () => {
    queue({ overdue: [row()] }, { overdue: 1 });

    const html = await renderHtml();

    const cardTitleTag =
      html.match(
        /<h3[^>]*>\s*(<a\b[^>]*>)\s*<span[^>]*>Service på port<\/span><\/a>\s*<\/h3>/,
      )?.[1] ?? "";
    expect(cardTitleTag.match(/href="([^"]+)"/)?.[1]).toBe(
      "/mine-oppdrag/wo-1",
    );
    // Ringing, kart og kladd er egne klikkflater – ikke pakket i tittellenken.
    expect(html).toContain("tel:99999999");
    expect(html).toContain("https://www.google.com/maps/dir/?api=1&amp;destination=");
    expect(html).toContain("/mine-oppdrag/wo-1/skjema/tpl-1");
    expectNoNestedAnchors(html);
  });

  it("viser kontaktperson, ringeknapp, kart og kladd på kortet", async () => {
    queue(
      { overdue: [row()] },
      { overdue: 1 },
    );

    const html = await renderHtml();

    expect(html).toContain("Kari Kontakt");
    expect(html).toContain("tel:99999999");
    expect(html).toContain("https://www.google.com/maps/dir/?api=1&amp;destination=");
    expect(html).toContain("orders.fieldList.draftBadge");
    expect(html).toContain("orders.fieldList.draftContinue");
    expect(html).toContain("/mine-oppdrag/wo-1/skjema/tpl-1");
    expect(html).toContain('href="/mine-oppdrag/wo-1"');
    expect(html).toContain("[status:PLANNED:orders.detail.statusPlanned]");
    expect(html).toContain("orders.fieldList.priorityOverdue");
  });

  it("henter arbeidsoppdragets kontakt og brukerens egen kladd", async () => {
    queue({}, {});

    await renderHtml();

    for (const [args] of mocks.findMany.mock.calls.slice(0, 5)) {
      expect(args.select.contact.select).toMatchObject({
        name: true,
        phone: true,
      });
      expect(args.select.reportDrafts.where).toEqual({ userId: "tech-1" });
      expect(args.select.visits.where).toEqual({
        status: { not: "CANCELLED" },
      });
    }
  });

  it("påstår ikke at det er tomt når det finnes ledige oppdrag", async () => {
    queue({}, { available: 1 });

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.assignedEmptyWithAvailable");
    expect(html).toContain("orders.fieldList.takeWorkOrderCta");
    expect(html).toContain('href="#ledige"');
    expect(html).not.toContain("orders.fieldList.noActive");
  });

  it("deler tildelte oppdrag i forfalt, i dag og senere uten overlapping", async () => {
    queue({}, {});

    await renderHtml();

    const wheres = mocks.findMany.mock.calls.map(([args]) => args.where);
    expect(wheres).toHaveLength(6);
    // Forfalt: startdato før i dag og sluttdato før i dag (eller ingen).
    expect(wheres[0].AND[1]).toEqual({
      scheduledFor: { lt: expect.any(Date) },
    });
    // I dag: perioden dekker dagen.
    expect(wheres[1].AND[1]).toMatchObject({
      scheduledFor: { lt: expect.any(Date) },
    });
    expect(wheres[1].AND[1].OR).toEqual(
      expect.arrayContaining([
        { scheduledTo: { gte: expect.any(Date) } },
      ]),
    );
    // Senere: starter etter i dag eller mangler dato.
    expect(wheres[2].AND[1].OR).toEqual(
      expect.arrayContaining([
        { scheduledFor: { gte: expect.any(Date) } },
        { scheduledFor: null },
      ]),
    );
    // Ledige er aldri tildelt noen montør.
    expect(wheres[3].technicians).toEqual({ none: {} });
    // Historikken er fullførte oppdrag.
    expect(wheres[4].status).toBe("COMPLETED");
  });

  it("løfter neste jobb til helten med tid, adresse og startskjema", async () => {
    queue(
      {
        today: [
          row({ reportDrafts: [] }),
          row({ id: "wo-2", title: "Andre jobb" }),
        ],
      },
      { today: 2 },
    );

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.nextJob");
    expect(html).toContain("orders.fieldList.startForm");
    expect(html).toContain("field-app");
    expect(html).toContain("field-hero");
    expect(html).toContain("field-cta");
    expect(html).toContain("field-sheet");
    expect(html).toContain("orders.fieldList.timeNotSet");
    expect(html).not.toContain("09:00");
    expect(html).toContain("Storgata 1");
    expect(html).toContain("1/2");
    expect(html).toContain("orders.fieldList.jobPosition");
    expect(html).toContain("orders.list.orderNumber");
    expect(html).toContain("/mine-oppdrag/wo-1/skjema/tpl-1");
    expect(html).toContain("orders.fieldList.draftBadge");
    expect(html).toContain('href="#forfalt"');
    expect(html).toContain('href="#ledige"');
    expect(html).toContain('href="#senere"');
    expect(html).toContain("orders.fieldList.seeDay");
    expect(html).toContain("orders.fieldList.laterPreviewHint");
    expect(html).toContain("orders.fieldList.laterTodayFull");
    // Helten erstatter dagens første kort, så jobben skal ikke listes to ganger.
    expect(html.split("Service på port").length - 1).toBe(1);
    expect(html).toContain("Andre jobb");
  });

  it("viser vaktstatus og regner ruteavstand fra geokodede jobber", async () => {
    queue(
      {
        today: [row({ reportDrafts: [] }), row({ id: "wo-2" })],
        route: [
          { latitude: 62.4722, longitude: 6.1495 },
          { latitude: 62.4722, longitude: 6.16 },
        ],
      },
      { today: 2, overdue: 1, available: 3 },
    );

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.onDuty");
    expect(html).toContain("orders.fieldList.liveOnline");
    expect(html).toContain("orders.fieldList.todayCount");
    expect(html).toContain("orders.fieldList.overdueCount");
    expect(html).toContain("orders.fieldList.routeDistance");
    expect(html).toContain("0,5");
    expect(html).not.toContain("orders.fieldList.routePending");
  });

  it("viser «rute beregnes» når dagens jobber mangler koordinater", async () => {
    queue(
      {
        today: [row({ reportDrafts: [] }), row({ id: "wo-2" })],
      },
      { today: 2 },
    );

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.routePending");
    expect(html).not.toContain("orders.fieldList.routeDistance");
  });

  it("viser ingen rute når færre enn to jobber har koordinater", async () => {
    queue(
      {
        today: [row({ reportDrafts: [] })],
        route: [{ latitude: 62.4722, longitude: 6.1495 }],
      },
      { today: 1 },
    );

    const html = await renderHtml();

    expect(html).not.toContain("orders.fieldList.routePending");
    expect(html).not.toContain("orders.fieldList.routeDistance");
  });

  it("legger resten av dagen og kommende jobber i papirarket «Senere i dag»", async () => {
    queue(
      {
        today: [
          row(),
          row({ id: "wo-2", title: "Andre jobb", reportDrafts: [] }),
        ],
        later: [
          row({
            id: "wo-3",
            title: "Senere jobb",
            reportDrafts: [],
            scheduledFor: new Date("2026-10-30T00:00:00.000Z"),
          }),
        ],
      },
      { today: 2, later: 1 },
    );

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.laterToday");
    expect(html).toContain("orders.fieldList.laterTodayHint");
    expect(html).toContain("/mine-oppdrag/wo-3");
    expect(html.split("Senere jobb").length - 1).toBeGreaterThan(0);
    expect(html.split("Service på port").length - 1).toBe(1);
  });

  it("beholder historikken og lar den ikke fylle prioritetsstakken", async () => {
    queue(
      {
        history: [
          row({ id: "wo-old", status: "COMPLETED", reportDrafts: [] }),
        ],
      },
      { history: 1 },
    );

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.historyTitle");
    expect(html).toContain("/mine-oppdrag/wo-old");
  });

  it("viser visittens ekte starttid i stedet for en fast oppmøtetid", async () => {
    queue(
      {
        today: [
          row({
            reportDrafts: [],
            visits: [
              {
                id: "visit-1",
                startsAt: new Date("2026-10-29T12:45:00.000Z"),
                endsAt: new Date("2026-10-29T14:15:00.000Z"),
                allDay: false,
                status: "PLANNED",
              },
            ],
          }),
        ],
      },
      { today: 1 },
    );

    const html = await renderHtml();

    expect(html).toContain("13:45");
    expect(html).not.toContain("09:00");
    expect(html).not.toContain("orders.fieldList.timeNotSet");
  });

  it("viser «Hele dagen» for heldagsvisitt uten oppdiktet klokkeslett", async () => {
    queue(
      {
        today: [
          row({
            reportDrafts: [],
            visits: [
              {
                id: "visit-1",
                startsAt: new Date("2026-10-29T00:00:00.000Z"),
                endsAt: new Date("2026-10-30T00:00:00.000Z"),
                allDay: true,
                status: "PLANNED",
              },
            ],
          }),
        ],
      },
      { today: 1 },
    );

    const html = await renderHtml();

    expect(html).toContain("orders.fieldList.allDay");
    expect(html).not.toContain("orders.fieldList.timeNotSet");
  });

  it("sorterer dagens kort etter visittstart", async () => {
    queue(
      {
        today: [
          row({
            id: "wo-sen",
            title: "Sen jobb",
            reportDrafts: [],
            visits: [
              {
                id: "visit-sen",
                startsAt: new Date("2026-10-29T13:00:00.000Z"),
                endsAt: new Date("2026-10-29T14:00:00.000Z"),
                allDay: false,
                status: "PLANNED",
              },
            ],
          }),
          row({
            id: "wo-tidlig",
            title: "Tidlig jobb",
            reportDrafts: [],
            visits: [
              {
                id: "visit-tidlig",
                startsAt: new Date("2026-10-29T07:00:00.000Z"),
                endsAt: new Date("2026-10-29T08:00:00.000Z"),
                allDay: false,
                status: "PLANNED",
              },
            ],
          }),
        ],
      },
      { today: 2 },
    );

    const html = await renderHtml();

    expect(html.indexOf("Tidlig jobb")).toBeLessThan(
      html.indexOf("Sen jobb"),
    );
  });

  it("starter automatisk posisjonsdeling fra forsiden når visitten er EN_ROUTE og avdelingen har sporing", async () => {
    queue(
      {
        today: [
          row({
            department: { trackingEnabled: true },
            visits: [
              {
                id: "visit-en-route",
                startsAt: new Date("2026-10-29T12:45:00.000Z"),
                endsAt: new Date("2026-10-29T14:15:00.000Z"),
                allDay: false,
                status: "EN_ROUTE",
              },
            ],
          }),
        ],
      },
      { today: 1 },
    );

    await renderHtml();

    expect(mocks.findMany.mock.calls[0][0].select.department).toEqual({
      select: { trackingEnabled: true },
    });
    expect(mocks.locationPingProps).toHaveLength(1);
    expect(mocks.locationPingProps[0]).toMatchObject({
      visitId: "visit-en-route",
      autoStart: true,
      labels: { start: "tracking.field.start" },
    });
  });

  it("starter ikke posisjonsdeling uten sporing eller når visitten ikke er aktiv", async () => {
    queue(
      {
        today: [
          row({
            department: { trackingEnabled: false },
            visits: [
              {
                id: "visit-en-route",
                startsAt: new Date("2026-10-29T12:45:00.000Z"),
                endsAt: new Date("2026-10-29T14:15:00.000Z"),
                allDay: false,
                status: "EN_ROUTE",
              },
            ],
          }),
        ],
      },
      { today: 1 },
    );
    await renderHtml();
    expect(mocks.locationPingProps).toHaveLength(0);

    queue(
      {
        today: [
          row({
            department: { trackingEnabled: true },
            visits: [
              {
                id: "visit-planned",
                startsAt: new Date("2026-10-29T12:45:00.000Z"),
                endsAt: new Date("2026-10-29T14:15:00.000Z"),
                allDay: false,
                status: "PLANNED",
              },
            ],
          }),
        ],
      },
      { today: 1 },
    );
    await renderHtml();
    expect(mocks.locationPingProps).toHaveLength(0);
  });

  it("viser egendefinert statusnavn i helten og listekortet", async () => {
    queue(
      {
        today: [
          row({
            status: "PLANNED",
            customStatusId: "cs-1",
            customStatus: { id: "cs-1", label: "Akutt service" },
          }),
        ],
        overdue: [
          row({
            id: "wo-2",
            title: "Etterpå",
            status: "IN_PROGRESS",
            customStatusId: "cs-2",
            customStatus: { id: "cs-2", label: "Klargjort for kunde" },
          }),
        ],
      },
      { today: 1, overdue: 1 },
    );

    const html = await renderHtml();

    expect(html).toContain("[status:PLANNED:Akutt service]");
    expect(html).toContain("[status:IN_PROGRESS:Klargjort for kunde]");
    expect(html).not.toContain("orders.detail.statusPlanned");
  });
});
