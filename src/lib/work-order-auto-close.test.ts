import { describe, expect, it } from "vitest";
import {
  DEFAULT_AUTO_CLOSE_POLICY,
  autoCloseMinutesOfDay,
  decideWorkOrderAutoClose,
  departmentAutoCloseDueReason,
  departmentAutoClosePolicy,
  fieldAutoCloseHint,
  parseAutoCloseDelayMinutes,
  parseAutoCloseMode,
  parseAutoCloseTime,
  resolveAutoClosePolicyInput,
  type AutoClosePolicy,
  type AutoCloseVisitInfo,
  type AutoCloseWorkOrderInfo,
} from "./work-order-auto-close";

const TODAY = "2026-01-15";
const FIXED_POLICY: AutoClosePolicy = {
  mode: "FIXED_TIME",
  time: "23:00",
  delayMinutes: 30,
};
const DELAY_POLICY: AutoClosePolicy = {
  mode: "AFTER_LAST_VISIT",
  time: "23:00",
  delayMinutes: 30,
};

function at(iso: string): Date {
  return new Date(iso);
}

function doneVisit(
  overrides: Partial<AutoCloseVisitInfo> = {},
): AutoCloseVisitInfo {
  return {
    id: "visit-1",
    workOrderId: "wo-1",
    status: "DONE",
    startsAt: at(`${TODAY}T08:00:00.000Z`),
    endsAt: at(`${TODAY}T16:00:00.000Z`),
    doneAt: at(`${TODAY}T14:00:00.000Z`), // 15:00 i Oslo (CET)
    travelFromEndedAt: null,
    technicianIds: ["tech-1"],
    ...overrides,
  };
}

function workOrder(
  visits: AutoCloseVisitInfo[],
  overrides: Partial<AutoCloseWorkOrderInfo> = {},
): AutoCloseWorkOrderInfo {
  return {
    id: "wo-1",
    title: "Service",
    status: "IN_PROGRESS",
    visits,
    ...overrides,
  };
}

describe("auto-close-validering", () => {
  it("godtar bare gyldige HH:mm-klokkeslett", () => {
    expect(parseAutoCloseTime("23:00")).toBe("23:00");
    expect(parseAutoCloseTime("00:00")).toBe("00:00");
    expect(parseAutoCloseTime(" 07:05 ")).toBe("07:05");
    expect(parseAutoCloseTime("24:00")).toBeNull();
    expect(parseAutoCloseTime("23:60")).toBeNull();
    expect(parseAutoCloseTime("7:05")).toBeNull();
    expect(parseAutoCloseTime("23.00")).toBeNull();
    expect(parseAutoCloseTime(null)).toBeNull();
    expect(autoCloseMinutesOfDay("23:00")).toBe(23 * 60);
  });

  it("godtar hele minutter i rimelig område", () => {
    expect(parseAutoCloseDelayMinutes(30)).toBe(30);
    expect(parseAutoCloseDelayMinutes("0")).toBe(0);
    expect(parseAutoCloseDelayMinutes("1440")).toBe(1440);
    expect(parseAutoCloseDelayMinutes("45.5")).toBeNull();
    expect(parseAutoCloseDelayMinutes("-1")).toBeNull();
    expect(parseAutoCloseDelayMinutes("1441")).toBeNull();
    expect(parseAutoCloseDelayMinutes("abc")).toBeNull();
  });

  it("godtar bare kjente modi", () => {
    expect(parseAutoCloseMode("fixed_time")).toBe("FIXED_TIME");
    expect(parseAutoCloseMode("AFTER_LAST_VISIT")).toBe("AFTER_LAST_VISIT");
    expect(parseAutoCloseMode("OFF")).toBe("OFF");
    expect(parseAutoCloseMode("UKJENT")).toBeNull();
  });

  it("faller tilbake til standardverdiene for manglende avdelingsdata", () => {
    expect(departmentAutoClosePolicy(null)).toEqual(DEFAULT_AUTO_CLOSE_POLICY);
    expect(departmentAutoClosePolicy({ autoCloseMode: "UGYLDIG" })).toEqual(
      DEFAULT_AUTO_CLOSE_POLICY,
    );
  });

  it("beholder eksisterende verdi når et felt mangler eller er ugyldig", () => {
    const existing: AutoClosePolicy = {
      mode: "AFTER_LAST_VISIT",
      time: "17:30",
      delayMinutes: 45,
    };
    expect(resolveAutoClosePolicyInput({}, existing)).toEqual(existing);
    expect(
      resolveAutoClosePolicyInput(
        {
          mode: "FIXED_TIME",
          time: "25:99",
          delayMinutes: "-4",
        },
        existing,
      ),
    ).toEqual({ ...existing, mode: "FIXED_TIME" });
    expect(
      resolveAutoClosePolicyInput(
        {
          mode: "OFF",
          time: "06:15",
          delayMinutes: "90",
        },
        existing,
      ),
    ).toEqual({ mode: "OFF", time: "06:15", delayMinutes: 90 });
  });
});

