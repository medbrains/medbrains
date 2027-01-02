import { afterEach, describe, expect, it, vi } from "vitest";
import { generatePreOpdBrief } from "./clinicalBrief.service";

const SAMPLE_INPUT = {
  patient: "Ramesh Iyer",
  visits: [
    {
      id: "v1",
      token: "OPD-12",
      patient: "Ramesh Iyer",
      ageSex: "58M",
      phone: "9876543210",
      complaint: "Fever and cough for 3 days",
      allergies: ["Penicillin"],
      meetUrl: "",
      status: "Waiting" as const,
      transcript: "",
    },
  ],
  caseSheets: [
    {
      id: "cs1",
      visitId: "v1",
      date: "2027-01-01",
      patient: "Ramesh Iyer",
      allergies: ["Penicillin"],
      vitals: "BP 152/94 · SpO2 92% · RR 24 · 101.2 F",
      specialtyNote: "",
      assessment: "Community-acquired pneumonia",
      plan: "Repeat CXR",
      meds: ["Azithromycin 500 mg OD"],
      labs: ["CBC"],
    },
  ],
  labs: [
    {
      id: "l1",
      patient: "Ramesh Iyer",
      tests: ["CBC", "CRP"],
      resultNote: "CRP 42 mg/L",
      status: "Reported" as const,
    },
  ],
  pharmacy: [],
};

describe("clinicalBrief.service", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("builds an offline deterministic Pre-OPD brief when no LLM server is configured", async () => {
    const brief = await generatePreOpdBrief(SAMPLE_INPUT);
    expect(brief.engine).toBe("offline_tool_engine");
    expect(brief.summary).toContain("Ramesh Iyer");
    expect(brief.summary).toContain("Penicillin");
    expect(brief.citations.length).toBeGreaterThan(0);
  });

  it("executes local OpenAI-compatible E4B tool calls and returns grounded brief", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "",
                  tool_calls: [
                    { id: "tc-1", function: { name: "get_patient_history", arguments: "{}" } },
                    {
                      id: "tc-2",
                      function: {
                        name: "calculate_clinical_scores",
                        arguments: JSON.stringify({ vitals: "BP 152/94 · SpO2 92% · RR 24" }),
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    "58M with Penicillin allergy, SpO2 92% and BP 152/94; verify CAP triage.",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const brief = await generatePreOpdBrief(SAMPLE_INPUT, {
      endpointUrl: "http://127.0.0.1:11434/v1",
      model: "medgemma-2-e4b",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(brief.engine).toBe("local_e4b_tools");
    expect(brief.toolsUsed).toEqual(["get_patient_history", "calculate_clinical_scores"]);
    expect(brief.summary).toContain("SpO2 92%");
  });
});
