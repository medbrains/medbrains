import type { Patient } from "@medbrains/types";
import { describe, expect, it } from "vitest";
import type { Column } from "@/components/data-table-types";
import copy from "../../../public/locales/en/patients.json";
import { ageGender, patientListColumns } from "./list-columns";

const FULL = [
  "uhid",
  "name",
  "phone",
  "blood_group",
  "category",
  "registration_type",
  "payment_pending",
  "next_actions",
  "actions",
].map((key) => ({ key, label: key }) as Column<Patient>);

const keys = (opdOn: boolean, basic: boolean) =>
  patientListColumns(FULL, { opdOn, basic }).map((c) => c.key);

describe("the patient list's columns", () => {
  it("show age and sex after the name in the full list too", () => {
    expect(keys(false, false)).toEqual([
      "uhid",
      "name",
      "age_gender",
      ...FULL.slice(2).map((c) => c.key),
    ]);
  });

  it("put the OPD number after the phone when the hospital keeps one", () => {
    expect(keys(true, false).slice(3, 5)).toEqual(["phone", "opd_number"]);
  });

  it("show only the basic set when the hospital chose it", () => {
    expect(keys(true, true)).toEqual([
      "uhid",
      "name",
      "age_gender",
      "phone",
      "opd_number",
      "actions",
    ]);
    expect(keys(false, true)).not.toContain("opd_number");
  });

  it("show age and sex together", () => {
    const year = new Date().getFullYear();
    expect(ageGender({ date_of_birth: `${year - 40}-01-01`, gender: "female" } as Patient)).toBe(
      "40y · F",
    );
    expect(ageGender({ date_of_birth: null, gender: "male" } as Patient)).toBe("M");
  });

  it("speak the desk's language, not the developers'", () => {
    const words = Object.values(copy).join("\n");
    expect(words).not.toMatch(/permissioned|paced search/i);
  });
});
