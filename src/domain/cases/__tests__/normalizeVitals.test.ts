import { normalizeCaseScenario } from "../normalize";

function normalize(vitals: unknown) {
  const result = normalizeCaseScenario({
    id: "fictional-test",
    title: "Test",
    states: [{ id: "a", vitals }],
  });
  return result.states[0].vitals;
}

describe("source observations", () => {
  it("omits unobserved values instead of filling the monitor with zeroes", () => {
    expect(normalize(undefined)).toEqual({});
    expect(normalize({
      hr: null, rr: " ", btSys: false, btDia: [], spo2: {},
      tempC: NaN, bs: true, etco2: Infinity, gcs: "", painNrs: "unknown",
    })).toEqual({});
  });

  it("retains explicit zeroes and compatible numeric source strings", () => {
    expect(normalize({ hr: 0, rr: "0", spo2: 0, btSys: 0, btDia: 0, etco2: "0", tempC: "36.7" }))
      .toEqual({ hr: 0, rr: 0, spo2: 0, btSys: 0, btDia: 0, etco2: 0, temp: 36.7 });
  });
});
