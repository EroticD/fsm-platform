import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ContractDateFields, {
  addDaysToDateOnly,
  addMonthsToDateOnly,
  daysBetweenDateOnly,
  endDateForIntervalChange,
  endDateForStartChange,
} from "./ContractDateFields";

describe("addMonthsToDateOnly", () => {
  it("legger til hele måneder", () => {
    expect(addMonthsToDateOnly("2026-05-10", 12)).toBe("2027-05-10");
    expect(addMonthsToDateOnly("2026-05-10", 3)).toBe("2026-08-10");
  });

  it("bruker siste dag i måneden når startdagen ikke finnes", () => {
    expect(addMonthsToDateOnly("2026-08-31", 6)).toBe("2027-02-28");
    expect(addMonthsToDateOnly("2027-01-31", 1)).toBe("2027-02-28");
  });

  it("håndterer skuddår", () => {
    expect(addMonthsToDateOnly("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsToDateOnly("2028-02-29", 12)).toBe("2029-02-28");
  });

  it("returnerer tom streng for ugyldig dato", () => {
    expect(addMonthsToDateOnly("", 12)).toBe("");
    expect(addMonthsToDateOnly("ikke-en-dato", 12)).toBe("");
  });
});

describe("addDaysToDateOnly", () => {
  it("flytter kalenderdagen uten å bli påvirket av sommertid", () => {
    // Overgangen til sommertid i Oslo er 29. mars 2026.
    expect(addDaysToDateOnly("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDaysToDateOnly("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDaysToDateOnly("2026-10-24", 1)).toBe("2026-10-25");
  });

  it("teller dager mellom datoer i UTC", () => {
    expect(daysBetweenDateOnly("2026-03-28", "2026-03-30")).toBe(2);
    expect(daysBetweenDateOnly("2026-03-25", "2026-04-05")).toBe(11);
    expect(daysBetweenDateOnly("", "2026-04-05")).toBeNull();
  });
});

describe("endDateForStartChange", () => {
  it("beholder avtalens lengde når startdatoen flyttes", () => {
    expect(
      endDateForStartChange({
        previousStartDate: "2026-01-01",
        startDate: "2026-01-11",
        endDate: "2027-01-01",
        intervalMonths: 12,
      }),
    ).toBe("2027-01-11");
  });

  it("beholder lengden når startdatoen flyttes bakover", () => {
    expect(
      endDateForStartChange({
        previousStartDate: "2026-06-15",
        startDate: "2026-06-01",
        endDate: "2027-06-15",
        intervalMonths: 12,
      }),
    ).toBe("2027-06-01");
  });

  it("beholder lengden over sommertidsovergangen", () => {
    expect(
      endDateForStartChange({
        previousStartDate: "2026-03-25",
        startDate: "2026-04-05",
        endDate: "2027-03-25",
        intervalMonths: 12,
      }),
    ).toBe("2027-04-05");
  });

  it("setter startdato + intervall når sluttdatoen er tom", () => {
    expect(
      endDateForStartChange({
        previousStartDate: "2026-05-01",
        startDate: "2026-05-10",
        endDate: "",
        intervalMonths: 12,
      }),
    ).toBe("2027-05-10");

    expect(
      endDateForStartChange({
        previousStartDate: "2026-05-01",
        startDate: "2026-05-10",
        endDate: "",
        intervalMonths: 3,
      }),
    ).toBe("2026-08-10");
  });

  it("lar sluttdatoen stå når startdatoen er ugyldig", () => {
    expect(
      endDateForStartChange({
        previousStartDate: "2026-05-01",
        startDate: "",
        endDate: "2027-05-01",
        intervalMonths: 12,
      }),
    ).toBe("2027-05-01");
  });
});

describe("endDateForIntervalChange", () => {
  it("regner ny sluttdato fra startdato + valgt intervall", () => {
    expect(
      endDateForIntervalChange({
        startDate: "2026-05-10",
        endDate: "2027-05-10",
        previousIntervalMonths: 12,
        intervalMonths: 24,
      }),
    ).toBe("2028-05-10");
  });

  it("beholder en manuelt valgt sluttdato som avviker", () => {
    expect(
      endDateForIntervalChange({
        startDate: "2026-05-10",
        endDate: "2027-06-01",
        previousIntervalMonths: 12,
        intervalMonths: 3,
      }),
    ).toBe("2027-06-01");
  });

  it("setter sluttdato når den er tom", () => {
    expect(
      endDateForIntervalChange({
        startDate: "2026-05-10",
        endDate: "",
        previousIntervalMonths: 12,
        intervalMonths: 6,
      }),
    ).toBe("2026-11-10");
  });

  it("håndterer månedsslutt når intervallet endres", () => {
    expect(
      endDateForIntervalChange({
        startDate: "2027-01-31",
        endDate: "2027-07-31",
        previousIntervalMonths: 6,
        intervalMonths: 1,
      }),
    ).toBe("2027-02-28");
  });
});

describe("ContractDateFields", () => {
  it("overstyrer ikke en manuell sluttdato ved rendring", () => {
    const html = renderToStaticMarkup(
      createElement(ContractDateFields, {
        startId: "start",
        endId: "end",
        intervalId: "interval",
        startLabel: "Startdato",
        endLabel: "Sluttdato",
        intervalLabel: "Intervall",
        hint: "Sluttdatoen følger startdato og intervall.",
        defaultStartDate: "2026-05-10",
        defaultEndDate: "2027-06-01",
        defaultIntervalMonths: 12,
        intervalOptions: [
          { value: 3, label: "3 mnd" },
          { value: 12, label: "12 mnd" },
        ],
      }),
    );

    expect(html).toContain('value="2026-05-10"');
    expect(html).toContain('value="2027-06-01"');
    expect(html).toContain("Sluttdatoen følger startdato og intervall.");
    expect(html).toContain('name="startDate"');
    expect(html).toContain('name="endDate"');
    expect(html).toContain('name="intervalMonths"');
  });
});
