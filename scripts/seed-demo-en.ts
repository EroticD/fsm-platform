#!/usr/bin/env node
/**
 * Komplett engelsk demoseed for det offentlige demomiljøet (test.eqal.no).
 *
 * Skriptet fyller en tom demodatabase (etter `migrate deploy`) med et rikt,
 * engelsk datasett for alle moduler som vises i UI-et: avdeling, roller,
 * demo-brukere, kunder med kontakter og kundesteder, utstyr, maler,
 * rapporter, oppdrag med visiter, serviceavtaler/SLA, tilbud, fakturaer,
 * lager, utlegg, bookinger, meldinger, varsler og innstillinger.
 *
 * Sikkerhet:
 *   - Krever DEMO_MODE=true (demomiljøet) eller en eksplisitt
 *     SEED_DEMO_CONFIRM-verdi.
 *   - Nekter å kjøre mot annen database enn `fsm_demo` med mindre
 *     ALLOW_DEMO_SEED=1 er satt bevisst.
 *   - NODE_ENV=production blokkeres ikke, fordi test.eqal.no kjører
 *     produksjonsbygg mot demobasen. Databasevakten er den samme.
 *
 * Idempotens:
 *   - Alle rader har faste demo-id-er og skrives med upsert.
 *   - Ingenting slettes, og rader utenfor demosettet røres ikke.
 *   - Datoer, visiter, målinger og fakturaer er relative til dagens dato
 *     (Europe/Oslo), slik at demoen alltid ser levende ut.
 *
 * Kjøring:
 *   DEMO_MODE=true npm run seed:demo:en
 *   # eller:
 *   SEED_DEMO_CONFIRM=ja npm run seed:demo:en
 *   # mot annen database enn fsm_demo (bare hvis du vet hva du gjør):
 *   ALLOW_DEMO_SEED=1 SEED_DEMO_CONFIRM=ja npm run seed:demo:en
 */
// Lokal kjøring kan laste .env; i runtime-imaget finnes ikke dotenv, og
// oppsettet kommer da fra miljøvariablene containeren får.
try {
  await import("dotenv/config");
} catch {
  // dotenv er valgfritt.
}
import fs from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  DEMO_EN_IMAGES,
  buildSimplePdf,
  compactDate,
  dateOnlyString,
  databaseTargetAllowed,
  lineAmounts,
  osloDateOnly,
  osloDateTime,
  roundOre,
  seedAuditHash,
  seedConfirmationOk,
  sumLineAmounts,
} from "./lib/seed-demo-en-helpers";
import { SEED_DEMO_EN_HMS_TEMPLATES } from "./lib/seed-demo-en-hms";

function refuse(message: string): never {
  console.error(`✖ ${message}`);
  process.exit(1);
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  refuse("DATABASE_URL må være satt for å kjøre den engelske demo-seeden.");
}

if (!seedConfirmationOk(process.env)) {
  console.error(
    "✖ Den engelske demo-seeden skriver demodata og krever bekreftelse.",
  );
  console.error("  Sett DEMO_MODE=true (demomiljøet) eller SEED_DEMO_CONFIRM=ja:");
  console.error("    DEMO_MODE=true npm run seed:demo:en");
  process.exit(1);
}

const allowAnyDatabase = process.env.ALLOW_DEMO_SEED === "1";
if (!databaseTargetAllowed(connectionString, allowAnyDatabase)) {
  refuse(
    "Demo-seeden nekter å kjøre: DATABASE_URL peker ikke på databasen fsm_demo.\n" +
      "  Sett ALLOW_DEMO_SEED=1 bare hvis du virkelig vet hva du gjør.",
  );
}

const url = new URL(connectionString);
const schema = url.searchParams.get("schema") ?? undefined;
url.searchParams.delete("schema");
const databaseLabel = `${url.pathname.replace(/^\//, "") || "ukjent database"}@${url.host}`;

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url.toString() }, { schema }),
});

/* -------------------------------------------------------------------------- */
/* Typer og faste id-er                                                       */
/* -------------------------------------------------------------------------- */

type WorkStatusValue =
  | "PLANNED"
  | "IN_PROGRESS"
  | "WAITING"
  | "COMPLETED"
  | "PENDING"
  | "CANCELLED"
  | "OPEN";
type VisitStatusValue = "PLANNED" | "ASSIGNED" | "EN_ROUTE" | "ON_SITE" | "DONE" | "CANCELLED";
type TemplateCategoryValue = "SERVICE" | "HMS";
type HmsFormTypeValue =
  | "GENERAL"
  | "SJA"
  | "HOT_WORK"
  | "INTERNAL_CONTROL"
  | "DEVIATION"
  | "SAFETY_ROUND"
  | "WRITTEN_INSTRUCTION";

const NOW = new Date();
const TODAY = osloDateOnly(0, NOW);
const TODAY_COMPACT = compactDate(TODAY);
const day = (offset: number) => osloDateOnly(offset, NOW);
const at = (offset: number, hour: number, minute = 0) =>
  osloDateTime(offset, hour, minute, NOW);
const minutesFromNow = (minutes: number) =>
  new Date(NOW.getTime() + minutes * 60_000);

const ID = {
  department: "demo-en-department-main",
  roles: { admin: "ADMIN", office: "OFFICE", technician: "TECHNICIAN", user: "USER", customer: "CUSTOMER" },
  users: {
    admin: "demo-en-user-admin",
    office: "demo-en-user-office",
    technician: "demo-en-user-technician",
    customer: "demo-en-user-customer",
  },
  customers: {
    northwind: "demo-en-customer-northwind",
    brightgate: "demo-en-customer-brightgate",
    harbour: "demo-en-customer-harbour",
    meadowbrook: "demo-en-customer-meadowbrook",
  },
  sites: {
    northwindHead: "demo-en-site-northwind-head-office",
    northwindRiverside: "demo-en-site-northwind-riverside",
    brightgateHouse: "demo-en-site-brightgate-house",
    brightgatePlaza: "demo-en-site-brightgate-plaza",
    harbourPoint: "demo-en-site-harbour-point",
    meadowbrookHouse: "demo-en-site-meadowbrook-house",
  },
  contacts: {
    alex: "demo-en-contact-alex-morgan",
    priya: "demo-en-contact-priya-shah",
    daniel: "demo-en-contact-daniel-whitfield",
    chloe: "demo-en-contact-chloe-bennett",
    marcus: "demo-en-contact-marcus-reid",
    elena: "demo-en-contact-elena-rossi",
    grace: "demo-en-contact-grace-turner",
  },
  categories: {
    doors: "demo-en-cat-doors-access",
    gates: "demo-en-cat-gate-operators",
    autoDoors: "demo-en-cat-automatic-doors",
    shutters: "demo-en-cat-roller-shutters",
    building: "demo-en-cat-building-services",
    hvac: "demo-en-cat-hvac",
    pumps: "demo-en-cat-pumps",
  },
  products: {
    gateOperator: "demo-en-product-gate-operator",
    slidingDoor: "demo-en-product-sliding-door",
    boosterPump: "demo-en-product-booster-pump",
    airHandling: "demo-en-product-air-handling",
    rollerShutter: "demo-en-product-roller-shutter",
    circulationPump: "demo-en-product-circulation-pump",
    carParkBarrier: "demo-en-product-car-park-barrier",
    entranceDoor: "demo-en-product-entrance-door",
  },
  templates: {
    doorService: "demo-en-template-door-gate-service",
    hvacService: "demo-en-template-hvac-quarterly-service",
    safetyRound: "demo-en-template-hse-safety-round",
  },
  contracts: {
    northwind: "demo-en-contract-northwind-gates",
    brightgate: "demo-en-contract-brightgate-hvac",
  },
  sla: {
    standard: "demo-en-sla-standard-4h",
    premium: "demo-en-sla-premium-2h",
  },
  priceList: "demo-en-pricelist-standard",
  workOrders: {
    fireDoorInspection: "demo-en-wo-0001-fire-door-inspection",
    plannedGateService: "demo-en-wo-0002-planned-gate-service",
    barrierEmergency: "demo-en-wo-0003-barrier-emergency",
    slidingDoorService: "demo-en-wo-0004-sliding-door-service",
    hvacQuarterly: "demo-en-wo-0005-hvac-quarterly",
    doorCloserService: "demo-en-wo-0006-door-closer-service",
    cancelledShutter: "demo-en-wo-0007-cancelled-shutter",
    gateMotorReplacement: "demo-en-wo-0008-gate-motor-replacement",
    pumpLeakInspection: "demo-en-wo-0009-pump-leak-inspection",
    safetyRound: "demo-en-wo-0010-safety-round",
    shutterInspection: "demo-en-wo-0011-shutter-inspection",
    bookingRequest: "demo-en-wo-0012-booking-request",
    morningDoorSensor: "demo-en-wo-0013-morning-door-sensor",
  },
  visits: {
    plannedGateService: "demo-en-visit-0002-planned-gate",
    barrierEmergency: "demo-en-visit-0003-barrier-on-site",
    slidingDoorService: "demo-en-visit-0004-sliding-door-en-route",
    hvacQuarterly: "demo-en-visit-0005-hvac-done",
    doorCloserService: "demo-en-visit-0006-door-closer-done",
    cancelledShutter: "demo-en-visit-0007-cancelled",
    gateMotorReplacement: "demo-en-visit-0008-gate-motor-planned",
    safetyRound: "demo-en-visit-0010-safety-round-planned",
    shutterInspection: "demo-en-visit-0011-shutter-done",
    morningDoorSensor: "demo-en-visit-0013-morning-door-sensor-done",
  },
  reports: {
    doorCloser: "demo-en-report-0006-door-closer",
    hvac: "demo-en-report-0005-hvac",
  },
  quotes: {
    gateMotor: "demo-en-quote-gate-motor",
    barrierBoard: "demo-en-quote-barrier-board",
    shutterPackage: "demo-en-quote-shutter-package",
  },
  invoices: {
    doorCloser: "demo-en-invoice-door-closer",
    hvac: "demo-en-invoice-hvac",
    shutterInspection: "demo-en-invoice-shutter-inspection",
  },
  locations: {
    warehouse: "demo-en-location-main-warehouse",
    van: "demo-en-location-service-van-1",
  },
  items: {
    gateMotor: "demo-en-item-gate-motor",
    doorCloser: "demo-en-item-door-closer",
    safetyEdge: "demo-en-item-safety-edge",
    rollerKit: "demo-en-item-roller-kit",
    hvacFilter: "demo-en-item-hvac-filter",
    barrierBoard: "demo-en-item-barrier-board",
  },
} as const;

const ROLE_PERMISSIONS = {
  ADMIN: [
    "workorders.view",
    "workorders.create",
    "workorders.update",
    "workorders.edit",
    "workorders.assign",
    "customers.view",
    "customers.manage",
    "equipment.view",
    "equipment.manage",
    "reports.view",
    "reports.write",
    "documents.view",
    "documents.manage",
    "templates.view",
    "templates.manage",
    "users.view",
    "users.manage",
    "settings.manage",
    "audit.view",
  ],
  OFFICE: [
    "workorders.view",
    "workorders.create",
    "workorders.update",
    "workorders.edit",
    "workorders.assign",
    "customers.view",
    "customers.manage",
    "equipment.view",
    "equipment.manage",
    "reports.view",
    "reports.write",
    "documents.view",
    "documents.manage",
    "templates.view",
    "templates.manage",
    "users.view",
    "users.manage",
    "settings.manage",
  ],
  TECHNICIAN: [
    "workorders.view",
    "workorders.create",
    "workorders.update",
    "customers.view",
    "equipment.view",
    "reports.view",
    "reports.write",
    "documents.view",
    "templates.view",
  ],
  USER: [],
  CUSTOMER: [],
} as const;

const ROLES = [
  {
    key: ID.roles.admin,
    label: "Administrator",
    description: "Full access, including deletion, user administration and the audit log.",
    permissions: [...ROLE_PERMISSIONS.ADMIN],
  },
  {
    key: ID.roles.office,
    label: "Office",
    description: "Customers, equipment, work orders, templates and staff in own department.",
    permissions: [...ROLE_PERMISSIONS.OFFICE],
  },
  {
    key: ID.roles.technician,
    label: "Technician",
    description: "Field portal with work orders, customers, equipment, reports and documents in own department.",
    permissions: [...ROLE_PERMISSIONS.TECHNICIAN],
  },
  {
    key: ID.roles.user,
    label: "Standard",
    description: "No access by default. Permissions can be granted per user.",
    permissions: [],
  },
  {
    key: ID.roles.customer,
    label: "Customer Portal",
    description: "Customer portal user. Sees only own customer data, regardless of internal permissions.",
    permissions: [],
  },
] as const;

const SERVICE_FIELDS = [
  { id: "site_condition", type: "TEXT", label: "Site condition", required: true },
  { id: "meter_reading", type: "NUMBER", label: "Meter reading (cycles)", required: true },
  { id: "safety_test", type: "CHECKBOX", label: "Safety edge and emergency stop tested", required: true },
  {
    id: "overall_condition",
    type: "STATUS",
    label: "Overall condition",
    required: true,
    options: ["OK", "Follow-up required", "Replace"],
    commentOptions: ["Follow-up required", "Replace"],
  },
  { id: "work_performed", type: "TEXTAREA", label: "Work performed", required: true },
  { id: "site_photo", type: "IMAGE", label: "Site photo", required: false },
  { id: "technician_signoff", type: "SIGNATURE", label: "Technician sign-off", required: false },
  { id: "customer_signoff", type: "SIGNATURE", label: "Customer sign-off", required: false },
];

const HVAC_FIELDS = [
  {
    id: "filter_type",
    type: "SELECT",
    label: "Filter type",
    required: true,
    options: ["G4 panel", "F7 bag", "HEPA"],
  },
  { id: "operating_hours", type: "NUMBER", label: "Operating hours (meter)", required: true },
  { id: "belts_checked", type: "CHECKBOX", label: "Drive belts and pulleys checked", required: true },
  {
    id: "overall_status",
    type: "STATUS",
    label: "Overall condition",
    required: true,
    options: ["OK", "Follow-up required", "Replace"],
    commentOptions: ["Follow-up required", "Replace"],
  },
  { id: "findings", type: "TEXTAREA", label: "Findings and follow-up", required: true },
  { id: "site_photo", type: "IMAGE", label: "Site photo", required: false },
  { id: "technician_signoff", type: "SIGNATURE", label: "Technician sign-off", required: false },
];

const SAFETY_ROUND_FIELDS = [
  { id: "area", type: "TEXT", label: "Area inspected", required: true },
  { id: "inspection_date", type: "DATE", label: "Inspection date", required: true },
  { id: "hazards_reported", type: "CHECKBOX", label: "Hazards identified and reported", required: false },
  { id: "findings", type: "TEXTAREA", label: "Findings", required: false },
  { id: "evidence_photo", type: "IMAGE", label: "Photo evidence", required: false },
  { id: "signed_by", type: "SIGNATURE", label: "Signed by", required: true },
];

const MODULE_KEYS = [
  "core",
  "calendar",
  "reports",
  "equipment",
  "contracts",
  "portal",
  "booking",
  "documents",
  "sms",
  "map",
  "tracking",
  "reviews",
  "transfer",
  "auditExport",
  "api",
  "sso",
  "offline",
  "quotes",
  "invoicing",
  "inventory",
  "fieldExpenses",
  "bi",
];

/* -------------------------------------------------------------------------- */
/* Hjelpere                                                                   */
/* -------------------------------------------------------------------------- */

type DemoUserSpec = {
  id: string;
  email: string;
  name: string;
  role: string;
  departmentId: string | null;
  customerId?: string | null;
  contactId?: string | null;
};

async function ensureDemoUser(spec: DemoUserSpec, passwordHash: string) {
  const existing =
    (await prisma.user.findUnique({ where: { id: spec.id } })) ??
    (await prisma.user.findUnique({ where: { email: spec.email } }));
  const data = {
    name: spec.name,
    email: spec.email,
    role: spec.role,
    password: passwordHash,
    isActive: true,
    emailVerified: existing?.emailVerified ?? new Date(),
    isTwoFactorEnabled: false,
    twoFactorSecret: null,
    twoFactorSetupStartedAt: null,
    locale: "en",
    departmentId: spec.departmentId,
    customerId: spec.customerId ?? null,
    contactId: spec.contactId ?? null,
    permissions: [] as string[],
    permissionsCustomized: false,
  };
  if (existing) {
    return prisma.user.update({ where: { id: existing.id }, data });
  }
  return prisma.user.create({ data: { id: spec.id, ...data } });
}

