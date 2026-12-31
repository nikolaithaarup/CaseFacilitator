import medical from "../../../data/cases_v3_medical.json";
import trauma from "../../../data/cases_v3_trauma.json";
import hlr from "../../../data/cases_v3_hlr.json";
import { normalizeCaseScenario } from "../../domain/cases/normalize";
import type { Entry } from "../../workflow/types";
import { actions, actionById } from "../actions";
import { da, duration, evidence, matches, objectives, vitalText } from "../display";

describe("Instructor records", () => {
  it("uses a unique label catalogue covering all existing v3 triggers and objectives", () => {
    expect(actions.length).toBe(actionById.size);
    for (const raw of [...medical, ...trauma, ...hlr]) {
      const c = normalizeCaseScenario(raw);
      for (const row of [...c.expectedActions, ...c.transitions]) {
        expect(actionById.get(row.actionId)?.label).toBeTruthy();
      }
    }
  });

  it("preserves ALS objectives without presenting them as BLS requirements", () => {
    const scenario = normalizeCaseScenario({...hlr[0], category:"HLR"});
    const ids = (mode: "ALS" | "BLS") => objectives(scenario, mode).map(o=>o.actionId);
    expect(ids("ALS")).toContain("MED_AMIODARON");
    expect(ids("BLS")).not.toContain("CPR_IV_IO");
    expect(ids("BLS")).not.toContain("MED_AMIODARON");
    expect(ids("BLS")).toContain("CPR_CPR_STARTED");
  });

  it("distinguishes facilitator assessment, corrected observations and actual learner evidence", () => {
    const actionId = "CPR_CPR_STARTED";
    const base:Entry = { actionId, role:"INSTRUCTOR_LEAD", uid:"lead", eventId:"a", revision:1, createdAt:10, elapsedMs:0, label:"Test" };
    const assessment:Entry = {...base,eventId:"b",revision:2,assessment:"discuss"};
    const correction:Entry = {...base,eventId:"c",revision:3,actionId:undefined,corrects:"a"};
    const events = [base,assessment,correction];
    expect(evidence(events, actionId)).toEqual({observation:undefined,assessment:"discuss",assessor:"INSTRUCTOR_LEAD"});
    const learner:Entry = {...base,eventId:"d",role:"LEARNER_UNIT",uid:"learner",revision:4};
    expect(evidence([...events,learner],actionId).observation).toBe(learner);
    expect(evidence([...events,{...correction,eventId:"e",revision:5,corrects:"b"}],actionId).assessment).toBeUndefined();
  });

  it("keeps unavailable values distinct from zero and formats elapsed time without hour rollover", () => {
    expect(da(null)).toBe("—");
    expect(da(Number.NaN)).toBe("—");
    expect(vitalText({hr:0, rr:0, temp:36.5})).toBe("Puls 0 /min · RF 0 /min · Temp. 36,5 °C");
    expect(duration(3600050)).toBe("01:00:00");
    expect(matches("Mål blodtryk først", " FØRST  blod")).toBe(true);
  });
});
