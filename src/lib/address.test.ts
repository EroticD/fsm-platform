import { describe, expect, it } from "vitest";
import { formatAddress, workOrderAddress } from "@/lib/address";

describe("formatAddress", () => {
  it("setter sammen gate, postnummer og sted", () => {
    expect(
      formatAddress({ address: "Storgata 1", postalCode: "6002", city: "Ålesund" }),
    ).toBe("Storgata 1, 6002 Ålesund");
  });

  it("utelater tomme deler", () => {
    expect(formatAddress({ address: "Storgata 1", postalCode: "", city: "" })).toBe(
      "Storgata 1",
    );
    expect(formatAddress({ address: null, postalCode: "6002", city: "Ålesund" })).toBe(
      "6002 Ålesund",
    );
  });

  it("returnerer tom streng uten kunde", () => {
    expect(formatAddress(null)).toBe("");
    expect(formatAddress(undefined)).toBe("");
  });
});

const customer = {
  address: "Kundegata 2",
  postalCode: "6002",
  city: "Ålesund",
};

describe("workOrderAddress", () => {
  it("lar oppdragets adresse vinne over kundens", () => {
    expect(
      workOrderAddress({
        address: "Arbeidsvegen 9",
        postalCode: "6413",
        city: "Molde",
        customer,
      }),
    ).toEqual({
      address: "Arbeidsvegen 9",
      postalCode: "6413",
      city: "Molde",
      source: "workOrder",
    });
  });

  it("mikser ikke en halv oppdragsadresse med kundens poststed", () => {
    expect(
      workOrderAddress({ address: "Arbeidsvegen 9", customer }),
    ).toEqual({
      address: "Arbeidsvegen 9",
      postalCode: null,
      city: null,
      source: "workOrder",
    });

    expect(
      workOrderAddress({
        address: "Arbeidsvegen 9",
        postalCode: "6413",
        customer,
      }),
    ).toEqual({
      address: "Arbeidsvegen 9",
      postalCode: "6413",
      city: null,
      source: "workOrder",
    });
  });

  it("faller tilbake til kundens adresse når oppdraget mangler egen adresse", () => {
    expect(workOrderAddress({ customer })).toEqual({
      address: "Kundegata 2",
      postalCode: "6002",
      city: "Ålesund",
      source: "customer",
    });

    expect(
      workOrderAddress({ address: null, postalCode: "", city: "  ", customer }),
    ).toEqual({
      address: "Kundegata 2",
      postalCode: "6002",
      city: "Ålesund",
      source: "customer",
    });
  });

  it("returnerer tomme felter når verken oppdrag eller kunde har adresse", () => {
    expect(workOrderAddress({ customer: null })).toEqual({
      address: null,
      postalCode: null,
      city: null,
      source: "customer",
    });

    expect(workOrderAddress(null)).toEqual({
      address: null,
      postalCode: null,
      city: null,
      source: "customer",
    });
  });

  it("kan formateres med formatAddress", () => {
    expect(
      formatAddress(
        workOrderAddress({
          address: "Arbeidsvegen 9",
          postalCode: "6413",
          city: "Molde",
          customer,
        }),
      ),
    ).toBe("Arbeidsvegen 9, 6413 Molde");
  });
});
