import type { BedDashboardRow } from "@medbrains/types";
import { describe, expect, it } from "vitest";
import { filterBedDashboardRows, WARD_BOARD_QUICK_STATUSES } from "./bed-board-filters";

const SAMPLE_BEDS: BedDashboardRow[] = [
  {
    bed_state_id: "bs-1",
    bed_location_id: "loc-1",
    bed_name: "ICU-101",
    ward_id: "w-icu",
    ward_name: "Cardiac ICU",
    bed_type_name: "ICU Ventilator",
    bed_status: "occupied",
    admission_id: "adm-1",
    patient_id: "pat-1",
    patient_name: "Ramesh Kumar",
    patient_uhid: "MB-00412",
    blocked_reason: null,
  },
  {
    bed_state_id: "bs-2",
    bed_location_id: "loc-2",
    bed_name: "GEN-204",
    ward_id: "w-gen",
    ward_name: "General Ward",
    bed_type_name: "General",
    bed_status: "vacant_clean",
    admission_id: null,
    patient_id: null,
    patient_name: null,
    patient_uhid: null,
    blocked_reason: null,
  },
] as BedDashboardRow[];

describe("filterBedDashboardRows", () => {
  it("returns all beds when search is blank", () => {
    expect(filterBedDashboardRows(SAMPLE_BEDS, "   ")).toHaveLength(2);
    expect(WARD_BOARD_QUICK_STATUSES.map((s) => s.label)).toContain("Occupied");
  });

  it("matches by patient name, UHID, bed name, and ward name case-insensitively", () => {
    expect(filterBedDashboardRows(SAMPLE_BEDS, "ramesh").map((b) => b.bed_name)).toEqual([
      "ICU-101",
    ]);
    expect(filterBedDashboardRows(SAMPLE_BEDS, "mb-00412").map((b) => b.bed_name)).toEqual([
      "ICU-101",
    ]);
    expect(filterBedDashboardRows(SAMPLE_BEDS, "gen-204").map((b) => b.bed_name)).toEqual([
      "GEN-204",
    ]);
    expect(filterBedDashboardRows(SAMPLE_BEDS, "cardiac").map((b) => b.bed_name)).toEqual([
      "ICU-101",
    ]);
  });
});