describe("decideWorkOrderAutoClose", () => {
  it("gjør ingenting når policyen er OFF", () => {
    const decision = decideWorkOrderAutoClose({
      policy: { ...FIXED_POLICY, mode: "OFF" },
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit()]),
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("policy-off");
  });

  it("lukker DONE-oppdrag ved fast klokkeslett i Europe/Oslo", () => {
    const decision = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`), // 23:05 Oslo
      workOrder: workOrder([doneVisit()]),
    });
    expect(decision.eligible).toBe(true);
    expect(decision.reason).toBe("eligible");
    // 23:00 i Oslo om vinteren er 22:00 UTC.
    expect(decision.closeAt).toEqual(at(`${TODAY}T22:00:00.000Z`));
    expect(decision.lastDoneVisitId).toBe("visit-1");
  });

  it("venter til fast klokkeslett er passert", () => {
    const decision = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T21:59:00.000Z`),
      workOrder: workOrder([doneVisit()]),
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("not-due");
    expect(decision.closeAt).toEqual(at(`${TODAY}T22:00:00.000Z`));
  });

  it("lukker ikke et besøk fullført etter dagens faste klokkeslett tilbake i tid", () => {
    const decision = decideWorkOrderAutoClose({
      policy: { ...FIXED_POLICY, time: "14:00" },
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit()]),
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("after-close-time");
  });

  it("krev at alle besøk er DONE – åpne eller aktive besøk blokkerer", () => {
    const planned = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit(), doneVisit({ id: "visit-2", status: "PLANNED", doneAt: null })]),
    });
    expect(planned.eligible).toBe(false);
    expect(planned.reason).toBe("visit-not-done");

    const active = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit(), doneVisit({ id: "visit-2", status: "ON_SITE", doneAt: null })]),
    });
    expect(active.eligible).toBe(false);
    expect(active.reason).toBe("active-visit");

    const withoutDoneAt = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit({ doneAt: null })]),
    });
    expect(withoutDoneAt.eligible).toBe(false);
    expect(withoutDoneAt.reason).toBe("visit-not-done");
  });

  it("lukker aldri et oppdrag som allerede er lukket eller uten besøk", () => {
    expect(
      decideWorkOrderAutoClose({
        policy: FIXED_POLICY,
        now: at(`${TODAY}T22:05:00.000Z`),
        workOrder: workOrder([doneVisit()], { status: "COMPLETED" }),
      }).reason,
    ).toBe("work-order-closed");

    expect(
      decideWorkOrderAutoClose({
        policy: FIXED_POLICY,
        now: at(`${TODAY}T22:05:00.000Z`),
        workOrder: workOrder([]),
      }).reason,
    ).toBe("no-visits");
  });

  it("lukker etter forsinkelse med AFTER_LAST_VISIT, med historisk lukketid", () => {
    const waiting = decideWorkOrderAutoClose({
      policy: DELAY_POLICY,
      now: at(`${TODAY}T14:29:00.000Z`),
      workOrder: workOrder([doneVisit()]),
    });
    expect(waiting.eligible).toBe(false);
    expect(waiting.reason).toBe("waiting-for-delay");
    expect(waiting.closeAt).toEqual(at(`${TODAY}T14:30:00.000Z`));

    const due = decideWorkOrderAutoClose({
      policy: DELAY_POLICY,
      now: at(`${TODAY}T14:31:00.000Z`),
      workOrder: workOrder([doneVisit()]),
    });
    expect(due.eligible).toBe(true);
    expect(due.closeAt).toEqual(at(`${TODAY}T14:30:00.000Z`));
  });

  it("lukker ikke over natten når siste besøk er fra en tidligere dag", () => {
    const decision = decideWorkOrderAutoClose({
      policy: { ...FIXED_POLICY, time: "08:00" },
      now: at(`${TODAY}T07:05:00.000Z`),
      workOrder: workOrder([
        doneVisit({ doneAt: at("2026-01-14T14:00:00.000Z") }),
      ]),
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("overnight");
  });

  it("lukker ikke når forsinkelsen krysser midnatt", () => {
    const decision = decideWorkOrderAutoClose({
      policy: { ...DELAY_POLICY, delayMinutes: 30 },
      now: at("2026-01-15T23:40:00.000Z"), // 00:40 Oslo 16. jan
      workOrder: workOrder([
        doneVisit({ doneAt: at("2026-01-15T22:50:00.000Z") }), // 23:50 Oslo
      ]),
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("overnight");
  });

  it("lukker ikke når neste besøk for samme montør er EN_ROUTE eller ON_SITE", () => {
    const other: AutoCloseVisitInfo = {
      id: "visit-next",
      workOrderId: "wo-2",
      status: "EN_ROUTE",
      startsAt: at(`${TODAY}T15:00:00.000Z`),
      doneAt: null,
      technicianIds: ["tech-1"],
    };
    const decision = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit()]),
      otherVisits: [other],
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("next-en-route");
  });

  it("lukker ikke når samme montør har et senere planlagt besøk samme dag", () => {
    const other: AutoCloseVisitInfo = {
      id: "visit-later",
      workOrderId: "wo-2",
      status: "PLANNED",
      startsAt: at(`${TODAY}T16:00:00.000Z`),
      doneAt: null,
      technicianIds: ["tech-1"],
    };
    const decision = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit()]),
      otherVisits: [other],
    });
    expect(decision.eligible).toBe(false);
    expect(decision.reason).toBe("later-visit");
  });

  it("ignorerer planlagte besøk for en annen montør og neste dag", () => {
    const otherTechnician: AutoCloseVisitInfo = {
      id: "visit-other-tech",
      workOrderId: "wo-2",
      status: "PLANNED",
      startsAt: at(`${TODAY}T16:00:00.000Z`),
      doneAt: null,
      technicianIds: ["tech-2"],
    };
    const nextDay: AutoCloseVisitInfo = {
      id: "visit-tomorrow",
      workOrderId: "wo-3",
      status: "PLANNED",
      startsAt: at("2026-01-16T08:00:00.000Z"),
      doneAt: null,
      technicianIds: ["tech-1"],
    };
    const decision = decideWorkOrderAutoClose({
      policy: FIXED_POLICY,
      now: at(`${TODAY}T22:05:00.000Z`),
      workOrder: workOrder([doneVisit()]),
      otherVisits: [otherTechnician, nextDay],
    });
    expect(decision.eligible).toBe(true);
  });
});

