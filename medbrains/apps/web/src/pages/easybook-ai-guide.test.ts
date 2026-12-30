import { describe, expect, it } from "vitest";
import {
  analyzePatientIntent,
  composeStructuredBookingReason,
  DEFAULT_EASYBOOK_OPTIONS,
  estimateHealthPoints,
  filterSlotsByPeriod,
  parseBookingChannel,
  parseSlotPeriod,
  parseVisitMode,
} from "./easybook-ai-guide";

describe("easybook-ai-guide", () => {
  it("flags emergency red-flag symptoms immediately and sets 0 reward points", () => {
    const res = analyzePatientIntent("Sudden chest pain and shortness of breath");
    expect(res?.isEmergency).toBe(true);
    expect(res?.suggestedDepartment).toBe("Emergency / Casualty");
    expect(res?.estimatedHealthPoints).toBe(0);
    expect(res?.wellnessTips[0]).toContain("108");
  });

  it("returns null for empty or overly short queries", () => {
    expect(analyzePatientIntent("")).toBeNull();
    expect(analyzePatientIntent("hi")).toBeNull();
  });

  it("recommends Telehealth Video for diabetes/thyroid or report review queries", () => {
    const res = analyzePatientIntent("HbA1c diabetes report review", true);
    expect(res?.isEmergency).toBe(false);
    expect(res?.suggestedDepartment).toBe("Endocrinology & Diabetology");
    expect(res?.recommendedMode).toBe("telehealth");
    expect(res?.estimatedHealthPoints).toBe(35);
  });

  it("recommends Orthopedics in-person for knee pain and Preventive checkups for wellness", () => {
    const ortho = analyzePatientIntent("knee pain after stairs");
    expect(ortho?.suggestedDepartment).toBe("Orthopedics");
    expect(ortho?.recommendedMode).toBe("in_person");

    const wellness = analyzePatientIntent("annual master health checkup", true);
    expect(wellness?.recommendedMode).toBe("preventive");
    expect(wellness?.estimatedHealthPoints).toBe(65);

    const labHome = analyzePatientIntent("need blood test at home");
    expect(labHome?.recommendedMode).toBe("lab_home");
  });

  it("filters slots cleanly across morning, afternoon, evening, and all periods", () => {
    const slots = [
      { start_time: "09:30" },
      { start_time: "14:00" },
      { start_time: "18:15" },
      { start_time: "invalid" },
    ];
    expect(filterSlotsByPeriod(slots, "all")).toHaveLength(4);
    expect(filterSlotsByPeriod(slots, "morning").map((s) => s.start_time)).toEqual([
      "09:30",
      "invalid",
    ]);
    expect(filterSlotsByPeriod(slots, "afternoon").map((s) => s.start_time)).toEqual([
      "14:00",
      "invalid",
    ]);
    expect(filterSlotsByPeriod(slots, "evening").map((s) => s.start_time)).toEqual([
      "18:15",
      "invalid",
    ]);
  });

  it("serializes structured B2C and B2B booking metadata cleanly for HIMS OPD", () => {
    const b2c = composeStructuredBookingReason(
      {
        ...DEFAULT_EASYBOOK_OPTIONS,
        visitMode: "telehealth",
        bookingForFamily: true,
        abhaOrInsuranceTag: "12-3456-7890-1234",
      },
      "Follow-up on lab results",
    );
    expect(b2c).toBe(
      "[Mode: Telehealth Video Consult | Booked for Family | ABHA/TPA: 12-3456-7890-1234] Follow-up on lab results",
    );

    const b2b = composeStructuredBookingReason(
      {
        ...DEFAULT_EASYBOOK_OPTIONS,
        channel: "b2b",
        visitMode: "preventive",
        organizationName: "Apex Textiles HR",
        corporateOrReferralCode: "CORP-2026",
      },
      "",
    );
    expect(b2b).toBe(
      "[Mode: Preventive Health Checkup | B2B Org: Apex Textiles HR | Ref/Tariff: CORP-2026]",
    );
    expect(estimateHealthPoints("preventive", false)).toBe(50);
    expect(parseBookingChannel("b2b")).toBe("b2b");
    expect(parseBookingChannel("other")).toBe("b2c");
    expect(parseVisitMode("telehealth")).toBe("telehealth");
    expect(parseVisitMode("lab_home")).toBe("lab_home");
    expect(parseVisitMode("other")).toBe("in_person");
    expect(parseSlotPeriod("morning")).toBe("morning");
    expect(parseSlotPeriod("evening")).toBe("evening");
    expect(parseSlotPeriod("other")).toBe("all");
  });
});
