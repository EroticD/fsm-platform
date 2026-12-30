import { describe, expect, it } from "vitest";
import { canSubmitReport } from "./submit-connectivity";

describe("canSubmitReport", () => {
  it("tillater innsending når skjemaet er på nett og enhetskravet er oppfylt", () => {
    expect(canSubmitReport({ online: true })).toBe(true);
    expect(
      canSubmitReport({ online: true, pending: false, missingUnits: false }),
    ).toBe(true);
  });

  it("blokkerer innsending offline", () => {
    expect(canSubmitReport({ online: false })).toBe(false);
  });

  it("blokkerer innsending mens server-handlingen kjører", () => {
    expect(canSubmitReport({ online: true, pending: true })).toBe(false);
  });

  it("blokkerer innsending når malen krever enheter som mangler", () => {
    expect(canSubmitReport({ online: true, missingUnits: true })).toBe(false);
  });

  it("blokkerer innsending når en eller flere enheter ikke er vurdert", () => {
    expect(canSubmitReport({ online: true, missingAssessment: true })).toBe(
      false,
    );
  });

  it("blokkerer innsending når både nett og enheter mangler", () => {
    expect(canSubmitReport({ online: false, missingUnits: true })).toBe(false);
  });

  it("blokkerer innsending når påkrevde sjekkpunkter mangler svar", () => {
    expect(canSubmitReport({ online: true, missingRequired: true })).toBe(false);
  });

  it("blokkerer innsending mens bilder lastes opp eller ligger i kø", () => {
    expect(canSubmitReport({ online: true, photosBusy: true })).toBe(false);
  });
});
