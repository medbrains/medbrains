// The patient list's columns at this hospital: every column, or the basic set.
// Also the identity cells every patient table shares: the UHID, and age and
// sex over the date of birth, which tell two same-name patients apart (IPSG-1).

import { Stack, Text } from "@mantine/core";
import type { Patient } from "@medbrains/types";
import type { Column, ColumnAccessState } from "@/components/data-table-types";
import { OpdNumberBadge } from "@/components/Patient/OpdNumberBadge";
import { formatDate } from "@/lib/date-utils";
import classes from "../patients.module.scss";

/** The date of birth's field class; age is worked out from it, so it follows it. */
const DOB_FIELD = "patients.date_of_birth";

/** The basic set: who the patient is and how to reach them, nothing more. */
const BASIC_KEYS = ["uhid", "name", "age_gender", "phone", "opd_number", "actions"];

/** Whole years since a date of birth, or nothing when it is not known. */
function ageYears(dob: string | null | undefined, today = new Date()): number | null {
  if (!dob) return null;
  const born = new Date(`${dob}T00:00:00`);
  let age = today.getFullYear() - born.getFullYear();
  const beforeBirthday =
    today.getMonth() < born.getMonth() ||
    (today.getMonth() === born.getMonth() && today.getDate() < born.getDate());
  if (beforeBirthday) age -= 1;
  return Number.isNaN(age) ? null : age;
}

/** "40y · F", for the basic set's one column in place of age and sex. */
export function ageGender(row: Pick<Patient, "date_of_birth" | "gender">): string {
  const age = ageYears(row.date_of_birth);
  const sex = row.gender ? row.gender.charAt(0).toUpperCase() : "";
  return [age == null ? "" : `${age}y`, sex].filter(Boolean).join(" · ") || "-";
}

const OPD_COLUMN: Column<Patient> = {
  key: "opd_number",
  label: "OPD no.",
  render: (row) => <OpdNumberBadge opd={row} />,
};

/** A UHID on one line in the mono face, so "UH-2026-004210" never breaks in two. */
export function UhidText({ uhid }: { uhid: string }) {
  return (
    <Text size="sm" fw={600} ff="monospace" className={classes.nowrap}>
      {uhid}
    </Text>
  );
}

/** Whether a column's field class lets the date of birth show in the clear. */
function isDobVisible(access: ColumnAccessState): boolean {
  return access.fieldAccess === "edit" || access.fieldAccess === "view";
}

/**
 * Age and sex over the date of birth. Where the date of birth is masked or
 * hidden from this user, the age goes too (it gives the year away) and only
 * the sex shows: the column stays, so the row is still told apart by sex.
 */
export function ageSexColumn<T extends Pick<Patient, "date_of_birth" | "gender">>(
  label: string,
): Column<T> {
  return {
    key: "age_gender",
    label,
    fieldAccessKey: DOB_FIELD,
    hideWhenFieldHidden: false,
    render: (row, access) => {
      const dob = isDobVisible(access) ? row.date_of_birth : null;
      return (
        <Stack gap={0} className={classes.nowrap}>
          <Text size="sm">{ageGender({ date_of_birth: dob, gender: row.gender })}</Text>
          {dob && (
            <Text size="xs" ff="monospace" c="var(--mb-text-secondary)">
              {formatDate(dob)}
            </Text>
          )}
        </Stack>
      );
    },
  };
}

const AGE_GENDER_COLUMN = ageSexColumn<Patient>("Age / sex");

/**
 * The columns to show. Age and sex follow the name in both sets : a name alone never identifies a patient. The OPD
 * number goes after the phone when the hospital keeps one. `basic` keeps UHID,
 * name, age and sex, phone, OPD number and actions.
 */
export function patientListColumns(
  columns: Column<Patient>[],
  { opdOn, basic }: { opdOn: boolean; basic: boolean },
): Column<Patient>[] {
  /** `list` with `add` inserted after the column `key`. */
  const after = (list: Column<Patient>[], key: string, add: Column<Patient>[]) => {
    const at = list.findIndex((c) => c.key === key) + 1;
    return [...list.slice(0, at), ...add, ...list.slice(at)];
  };
  const withAge = after(columns, "name", [AGE_GENDER_COLUMN]);
  const all = after(withAge, "phone", opdOn ? [OPD_COLUMN] : []);
  return basic ? all.filter((c) => BASIC_KEYS.includes(c.key)) : all;
}