type LineSpec = {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
};

type PreparedLine = LineSpec & {
  sortOrder: number;
  lineTotal: string;
  lineVat: string;
};

function prepareLines(specs: readonly LineSpec[], vatRate = 25): PreparedLine[] {
  return specs.map((line, index) => ({
    ...line,
    sortOrder: index,
    ...lineAmounts(line.quantity, line.unitPrice, vatRate),
  }));
}

function uploadDirectory() {
  return process.env.UPLOAD_DIR
    ? path.resolve(process.env.UPLOAD_DIR)
    : path.join(process.cwd(), "uploads");
}

/* -------------------------------------------------------------------------- */
/* Seed                                                                       */
/* -------------------------------------------------------------------------- */

async function main() {
  console.log(`→ English demo seed against ${databaseLabel}.`);
  console.log("  Only demo rows with fixed ids are written. Nothing is deleted.");

  /* --- 1. Roller --------------------------------------------------------- */
  for (const role of ROLES) {
    await prisma.role.upsert({
      where: { key: role.key },
      update: {
        label: role.label,
        description: role.description,
        permissions: [...role.permissions],
        isSystem: true,
      },
      create: {
        key: role.key,
        label: role.label,
        description: role.description,
        permissions: [...role.permissions],
        isSystem: true,
      },
    });
  }

  /* --- 2. Avdeling, åpningstider, territorium og kapasitet -------------- */
  const departmentData = {
    name: "Main Department",
    description: "Default department for the public demo environment.",
    isActive: true,
    isDefault: true,
    trackingEnabled: false,
    phone: "+44 20 7946 0000",
    email: "hello@eqal-demo.example.com",
    address: "1 Demo Square",
    city: "London",
    postalCode: "EC1A 1BB",
  };
  // Migrasjonene kan ha laget en standardavdeling fra før (Hovedavdeling).
  // Gjenbruk den og gjør den engelsk, i stedet for å kollidere med unik
  // standardavdeling/isDefault.
  const existingDepartment =
    (await prisma.department.findUnique({
      where: { name: departmentData.name },
    })) ??
    (await prisma.department.findFirst({
      where: { isDefault: true },
    }));
  const department = existingDepartment
    ? await prisma.department.update({
        where: { id: existingDepartment.id },
        data: departmentData,
      })
    : await prisma.department.create({
        data: { id: ID.department, ...departmentData },
      });

  for (let weekday = 0; weekday < 7; weekday += 1) {
    const open = weekday <= 4;
    const isSaturday = weekday === 5;
    if (!open && !isSaturday) continue;
    await prisma.businessHours.upsert({
      where: { id: `demo-en-hours-${weekday}` },
      update: {
        departmentId: department.id,
        weekday,
        openMinute: isSaturday ? 9 * 60 : 8 * 60,
        closeMinute: isSaturday ? 13 * 60 : 16 * 60 + 30,
      },
      create: {
        id: `demo-en-hours-${weekday}`,
        departmentId: department.id,
        weekday,
        openMinute: isSaturday ? 9 * 60 : 8 * 60,
        closeMinute: isSaturday ? 13 * 60 : 16 * 60 + 30,
      },
    });
  }

  await prisma.territory.upsert({
    where: { id: "demo-en-territory-central-london" },
    update: {
      name: "Central London",
      departmentId: department.id,
      postalPrefixes: ["EC", "WC", "SE", "SW", "E", "N"],
      municipalityCodes: [],
      radiusKm: 30,
      centerLat: 51.5074,
      centerLng: -0.1278,
      isActive: true,
    },
    create: {
      id: "demo-en-territory-central-london",
      name: "Central London",
      departmentId: department.id,
      postalPrefixes: ["EC", "WC", "SE", "SW", "E", "N"],
      municipalityCodes: [],
      radiusKm: 30,
      centerLat: 51.5074,
      centerLng: -0.1278,
      isActive: true,
    },
  });

  await prisma.assignmentPolicy.upsert({
    where: { id: "demo-en-assignment-policy" },
    update: {
      departmentId: department.id,
      mode: "SKILLS",
      weights: {
        skills: 0.4,
        distance: 0.2,
        travel: 0.1,
        free: 0.15,
        sla: 0.1,
        load: 0.05,
      },
      isActive: true,
    },
    create: {
      id: "demo-en-assignment-policy",
      departmentId: department.id,
      mode: "SKILLS",
      weights: {
        skills: 0.4,
        distance: 0.2,
        travel: 0.1,
        free: 0.15,
        sla: 0.1,
        load: 0.05,
      },
      isActive: true,
    },
  });

  for (const key of MODULE_KEYS) {
    await prisma.moduleState.upsert({
      where: { key },
      update: { enabled: true },
      create: { key, enabled: true },
    });
  }

  /* --- 3. Brukere -------------------------------------------------------- */
  // Fast bcrypt-hash for "Demo1234!" (kostnad 10). Hardkodet fordi runtime-
  // imaget ikke har bcryptjs, og alle demokontoene har samme offentlige passord.
  const passwordHash =
    "$2b$10$j9KP/Pt9pdgpJBaTpmoUPeNov256c8SIyqrLlGcJXHA1xi4MHQ.nq";

  const admin = await ensureDemoUser(
    {
      id: ID.users.admin,
      email: "admin@demo.eqal.no",
      name: "Demo Admin",
      role: ID.roles.admin,
      departmentId: department.id,
    },
    passwordHash,
  );
  const office = await ensureDemoUser(
    {
      id: ID.users.office,
      email: "office@demo.eqal.no",
      name: "Demo Office",
      role: ID.roles.office,
      departmentId: department.id,
    },
    passwordHash,
  );
  const technician = await ensureDemoUser(
    {
      id: ID.users.technician,
      email: "tech@demo.eqal.no",
      name: "Demo Technician",
      role: ID.roles.technician,
      departmentId: department.id,
    },
    passwordHash,
  );

  await prisma.capacityPlan.upsert({
    where: { id: "demo-en-capacity-technician-today" },
    update: {
      departmentId: department.id,
      date: day(0),
      technicianId: technician.id,
      capacityMinutes: 480,
    },
    create: {
      id: "demo-en-capacity-technician-today",
      departmentId: department.id,
      date: day(0),
      technicianId: technician.id,
      capacityMinutes: 480,
    },
  });

  /* --- 4. Kunder, kundesteder og kontakter ------------------------------- */
  const customers = [
    {
      id: ID.customers.northwind,
      name: "Northwind Facilities Ltd",
      customerNumber: "DEMO-1001",
      orgNumber: null,
      brandColor: "#1d4ed8",
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      phone: "+44 20 7946 0101",
      email: "facilities@northwind-demo.example.com",
      notes:
        "Multi-site facilities operator. Key account for gates, doors and loading areas.",
    },
    {
      id: ID.customers.brightgate,
      name: "Brightgate Property Group",
      customerNumber: "DEMO-1002",
      orgNumber: null,
      brandColor: "#0f766e",
      address: "48 Bishopsgate",
      postalCode: "EC2N 4AH",
      city: "London",
      phone: "+44 20 7946 0202",
      email: "operations@brightgate-demo.example.com",
      notes: "Commercial property portfolio with six managed buildings in central London.",
    },
    {
      id: ID.customers.harbour,
      name: "Harbour Point Retail",
      customerNumber: "DEMO-1003",
      orgNumber: null,
      brandColor: "#7c3aed",
      address: "9 Harbour Exchange Square",
      postalCode: "E14 9GE",
      city: "London",
      phone: "+44 20 7946 0303",
      email: "store.support@harbourpoint-demo.example.com",
      notes: "Retail centre with 24/7 loading bay access and public entrance doors.",
    },
    {
      id: ID.customers.meadowbrook,
      name: "Meadowbrook Care Homes",
      customerNumber: "DEMO-1004",
      orgNumber: null,
      brandColor: "#b45309",
      address: "22 Meadowbrook Road",
      postalCode: "SW6 5RT",
      city: "London",
      phone: "+44 20 7946 0404",
      email: "estates@meadowbrook-demo.example.com",
      notes: "Care homes – critical heating, hot water and circulation systems.",
    },
  ];

  const customerRows: Record<string, { id: string; name: string }> = {};
  for (const customer of customers) {
    const common = {
      ...customer,
      departmentId: department.id,
      responsibleTechnicianId: technician.id,
    };
    const row = await prisma.customer.upsert({
      where: { id: customer.id },
      update: common,
      create: common,
    });
    customerRows[customer.id] = row;
  }
  const northwind = customerRows[ID.customers.northwind];
  const brightgate = customerRows[ID.customers.brightgate];
  const harbour = customerRows[ID.customers.harbour];
  const meadowbrook = customerRows[ID.customers.meadowbrook];

  const sites = [
    {
      id: ID.sites.northwindHead,
      customerId: northwind.id,
      name: "Head Office",
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      isPrimary: true,
    },
    {
      id: ID.sites.northwindRiverside,
      customerId: northwind.id,
      name: "Riverside Warehouse",
      address: "86 Riverside Way",
      postalCode: "SE1 2QY",
      city: "London",
      latitude: 51.5045,
      longitude: -0.0865,
      isPrimary: false,
    },
    {
      id: ID.sites.brightgateHouse,
      customerId: brightgate.id,
      name: "Brightgate House",
      address: "48 Bishopsgate",
      postalCode: "EC2N 4AH",
      city: "London",
      latitude: 51.5155,
      longitude: -0.0814,
      isPrimary: true,
    },
    {
      id: ID.sites.brightgatePlaza,
      customerId: brightgate.id,
      name: "Canary Wharf Plaza",
      address: "15 Bank Street",
      postalCode: "E14 5JP",
      city: "London",
      latitude: 51.5054,
      longitude: -0.0235,
      isPrimary: false,
    },
    {
      id: ID.sites.harbourPoint,
      customerId: harbour.id,
      name: "Harbour Point Retail Centre",
      address: "9 Harbour Exchange Square",
      postalCode: "E14 9GE",
      city: "London",
      latitude: 51.5019,
      longitude: -0.0195,
      isPrimary: true,
    },
    {
      id: ID.sites.meadowbrookHouse,
      customerId: meadowbrook.id,
      name: "Meadowbrook House",
      address: "22 Meadowbrook Road",
      postalCode: "SW6 5RT",
      city: "London",
      latitude: 51.4807,
      longitude: -0.2003,
      isPrimary: true,
    },
  ];
  for (const site of sites) {
    await prisma.customerSite.upsert({
      where: { id: site.id },
      update: { ...site, customerId: site.customerId },
      create: { ...site },
    });
  }

  const contacts = [
    {
      id: ID.contacts.alex,
      customerId: northwind.id,
      name: "Alex Morgan",
      email: "alex.morgan@northwind-demo.example.com",
      phone: "+44 20 7946 0111",
      role: "Facilities Manager",
    },
    {
      id: ID.contacts.priya,
      customerId: northwind.id,
      name: "Priya Shah",
      email: "priya.shah@northwind-demo.example.com",
      phone: "+44 20 7946 0122",
      role: "Operations Director",
    },
    {
      id: ID.contacts.daniel,
      customerId: brightgate.id,
      name: "Daniel Whitfield",
      email: "daniel.whitfield@brightgate-demo.example.com",
      phone: "+44 20 7946 0211",
      role: "Property Manager",
    },
    {
      id: ID.contacts.chloe,
      customerId: brightgate.id,
      name: "Chloe Bennett",
      email: "chloe.bennett@brightgate-demo.example.com",
      phone: "+44 20 7946 0212",
      role: "Building Services Coordinator",
    },
    {
      id: ID.contacts.marcus,
      customerId: harbour.id,
      name: "Marcus Reid",
      email: "marcus.reid@harbourpoint-demo.example.com",
      phone: "+44 20 7946 0311",
      role: "Centre Manager",
    },
    {
      id: ID.contacts.elena,
      customerId: harbour.id,
      name: "Elena Rossi",
      email: "elena.rossi@harbourpoint-demo.example.com",
      phone: "+44 20 7946 0312",
      role: "Facilities Administrator",
    },
    {
      id: ID.contacts.grace,
      customerId: meadowbrook.id,
      name: "Grace Turner",
      email: "grace.turner@meadowbrook-demo.example.com",
      phone: "+44 20 7946 0411",
      role: "Estates Manager",
    },
  ];
  for (const contact of contacts) {
    await prisma.contact.upsert({
      where: { id: contact.id },
      update: { ...contact, locale: "en" },
      create: { ...contact, locale: "en" },
    });
  }

  const alex = { id: ID.contacts.alex, name: "Alex Morgan" };
  const priya = { id: ID.contacts.priya, name: "Priya Shah" };
  const daniel = { id: ID.contacts.daniel, name: "Daniel Whitfield" };
  const marcus = { id: ID.contacts.marcus, name: "Marcus Reid" };
  const grace = { id: ID.contacts.grace, name: "Grace Turner" };

  const customerUser = await ensureDemoUser(
    {
      id: ID.users.customer,
      email: "customer@demo.eqal.no",
      name: "Demo Customer",
      role: ID.roles.customer,
      departmentId: null,
      customerId: northwind.id,
      contactId: alex.id,
    },
    passwordHash,
  );

  /* --- 5. Kategorier, utstyr og målinger --------------------------------- */
  const categories = [
    { id: ID.categories.doors, name: "Doors & Access", parentId: null },
    { id: ID.categories.gates, name: "Gate Operators", parentId: ID.categories.doors },
    { id: ID.categories.autoDoors, name: "Automatic Doors", parentId: ID.categories.doors },
    { id: ID.categories.shutters, name: "Roller Shutters", parentId: ID.categories.doors },
    { id: ID.categories.building, name: "Building Services", parentId: null },
    { id: ID.categories.hvac, name: "HVAC", parentId: ID.categories.building },
    { id: ID.categories.pumps, name: "Pumps", parentId: ID.categories.building },
  ];
  for (const category of categories) {
    await prisma.equipmentCategory.upsert({
      where: { id: category.id },
      update: category,
      create: category,
    });
  }

  const products = [
    {
      id: ID.products.gateOperator,
      model: "Gate Operator GO-400",
      serialNumber: "NW-GO-4001",
      location: "Main Entrance",
      customerId: northwind.id,
      siteId: ID.sites.northwindHead,
      categoryId: ID.categories.gates,
      status: "ACTIVE" as const,
      criticality: 1,
      meterUnit: "cycles",
      installDate: day(-420),
      warrantyUntil: day(310),
      qrToken: "demo-en-qr-go400-0001",
    },
    {
      id: ID.products.slidingDoor,
      model: "Automatic Sliding Door SD-200",
      serialNumber: "NW-SD-2001",
      location: "Main Reception",
      customerId: northwind.id,
      siteId: ID.sites.northwindHead,
      categoryId: ID.categories.autoDoors,
      status: "ACTIVE" as const,
      criticality: 2,
      meterUnit: "cycles",
      installDate: day(-260),
      warrantyUntil: day(470),
      qrToken: "demo-en-qr-sd200-0002",
    },
    {
      id: ID.products.boosterPump,
      model: "Pressure Booster Pump PB-75",
      serialNumber: "NW-PB-7501",
      location: "Plant Room",
      customerId: northwind.id,
      siteId: ID.sites.northwindRiverside,
      categoryId: ID.categories.pumps,
      status: "OUT_OF_SERVICE" as const,
      criticality: 1,
      meterUnit: "hours",
      installDate: day(-700),
      warrantyUntil: day(20),
      qrToken: "demo-en-qr-pb750-0003",
    },
    {
      id: ID.products.airHandling,
      model: "Rooftop Air Handling Unit AHU-12",
      serialNumber: "BG-AHU-1201",
      location: "Roof Plant",
      customerId: brightgate.id,
      siteId: ID.sites.brightgateHouse,
      categoryId: ID.categories.hvac,
      status: "ACTIVE" as const,
      criticality: 2,
      meterUnit: "hours",
      installDate: day(-900),
      warrantyUntil: day(150),
      qrToken: "demo-en-qr-ahu12-0004",
    },
    {
      id: ID.products.rollerShutter,
      model: "Roller Shutter RS-30",
      serialNumber: "HP-RS-3001",
      location: "Loading Bay",
      customerId: harbour.id,
      siteId: ID.sites.harbourPoint,
      categoryId: ID.categories.shutters,
      status: "ACTIVE" as const,
      criticality: 2,
      meterUnit: "cycles",
      installDate: day(-350),
      warrantyUntil: day(30),
      qrToken: "demo-en-qr-rs30-0005",
    },
    {
      id: ID.products.circulationPump,
      model: "Hot Water Circulation Pump CP-15",
      serialNumber: "MB-CP-1501",
      location: "Plant Room",
      customerId: meadowbrook.id,
      siteId: ID.sites.meadowbrookHouse,
      categoryId: ID.categories.pumps,
      status: "ACTIVE" as const,
      criticality: 1,
      meterUnit: "hours",
      installDate: day(-500),
      warrantyUntil: day(200),
      qrToken: "demo-en-qr-cp15-0006",
    },
    {
      id: ID.products.carParkBarrier,
      model: "Car Park Barrier BP-20",
      serialNumber: "BG-BP-2001",
      location: "Car Park Entrance",
      customerId: brightgate.id,
      siteId: ID.sites.brightgatePlaza,
      categoryId: ID.categories.gates,
      status: "ACTIVE" as const,
      criticality: 1,
      meterUnit: "cycles",
      installDate: day(-280),
      warrantyUntil: day(400),
      qrToken: "demo-en-qr-bp20-0007",
    },
    {
      id: ID.products.entranceDoor,
      model: "Automatic Entrance Door AD-150",
      serialNumber: "HP-AD-1501",
      location: "Main Entrance",
      customerId: harbour.id,
      siteId: ID.sites.harbourPoint,
      categoryId: ID.categories.autoDoors,
      status: "ACTIVE" as const,
      criticality: 2,
      meterUnit: "cycles",
      installDate: day(-390),
      warrantyUntil: day(60),
      qrToken: "demo-en-qr-ad150-0008",
    },
  ];
  for (const product of products) {
    await prisma.product.upsert({
      where: { id: product.id },
      update: { ...product, parentId: null },
      create: { ...product, parentId: null },
    });
  }


  /* --- 6. Maler ---------------------------------------------------------- */
  const templates = [
    {
      id: ID.templates.doorService,
      title: "Door & Gate Service Checklist",
      reportName: "Service Report – Doors & Gates",
      description:
        "Standard checklist for service, adjustment and safety testing of automatic gates and doors.",
      category: "SERVICE" as TemplateCategoryValue,
      hmsType: null as HmsFormTypeValue | null,
      requiresUnits: true,
      fields: SERVICE_FIELDS,
    },
    {
      id: ID.templates.hvacService,
      title: "HVAC Quarterly Service Checklist",
      reportName: "Service Report – HVAC",
      description:
        "Quarterly service of air handling units: filters, belts, bearings and operating hours.",
      category: "SERVICE" as TemplateCategoryValue,
      hmsType: null as HmsFormTypeValue | null,
      requiresUnits: true,
      fields: HVAC_FIELDS,
    },
    {
      id: ID.templates.safetyRound,
      title: "HSE – Site Safety Round",
      reportName: "HSE Site Safety Round",
      description:
        "General safety round for workshops and customer sites, with photo evidence and sign-off.",
      category: "HMS" as TemplateCategoryValue,
      hmsType: "SAFETY_ROUND" as HmsFormTypeValue,
      requiresUnits: false,
      fields: SAFETY_ROUND_FIELDS,
    },
  ];
  for (const template of templates) {
    const data = {
      title: template.title,
      reportName: template.reportName,
      description: template.description,
      category: template.category,
      hmsType: template.hmsType,
      requiresUnits: template.requiresUnits,
      fieldsJson: JSON.stringify(template.fields),
    };
    await prisma.template.upsert({
      where: { id: template.id },
      update: data,
      create: { id: template.id, ...data },
    });
  }

  // Migrasjonen `hms_seed_templates` lager seks innebygde HMS-maler med norsk
  // innhold. Overskriv dem med engelske titler og felt, men behold samme id-er
  // og samme feltstruktur (field-id-er, typer og rekkefølge) slik at
  // eksisterende rapporter fortsatt finner igjen feltene sine.
  for (const template of SEED_DEMO_EN_HMS_TEMPLATES) {
    const data = {
      title: template.title,
      reportName: template.reportName,
      description: template.description,
      category: "HMS" as TemplateCategoryValue,
      hmsType: template.hmsType as HmsFormTypeValue,
      requiresUnits: false,
      fieldsJson: JSON.stringify(template.fields),
    };
    await prisma.template.upsert({
      where: { id: template.id },
      update: data,
      create: { id: template.id, ...data },
    });
  }

  /* --- 7. Vedlikeholdsplaner --------------------------------------------- */
  const maintenancePlans = [
    {
      id: "demo-en-plan-gate-annual",
      title: "Annual gate and door safety inspection",
      trigger: "CALENDAR" as const,
      intervalMonths: 12,
      meterInterval: null as string | null,
      leadDays: 14,
      nextDueDate: day(25),
      lastMeterValue: null as string | null,
      isActive: true,
      productId: ID.products.gateOperator,
      customerId: northwind.id,
      templateId: ID.templates.doorService,
    },
    {
      id: "demo-en-plan-hvac-quarterly",
      title: "Quarterly HVAC filter and belt service",
      trigger: "CALENDAR" as const,
      intervalMonths: 3,
      meterInterval: null as string | null,
      leadDays: 10,
      nextDueDate: day(12),
      lastMeterValue: null as string | null,
      isActive: true,
      productId: ID.products.airHandling,
      customerId: brightgate.id,
      templateId: ID.templates.hvacService,
    },
    {
      id: "demo-en-plan-gate-meter",
      title: "Gate operator 500-cycle lubrication",
      trigger: "METER" as const,
      intervalMonths: null as number | null,
      meterInterval: "500.00",
      leadDays: 7,
      nextDueDate: day(40),
      lastMeterValue: "148250.00",
      isActive: true,
      productId: ID.products.gateOperator,
      customerId: northwind.id,
      templateId: ID.templates.doorService,
    },
  ];
  for (const plan of maintenancePlans) {
    const data = {
      ...plan,
      departmentId: department.id,
    };
    await prisma.maintenancePlan.upsert({
      where: { id: plan.id },
      update: data,
      create: data,
    });
  }
  await prisma.maintenancePlanOccurrence.upsert({
    where: { id: "demo-en-plan-occurrence-gate" },
    update: {
      planId: "demo-en-plan-gate-annual",
      dueDate: day(25),
      status: "PENDING",
      workOrderId: null,
      meterValue: null,
    },
    create: {
      id: "demo-en-plan-occurrence-gate",
      planId: "demo-en-plan-gate-annual",
      dueDate: day(25),
      status: "PENDING",
      workOrderId: null,
      meterValue: null,
    },
  });
  await prisma.maintenancePlanOccurrence.upsert({
    where: { id: "demo-en-plan-occurrence-hvac" },
    update: {
      planId: "demo-en-plan-hvac-quarterly",
      dueDate: day(12),
      status: "PENDING",
      workOrderId: null,
      meterValue: null,
    },
    create: {
      id: "demo-en-plan-occurrence-hvac",
      planId: "demo-en-plan-hvac-quarterly",
      dueDate: day(12),
      status: "PENDING",
      workOrderId: null,
      meterValue: null,
    },
  });

  /* --- 8. Prisliste, SLA og avtaler -------------------------------------- */
  await prisma.priceList.upsert({
    where: { id: ID.priceList },
    update: { name: "Standard Service Rate Card", isActive: true },
    create: { id: ID.priceList, name: "Standard Service Rate Card", isActive: true },
  });
  const priceItems = [
    { id: "demo-en-price-labor", code: "LAB-001", label: "Service technician – hourly", unit: "hour", amount: "950.00" },
    { id: "demo-en-price-callout", code: "TRV-001", label: "Call-out fee – standard hours", unit: "call-out", amount: "750.00" },
    { id: "demo-en-price-gatemotor", code: "PART-GO400", label: "Gate motor GO-400M – replacement unit", unit: "each", amount: "4250.00" },
  ];
  for (const item of priceItems) {
    await prisma.priceListItem.upsert({
      where: { id: item.id },
      update: { priceListId: ID.priceList, ...item },
      create: { priceListId: ID.priceList, ...item },
    });
  }

  for (const policy of [
    {
      id: ID.sla.standard,
      name: "Standard 4-hour response",
      responseMinutes: 240,
      resolutionMinutes: 480,
      businessHoursOnly: true,
    },
    {
      id: ID.sla.premium,
      name: "Premium 2-hour response",
      responseMinutes: 120,
      resolutionMinutes: 240,
      businessHoursOnly: false,
    },
  ]) {
    const data = { ...policy, departmentId: department.id, isActive: true };
    await prisma.slaPolicy.upsert({
      where: { id: policy.id },
      update: data,
      create: data,
    });
  }

  const contractSpecs = [
    {
      id: ID.contracts.northwind,
      title: "Annual Gate & Door Service Agreement",
      contractNumber: "DEMO-AGR-1001",
      intervalMonths: 12,
      startDate: day(-300),
      endDate: day(65),
      nextServiceDate: day(25),
      status: "ACTIVE" as const,
      isActive: true,
      renewalMode: "AUTO" as const,
      noticeDays: 30,
      indexationPercent: "3.00",
      customerId: northwind.id,
      contactId: alex.id,
      templateId: ID.templates.doorService,
      slaPolicyId: ID.sla.standard,
      priceListId: ID.priceList,
    },
    {
      id: ID.contracts.brightgate,
      title: "Quarterly HVAC Maintenance Agreement",
      contractNumber: "DEMO-AGR-1002",
      intervalMonths: 3,
      startDate: day(-180),
      endDate: null as Date | null,
      nextServiceDate: day(12),
      status: "ACTIVE" as const,
      isActive: true,
      renewalMode: "MANUAL" as const,
      noticeDays: 30,
      indexationPercent: "2.50",
      customerId: brightgate.id,
      contactId: daniel.id,
      templateId: ID.templates.hvacService,
      slaPolicyId: ID.sla.premium,
      priceListId: ID.priceList,
    },
  ];
  for (const contract of contractSpecs) {
    const data = { ...contract, departmentId: department.id };
    await prisma.contract.upsert({
      where: { id: contract.id },
      update: data,
      create: data,
    });
  }

  const contractLines = [
    {
      id: "demo-en-contract-line-northwind-all",
      contractId: ID.contracts.northwind,
      productId: null as string | null,
      scope: "All gate and door systems – Head Office",
      visitsPerYear: 2,
      responseMinutes: 240,
      resolutionMinutes: 480,
    },
    {
      id: "demo-en-contract-line-northwind-gate",
      contractId: ID.contracts.northwind,
      productId: ID.products.gateOperator,
      scope: "Main entrance gate operator – annual overhaul",
      visitsPerYear: 1,
      responseMinutes: 240,
      resolutionMinutes: 480,
    },
    {
      id: "demo-en-contract-line-brightgate-ahu",
      contractId: ID.contracts.brightgate,
      productId: ID.products.airHandling,
      scope: "Rooftop AHU-12 and associated plant",
      visitsPerYear: 4,
      responseMinutes: 120,
      resolutionMinutes: 240,
    },
    {
      id: "demo-en-contract-line-brightgate-fans",
      contractId: ID.contracts.brightgate,
      productId: null as string | null,
      scope: "Car park ventilation fans",
      visitsPerYear: 4,
      responseMinutes: 120,
      resolutionMinutes: 240,
    },
  ];
  for (const line of contractLines) {
    await prisma.contractLine.upsert({
      where: { id: line.id },
      update: line,
      create: line,
    });
  }

  /* --- 9. Tags og kompetanse --------------------------------------------- */
  const tagService = await prisma.tag.upsert({
    where: { name: "Service" },
    update: { color: "#2563eb" },
    create: { id: "demo-en-tag-service", name: "Service", color: "#2563eb" },
  });
  const tagEmergency = await prisma.tag.upsert({
    where: { name: "Emergency" },
    update: { color: "#dc2626" },
    create: { id: "demo-en-tag-emergency", name: "Emergency", color: "#dc2626" },
  });
  const tagInspection = await prisma.tag.upsert({
    where: { name: "Inspection" },
    update: { color: "#16a34a" },
    create: { id: "demo-en-tag-inspection", name: "Inspection", color: "#16a34a" },
  });
  const tagPlanned = await prisma.tag.upsert({
    where: { name: "Planned" },
    update: { color: "#7c3aed" },
    create: { id: "demo-en-tag-planned", name: "Planned", color: "#7c3aed" },
  });

  const skills = [
    { id: "demo-en-skill-gates", key: "GATE_AUTOMATION", label: "Gate & Barrier Systems", category: "Access" },
    { id: "demo-en-skill-doors", key: "AUTOMATIC_DOORS", label: "Automatic Doors", category: "Access" },
    { id: "demo-en-skill-hvac", key: "HVAC_SERVICE", label: "HVAC Systems", category: "Building Services" },
    { id: "demo-en-skill-electrical", key: "ELECTRICAL_SAFETY", label: "Electrical Safety", category: "Compliance" },
  ];
  for (const skill of skills) {
    await prisma.skill.upsert({
      where: { id: skill.id },
      update: skill,
      create: skill,
    });
    await prisma.userSkill.upsert({
      where: { userId_skillId: { userId: technician.id, skillId: skill.id } },
      update: { level: 4 },
      create: { userId: technician.id, skillId: skill.id, level: 4 },
    });
  }

  /* --- 10. Oppdrag og visiter -------------------------------------------- */
  type WorkOrderSpec = {
    id: string;
    suffix: string;
    title: string;
    description: string;
    status: WorkStatusValue;
    customerId: string | null;
    contactId: string | null;
    siteId: string | null;
    productId: string | null;
    address: string | null;
    postalCode: string | null;
    city: string | null;
    latitude: number | null;
    longitude: number | null;
    scheduledFor: Date;
    scheduledTo: Date | null;
    technicianIds: string[];
    templateIds: string[];
    tagIds: string[];
    contractId: string | null;
    createdAtOffsetDays: number;
  };

  async function upsertWorkOrder(spec: WorkOrderSpec) {
    const reference = `O-${TODAY_COMPACT}-${spec.suffix}`;
    const common = {
      title: spec.title,
      reference,
      description: spec.description,
      address: spec.address,
      postalCode: spec.postalCode,
      city: spec.city,
      latitude: spec.latitude,
      longitude: spec.longitude,
      scheduledFor: spec.scheduledFor,
      scheduledTo: spec.scheduledTo,
      status: spec.status,
      creatorName: admin.name,
      departmentId: department.id,
      customerId: spec.customerId,
      siteId: spec.siteId,
      productId: spec.productId,
      contactId: spec.contactId,
      contractId: spec.contractId,
      createdAt: at(spec.createdAtOffsetDays, 9, 0),
    };
    return prisma.workOrder.upsert({
      where: { id: spec.id },
      update: {
        ...common,
        technicians: { set: spec.technicianIds.map((id) => ({ id })) },
        templates: { set: spec.templateIds.map((id) => ({ id })) },
        tags: { set: spec.tagIds.map((id) => ({ id })) },
      },
      create: {
        id: spec.id,
        ...common,
        technicians: { connect: spec.technicianIds.map((id) => ({ id })) },
        templates: { connect: spec.templateIds.map((id) => ({ id })) },
        tags: { connect: spec.tagIds.map((id) => ({ id })) },
      },
    });
  }

  const workOrderSpecs: WorkOrderSpec[] = [
    {
      id: ID.workOrders.fireDoorInspection,
      suffix: "DEMO0001",
      title: "Annual fire door inspection – Tower A",
      description:
        "Annual inspection of fire doors on floors 1–6 in Tower A. Check closers, seals, hinges and signage, and record any remedial actions.",
      status: "PENDING",
      customerId: northwind.id,
      contactId: alex.id,
      siteId: ID.sites.northwindHead,
      productId: ID.products.slidingDoor,
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      scheduledFor: day(4),
      scheduledTo: day(4),
      technicianIds: [],
      templateIds: [ID.templates.doorService],
      tagIds: [tagInspection.id],
      contractId: null,
      createdAtOffsetDays: -6,
    },
    {
      id: ID.workOrders.plannedGateService,
      suffix: "DEMO0002",
      title: "Planned maintenance – main entrance gate",
      description:
        "Planned preventive maintenance on the main entrance gate operator: lubrication, safety edge test, force adjustment and cycle counter reading.",
      status: "PLANNED",
      customerId: northwind.id,
      contactId: alex.id,
      siteId: ID.sites.northwindHead,
      productId: ID.products.gateOperator,
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      scheduledFor: day(0),
      scheduledTo: day(0),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagService.id, tagPlanned.id],
      contractId: ID.contracts.northwind,
      createdAtOffsetDays: -3,
    },
    {
      id: ID.workOrders.barrierEmergency,
      suffix: "DEMO0003",
      title: "Emergency call-out – car park barrier stuck",
      description:
        "Car park barrier at Canary Wharf Plaza is stuck in the raised position. Attend urgently, make safe and restore operation if possible.",
      status: "IN_PROGRESS",
      customerId: brightgate.id,
      contactId: daniel.id,
      siteId: ID.sites.brightgatePlaza,
      productId: ID.products.carParkBarrier,
      address: "15 Bank Street",
      postalCode: "E14 5JP",
      city: "London",
      latitude: 51.5054,
      longitude: -0.0235,
      scheduledFor: day(0),
      scheduledTo: day(0),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagEmergency.id],
      contractId: null,
      createdAtOffsetDays: -1,
    },
    {
      id: ID.workOrders.slidingDoorService,
      suffix: "DEMO0004",
      title: "Automatic sliding door service – main entrance",
      description:
        "Routine service of the main entrance sliding door: rollers, belt tension, sensor test and safety signage.",
      status: "IN_PROGRESS",
      customerId: harbour.id,
      contactId: marcus.id,
      siteId: ID.sites.harbourPoint,
      productId: ID.products.entranceDoor,
      address: "9 Harbour Exchange Square",
      postalCode: "E14 9GE",
      city: "London",
      latitude: 51.5019,
      longitude: -0.0195,
      scheduledFor: day(0),
      scheduledTo: day(0),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagService.id],
      contractId: null,
      createdAtOffsetDays: -2,
    },
    {
      id: ID.workOrders.hvacQuarterly,
      suffix: "DEMO0005",
      title: "Quarterly HVAC service – air handling unit",
      description:
        "Quarterly service of rooftop AHU-12: replace filters, inspect belts and bearings, read operating hours and record any deviations.",
      status: "COMPLETED",
      customerId: brightgate.id,
      contactId: priya.id,
      siteId: ID.sites.brightgateHouse,
      productId: ID.products.airHandling,
      address: "48 Bishopsgate",
      postalCode: "EC2N 4AH",
      city: "London",
      latitude: 51.5155,
      longitude: -0.0814,
      scheduledFor: day(-1),
      scheduledTo: day(-1),
      technicianIds: [technician.id],
      templateIds: [ID.templates.hvacService],
      tagIds: [tagService.id],
      contractId: ID.contracts.brightgate,
      createdAtOffsetDays: -14,
    },
    {
      id: ID.workOrders.doorCloserService,
      suffix: "DEMO0006",
      title: "Door closer adjustment and safety check",
      description:
        "Adjust the overhead door closer on the main reception door, inspect the hinges and test the safety sensors.",
      status: "COMPLETED",
      customerId: northwind.id,
      contactId: alex.id,
      siteId: ID.sites.northwindHead,
      productId: ID.products.gateOperator,
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      scheduledFor: day(-3),
      scheduledTo: day(-3),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagService.id],
      contractId: null,
      createdAtOffsetDays: -5,
    },
    {
      id: ID.workOrders.cancelledShutter,
      suffix: "DEMO0007",
      title: "Roller shutter repair – loading bay",
      description:
        "Customer reported a slow roller shutter at the loading bay. Visit was cancelled because the loading bay was closed for stocktaking.",
      status: "CANCELLED",
      customerId: harbour.id,
      contactId: marcus.id,
      siteId: ID.sites.harbourPoint,
      productId: ID.products.rollerShutter,
      address: "9 Harbour Exchange Square",
      postalCode: "E14 9GE",
      city: "London",
      latitude: 51.5019,
      longitude: -0.0195,
      scheduledFor: day(-1),
      scheduledTo: day(-1),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagService.id],
      contractId: null,
      createdAtOffsetDays: -4,
    },
    {
      id: ID.workOrders.gateMotorReplacement,
      suffix: "DEMO0008",
      title: "Gate motor replacement – main entrance",
      description:
        "Replace the failing gate motor on the main entrance gate and commission the new unit. A quote has been sent to the customer.",
      status: "WAITING",
      customerId: northwind.id,
      contactId: alex.id,
      siteId: ID.sites.northwindHead,
      productId: ID.products.gateOperator,
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      scheduledFor: day(5),
      scheduledTo: day(5),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagService.id, tagPlanned.id],
      contractId: ID.contracts.northwind,
      createdAtOffsetDays: -2,
    },
    {
      id: ID.workOrders.pumpLeakInspection,
      suffix: "DEMO0009",
      title: "Leak inspection – plant room pump",
      description:
        "Water is pooling under the hot water circulation pump in the plant room. Inspect seals and pipework, and report findings before any parts are ordered.",
      status: "PENDING",
      customerId: meadowbrook.id,
      contactId: grace.id,
      siteId: ID.sites.meadowbrookHouse,
      productId: ID.products.circulationPump,
      address: "22 Meadowbrook Road",
      postalCode: "SW6 5RT",
      city: "London",
      latitude: 51.4807,
      longitude: -0.2003,
      scheduledFor: day(1),
      scheduledTo: day(1),
      technicianIds: [],
      templateIds: [],
      tagIds: [tagInspection.id],
      contractId: null,
      createdAtOffsetDays: -1,
    },
    {
      id: ID.workOrders.safetyRound,
      suffix: "DEMO0010",
      title: "Monthly site safety round – loading dock",
      description:
        "Monthly HSE safety round of the loading dock and service corridor. Check access, lighting, emergency exits and housekeeping.",
      status: "PLANNED",
      customerId: brightgate.id,
      contactId: daniel.id,
      siteId: ID.sites.brightgateHouse,
      productId: null,
      address: "48 Bishopsgate",
      postalCode: "EC2N 4AH",
      city: "London",
      latitude: 51.5155,
      longitude: -0.0814,
      scheduledFor: day(1),
      scheduledTo: day(1),
      technicianIds: [technician.id],
      templateIds: [ID.templates.safetyRound],
      tagIds: [tagInspection.id, tagPlanned.id],
      contractId: ID.contracts.brightgate,
      createdAtOffsetDays: -2,
    },
    {
      id: ID.workOrders.shutterInspection,
      suffix: "DEMO0011",
      title: "Annual roller shutter inspection – loading bay",
      description:
        "Annual inspection of the loading bay roller shutter: guide rails, spring balance, safety brake and motor current.",
      status: "COMPLETED",
      customerId: harbour.id,
      contactId: marcus.id,
      siteId: ID.sites.harbourPoint,
      productId: ID.products.rollerShutter,
      address: "9 Harbour Exchange Square",
      postalCode: "E14 9GE",
      city: "London",
      latitude: 51.5019,
      longitude: -0.0195,
      scheduledFor: day(-9),
      scheduledTo: day(-9),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagService.id, tagInspection.id],
      contractId: null,
      createdAtOffsetDays: -12,
    },
    {
      id: ID.workOrders.bookingRequest,
      suffix: "DEMO0012",
      title: "Booking request – gate safety inspection",
      description:
        "Customer booking request from the portal: gate safety inspection at Head Office. Awaiting confirmation and scheduling.",
      status: "PENDING",
      customerId: northwind.id,
      contactId: alex.id,
      siteId: ID.sites.northwindHead,
      productId: ID.products.gateOperator,
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      scheduledFor: day(2),
      scheduledTo: day(2),
      technicianIds: [],
      templateIds: [ID.templates.doorService],
      tagIds: [tagInspection.id],
      contractId: null,
      createdAtOffsetDays: -1,
    },
    {
      id: ID.workOrders.morningDoorSensor,
      suffix: "DEMO0013",
      title: "Morning call-out – reception door sensor fault",
      description:
        "Reception sliding door was not closing reliably. Safety sensor cleaned and re-aligned, door tested and returned to service.",
      status: "COMPLETED",
      customerId: northwind.id,
      contactId: alex.id,
      siteId: ID.sites.northwindHead,
      productId: ID.products.slidingDoor,
      address: "12 Kingsway",
      postalCode: "WC2B 6UN",
      city: "London",
      latitude: 51.5155,
      longitude: -0.1221,
      scheduledFor: day(0),
      scheduledTo: day(0),
      technicianIds: [technician.id],
      templateIds: [ID.templates.doorService],
      tagIds: [tagEmergency.id],
      contractId: null,
      createdAtOffsetDays: -1,
    },
  ];

  const workOrders: Record<string, { id: string }> = {};
  for (const spec of workOrderSpecs) {
    const row = await upsertWorkOrder(spec);
    workOrders[spec.id] = row;
  }

  await prisma.workOrderSkill.upsert({
    where: { workOrderId_skillId: { workOrderId: ID.workOrders.plannedGateService, skillId: "demo-en-skill-gates" } },
    update: { mandatory: true },
    create: { workOrderId: ID.workOrders.plannedGateService, skillId: "demo-en-skill-gates", mandatory: true },
  });
  await prisma.workOrderSkill.upsert({
    where: { workOrderId_skillId: { workOrderId: ID.workOrders.barrierEmergency, skillId: "demo-en-skill-gates" } },
    update: { mandatory: true },
    create: { workOrderId: ID.workOrders.barrierEmergency, skillId: "demo-en-skill-gates", mandatory: true },
  });
  await prisma.workOrderSkill.upsert({
    where: { workOrderId_skillId: { workOrderId: ID.workOrders.hvacQuarterly, skillId: "demo-en-skill-hvac" } },
    update: { mandatory: true },
    create: { workOrderId: ID.workOrders.hvacQuarterly, skillId: "demo-en-skill-hvac", mandatory: true },
  });

  type VisitSpec = {
    id: string;
    workOrderId: string;
    sequence: number;
    routeSequence: number | null;
    startsAt: Date;
    endsAt: Date;
    status: VisitStatusValue;
    notes: string | null;
    enRouteAt: Date | null;
    onSiteAt: Date | null;
    doneAt: Date | null;
    technicianIds: string[];
  };

  async function upsertVisit(spec: VisitSpec) {
    const common = {
      workOrderId: spec.workOrderId,
      sequence: spec.sequence,
      routeSequence: spec.routeSequence,
      startsAt: spec.startsAt,
      endsAt: spec.endsAt,
      allDay: false,
      status: spec.status,
      notes: spec.notes,
      enRouteAt: spec.enRouteAt,
      onSiteAt: spec.onSiteAt,
      doneAt: spec.doneAt,
    };
    const visit = await prisma.visit.upsert({
      where: { id: spec.id },
      update: common,
      create: { id: spec.id, ...common },
    });
    for (const userId of spec.technicianIds) {
      await prisma.visitTechnician.upsert({
        where: { visitId_userId: { visitId: visit.id, userId } },
        update: {},
        create: { visitId: visit.id, userId },
      });
    }
    return visit;
  }

  const visitSpecs: VisitSpec[] = [
    {
      id: ID.visits.plannedGateService,
      workOrderId: ID.workOrders.plannedGateService,
      sequence: 0,
      routeSequence: 3,
      startsAt: at(0, 13, 0),
      endsAt: at(0, 15, 0),
      status: "ASSIGNED",
      notes: "Customer will unlock the side gate. Use the service entrance on Kingsway.",
      enRouteAt: null,
      onSiteAt: null,
      doneAt: null,
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.barrierEmergency,
      workOrderId: ID.workOrders.barrierEmergency,
      sequence: 0,
      routeSequence: 1,
      startsAt: minutesFromNow(-30),
      endsAt: minutesFromNow(30),
      status: "ON_SITE",
      notes: "Barrier stuck in the raised position. Site contact Daniel Whitfield is on site.",
      enRouteAt: minutesFromNow(-55),
      onSiteAt: minutesFromNow(-30),
      doneAt: null,
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.slidingDoorService,
      workOrderId: ID.workOrders.slidingDoorService,
      sequence: 0,
      routeSequence: 2,
      startsAt: minutesFromNow(35),
      endsAt: minutesFromNow(125),
      status: "EN_ROUTE",
      notes: "Technician is on the way from Canary Wharf Plaza.",
      enRouteAt: minutesFromNow(-5),
      onSiteAt: null,
      doneAt: null,
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.hvacQuarterly,
      workOrderId: ID.workOrders.hvacQuarterly,
      sequence: 0,
      routeSequence: null,
      startsAt: at(-1, 9, 0),
      endsAt: at(-1, 12, 0),
      status: "DONE",
      notes: "Filters replaced and fan bearing inspected.",
      enRouteAt: at(-1, 8, 40),
      onSiteAt: at(-1, 9, 0),
      doneAt: at(-1, 12, 0),
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.doorCloserService,
      workOrderId: ID.workOrders.doorCloserService,
      sequence: 0,
      routeSequence: null,
      startsAt: at(-3, 10, 0),
      endsAt: at(-3, 11, 30),
      status: "DONE",
      notes: "Adjusted door closer and replaced the arm fixing screws.",
      enRouteAt: at(-3, 9, 40),
      onSiteAt: at(-3, 10, 0),
      doneAt: at(-3, 11, 30),
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.cancelledShutter,
      workOrderId: ID.workOrders.cancelledShutter,
      sequence: 0,
      routeSequence: null,
      startsAt: at(-1, 14, 0),
      endsAt: at(-1, 16, 0),
      status: "CANCELLED",
      notes: "Customer cancelled the visit – loading bay closed for stocktaking.",
      enRouteAt: null,
      onSiteAt: null,
      doneAt: null,
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.gateMotorReplacement,
      workOrderId: ID.workOrders.gateMotorReplacement,
      sequence: 0,
      routeSequence: null,
      startsAt: at(5, 9, 0),
      endsAt: at(5, 11, 0),
      status: "PLANNED",
      notes: "Awaiting customer approval of the quote and delivery of the replacement motor.",
      enRouteAt: null,
      onSiteAt: null,
      doneAt: null,
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.safetyRound,
      workOrderId: ID.workOrders.safetyRound,
      sequence: 0,
      routeSequence: null,
      startsAt: at(1, 8, 0),
      endsAt: at(1, 10, 0),
      status: "PLANNED",
      notes: "Bring the HSE tablet and safety round checklist.",
      enRouteAt: null,
      onSiteAt: null,
      doneAt: null,
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.shutterInspection,
      workOrderId: ID.workOrders.shutterInspection,
      sequence: 0,
      routeSequence: null,
      startsAt: at(-9, 8, 0),
      endsAt: at(-9, 9, 30),
      status: "DONE",
      notes: "Guide rails cleaned and safety brake tested.",
      enRouteAt: at(-9, 7, 40),
      onSiteAt: at(-9, 8, 0),
      doneAt: at(-9, 9, 30),
      technicianIds: [technician.id],
    },
    {
      id: ID.visits.morningDoorSensor,
      workOrderId: ID.workOrders.morningDoorSensor,
      sequence: 0,
      routeSequence: null,
      startsAt: at(0, 7, 30),
      endsAt: at(0, 8, 30),
      status: "DONE",
      notes: "Safety sensor cleaned and re-aligned; door cycled twenty times without faults.",
      enRouteAt: at(0, 7, 10),
      onSiteAt: at(0, 7, 30),
      doneAt: at(0, 8, 30),
      technicianIds: [technician.id],
    },
  ];
  for (const spec of visitSpecs) {
    await upsertVisit(spec);
  }

  // Måleravlesningene peker på visiter fra seksjon 10 og må derfor skrives
  // etter dem (ellers bryter fremmednøkkelen på visitId).
  const meterReadings = [
    {
      id: "demo-en-meter-go400-1",
      productId: ID.products.gateOperator,
      value: "146800.00",
      readAt: at(-90, 10, 0),
      source: "VISIT",
      visitId: null,
      note: "Annual service reading",
    },
    {
      id: "demo-en-meter-go400-2",
      productId: ID.products.gateOperator,
      value: "148250.00",
      readAt: at(-3, 10, 45),
      source: "VISIT",
      visitId: ID.visits.doorCloserService,
      note: "Reading after door closer adjustment",
    },
    {
      id: "demo-en-meter-ahu-1",
      productId: ID.products.airHandling,
      value: "20120.00",
      readAt: at(-90, 11, 0),
      source: "VISIT",
      visitId: null,
      note: "Quarterly service reading",
    },
    {
      id: "demo-en-meter-ahu-2",
      productId: ID.products.airHandling,
      value: "21640.00",
      readAt: at(-1, 9, 30),
      source: "VISIT",
      visitId: ID.visits.hvacQuarterly,
      note: "Quarterly service reading",
    },
    {
      id: "demo-en-meter-rs30-1",
      productId: ID.products.rollerShutter,
      value: "73200.00",
      readAt: at(-9, 8, 40),
      source: "VISIT",
      visitId: ID.visits.shutterInspection,
      note: "Annual inspection reading",
    },
  ];
  for (const reading of meterReadings) {
    await prisma.meterReading.upsert({
      where: { id: reading.id },
      update: { ...reading, userId: technician.id },
      create: { ...reading, userId: technician.id },
    });
  }


  /* --- 11. Rapporter med enheter, bilder og signaturer ------------------- */
  const doorReportSnapshot = JSON.stringify(SERVICE_FIELDS);
  const hvacReportSnapshot = JSON.stringify(HVAC_FIELDS);

  const doorReport = await prisma.report.upsert({
    where: { id: ID.reports.doorCloser },
    update: {
      workOrderId: ID.workOrders.doorCloserService,
      templateId: ID.templates.doorService,
      dataJson: JSON.stringify({ status: "GODKJENT", answers: {} }),
      comments:
        "Door closer adjusted, safety sensors tested and the gate cycled ten times without faults.",
      name: "Service Report – Doors & Gates",
      reportNumber: "R-DEMO-1001",
      requiresUnits: true,
      templateCategory: "SERVICE",
      hmsType: null,
      templateTitle: "Door & Gate Service Checklist",
      templateSnapshotJson: doorReportSnapshot,
      completedAt: at(-3, 11, 35),
      createdAt: at(-3, 11, 40),
      isLocked: true,
      lockedAt: at(-3, 11, 40),
      lockedByName: technician.name,
      technicianSignatureUrl: DEMO_EN_IMAGES.technicianSignature,
      technicianName: technician.name,
      customerSignatureUrl: DEMO_EN_IMAGES.customerSignature,
      customerName: "Alex Morgan",
      customerAcknowledgedAt: null,
      customerAcknowledgedBy: null,
      customerAcknowledgedComment: null,
      revision: 0,
    },
    create: {
      id: ID.reports.doorCloser,
      workOrderId: ID.workOrders.doorCloserService,
      templateId: ID.templates.doorService,
      dataJson: JSON.stringify({ status: "GODKJENT", answers: {} }),
      comments:
        "Door closer adjusted, safety sensors tested and the gate cycled ten times without faults.",
      name: "Service Report – Doors & Gates",
      reportNumber: "R-DEMO-1001",
      requiresUnits: true,
      templateCategory: "SERVICE",
      hmsType: null,
      templateTitle: "Door & Gate Service Checklist",
      templateSnapshotJson: doorReportSnapshot,
      completedAt: at(-3, 11, 35),
      createdAt: at(-3, 11, 40),
      isLocked: true,
      lockedAt: at(-3, 11, 40),
      lockedByName: technician.name,
      technicianSignatureUrl: DEMO_EN_IMAGES.technicianSignature,
      technicianName: technician.name,
      customerSignatureUrl: DEMO_EN_IMAGES.customerSignature,
      customerName: "Alex Morgan",
    },
  });

  const hvacReport = await prisma.report.upsert({
    where: { id: ID.reports.hvac },
    update: {
      workOrderId: ID.workOrders.hvacQuarterly,
      templateId: ID.templates.hvacService,
      dataJson: JSON.stringify({ status: "AVVIK", answers: {} }),
      comments:
        "Filters replaced. Slight vibration noticed at the fan bearing; follow-up visit recommended.",
      name: "Service Report – HVAC",
      reportNumber: "R-DEMO-1002",
      requiresUnits: true,
      templateCategory: "SERVICE",
      hmsType: null,
      templateTitle: "HVAC Quarterly Service Checklist",
      templateSnapshotJson: hvacReportSnapshot,
      completedAt: at(-1, 12, 5),
      createdAt: at(-1, 12, 10),
      isLocked: true,
      lockedAt: at(-1, 12, 10),
      lockedByName: technician.name,
      technicianSignatureUrl: DEMO_EN_IMAGES.technicianSignature,
      technicianName: technician.name,
      customerSignatureUrl: DEMO_EN_IMAGES.customerSignature,
      customerName: "Priya Shah",
      customerAcknowledgedAt: at(-1, 16, 0),
      customerAcknowledgedBy: "Priya Shah",
      customerAcknowledgedComment: "Thanks – please book the follow-up visit.",
      revision: 0,
    },
    create: {
      id: ID.reports.hvac,
      workOrderId: ID.workOrders.hvacQuarterly,
      templateId: ID.templates.hvacService,
      dataJson: JSON.stringify({ status: "AVVIK", answers: {} }),
      comments:
        "Filters replaced. Slight vibration noticed at the fan bearing; follow-up visit recommended.",
      name: "Service Report – HVAC",
      reportNumber: "R-DEMO-1002",
      requiresUnits: true,
      templateCategory: "SERVICE",
      hmsType: null,
      templateTitle: "HVAC Quarterly Service Checklist",
      templateSnapshotJson: hvacReportSnapshot,
      completedAt: at(-1, 12, 5),
      createdAt: at(-1, 12, 10),
      isLocked: true,
      lockedAt: at(-1, 12, 10),
      lockedByName: technician.name,
      technicianSignatureUrl: DEMO_EN_IMAGES.technicianSignature,
      technicianName: technician.name,
      customerSignatureUrl: DEMO_EN_IMAGES.customerSignature,
      customerName: "Priya Shah",
      customerAcknowledgedAt: at(-1, 16, 0),
      customerAcknowledgedBy: "Priya Shah",
      customerAcknowledgedComment: "Thanks – please book the follow-up visit.",
    },
  });

  const reportUnits = [
    {
      id: "demo-en-report-unit-door-closer",
      reportId: doorReport.id,
      productId: ID.products.gateOperator,
      label: "Gate Operator GO-400",
      serialNumber: "NW-GO-4001",
      location: "Main Entrance",
      status: "GODKJENT",
      answersJson: JSON.stringify({
        site_condition: "Clear access, no damage to tracks or guides.",
        meter_reading: "148250",
        safety_test: "true",
        overall_condition: "OK",
        work_performed:
          "Adjusted the overhead door closer, replaced two arm fixing screws and tested the safety edge ten times.",
        site_photo: JSON.stringify([DEMO_EN_IMAGES.sitePhoto]),
        technician_signoff: technician.name,
        customer_signoff: "Alex Morgan",
      }),
      comment: "Gate runs smoothly after adjustment of the end stops.",
      sortOrder: 0,
    },
    {
      id: "demo-en-report-unit-hvac",
      reportId: hvacReport.id,
      productId: ID.products.airHandling,
      label: "Rooftop Air Handling Unit AHU-12",
      serialNumber: "BG-AHU-1201",
      location: "Roof Plant",
      status: "AVVIK",
      answersJson: JSON.stringify({
        filter_type: "F7 bag",
        operating_hours: "21640",
        belts_checked: "true",
        overall_status: "Follow-up required",
        overall_status__kommentar: "Slight vibration at the fan bearing at high speed.",
        findings:
          "Four F7 bag filters replaced. Drive belts checked and tensioned. Fan bearing shows early wear; recommend a follow-up inspection.",
        site_photo: JSON.stringify([DEMO_EN_IMAGES.sitePhoto]),
        technician_signoff: technician.name,
      }),
      comment: "Slight vibration at the fan bearing; follow-up booked for next week.",
      sortOrder: 0,
    },
  ];
  for (const unit of reportUnits) {
    await prisma.reportUnit.upsert({
      where: { id: unit.id },
      update: unit,
      create: unit,
    });
  }

  /* --- 12. SLA-klokker --------------------------------------------------- */
  const slaClocks = [
    {
      id: "demo-en-sla-clock-0001",
      workOrderId: ID.workOrders.fireDoorInspection,
      policyId: ID.sla.standard,
      startedAt: at(-5, 9, 0),
      respondBy: at(-5, 13, 0),
      resolveBy: at(-5, 17, 0),
      respondedAt: null as Date | null,
      resolvedAt: null as Date | null,
      state: "BREACHED" as const,
      breachedAt: at(-5, 17, 0),
    },
    {
      id: "demo-en-sla-clock-0002",
      workOrderId: ID.workOrders.plannedGateService,
      policyId: ID.sla.standard,
      startedAt: at(0, 9, 0),
      respondBy: at(0, 13, 0),
      resolveBy: at(0, 17, 0),
      respondedAt: null as Date | null,
      resolvedAt: null as Date | null,
      state: "ON_TRACK" as const,
      breachedAt: null as Date | null,
    },
    {
      id: "demo-en-sla-clock-0003",
      workOrderId: ID.workOrders.barrierEmergency,
      policyId: ID.sla.premium,
      startedAt: minutesFromNow(-90),
      respondBy: minutesFromNow(30),
      resolveBy: minutesFromNow(90),
      respondedAt: null as Date | null,
      resolvedAt: null as Date | null,
      state: "AT_RISK" as const,
      breachedAt: null as Date | null,
    },
    {
      id: "demo-en-sla-clock-0004",
      workOrderId: ID.workOrders.slidingDoorService,
      policyId: ID.sla.standard,
      startedAt: at(0, 9, 0),
      respondBy: at(0, 13, 0),
      resolveBy: at(0, 17, 0),
      respondedAt: at(0, 9, 5),
      resolvedAt: null as Date | null,
      state: "ON_TRACK" as const,
      breachedAt: null as Date | null,
    },
    {
      id: "demo-en-sla-clock-0005",
      workOrderId: ID.workOrders.doorCloserService,
      policyId: ID.sla.standard,
      startedAt: at(-3, 10, 0),
      respondBy: at(-3, 14, 0),
      resolveBy: at(-3, 18, 0),
      respondedAt: at(-3, 10, 5),
      resolvedAt: at(-3, 11, 30),
      state: "MET" as const,
      breachedAt: null as Date | null,
    },
    {
      id: "demo-en-sla-clock-0006",
      workOrderId: ID.workOrders.cancelledShutter,
      policyId: ID.sla.standard,
      startedAt: at(-2, 9, 0),
      respondBy: at(-2, 13, 0),
      resolveBy: at(-2, 17, 0),
      respondedAt: null as Date | null,
      resolvedAt: null as Date | null,
      state: "CANCELLED" as const,
      breachedAt: null as Date | null,
    },
  ];
  for (const clock of slaClocks) {
    await prisma.slaClock.upsert({
      where: { id: clock.id },
      update: clock,
      create: clock,
    });
  }

  /* --- 13. Tilbud -------------------------------------------------------- */
  type QuoteSpec = {
    id: string;
    quoteNumber: string;
    title: string;
    status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED";
    customerId: string;
    contactId: string;
    workOrderId: string | null;
    contractId: string | null;
    productId: string | null;
    validUntil: Date | null;
    notes: string;
    createdBy: { id: string; name: string | null };
    sentAt: Date | null;
    acceptedAt: Date | null;
    createdAt: Date;
    lines: LineSpec[];
    snapshot: boolean;
  };

  const quoteSpecs: QuoteSpec[] = [
    {
      id: ID.quotes.gateMotor,
      quoteNumber: `T-${TODAY_COMPACT}-DEMO01`,
      title: "Gate motor replacement – main entrance",
      status: "SENT",
      customerId: northwind.id,
      contactId: alex.id,
      workOrderId: ID.workOrders.gateMotorReplacement,
      contractId: ID.contracts.northwind,
      productId: ID.products.gateOperator,
      validUntil: day(28),
      notes:
        "Price includes removal and recycling of the existing motor. Access outside business hours is billed at the standard call-out rate.",
      createdBy: admin,
      sentAt: at(-2, 10, 0),
      acceptedAt: null,
      createdAt: at(-3, 14, 0),
      snapshot: true,
      lines: [
        {
          id: "demo-en-quote-line-gate-motor-1",
          description: "Gate motor GO-400M – supply",
          quantity: 1,
          unit: "each",
          unitPrice: 4250,
        },
        {
          id: "demo-en-quote-line-gate-motor-2",
          description: "Labour – removal, installation and commissioning",
          quantity: 4,
          unit: "hour",
          unitPrice: 950,
        },
        {
          id: "demo-en-quote-line-gate-motor-3",
          description: "Disposal and recycling of the old motor",
          quantity: 1,
          unit: "each",
          unitPrice: 350,
        },
      ],
    },
    {
      id: ID.quotes.barrierBoard,
      quoteNumber: `T-${TODAY_COMPACT}-DEMO02`,
      title: "Car park barrier control board upgrade",
      status: "ACCEPTED",
      customerId: brightgate.id,
      contactId: daniel.id,
      workOrderId: null,
      contractId: null,
      productId: ID.products.carParkBarrier,
      validUntil: day(14),
      notes: "Installation to be scheduled within two weeks of approval. Includes electrical safety testing.",
      createdBy: admin,
      sentAt: at(-12, 11, 0),
      acceptedAt: at(-5, 9, 30),
      createdAt: at(-13, 15, 0),
      snapshot: true,
      lines: [
        {
          id: "demo-en-quote-line-barrier-1",
          description: "Barrier control board CB-2 – supply",
          quantity: 1,
          unit: "each",
          unitPrice: 2850,
        },
        {
          id: "demo-en-quote-line-barrier-2",
          description: "Electrical installation and testing",
          quantity: 3,
          unit: "hour",
          unitPrice: 950,
        },
      ],
    },
    {
      id: ID.quotes.shutterPackage,
      quoteNumber: `T-${TODAY_COMPACT}-DEMO03`,
      title: "Annual roller shutter service package",
      status: "DRAFT",
      customerId: harbour.id,
      contactId: marcus.id,
      workOrderId: null,
      contractId: null,
      productId: ID.products.rollerShutter,
      validUntil: day(30),
      notes: "Draft – confirm the number of shutters and loading bay access windows before sending.",
      createdBy: office,
      sentAt: null,
      acceptedAt: null,
      createdAt: at(-1, 10, 0),
      snapshot: false,
      lines: [
        {
          id: "demo-en-quote-line-shutter-1",
          description: "Roller shutter annual service – per unit",
          quantity: 2,
          unit: "each",
          unitPrice: 1450,
        },
        {
          id: "demo-en-quote-line-shutter-2",
          description: "Emergency call-out cover – 12 months",
          quantity: 1,
          unit: "year",
          unitPrice: 1800,
        },
      ],
    },
  ];

  for (const spec of quoteSpecs) {
    const lines = prepareLines(spec.lines, 25);
    const totals = sumLineAmounts(lines);
    const common = {
      quoteNumber: spec.quoteNumber,
      title: spec.title,
      status: spec.status,
      version: 1,
      customerId: spec.customerId,
      contactId: spec.contactId,
      workOrderId: spec.workOrderId,
      contractId: spec.contractId,
      productId: spec.productId,
      departmentId: department.id,
      currency: "NOK",
      subtotal: totals.subtotal,
      vatTotal: totals.vatTotal,
      total: totals.total,
      vatRate: "25",
      validUntil: spec.validUntil,
      notes: spec.notes,
      createdById: spec.createdBy.id,
      createdByName: spec.createdBy.name,
      sentAt: spec.sentAt,
      acceptedAt: spec.acceptedAt,
      createdAt: spec.createdAt,
    };
    const quote = await prisma.quote.upsert({
      where: { id: spec.id },
      update: common,
      create: { id: spec.id, ...common },
    });
    for (const line of lines) {
      await prisma.quoteLine.upsert({
        where: { id: line.id },
        update: {
          quoteId: quote.id,
          sortOrder: line.sortOrder,
          description: line.description,
          quantity: line.quantity.toFixed(2),
          unit: line.unit,
          unitPrice: line.unitPrice.toFixed(2),
          vatRate: "25",
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        },
        create: {
          id: line.id,
          quoteId: quote.id,
          sortOrder: line.sortOrder,
          description: line.description,
          quantity: line.quantity.toFixed(2),
          unit: line.unit,
          unitPrice: line.unitPrice.toFixed(2),
          vatRate: "25",
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        },
      });
    }
    if (spec.snapshot) {
      const snapshot = {
        quoteNumber: spec.quoteNumber,
        title: spec.title,
        customerName: null,
        contact: null,
        product: null,
        validUntil: spec.validUntil ? dateOnlyString(spec.validUntil) : null,
        notes: spec.notes,
        currency: "NOK",
        lines: lines.map((line) => ({
          description: line.description,
          quantity: line.quantity.toFixed(2),
          unit: line.unit,
          unitPrice: line.unitPrice.toFixed(2),
          vatRate: "25.00",
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        })),
      };
      const snapshotData = {
        quoteId: quote.id,
        version: 1,
        status: spec.status,
        title: spec.title,
        snapshotJson: JSON.stringify(snapshot),
        subtotal: totals.subtotal,
        vatTotal: totals.vatTotal,
        total: totals.total,
        vatRate: "25",
        validUntil: spec.validUntil,
        notes: spec.notes,
        createdById: spec.createdBy.id,
        createdByName: spec.createdBy.name,
        createdAt: spec.createdAt,
      };
      await prisma.quoteVersion.upsert({
        where: { quoteId_version: { quoteId: quote.id, version: 1 } },
        update: snapshotData,
        create: { id: `demo-en-quote-version-${spec.id}`, ...snapshotData },
      });
    }
  }

  /* --- 14. Fakturaer, linjer og betalinger ------------------------------- */
  type InvoiceSpec = {
    id: string;
    invoiceNumber: string;
    status: "DRAFT" | "SENT" | "PARTIALLY_PAID" | "PAID" | "OVERDUE" | "CREDITED";
    customerId: string;
    contactId: string;
    workOrderId: string | null;
    reportId: string | null;
    quoteId: string | null;
    issueDate: Date;
    dueDate: Date;
    notes: string;
    sentAt: Date;
    paidAt: Date | null;
    createdAt: Date;
    lines: LineSpec[];
  };

  const invoiceSpecs: InvoiceSpec[] = [
    {
      id: ID.invoices.doorCloser,
      invoiceNumber: `F-${day(-3).getUTCFullYear()}-90001`,
      status: "SENT",
      customerId: northwind.id,
      contactId: alex.id,
      workOrderId: ID.workOrders.doorCloserService,
      reportId: ID.reports.doorCloser,
      quoteId: null,
      issueDate: day(-3),
      dueDate: day(11),
      notes: "Payment terms: 14 days net. Please quote the invoice number with your payment.",
      sentAt: at(-3, 15, 0),
      paidAt: null,
      createdAt: at(-3, 14, 50),
      lines: [
        {
          id: "demo-en-invoice-line-door-closer-1",
          description: "Service visit – door closer adjustment and safety check",
          quantity: 3,
          unit: "hour",
          unitPrice: 950,
        },
        {
          id: "demo-en-invoice-line-door-closer-2",
          description: "Door closer DCL-40 – supply and fit",
          quantity: 1,
          unit: "each",
          unitPrice: 640,
        },
      ],
    },
    {
      id: ID.invoices.hvac,
      invoiceNumber: `F-${day(-20).getUTCFullYear()}-90002`,
      status: "PAID",
      customerId: brightgate.id,
      contactId: priya.id,
      workOrderId: ID.workOrders.hvacQuarterly,
      reportId: ID.reports.hvac,
      quoteId: null,
      issueDate: day(-20),
      dueDate: day(-6),
      notes: "Quarterly HVAC service in accordance with the maintenance agreement.",
      sentAt: at(-20, 10, 0),
      paidAt: day(-8),
      createdAt: at(-20, 9, 45),
      lines: [
        {
          id: "demo-en-invoice-line-hvac-1",
          description: "Quarterly HVAC service – air handling unit",
          quantity: 4,
          unit: "hour",
          unitPrice: 950,
        },
        {
          id: "demo-en-invoice-line-hvac-2",
          description: "Air filters (F7 bag) and consumables",
          quantity: 1,
          unit: "set",
          unitPrice: 820,
        },
      ],
    },
    {
      id: ID.invoices.shutterInspection,
      invoiceNumber: `F-${day(-21).getUTCFullYear()}-90003`,
      status: "OVERDUE",
      customerId: harbour.id,
      contactId: marcus.id,
      workOrderId: ID.workOrders.shutterInspection,
      reportId: null,
      quoteId: null,
      issueDate: day(-21),
      dueDate: day(-7),
      notes: "Annual roller shutter inspection – payment is now overdue. Please arrange transfer.",
      sentAt: at(-21, 11, 0),
      paidAt: null,
      createdAt: at(-21, 10, 45),
      lines: [
        {
          id: "demo-en-invoice-line-shutter-1",
          description: "Annual roller shutter inspection – loading bay",
          quantity: 2,
          unit: "hour",
          unitPrice: 950,
        },
        {
          id: "demo-en-invoice-line-shutter-2",
          description: "Replacement guide rails and fixings",
          quantity: 1,
          unit: "set",
          unitPrice: 1180,
        },
      ],
    },
  ];

  for (const spec of invoiceSpecs) {
    const lines = prepareLines(spec.lines, 25);
    const totals = sumLineAmounts(lines);
    const isPaid = spec.status === "PAID";
    const common = {
      invoiceNumber: spec.invoiceNumber,
      status: spec.status,
      customerId: spec.customerId,
      contactId: spec.contactId,
      departmentId: department.id,
      workOrderId: spec.workOrderId,
      reportId: spec.reportId,
      quoteId: spec.quoteId,
      currency: "NOK",
      subtotal: totals.subtotal,
      vatTotal: totals.vatTotal,
      total: totals.total,
      paidTotal: isPaid ? totals.total : "0.00",
      creditedTotal: "0.00",
      outstanding: isPaid ? "0.00" : totals.total,
      vatRate: "25",
      issueDate: spec.issueDate,
      dueDate: spec.dueDate,
      notes: spec.notes,
      sentAt: spec.sentAt,
      paidAt: spec.paidAt,
      createdById: office.id,
      createdByName: office.name,
      createdAt: spec.createdAt,
    };
    const invoice = await prisma.invoice.upsert({
      where: { id: spec.id },
      update: common,
      create: { id: spec.id, ...common },
    });
    for (const line of lines) {
      await prisma.invoiceLine.upsert({
        where: { id: line.id },
        update: {
          invoiceId: invoice.id,
          sortOrder: line.sortOrder,
          description: line.description,
          quantity: line.quantity.toFixed(2),
          unit: line.unit,
          unitPrice: line.unitPrice.toFixed(2),
          vatRate: "25",
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        },
        create: {
          id: line.id,
          invoiceId: invoice.id,
          sortOrder: line.sortOrder,
          description: line.description,
          quantity: line.quantity.toFixed(2),
          unit: line.unit,
          unitPrice: line.unitPrice.toFixed(2),
          vatRate: "25",
          lineTotal: line.lineTotal,
          lineVat: line.lineVat,
        },
      });
    }
    if (spec.id === ID.invoices.hvac) {
      const paidAmount = totals.total;
      await prisma.payment.upsert({
        where: { id: "demo-en-payment-hvac" },
        update: {
          invoiceId: invoice.id,
          amount: paidAmount,
          paidAt: day(-8),
          method: "BANK_TRANSFER",
          reference: "DEMO-PAY-2001",
          note: "Bank transfer matched to invoice.",
          idempotencyKey: "demo-en-payment-hvac",
          createdById: office.id,
        },
        create: {
          id: "demo-en-payment-hvac",
          invoiceId: invoice.id,
          amount: paidAmount,
          paidAt: day(-8),
          method: "BANK_TRANSFER",
          reference: "DEMO-PAY-2001",
          note: "Bank transfer matched to invoice.",
          idempotencyKey: "demo-en-payment-hvac",
          createdById: office.id,
        },
      });
    }
  }

  /* --- 15. Lager, innkjøp og bevegelser ---------------------------------- */
  const locations = [
    {
      id: ID.locations.warehouse,
      name: "Main Warehouse",
      type: "WAREHOUSE" as const,
      departmentId: department.id,
      assignedUserId: null as string | null,
      isActive: true,
    },
    {
      id: ID.locations.van,
      name: "Service Van 1",
      type: "VAN" as const,
      departmentId: department.id,
      assignedUserId: technician.id,
      isActive: true,
    },
  ];
  for (const location of locations) {
    await prisma.inventoryLocation.upsert({
      where: { id: location.id },
      update: location,
      create: location,
    });
  }

  const inventoryItems = [
    {
      id: ID.items.gateMotor,
      sku: "GATE-MTR-400",
      name: "Gate Motor 400V",
      unit: "each",
      minLevel: "4.000",
      active: true,
      description: "Replacement drive motor for GO-400 gate operators, 400 V three-phase.",
    },
    {
      id: ID.items.doorCloser,
      sku: "DCL-40",
      name: "Door Closer DCL-40",
      unit: "each",
      minLevel: "6.000",
      active: true,
      description: "Adjustable overhead door closer with hold-open arm.",
    },
    {
      id: ID.items.safetyEdge,
      sku: "SAFE-EDGE-01",
      name: "Safety Edge Sensor 1.8 m",
      unit: "each",
      minLevel: "8.000",
      active: true,
      description: "Rubber safety edge with wireless transmitter for automatic gates.",
    },
    {
      id: ID.items.rollerKit,
      sku: "SD-ROLLER-KIT",
      name: "Sliding Door Roller Kit",
      unit: "set",
      minLevel: "5.000",
      active: true,
      description: "Complete roller and hanger kit for SD-200 sliding doors.",
    },
    {
      id: ID.items.hvacFilter,
      sku: "HVAC-FLT-F7",
      name: "HVAC Filter F7 Bag 592x592",
      unit: "each",
      minLevel: "10.000",
      active: true,
      description: "F7 bag filter for rooftop air handling units.",
    },
    {
      id: ID.items.barrierBoard,
      sku: "BARRIER-CB2",
      name: "Barrier Control Board CB-2",
      unit: "each",
      minLevel: "2.000",
      active: true,
      description: "Replacement control board for BP-20 car park barriers.",
    },
  ];
  for (const item of inventoryItems) {
    await prisma.inventoryItem.upsert({
      where: { id: item.id },
      update: item,
      create: item,
    });
  }

  const stockLevels = [
    { itemId: ID.items.gateMotor, locationId: ID.locations.warehouse, quantity: "14.000" },
    { itemId: ID.items.gateMotor, locationId: ID.locations.van, quantity: "2.000" },
    { itemId: ID.items.doorCloser, locationId: ID.locations.warehouse, quantity: "22.000" },
    { itemId: ID.items.doorCloser, locationId: ID.locations.van, quantity: "3.000" },
    { itemId: ID.items.safetyEdge, locationId: ID.locations.warehouse, quantity: "11.000" },
    { itemId: ID.items.safetyEdge, locationId: ID.locations.van, quantity: "2.000" },
    { itemId: ID.items.rollerKit, locationId: ID.locations.warehouse, quantity: "9.000" },
    { itemId: ID.items.rollerKit, locationId: ID.locations.van, quantity: "1.000" },
    { itemId: ID.items.hvacFilter, locationId: ID.locations.warehouse, quantity: "18.000" },
    { itemId: ID.items.hvacFilter, locationId: ID.locations.van, quantity: "4.000" },
    { itemId: ID.items.barrierBoard, locationId: ID.locations.warehouse, quantity: "3.000" },
    { itemId: ID.items.barrierBoard, locationId: ID.locations.van, quantity: "1.000" },
  ];
  for (const level of stockLevels) {
    await prisma.stockLevel.upsert({
      where: { itemId_locationId: { itemId: level.itemId, locationId: level.locationId } },
      update: { quantity: level.quantity },
      create: level,
    });
  }

  const stockMovements = [
    {
      id: "demo-en-movement-gate-in",
      itemId: ID.items.gateMotor,
      locationId: ID.locations.warehouse,
      type: "IN" as const,
      quantity: "20.000",
      reason: "Goods receipt – Northgate Components Ltd",
      workOrderId: null as string | null,
      visitId: null as string | null,
      userId: office.id,
      createdAt: at(-20, 10, 0),
    },
    {
      id: "demo-en-movement-gate-out",
      itemId: ID.items.gateMotor,
      locationId: ID.locations.warehouse,
      type: "OUT" as const,
      quantity: "5.000",
      reason: "Issued to Service Van 1",
      workOrderId: null as string | null,
      visitId: null as string | null,
      userId: technician.id,
      createdAt: at(-9, 8, 0),
    },
    {
      id: "demo-en-movement-gate-van-in",
      itemId: ID.items.gateMotor,
      locationId: ID.locations.van,
      type: "IN" as const,
      quantity: "5.000",
      reason: "Transferred from Main Warehouse",
      workOrderId: null as string | null,
      visitId: null as string | null,
      userId: technician.id,
      createdAt: at(-9, 8, 10),
    },
    {
      id: "demo-en-movement-door-closer-consume",
      itemId: ID.items.doorCloser,
      locationId: ID.locations.van,
      type: "CONSUME" as const,
      quantity: "1.000",
      reason: "Used on work order – door closer adjustment",
      workOrderId: ID.workOrders.doorCloserService,
      visitId: ID.visits.doorCloserService,
      userId: technician.id,
      createdAt: at(-3, 10, 15),
    },
    {
      id: "demo-en-movement-hvac-filter-in",
      itemId: ID.items.hvacFilter,
      locationId: ID.locations.warehouse,
      type: "IN" as const,
      quantity: "24.000",
      reason: "Goods receipt – HVAC consumables",
      workOrderId: null as string | null,
      visitId: null as string | null,
      userId: office.id,
      createdAt: at(-30, 9, 30),
    },
    {
      id: "demo-en-movement-hvac-filter-consume",
      itemId: ID.items.hvacFilter,
      locationId: ID.locations.warehouse,
      type: "CONSUME" as const,
      quantity: "4.000",
      reason: "Used on quarterly HVAC service",
      workOrderId: ID.workOrders.hvacQuarterly,
      visitId: ID.visits.hvacQuarterly,
      userId: technician.id,
      createdAt: at(-1, 9, 15),
    },
    {
      id: "demo-en-movement-safety-edge-adjust",
      itemId: ID.items.safetyEdge,
      locationId: ID.locations.warehouse,
      type: "ADJUST" as const,
      quantity: "-1.000",
      reason: "Stock count adjustment – damaged unit scrapped",
      workOrderId: null as string | null,
      visitId: null as string | null,
      userId: office.id,
      createdAt: at(-12, 16, 0),
    },
    {
      id: "demo-en-movement-barrier-out",
      itemId: ID.items.barrierBoard,
      locationId: ID.locations.warehouse,
      type: "OUT" as const,
      quantity: "1.000",
      reason: "Issued to Service Van 1 for emergency call-out",
      workOrderId: ID.workOrders.barrierEmergency,
      visitId: null as string | null,
      userId: technician.id,
      createdAt: at(-2, 16, 30),
    },
    {
      id: "demo-en-movement-barrier-van-in",
      itemId: ID.items.barrierBoard,
      locationId: ID.locations.van,
      type: "IN" as const,
      quantity: "1.000",
      reason: "Transferred from Main Warehouse",
      workOrderId: null as string | null,
      visitId: null as string | null,
      userId: technician.id,
      createdAt: at(-2, 16, 40),
    },
  ];
  for (const movement of stockMovements) {
    await prisma.stockMovement.upsert({
      where: { id: movement.id },
      update: movement,
      create: movement,
    });
  }

  await prisma.inventoryReservation.upsert({
    where: { id: "demo-en-reservation-gate-motor" },
    update: {
      itemId: ID.items.gateMotor,
      locationId: ID.locations.warehouse,
      quantity: "1.000",
      status: "ACTIVE",
      workOrderId: ID.workOrders.gateMotorReplacement,
      visitId: ID.visits.gateMotorReplacement,
      createdById: office.id,
      note: "Reserved for gate motor replacement at Head Office.",
    },
    create: {
      id: "demo-en-reservation-gate-motor",
      itemId: ID.items.gateMotor,
      locationId: ID.locations.warehouse,
      quantity: "1.000",
      status: "ACTIVE",
      workOrderId: ID.workOrders.gateMotorReplacement,
      visitId: ID.visits.gateMotorReplacement,
      createdById: office.id,
      note: "Reserved for gate motor replacement at Head Office.",
    },
  });

  await prisma.supplier.upsert({
    where: { id: "demo-en-supplier-northgate" },
    update: {
      name: "Northgate Components Ltd",
      orgNumber: null,
      email: "orders@northgate-demo.example.com",
      phone: "+44 20 7946 0505",
      departmentId: department.id,
      active: true,
    },
    create: {
      id: "demo-en-supplier-northgate",
      name: "Northgate Components Ltd",
      orgNumber: null,
      email: "orders@northgate-demo.example.com",
      phone: "+44 20 7946 0505",
      departmentId: department.id,
      active: true,
    },
  });

  await prisma.purchaseOrder.upsert({
    where: { id: "demo-en-purchase-order-1001" },
    update: {
      number: "PO-DEMO-1001",
      status: "ORDERED",
      supplierId: "demo-en-supplier-northgate",
      locationId: ID.locations.warehouse,
      departmentId: department.id,
      expectedAt: day(4),
      notes: "Replacement gate motors and barrier control boards.",
      createdById: office.id,
      orderedAt: at(-2, 14, 0),
      createdAt: at(-3, 11, 0),
    },
    create: {
      id: "demo-en-purchase-order-1001",
      number: "PO-DEMO-1001",
      status: "ORDERED",
      supplierId: "demo-en-supplier-northgate",
      locationId: ID.locations.warehouse,
      departmentId: department.id,
      expectedAt: day(4),
      notes: "Replacement gate motors and barrier control boards.",
      createdById: office.id,
      orderedAt: at(-2, 14, 0),
      createdAt: at(-3, 11, 0),
    },
  });
  const purchaseOrderLines = [
    {
      id: "demo-en-purchase-order-line-motor",
      purchaseOrderId: "demo-en-purchase-order-1001",
      inventoryItemId: ID.items.gateMotor,
      orderedQuantity: "5.000",
      receivedQuantity: "0.000",
      unitCost: "2450.00",
      sortOrder: 0,
    },
    {
      id: "demo-en-purchase-order-line-board",
      purchaseOrderId: "demo-en-purchase-order-1001",
      inventoryItemId: ID.items.barrierBoard,
      orderedQuantity: "2.000",
      receivedQuantity: "0.000",
      unitCost: "1480.00",
      sortOrder: 1,
    },
  ];
  for (const line of purchaseOrderLines) {
    await prisma.purchaseOrderLine.upsert({
      where: { id: line.id },
      update: line,
      create: line,
    });
  }

  /* --- 16. Utlegg og kjøreturer ------------------------------------------ */
  const expenses = [
    {
      id: "demo-en-expense-parking",
      userId: technician.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.doorCloserService,
      date: day(-3),
      category: "Travel",
      description: "Parking at Head Office – door closer service visit.",
      amount: "24.00",
      vatAmount: "4.80",
      status: "PENDING" as const,
      submittedAt: at(-3, 16, 0),
      approvedAt: null as Date | null,
      approvedById: null as string | null,
      rejectionReason: null as string | null,
      createdAt: at(-3, 16, 5),
    },
    {
      id: "demo-en-expense-fan-parts",
      userId: technician.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.hvacQuarterly,
      date: day(-1),
      category: "Materials",
      description: "Replacement fan belt and bearing grease – local supplier.",
      amount: "860.00",
      vatAmount: "172.00",
      status: "APPROVED" as const,
      submittedAt: at(-1, 13, 0),
      approvedAt: at(-1, 18, 0),
      approvedById: office.id,
      rejectionReason: null as string | null,
      createdAt: at(-1, 13, 5),
    },
    {
      id: "demo-en-expense-congestion",
      userId: technician.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.shutterInspection,
      date: day(-9),
      category: "Travel",
      description: "Congestion charge – Harbour Point Retail Centre.",
      amount: "15.00",
      vatAmount: "0.00",
      status: "APPROVED" as const,
      submittedAt: at(-9, 10, 0),
      approvedAt: at(-8, 9, 30),
      approvedById: office.id,
      rejectionReason: null as string | null,
      createdAt: at(-9, 10, 5),
    },
  ];
  for (const expense of expenses) {
    await prisma.expense.upsert({
      where: { id: expense.id },
      update: expense,
      create: expense,
    });
  }

  const mileageTrips = [
    {
      id: "demo-en-mileage-door-closer",
      userId: technician.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.doorCloserService,
      visitId: ID.visits.doorCloserService,
      date: day(-3),
      fromAddress: "Main Warehouse, 4 Dockside Road",
      toAddress: "Northwind Facilities Ltd, 12 Kingsway",
      km: "14.20",
      rate: "3.5000",
      amount: roundOre(14.2 * 3.5).toFixed(2),
      purpose: "Service visit – door closer adjustment",
      status: "PENDING" as const,
      submittedAt: at(-3, 16, 30),
      approvedAt: null as Date | null,
      approvedById: null as string | null,
      rejectionReason: null as string | null,
      createdAt: at(-3, 16, 35),
    },
    {
      id: "demo-en-mileage-hvac",
      userId: technician.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.hvacQuarterly,
      visitId: ID.visits.hvacQuarterly,
      date: day(-1),
      fromAddress: "Main Warehouse, 4 Dockside Road",
      toAddress: "Brightgate Property Group, 48 Bishopsgate",
      km: "11.60",
      rate: "3.5000",
      amount: roundOre(11.6 * 3.5).toFixed(2),
      purpose: "Quarterly HVAC service",
      status: "APPROVED" as const,
      submittedAt: at(-1, 13, 0),
      approvedAt: at(-1, 18, 0),
      approvedById: office.id,
      rejectionReason: null as string | null,
      createdAt: at(-1, 13, 5),
    },
  ];
  for (const trip of mileageTrips) {
    await prisma.mileageTrip.upsert({
      where: { id: trip.id },
      update: trip,
      create: trip,
    });
  }

  /* --- 17. Bookinger ----------------------------------------------------- */
  const bookingRequests = [
    {
      id: "demo-en-booking-confirmed",
      reference: `B-${TODAY_COMPACT}-DEMO01`,
      workOrderId: ID.workOrders.plannedGateService,
      customerId: northwind.id,
      requestedDate: day(0),
      requestedFrom: "13:00",
      requestedTo: "15:00",
      serviceType: "Preventive maintenance",
      siteId: ID.sites.northwindHead,
      visitId: ID.visits.plannedGateService,
      equipmentId: ID.products.gateOperator,
      equipmentLabel: "Gate Operator GO-400",
      preferredTechnicianId: technician.id,
      preferredTechnicianName: technician.name,
      contactName: "Alex Morgan",
      contactPhone: "+44 20 7946 0111",
      status: "CONFIRMED" as const,
      cancelledAt: null as Date | null,
      confirmedAt: at(-2, 9, 0),
      createdAt: at(-3, 11, 0),
    },
    {
      id: "demo-en-booking-pending",
      reference: `B-${TODAY_COMPACT}-DEMO02`,
      workOrderId: ID.workOrders.bookingRequest,
      customerId: northwind.id,
      requestedDate: day(2),
      requestedFrom: "09:00",
      requestedTo: "11:00",
      serviceType: "Gate safety inspection",
      siteId: ID.sites.northwindHead,
      visitId: null as string | null,
      equipmentId: ID.products.gateOperator,
      equipmentLabel: "Gate Operator GO-400",
      preferredTechnicianId: null as string | null,
      preferredTechnicianName: null as string | null,
      contactName: "Alex Morgan",
      contactPhone: "+44 20 7946 0111",
      status: "PENDING" as const,
      cancelledAt: null as Date | null,
      confirmedAt: null as Date | null,
      createdAt: at(-1, 15, 0),
    },
  ];
  for (const booking of bookingRequests) {
    await prisma.bookingRequest.upsert({
      where: { id: booking.id },
      update: booking,
      create: booking,
    });
  }
  const bookingEvents = [
    {
      id: "demo-en-booking-event-created-1",
      bookingRequestId: "demo-en-booking-confirmed",
      type: "CREATED" as const,
      message: "Booking request submitted from the customer portal.",
      requestedDate: day(0),
      requestedFrom: "13:00",
      requestedTo: "15:00",
      actorName: "Alex Morgan",
      createdAt: at(-3, 11, 0),
    },
    {
      id: "demo-en-booking-event-confirmed-1",
      bookingRequestId: "demo-en-booking-confirmed",
      type: "CONFIRMED" as const,
      message: "Booking confirmed and assigned to Demo Technician.",
      requestedDate: day(0),
      requestedFrom: "13:00",
      requestedTo: "15:00",
      actorName: "Demo Office",
      createdAt: at(-2, 9, 0),
    },
    {
      id: "demo-en-booking-event-created-2",
      bookingRequestId: "demo-en-booking-pending",
      type: "CREATED" as const,
      message: "Booking request submitted from the customer portal.",
      requestedDate: day(2),
      requestedFrom: "09:00",
      requestedTo: "11:00",
      actorName: "Alex Morgan",
      createdAt: at(-1, 15, 0),
    },
  ];
  for (const event of bookingEvents) {
    await prisma.bookingRequestEvent.upsert({
      where: { id: event.id },
      update: event,
      create: event,
    });
  }

  /* --- 18. Meldinger og samtykke ----------------------------------------- */
  const threads = [
    {
      id: "demo-en-thread-northwind",
      threadKey: `demo-en:customer:${northwind.id}:contact:${alex.id}:wo:${ID.workOrders.plannedGateService}`,
      customerId: northwind.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.plannedGateService,
      contactId: alex.id,
      subject: "Gate access for this afternoon's service",
      unreadCount: 1,
      lastMessageAt: minutesFromNow(-25),
      createdAt: at(-1, 10, 0),
    },
    {
      id: "demo-en-thread-brightgate",
      threadKey: `demo-en:customer:${brightgate.id}:contact:${daniel.id}:wo:${ID.workOrders.barrierEmergency}`,
      customerId: brightgate.id,
      departmentId: department.id,
      workOrderId: ID.workOrders.barrierEmergency,
      contactId: daniel.id,
      subject: "Barrier stuck at Canary Wharf Plaza",
      unreadCount: 0,
      lastMessageAt: minutesFromNow(-15),
      createdAt: minutesFromNow(-125),
    },
  ];
  for (const thread of threads) {
    await prisma.messageThread.upsert({
      where: { id: thread.id },
      update: thread,
      create: thread,
    });
  }

  const messages = [
    {
      id: "demo-en-message-nw-1",
      threadId: "demo-en-thread-northwind",
      direction: "INBOUND",
      channel: "PORTAL",
      body: "Good morning – the side gate will be unlocked for your technician this afternoon. Please use the service entrance on Kingsway.",
      authorUserId: null as string | null,
      fromAddress: "Alex Morgan",
      toAddress: null as string | null,
      readAt: at(-1, 10, 5),
      createdAt: minutesFromNow(-60),
    },
    {
      id: "demo-en-message-nw-2",
      threadId: "demo-en-thread-northwind",
      direction: "OUTBOUND",
      channel: "PORTAL",
      body: "Thanks Alex – we have noted the access instructions for the planned maintenance visit.",
      authorUserId: office.id,
      fromAddress: null as string | null,
      toAddress: "Alex Morgan",
      readAt: minutesFromNow(-35),
      createdAt: minutesFromNow(-40),
    },
    {
      id: "demo-en-message-nw-3",
      threadId: "demo-en-thread-northwind",
      direction: "INBOUND",
      channel: "PORTAL",
      body: "Will the technician need parking on site?",
      authorUserId: null as string | null,
      fromAddress: "Alex Morgan",
      toAddress: null as string | null,
      readAt: null,
      createdAt: minutesFromNow(-25),
    },
    {
      id: "demo-en-message-bg-1",
      threadId: "demo-en-thread-brightgate",
      direction: "INBOUND",
      channel: "SMS",
      body: "Hi, the car park barrier at Canary Wharf Plaza is stuck in the raised position. Can someone attend urgently?",
      authorUserId: null as string | null,
      fromAddress: "+44 20 7946 0211",
      toAddress: null as string | null,
      readAt: minutesFromNow(-120),
      createdAt: minutesFromNow(-125),
    },
    {
      id: "demo-en-message-bg-2",
      threadId: "demo-en-thread-brightgate",
      direction: "OUTBOUND",
      channel: "SMS",
      body: "We have dispatched Demo Technician and raised an emergency call-out. ETA around 45 minutes.",
      authorUserId: office.id,
      fromAddress: null as string | null,
      toAddress: "+44 20 7946 0211",
      readAt: minutesFromNow(-115),
      createdAt: minutesFromNow(-120),
    },
    {
      id: "demo-en-message-bg-3",
      threadId: "demo-en-thread-brightgate",
      direction: "OUTBOUND",
      channel: "SMS",
      body: "On my way to site now – I will check the control board first.",
      authorUserId: technician.id,
      fromAddress: null as string | null,
      toAddress: "+44 20 7946 0211",
      readAt: null,
      createdAt: minutesFromNow(-15),
    },
  ];
  for (const message of messages) {
    await prisma.message.upsert({
      where: { id: message.id },
      update: message,
      create: message,
    });
  }

  await prisma.channelPreference.upsert({
    where: { contactId_channel: { contactId: alex.id, channel: "SMS" } },
    update: {
      customerId: northwind.id,
      optedIn: true,
      optedOut: false,
      consentedAt: at(-30, 9, 0),
      optedOutAt: null,
      source: "Customer portal",
    },
    create: {
      id: "demo-en-channel-pref-alex-sms",
      contactId: alex.id,
      customerId: northwind.id,
      channel: "SMS",
      optedIn: true,
      optedOut: false,
      consentedAt: at(-30, 9, 0),
      source: "Customer portal",
    },
  });
  await prisma.channelPreference.upsert({
    where: { contactId_channel: { contactId: daniel.id, channel: "SMS" } },
    update: {
      customerId: brightgate.id,
      optedIn: true,
      optedOut: false,
      consentedAt: at(-45, 9, 0),
      optedOutAt: null,
      source: "Service agreement",
    },
    create: {
      id: "demo-en-channel-pref-daniel-sms",
      contactId: daniel.id,
      customerId: brightgate.id,
      channel: "SMS",
      optedIn: true,
      optedOut: false,
      consentedAt: at(-45, 9, 0),
      source: "Service agreement",
    },
  });

  /* --- 19. Varsler ------------------------------------------------------- */
  const notifications = [
    {
      id: "demo-en-notification-tech-assignment",
      userId: technician.id,
      type: "ASSIGNMENT",
      title: "New work order assigned: Emergency call-out – car park barrier stuck",
      body: "Brightgate Property Group – Canary Wharf Plaza. Priority: urgent.",
      sourceLabel: "Work order: Emergency call-out – car park barrier stuck",
      href: `/mine-oppdrag/${ID.workOrders.barrierEmergency}`,
      readAt: null as Date | null,
      dedupeKey: `demo-en:notification:assignment:${ID.workOrders.barrierEmergency}`,
      createdAt: minutesFromNow(-120),
    },
    {
      id: "demo-en-notification-admin-report",
      userId: admin.id,
      type: "REPORT_READY",
      title: "Report ready for review: Service Report – HVAC",
      body: "Demo Technician locked report R-DEMO-1002 with one deviation.",
      sourceLabel: "Work order: Quarterly HVAC service – air handling unit",
      href: `/oppdrag/${ID.workOrders.hvacQuarterly}`,
      readAt: null as Date | null,
      dedupeKey: `demo-en:notification:report:${ID.reports.hvac}`,
      createdAt: at(-1, 12, 15),
    },
    {
      id: "demo-en-notification-office-booking",
      userId: office.id,
      type: "BOOKING",
      title: "New booking request: Gate safety inspection",
      body: "Northwind Facilities Ltd requested a visit from 09:00 to 11:00 in two days.",
      sourceLabel: "Booking: Gate safety inspection",
      href: "/bookinger",
      readAt: null as Date | null,
      dedupeKey: "demo-en:notification:booking:demo-en-booking-pending",
      createdAt: at(-1, 15, 5),
    },
    {
      id: "demo-en-notification-customer-report",
      userId: customerUser.id,
      type: "REPORT_READY",
      title: "Service report available: Door closer adjustment and safety check",
      body: "Your service report is ready to view and acknowledge in the customer portal.",
      sourceLabel: "Work order: Door closer adjustment and safety check",
      href: "/kundeportal/rapporter",
      readAt: null as Date | null,
      dedupeKey: `demo-en:notification:customer-report:${ID.reports.doorCloser}`,
      createdAt: at(-3, 12, 0),
    },
    {
      id: "demo-en-notification-admin-overdue",
      userId: admin.id,
      type: "OVERDUE",
      title: "Overdue invoice: Annual roller shutter inspection",
      body: "Harbour Point Retail has an invoice that is past its due date.",
      sourceLabel: "Invoice: Annual roller shutter inspection",
      href: `/faktura/${ID.invoices.shutterInspection}`,
      readAt: at(-1, 8, 0),
      dedupeKey: `demo-en:notification:overdue:${ID.invoices.shutterInspection}`,
      createdAt: at(-6, 8, 0),
    },
    {
      id: "demo-en-notification-tech-message",
      userId: technician.id,
      type: "MESSAGE",
      title: "New message from Northwind Facilities Ltd",
      body: "Will the technician need parking on site?",
      sourceLabel: "Message: Gate access for this afternoon's service",
      href: "/meldinger",
      readAt: null as Date | null,
      dedupeKey: "demo-en:notification:message:demo-en-message-nw-3",
      createdAt: minutesFromNow(-25),
    },
  ];
  for (const notification of notifications) {
    await prisma.notification.upsert({
      where: { id: notification.id },
      update: { ...notification, emailSentAt: new Date() },
      create: { ...notification, emailSentAt: new Date() },
    });
  }

  /* --- 20. Kommentarer, anmeldelser og dokumenter ------------------------ */
  const comments = [
    {
      id: "demo-en-comment-0003-1",
      workOrderId: ID.workOrders.barrierEmergency,
      content: "Customer called at 07:45 – barrier stuck in the raised position and traffic is backing up.",
      authorName: office.name,
      createdAt: minutesFromNow(-125),
    },
    {
      id: "demo-en-comment-0003-2",
      workOrderId: ID.workOrders.barrierEmergency,
      content: "On site. Control board has no power; checking the supply and motor limit switches.",
      authorName: technician.name,
      createdAt: minutesFromNow(-20),
    },
    {
      id: "demo-en-comment-0006-1",
      workOrderId: ID.workOrders.doorCloserService,
      content: "Door closer adjusted and safety edge tested. Customer signed on site.",
      authorName: technician.name,
      createdAt: at(-3, 11, 35),
    },
  ];
  for (const comment of comments) {
    await prisma.comment.upsert({
      where: { id: comment.id },
      update: { ...comment, authorName: comment.authorName },
      create: comment,
    });
  }

  const reviews = [
    {
      id: "demo-en-review-hvac",
      workOrderId: ID.workOrders.hvacQuarterly,
      visitId: ID.visits.hvacQuarterly,
      tokenHash: "demo-en-review-token-hvac-0001",
      score: 5,
      comment: "Very professional and tidy. Explained the follow-up clearly.",
      requestedAt: at(-1, 13, 0),
      submittedAt: at(-1, 16, 30),
      createdAt: at(-1, 12, 30),
    },
    {
      id: "demo-en-review-door-closer",
      workOrderId: ID.workOrders.doorCloserService,
      visitId: ID.visits.doorCloserService,
      tokenHash: "demo-en-review-token-door-closer-0002",
      score: null as number | null,
      comment: null as string | null,
      requestedAt: at(-3, 12, 0),
      submittedAt: null as Date | null,
      createdAt: at(-3, 11, 50),
    },
  ];
  for (const review of reviews) {
    await prisma.review.upsert({
      where: { id: review.id },
      update: review,
      create: review,
    });
  }

  const documentFolder = await prisma.documentFolder.upsert({
    where: { id: "demo-en-document-folder-manuals" },
    update: { name: "Operations Manuals" },
    create: { id: "demo-en-document-folder-manuals", name: "Operations Manuals" },
  });
  const documentTagManual = await prisma.documentTag.upsert({
    where: { name: "Manual" },
    update: { color: "#2563eb" },
    create: { id: "demo-en-document-tag-manual", name: "Manual", color: "#2563eb" },
  });

  const documentSpecs = [
    {
      id: "demo-en-document-gate-manual",
      uploadId: "demo-en-upload-gate-manual",
      title: "Gate Operator GO-400 – Installation and Service Manual",
      description:
        "Operating and service instructions for the GO-400 gate operator, including safety checks and torque settings.",
      fileName: "Gate Operator GO-400 - Installation and Service Manual.pdf",
      storedName: "demo-en-gate-operator-go400-manual.pdf",
      text:
        "Gate Operator GO-400 installation and service manual. Isolate power before opening the cover. Check the safety edge, emergency stop and force settings after every adjustment. Torque the motor mounting bolts to 35 Nm. Lubricate the chain every 500 cycles.",
      createdAtOffsetDays: -12,
    },
    {
      id: "demo-en-document-service-agreement",
      uploadId: "demo-en-upload-service-agreement",
      title: "Northwind Facilities – Service Agreement Summary",
      description:
        "Signed summary of the annual gate and door service agreement for Northwind Facilities Ltd.",
      fileName: "Northwind Facilities - Service Agreement Summary.pdf",
      storedName: "demo-en-northwind-service-agreement-summary.pdf",
      text:
        "Service agreement summary between Eqal Demo Services Ltd and Northwind Facilities Ltd. The agreement covers annual service of gates and automatic doors at Head Office, with a standard four-hour response SLA during business hours.",
      createdAtOffsetDays: -30,
    },
  ];

  let documentWriteWarning = false;
  const directory = uploadDirectory();
  try {
    await fs.mkdir(directory, { recursive: true });
  } catch {
    documentWriteWarning = true;
  }

  for (const spec of documentSpecs) {
    const pdf = buildSimplePdf(`Eqal Demo Services - ${spec.text}`);
    if (!documentWriteWarning) {
      try {
        await fs.writeFile(path.join(directory, spec.storedName), pdf);
      } catch {
        documentWriteWarning = true;
      }
    }
    const document = await prisma.document.upsert({
      where: { id: spec.id },
      update: {
        title: spec.title,
        description: spec.description,
        fileName: spec.fileName,
        filePath: `/uploads/${spec.storedName}`,
        fileSize: pdf.length,
        mimeType: "application/pdf",
        pageTexts: JSON.stringify([{ page: 1, text: spec.text }]),
        folderId: documentFolder.id,
        customerId: northwind.id,
        productId: ID.products.gateOperator,
        uploadedBy: admin.name,
        createdAt: at(spec.createdAtOffsetDays, 9, 0),
        tags: { set: [{ id: documentTagManual.id }] },
      },
      create: {
        id: spec.id,
        title: spec.title,
        description: spec.description,
        fileName: spec.fileName,
        filePath: `/uploads/${spec.storedName}`,
        fileSize: pdf.length,
        mimeType: "application/pdf",
        pageTexts: JSON.stringify([{ page: 1, text: spec.text }]),
        folderId: documentFolder.id,
        customerId: northwind.id,
        productId: ID.products.gateOperator,
        uploadedBy: admin.name,
        createdAt: at(spec.createdAtOffsetDays, 9, 0),
        tags: { connect: [{ id: documentTagManual.id }] },
      },
    });
    await prisma.upload.upsert({
      where: { id: spec.uploadId },
      update: {
        storedName: spec.storedName,
        originalName: spec.fileName,
        mimeType: "application/pdf",
        size: pdf.length,
        ownerType: "DOCUMENT",
        ownerId: document.id,
        departmentId: department.id,
        customerId: northwind.id,
        uploadedById: admin.id,
        createdAt: at(spec.createdAtOffsetDays, 9, 0),
      },
      create: {
        id: spec.uploadId,
        storedName: spec.storedName,
        originalName: spec.fileName,
        mimeType: "application/pdf",
        size: pdf.length,
        ownerType: "DOCUMENT",
        ownerId: document.id,
        departmentId: department.id,
        customerId: northwind.id,
        uploadedById: admin.id,
        createdAt: at(spec.createdAtOffsetDays, 9, 0),
      },
    });
  }

  /* --- 21. Branding, e-post, SMS, fakturering og kart ------------------- */
  const existingBranding = await prisma.branding.findFirst();
  if (existingBranding) {
    await prisma.branding.update({
      where: { id: existingBranding.id },
      data: { companyName: "Eqal Demo Services Ltd", primaryColor: "#2563eb" },
    });
  } else {
    await prisma.branding.create({
      data: {
        id: "demo-en-branding",
        companyName: "Eqal Demo Services Ltd",
        primaryColor: "#2563eb",
      },
    });
  }

  await prisma.emailSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      fromName: "Eqal Demo Services",
      fromAddress: "no-reply@demo.eqal.no",
      replyTo: "office@demo.eqal.no",
      quoteSent: true,
      invoiceSent: true,
      paymentReceived: true,
      bookingRequested: true,
      bookingConfirmed: true,
      bookingCancelled: true,
      workOrderAssigned: true,
    },
  });

  await prisma.smsSetting.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      defaultLocale: "en",
      optOutKeywords: ["STOP", "UNSUBSCRIBE", "CANCEL", "STOPP", "MELD AV"],
      optInKeywords: ["START", "YES", "SUBSCRIBE", "JA", "MELD PÅ"],
      monthlyCap: 0,
    },
  });

  const smsTemplates = [
    {
      eventKey: "BOOKING_CONFIRMED",
      body:
        "Hello {contactName}, your booking with {companyName} is confirmed for {date} at {time}. Reference: {reference}.",
      variables: ["contactName", "companyName", "date", "time", "reference"],
    },
    {
      eventKey: "VISIT_REMINDER",
      body:
        "Hello {contactName}, a reminder that {technicianName} from {companyName} will visit on {date} at {time} for {workOrderTitle}.",
      variables: ["contactName", "technicianName", "companyName", "date", "time", "workOrderTitle"],
    },
  ];
  for (const template of smsTemplates) {
    await prisma.smsTemplate.upsert({
      where: { eventKey_locale: { eventKey: template.eventKey, locale: "en" } },
      update: { body: template.body, variables: template.variables, isActive: true },
      create: {
        eventKey: template.eventKey,
        locale: "en",
        body: template.body,
        variables: template.variables,
        isActive: true,
      },
    });
  }

  for (const rule of [
    { id: "demo-en-reminder-sms-24", channel: "SMS", offsetHours: 24, templateKey: "VISIT_REMINDER" },
    { id: "demo-en-reminder-email-2", channel: "EMAIL", offsetHours: 2, templateKey: "VISIT_REMINDER" },
  ]) {
    const data = {
      departmentId: department.id,
      channel: rule.channel,
      offsetHours: rule.offsetHours,
      templateKey: rule.templateKey,
      quietStartHour: 21,
      quietEndHour: 7,
      timezone: "Europe/Oslo",
      maxPerVisit: 2,
      isActive: true,
    };
    await prisma.reminderRule.upsert({
      where: { id: rule.id },
      update: data,
      create: { id: rule.id, ...data },
    });
  }

  await prisma.billingSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      vatRate: "25",
      invoiceDueDays: 14,
      quoteValidityDays: 30,
      approvalTokenTtlHours: 72,
      invoicePrefix: "F",
      nextInvoiceNumber: 4,
      creditNotePrefix: "K",
      nextCreditNoteNumber: 1,
    },
  });

  await prisma.mapSettings.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      provider: "osm",
      defaultLayer: "osm",
      defaultZoom: 11,
      centerLat: 51.5074,
      centerLng: -0.1278,
      scrollWheelZoom: true,
    },
  });

  await prisma.workOrderSettings.upsert({
    where: { id: "default" },
    update: {},
    create: { id: "default", defaultStatus: "PENDING" },
  });

  /* --- 22. Revisjonslogg (append-only, opprettes bare når den mangler) --- */
  const auditSeeds = [
    {
      id: "demo-en-audit-0002-created",
      entityType: "WorkOrder",
      entityId: ID.workOrders.plannedGateService,
      action: "Office created work order: Planned maintenance – main entrance gate",
      userName: admin.name ?? "Demo Admin",
      actorId: admin.id,
      departmentId: department.id,
      createdAt: at(-3, 9, 5),
    },
    {
      id: "demo-en-audit-0003-status",
      entityType: "WorkOrder",
      entityId: ID.workOrders.barrierEmergency,
      action: "Work order status changed to IN_PROGRESS",
      userName: technician.name ?? "Demo Technician",
      actorId: technician.id,
      departmentId: department.id,
      metadata: { from: "PLANNED", to: "IN_PROGRESS" },
      createdAt: minutesFromNow(-20),
    },
    {
      id: "demo-en-audit-0005-report",
      entityType: "WorkOrder",
      entityId: ID.workOrders.hvacQuarterly,
      action: "Technician locked report R-DEMO-1002 with one deviation",
      userName: technician.name ?? "Demo Technician",
      actorId: technician.id,
      departmentId: department.id,
      createdAt: at(-1, 12, 10),
    },
    {
      id: "demo-en-audit-0006-invoice",
      entityType: "WorkOrder",
      entityId: ID.workOrders.doorCloserService,
      action: "Office sent invoice F-DEMO-90001",
      userName: office.name ?? "Demo Office",
      actorId: office.id,
      departmentId: department.id,
      createdAt: at(-3, 15, 5),
    },
  ];
  // Revisjonsradene skrives i kronologisk rekkefølge med gyldig hash-kjede,
  // slik at revisjonssiden i demoen kan verifisere kjeden uten brudd.
  const previousAudit = await prisma.auditLog.findFirst({
    orderBy: { seq: "desc" },
    select: { hash: true },
  });
  let prevHash: string | null = previousAudit?.hash ?? null;
  const orderedAuditSeeds = [...auditSeeds].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  for (const log of orderedAuditSeeds) {
    const existing = await prisma.auditLog.findUnique({
      where: { id: log.id },
      select: { id: true },
    });
    if (existing) continue;
    const hash = seedAuditHash(
      {
        entityType: log.entityType,
        entityId: log.entityId,
        action: log.action,
        userName: log.userName,
        actorId: log.actorId ?? null,
        departmentId: log.departmentId ?? null,
        metadata: (log as { metadata?: unknown }).metadata ?? null,
        createdAt: log.createdAt,
      },
      prevHash,
    );
    await prisma.auditLog.create({
      data: { ...log, prevHash, hash },
    });
    prevHash = hash;
  }

  /* --- 23. Oppsummering og verifisering ---------------------------------- */
  const [userCount, customerCount, productCount, workOrderCount, visitCount, reportCount, templateCount, hmsTemplateCount, quoteCount, invoiceCount, inventoryCount, expenseCount] =
    await Promise.all([
      prisma.user.count({
        where: { email: { in: ["admin@demo.eqal.no", "office@demo.eqal.no", "tech@demo.eqal.no", "customer@demo.eqal.no"] } },
      }),
      prisma.customer.count({
        where: { id: { in: Object.values(ID.customers) } },
      }),
      prisma.product.count({ where: { id: { in: Object.values(ID.products) } } }),
      prisma.workOrder.count({ where: { id: { in: Object.values(ID.workOrders) } } }),
      prisma.visit.count({ where: { id: { in: Object.values(ID.visits) } } }),
      prisma.report.count({ where: { id: { in: Object.values(ID.reports) } } }),
      prisma.template.count({ where: { id: { in: Object.values(ID.templates) } } }),
      prisma.template.count({
        where: {
          id: { in: SEED_DEMO_EN_HMS_TEMPLATES.map((template) => template.id) },
        },
      }),
      prisma.quote.count({ where: { id: { in: Object.values(ID.quotes) } } }),
      prisma.invoice.count({ where: { id: { in: Object.values(ID.invoices) } } }),
      prisma.inventoryItem.count({ where: { id: { in: Object.values(ID.items) } } }),
      prisma.expense.count({
        where: { id: { in: ["demo-en-expense-parking", "demo-en-expense-fan-parts", "demo-en-expense-congestion"] } },
      }),
    ]);

  console.log("\n✔ English demo seed complete.");
  console.log(`  Department: ${department.name}`);
  console.log(`  Demo users: ${userCount}/4 (admin@demo.eqal.no, office@demo.eqal.no, tech@demo.eqal.no, customer@demo.eqal.no – password Demo1234!)`);
  console.log(`  Customers: ${customerCount}/4`);
  console.log(`  Equipment: ${productCount}/8`);
  console.log(`  Templates: ${templateCount}/3 demo + ${hmsTemplateCount}/6 built-in HSE`);
  console.log(`  Work orders: ${workOrderCount}/13`);
  console.log(`  Visits: ${visitCount}/10 (including one ON_SITE and one EN_ROUTE today)`);
  console.log(`  Reports: ${reportCount}/2 with units, photos and signatures`);
  console.log(`  Quotes: ${quoteCount}/3, invoices: ${invoiceCount}/3`);
  console.log(`  Inventory items: ${inventoryCount}/6, expenses: ${expenseCount}/3`);
  console.log(`  Demo customer portal: customer@demo.eqal.no (${northwind.name})`);
  if (documentWriteWarning) {
    console.warn("  ⚠ Could not write demo PDF files to the upload directory; document rows were still created.");
  }
  console.log(`  Today (Europe/Oslo): ${dateOnlyString(TODAY)}`);
}

main()
  .catch((error) => {
    console.error("✖ English demo seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
