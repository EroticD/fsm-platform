/**
 * Enhetstester for de rene hjelpefunksjonene til det engelske demo-seedet.
 *
 * Kjøres med Nodes innebygde testløper:
 *   node --import tsx --test scripts/lib/seed-demo-en-helpers.test.ts
 *
 * (Vitest-konfigurasjonen dekker bare src/**; derfor node:test her.)
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_EN_IMAGES,
  buildSimplePdf,
  compactDate,
  databaseTargetAllowed,
  dateOnlyString,
  demoDatabaseName,
  lineAmounts,
  osloDateOnly,
  osloDateTime,
  roundOre,
  seedAuditHash,
  seedConfirmationOk,
  sumLineAmounts,
} from "./seed-demo-en-helpers";
import { computeAuditHash } from "../../src/lib/audit-chain";

test("osloDateOnly og osloDateTime følger Europe/Oslo, også om sommeren", () => {
  const summerNow = new Date("2026-07-01T10:00:00Z");
  assert.equal(dateOnlyString(osloDateOnly(0, summerNow)), "2026-07-01");
  assert.equal(dateOnlyString(osloDateOnly(1, summerNow)), "2026-07-02");

  const nineAmLocal = osloDateTime(0, 9, 0, summerNow);
  assert.equal(nineAmLocal.toISOString(), "2026-07-01T07:00:00.000Z");

  const winterNow = new Date("2026-12-17T12:00:00Z");
  const winterNine = osloDateTime(0, 9, 0, winterNow);
  assert.equal(winterNine.toISOString(), "2026-12-17T08:00:00.000Z");
});

test("osloDateOnly bytter dag riktig når Oslo er forbi midnatt", () => {
  // 23:30 UTC er 00:30 neste dag i Oslo (vintertid, UTC+1).
  const lateUtc = new Date("2026-12-17T23:30:00Z");
  assert.equal(dateOnlyString(osloDateOnly(0, lateUtc)), "2026-12-18");
});

test("dateOnlyString og compactDate gir riktig datoprefiks", () => {
  const date = new Date(Date.UTC(2026, 11, 17));
  assert.equal(dateOnlyString(date), "2026-12-17");
  assert.equal(compactDate(date), "261217");
});

test("linjebeløp og summer avrundes til øre", () => {
  assert.equal(roundOre(14.2 * 3.5), 49.7);
  const lines = [
    { ...lineAmounts(3, 950, 25) },
    { ...lineAmounts(1, 640, 25) },
  ];
  assert.deepEqual(lines[0], { lineTotal: "2850.00", lineVat: "712.50" });
  assert.deepEqual(lines[1], { lineTotal: "640.00", lineVat: "160.00" });
  assert.deepEqual(sumLineAmounts(lines), {
    subtotal: "3490.00",
    vatTotal: "872.50",
    total: "4362.50",
  });
});

test("buildSimplePdf lager en gyldig PDF med tekst", () => {
  const pdf = buildSimplePdf("Demo report – doors & gates");
  const text = pdf.toString("latin1");
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.includes("%%EOF"));
  assert.ok(text.includes("Demo report"));
});

test("innebygde bilder er PNG data-URL-er", () => {
  for (const url of Object.values(DEMO_EN_IMAGES)) {
    assert.match(url, /^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
  }
});

test("bekreftelse krever DEMO_MODE=true eller SEED_DEMO_CONFIRM", () => {
  assert.equal(seedConfirmationOk({}), false);
  assert.equal(seedConfirmationOk({ DEMO_MODE: "false" }), false);
  assert.equal(seedConfirmationOk({ SEED_DEMO_CONFIRM: "0" }), false);
  assert.equal(seedConfirmationOk({ SEED_DEMO_CONFIRM: "nei" }), false);
  assert.equal(seedConfirmationOk({ DEMO_MODE: "true" }), true);
  assert.equal(seedConfirmationOk({ DEMO_MODE: "1" }), true);
  assert.equal(seedConfirmationOk({ SEED_DEMO_CONFIRM: "ja" }), true);
  assert.equal(seedConfirmationOk({ SEED_DEMO_CONFIRM: "yes" }), true);
});

test("databasevakten slipper bare til fsm_demo uten overstyring", () => {
  const demoUrl = "postgresql://user:pass@localhost:5432/fsm_demo?schema=public";
  const devUrl = "postgresql://user:pass@localhost:5432/fsm_dev";
  assert.equal(demoDatabaseName(demoUrl), "fsm_demo");
  assert.equal(demoDatabaseName(devUrl), "fsm_dev");
  assert.equal(demoDatabaseName("not a url"), "");
  assert.equal(databaseTargetAllowed(demoUrl, false), true);
  assert.equal(databaseTargetAllowed(devUrl, false), false);
  assert.equal(databaseTargetAllowed(devUrl, true), true);
});


test("seedAuditHash er identisk med audit-chain for samme rad", () => {
  const entry = {
    entityType: "WorkOrder",
    entityId: "demo-wo-1",
    action: "Technician locked report",
    userName: "Demo Technician",
    actorId: "user-1",
    departmentId: "dep-1",
    metadata: { nested: { b: 2, a: [1, "x"] } },
    createdAt: new Date("2026-12-17T10:00:00.000Z"),
  };
  assert.equal(seedAuditHash(entry, null), computeAuditHash(entry, null));
  const first = seedAuditHash(entry, null);
  assert.equal(seedAuditHash(entry, first), computeAuditHash(entry, first));
});