describe("idempotens og feltforklaring", () => {
  it("er ikke due før fast klokkeslett og én gang etterpå per dag", () => {
    const before = at(`${TODAY}T21:00:00.000Z`);
    expect(
      departmentAutoCloseDueReason({
        policy: FIXED_POLICY,
        lastRunAt: null,
        now: before,
      }),
    ).toBe("not-due");

    const after = at(`${TODAY}T22:05:00.000Z`);
    expect(
      departmentAutoCloseDueReason({
        policy: FIXED_POLICY,
        lastRunAt: null,
        now: after,
      }),
    ).toBe("due");

    expect(
      departmentAutoCloseDueReason({
        policy: FIXED_POLICY,
        lastRunAt: after,
        now: at(`${TODAY}T22:10:00.000Z`),
      }),
    ).toBe("already-ran");
  });

  it("hopper over OFF og samme tidsstempel for begge modi", () => {
    expect(
      departmentAutoCloseDueReason({
        policy: { ...FIXED_POLICY, mode: "OFF" },
        lastRunAt: null,
        now: at(`${TODAY}T22:05:00.000Z`),
      }),
    ).toBe("off");

    const now = at(`${TODAY}T14:31:00.000Z`);
    expect(
      departmentAutoCloseDueReason({
        policy: DELAY_POLICY,
        lastRunAt: now,
        now,
      }),
    ).toBe("already-ran");
  });

  it("forklarer i felt hvorfor siste kjøring ikke er lukket", () => {
    const now = at(`${TODAY}T22:05:00.000Z`);
    expect(
      fieldAutoCloseHint({
        policy: { ...FIXED_POLICY, mode: "OFF" },
        now,
        workOrder: workOrder([doneVisit()]),
      }),
    ).toEqual({ code: "off" });

    expect(
      fieldAutoCloseHint({
        policy: FIXED_POLICY,
        now,
        workOrder: workOrder([doneVisit()]),
      }),
    ).toEqual({ code: "scheduled-fixed", time: "23:00" });

    expect(
      fieldAutoCloseHint({
        policy: DELAY_POLICY,
        now: at(`${TODAY}T14:15:00.000Z`),
        workOrder: workOrder([doneVisit()]),
      }),
    ).toEqual({ code: "scheduled-delay", delayMinutes: 30 });

    expect(
      fieldAutoCloseHint({
        policy: FIXED_POLICY,
        now,
        workOrder: workOrder([
          doneVisit(),
          doneVisit({ id: "visit-2", status: "PLANNED", doneAt: null }),
        ]),
      }),
    ).toEqual({ code: "open-visits" });

    expect(
      fieldAutoCloseHint({
        policy: FIXED_POLICY,
        now,
        workOrder: workOrder([
          doneVisit(),
          doneVisit({ id: "visit-2", status: "EN_ROUTE", doneAt: null }),
        ]),
      }),
    ).toEqual({ code: "active-visit" });

    expect(
      fieldAutoCloseHint({
        policy: { ...FIXED_POLICY, time: "14:00" },
        now,
        workOrder: workOrder([doneVisit()]),
      }),
    ).toEqual({ code: "manual" });
  });
});
