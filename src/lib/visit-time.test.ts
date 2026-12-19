import { describe, expect, it } from "vitest";
import {
  ongoingWorkMinutes,
  summarizeVisitDays,
  summarizeVisitTimes,
  summarizeWorkOrderTime,
  travelFromMinutes,
  travelMinutes,
  travelToMinutes,
  visitTimeMetrics,
  workMinutes,
} from "@/lib/visit-time";

const visit = {
  enRouteAt: new Date("2026-10-19T06:00:00.000Z"),
  onSiteAt: new Date("2026-10-19T06:30:00.000Z"),
  doneAt: new Date("2026-10-19T09:15:00.000Z"),
  travelFromEndedAt: new Date("2026-10-19T09:45:00.000Z"),
};

describe("visittid", () => {
  it("regner tilkjøring, arbeid og returkjøring i minutter", () => {
    expect(travelToMinutes(visit)).toBe(30);
    expect(travelMinutes(visit)).toBe(30);
    expect(workMinutes(visit)).toBe(165);
    expect(travelFromMinutes(visit)).toBe(30);
    expect(visitTimeMetrics(visit)).toMatchObject({
      travelToMinutes: 30,
      travelMinutes: 30,
      workMinutes: 165,
      travelFromMinutes: 30,
      totalMinutes: 225,
      started: true,
      completed: true,
    });
  });

  it("gir null når tidsstemplene mangler", () => {
    expect(
      travelToMinutes({ enRouteAt: null, onSiteAt: null, doneAt: null }),
    ).toBeNull();
    expect(
      workMinutes({
        enRouteAt: visit.enRouteAt,
        onSiteAt: null,
        doneAt: null,
      }),
    ).toBeNull();
    expect(
      travelFromMinutes({
        enRouteAt: null,
        onSiteAt: null,
        doneAt: visit.doneAt,
        travelFromEndedAt: null,
      }),
    ).toBeNull();
  });

  it("regner pågående arbeidstid fram til nå", () => {
    expect(
      ongoingWorkMinutes(
        { enRouteAt: null, onSiteAt: visit.onSiteAt, doneAt: null },
        new Date("2026-10-19T07:00:00.000Z"),
      ),
    ).toBe(30);
  });

  it("summerer flere økter og per dag med all reisetid", () => {
    const dayTwo = {
      enRouteAt: new Date("2026-10-20T06:00:00.000Z"),
      onSiteAt: new Date("2026-10-20T06:20:00.000Z"),
      doneAt: new Date("2026-10-20T08:20:00.000Z"),
      travelFromEndedAt: new Date("2026-10-20T08:40:00.000Z"),
    };

    expect(summarizeVisitTimes([visit, dayTwo])).toEqual({
      travelToMinutes: 50,
      workMinutes: 285,
      travelFromMinutes: 50,
      totalMinutes: 385,
      travelMinutes: 100,
      sessions: 2,
      completedSessions: 2,
      ongoingSessions: 0,
    });

    const days = summarizeVisitDays([
      { ...visit, startsAt: new Date("2026-10-18T22:00:00.000Z") },
      { ...dayTwo, startsAt: new Date("2026-10-19T22:00:00.000Z") },
    ]);
    expect(days).toEqual([
      {
        date: "2026-10-19",
        travelToMinutes: 30,
        workMinutes: 165,
        travelFromMinutes: 30,
        totalMinutes: 225,
        travelMinutes: 60,
        sessions: 1,
        completedSessions: 1,
        ongoingSessions: 0,
      },
      {
        date: "2026-10-20",
        travelToMinutes: 20,
        workMinutes: 120,
        travelFromMinutes: 20,
        totalMinutes: 160,
        travelMinutes: 40,
        sessions: 1,
        completedSessions: 1,
        ongoingSessions: 0,
      },
    ]);

    expect(
      summarizeWorkOrderTime([
        { ...visit, startsAt: new Date("2026-10-18T22:00:00.000Z") },
        { ...dayTwo, startsAt: new Date("2026-10-19T22:00:00.000Z") },
      ]),
    ).toMatchObject({
      travelToMinutes: 50,
      workMinutes: 285,
      travelFromMinutes: 50,
      totalMinutes: 385,
      travelMinutes: 100,
      sessions: 2,
      days: days,
    });
  });

  it("teller ikke samme tidssegment dobbelt i én visitt", () => {
    const metrics = visitTimeMetrics(visit);
    expect(metrics.totalMinutes).toBe(
      (metrics.travelToMinutes ?? 0) +
        (metrics.workMinutes ?? 0) +
        (metrics.travelFromMinutes ?? 0),
    );
  });
});

