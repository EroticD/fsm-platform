import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  revalidatePath: vi.fn(),
  getCurrentUser: vi.fn(),
  setVisitStatus: vi.fn(),
  finishTravelFrom: vi.fn(),
  pauseVisitTime: vi.fn(),
  resumeVisitTime: vi.fn(),
  abortVisitTravel: vi.fn(),
  abortVisitWork: vi.fn(),
  startVisitWork: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/session", () => ({ getCurrentUser: mocks.getCurrentUser }));
vi.mock("@/server/work-orders", () => ({}));
vi.mock("@/server/visits", () => ({
  setVisitStatus: mocks.setVisitStatus,
  finishTravelFrom: mocks.finishTravelFrom,
  pauseVisitTime: mocks.pauseVisitTime,
  resumeVisitTime: mocks.resumeVisitTime,
  abortVisitTravel: mocks.abortVisitTravel,
  abortVisitWork: mocks.abortVisitWork,
  startVisitWork: mocks.startVisitWork,
}));

import {
  abortVisitTravel,
  abortVisitWork,
  finishVisitTravelFrom,
  pauseVisitTime,
  resumeVisitTime,
  setVisitStatus,
  startVisitWork,
} from "./actions";

const technician = {
  id: "tech-1",
  name: "Ola Montør",
  email: "montor@example.test",
  role: "TECHNICIAN",
  isActive: true,
  departmentId: "dep-1",
};

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUser.mockResolvedValue(technician);
});

describe("setVisitStatus på feltdetaljen", () => {
  it("kaller tjenesten med montøren og revaliderer listene", async () => {
    mocks.setVisitStatus.mockResolvedValue({
      ok: true,
      data: { id: "visit-1" },
    });

    await expect(
      setVisitStatus(
        form({
          workOrderId: "wo-1",
          visitId: "visit-1",
          status: "ON_SITE",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT:/mine-oppdrag/wo-1?visitOk=1");

    expect(mocks.setVisitStatus).toHaveBeenCalledWith(
      technician,
      "visit-1",
      "ON_SITE",
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/mine-oppdrag/wo-1");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/mine-oppdrag");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/kart");
  });

  it("videresender en ulovlig overgang som inline feil", async () => {
    mocks.setVisitStatus.mockResolvedValue({
      ok: false,
      reason: "invalid",
      details: {
        code: "visits.errors.statusTransition",
        from: "PLANNED",
        to: "DONE",
      },
    });

    await expect(
      setVisitStatus(
        form({
          workOrderId: "wo-1",
          visitId: "visit-1",
          status: "DONE",
        }),
      ),
    ).rejects.toThrow(
      "NEXT_REDIRECT:/mine-oppdrag/wo-1?visitError=statusTransition",
    );

    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("avviser manglende visitt-id før tjenesten kalles", async () => {
    await expect(
      setVisitStatus(
        form({ workOrderId: "wo-1", status: "ON_SITE" }),
      ),
    ).rejects.toThrow(
      "NEXT_REDIRECT:/mine-oppdrag/wo-1?visitError=invalidInput",
    );

    expect(mocks.setVisitStatus).not.toHaveBeenCalled();
  });

  it("sender uinnlogget bruker til innlogging", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    await expect(
      setVisitStatus(
        form({
          workOrderId: "wo-1",
          visitId: "visit-1",
          status: "ON_SITE",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT:/api/auth/signin");

    expect(mocks.setVisitStatus).not.toHaveBeenCalled();
  });

  it("avslutter kjøringen etter fullført dag", async () => {
    mocks.finishTravelFrom.mockResolvedValue({
      ok: true,
      data: { id: "visit-1" },
    });

    await expect(
      finishVisitTravelFrom(
        form({ workOrderId: "wo-1", visitId: "visit-1" }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT:/mine-oppdrag/wo-1?visitOk=1");

    expect(mocks.finishTravelFrom).toHaveBeenCalledWith(technician, "visit-1");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/mine-oppdrag/wo-1");
  });

  it("viser tjenestefeil når kjøringen ikke kan avsluttes", async () => {
    mocks.finishTravelFrom.mockResolvedValue({
      ok: false,
      reason: "invalid",
      details: { code: "visits.errors.travelFromNotAvailable" },
    });

    await expect(
      finishVisitTravelFrom(
        form({ workOrderId: "wo-1", visitId: "visit-1" }),
      ),
    ).rejects.toThrow(
      "NEXT_REDIRECT:/mine-oppdrag/wo-1?visitError=travelFromNotAvailable",
    );
  });
});

describe("tidskontroll på feltdetaljen", () => {
  const cases = [
    {
      name: "pauseVisitTime",
      action: pauseVisitTime,
      service: () => mocks.pauseVisitTime,
      slug: "alreadyPaused",
    },
    {
      name: "resumeVisitTime",
      action: resumeVisitTime,
      service: () => mocks.resumeVisitTime,
      slug: "notPaused",
    },
    {
      name: "abortVisitTravel",
      action: abortVisitTravel,
      service: () => mocks.abortVisitTravel,
      slug: "invalidState",
    },
    {
      name: "abortVisitWork",
      action: abortVisitWork,
      service: () => mocks.abortVisitWork,
      slug: "noActiveWorkSession",
    },
    {
      name: "startVisitWork",
      action: startVisitWork,
      service: () => mocks.startVisitWork,
      slug: "invalidState",
    },
  ] as const;

  for (const entry of cases) {
    it(`${entry.name} kaller riktig tjenestefunksjon og redirecter til kvittering`, async () => {
      entry.service().mockResolvedValue({ ok: true, data: { id: "visit-1" } });

      await expect(
        entry.action(form({ workOrderId: "wo-1", visitId: "visit-1" })),
      ).rejects.toThrow(
        "NEXT_REDIRECT:/mine-oppdrag/wo-1?visitOk=1&dag=visit-1#visitt",
      );

      expect(entry.service()).toHaveBeenCalledWith(technician, "visit-1");
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/mine-oppdrag/wo-1");
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/mine-oppdrag");
    });

    it(`${entry.name} videresender tjenestefeil som inline kode`, async () => {
      entry.service().mockResolvedValue({
        ok: false,
        reason: "invalid",
        details: { code: `visits.errors.${entry.slug}` },
      });

      await expect(
        entry.action(form({ workOrderId: "wo-1", visitId: "visit-1" })),
      ).rejects.toThrow(
        `NEXT_REDIRECT:/mine-oppdrag/wo-1?visitError=${entry.slug}`,
      );

      expect(mocks.revalidatePath).not.toHaveBeenCalled();
    });

    it(`${entry.name} avviser manglende visitt-id før tjenesten kalles`, async () => {
      await expect(
        entry.action(form({ workOrderId: "wo-1" })),
      ).rejects.toThrow("NEXT_REDIRECT:/mine-oppdrag/wo-1?visitError=invalidInput");

      expect(entry.service()).not.toHaveBeenCalled();
    });
  }

  it("sender uinnlogget bruker til innlogging", async () => {
    mocks.getCurrentUser.mockResolvedValue(null);

    await expect(
      pauseVisitTime(form({ workOrderId: "wo-1", visitId: "visit-1" })),
    ).rejects.toThrow("NEXT_REDIRECT:/api/auth/signin");

    expect(mocks.pauseVisitTime).not.toHaveBeenCalled();
  });
});
