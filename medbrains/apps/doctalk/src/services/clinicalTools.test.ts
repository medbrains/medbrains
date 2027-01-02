import { describe, expect, it } from "vitest";
import {
  calculateClinicalScoresTool,
  getPatientHistoryTool,
  searchClinicGuidelinesTool,
} from "./clinicalTools";

describe("clinicalTools", () => {
  it("computes deterministic BP, SpO2, qSOFA, and fever scores from vitals", () => {
    const scores = calculateClinicalScoresTool("BP 152/94 · SpO2 92% · RR 24 · 101.2 F");
    expect(scores.find((s) => s.name.includes("BP"))?.severity).toBe("high");
    expect(scores.find((s) => s.name.includes("SpO2"))?.value).toBe("92%");
    expect(scores.find((s) => s.name.includes("qSOFA"))?.value).toBe("1/2");
    expect(scores.find((s) => s.name.includes("Fever"))?.severity).toBe("caution");
  });

  it("returns cited local clinic guidelines for matching complaints", () => {
    const citations = searchClinicGuidelinesTool("Fever and cough SpO2 92%");
    expect(citations.map((c) => c.id)).toContain("icmr-cap-2019");
    expect(citations[0]?.source.length).toBeGreaterThan(0);
  });

  it("pulls patient allergies and active meds from local records", () => {
    const history = getPatientHistoryTool({
      patient: "Ramesh Iyer",
      visits: [
        {
          id: "v1",
          token: "OPD-12",
          patient: "Ramesh Iyer",
          ageSex: "58M",
          phone: "9876543210",
          complaint: "Fever",
          allergies: ["Penicillin"],
          meetUrl: "",
          status: "Waiting",
          transcript: "",
        },
      ],
      caseSheets: [],
      labs: [],
      pharmacy: [],
    });
    expect(history.allergies).toEqual(["Penicillin"]);
    expect(history.recentVisits[0]?.complaint).toBe("Fever");
  });
});