describe("visittid med pauser og arbeidsøkter", () => {
  const d = (time: string) => new Date(`2026-10-19T${time}:00.000Z`);

  it("trekker EN_ROUTE-pauser fra tilkjøringen, også flere per reise", () => {
    expect(
      travelToMinutes({
        enRouteAt: d("06:00"),
        onSiteAt: d("06:30"),
        doneAt: null,
        pauses: [
          { phase: "EN_ROUTE", startedAt: d("06:10"), endedAt: d("06:20") },
        ],
      }),
    ).toBe(20);

    expect(
      travelToMinutes({
        enRouteAt: d("06:00"),
        onSiteAt: d("06:30"),
        doneAt: null,
        pauses: [
          { phase: "EN_ROUTE", startedAt: d("06:05"), endedAt: d("06:10") },
          { phase: "EN_ROUTE", startedAt: d("06:20"), endedAt: d("06:25") },
          // ON_SITE-pause skal ikke påvirke reisetiden.
          { phase: "ON_SITE", startedAt: d("06:00"), endedAt: d("06:30") },
        ],
      }),
    ).toBe(20);
  });

  it("regner aktiv pause fram til segmentets slutt og slår sammen overlapp", () => {
    expect(
      travelToMinutes({
        enRouteAt: d("06:00"),
        onSiteAt: d("06:30"),
        doneAt: null,
        pauses: [{ phase: "EN_ROUTE", startedAt: d("06:10"), endedAt: null }],
      }),
    ).toBe(10);

    expect(
      travelToMinutes({
        enRouteAt: d("06:00"),
        onSiteAt: d("06:30"),
        doneAt: null,
        pauses: [
          { phase: "EN_ROUTE", startedAt: d("06:05"), endedAt: d("06:15") },
          { phase: "EN_ROUTE", startedAt: d("06:10"), endedAt: d("06:25") },
        ],
      }),
    ).toBe(10);
  });

  it("summerer flere arbeidsøkter og trekker ON_SITE-pauser", () => {
    const visitWithSessions = {
      enRouteAt: d("06:00"),
      onSiteAt: d("06:30"),
      doneAt: d("09:30"),
      pauses: [
        { phase: "EN_ROUTE", startedAt: d("06:10"), endedAt: d("06:20") },
        { phase: "ON_SITE", startedAt: d("08:10"), endedAt: d("08:20") },
      ],
      workSessions: [
        {
          startedAt: d("06:30"),
          endedAt: d("07:30"),
          endReason: "ABORTED",
        },
        { startedAt: d("08:00"), endedAt: null, endReason: null },
      ],
    };

    expect(workMinutes(visitWithSessions)).toBe(140);
    expect(visitTimeMetrics(visitWithSessions)).toMatchObject({
      travelToMinutes: 20,
      workMinutes: 140,
      totalMinutes: 160,
    });
  });

  it("respekterer aktiv pause og avbrutt økt i pågående arbeidstid", () => {
    const now = d("08:40");
    expect(
      ongoingWorkMinutes(
        {
          enRouteAt: null,
          onSiteAt: d("08:00"),
          doneAt: null,
          pauses: [{ phase: "ON_SITE", startedAt: d("08:10"), endedAt: null }],
          workSessions: [{ startedAt: d("08:00"), endedAt: null }],
        },
        now,
      ),
    ).toBe(10);

    // Avbrutt økt uten aktiv økt løper ikke videre til now.
    expect(
      ongoingWorkMinutes(
        {
          enRouteAt: null,
          onSiteAt: d("06:30"),
          doneAt: null,
          workSessions: [
            {
              startedAt: d("06:30"),
              endedAt: d("07:00"),
              endReason: "ABORTED",
            },
          ],
        },
        now,
      ),
    ).toBe(30);
  });

  it("beholder fallback for gamle visiter uten arbeidsøkter", () => {
    const legacy = {
      enRouteAt: d("06:00"),
      onSiteAt: d("06:30"),
      doneAt: d("08:30"),
      pauses: [{ phase: "ON_SITE", startedAt: d("07:00"), endedAt: d("07:30") }],
    };
    expect(workMinutes(legacy)).toBe(90);
    expect(summarizeVisitTimes([legacy]).workMinutes).toBe(90);
    expect(
      workMinutes({
        enRouteAt: d("06:00"),
        onSiteAt: d("06:30"),
        doneAt: d("08:30"),
      }),
    ).toBe(120);
  });
});
