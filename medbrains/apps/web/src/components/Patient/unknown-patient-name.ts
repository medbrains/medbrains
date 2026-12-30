import type { CreatePatientRequest } from "@medbrains/types";

type Gender = CreatePatientRequest["gender"];

/** Standard hospital placeholder identity for unidentified patients: Jane Doe (female) or John Doe (male/unknown). */
export function resolveUnknownPatientIdentity(
  isUnknown: boolean,
  gender: string | undefined,
  firstName: string,
  lastName: string,
  toGender: (g: string | null) => Gender,
): { first_name: string; last_name: string; gender: Gender } {
  if (!isUnknown) {
    return { first_name: firstName, last_name: lastName, gender: toGender(gender ?? null) };
  }
  const resolvedGender: Gender = gender ? toGender(gender) : "unknown";
  const placeholderFirst = resolvedGender === "female" ? "Jane" : "John";
  return { first_name: placeholderFirst, last_name: "Doe", gender: resolvedGender };
}

/** Display placeholder name shown in the registration review summary for an unknown patient. */
export function unknownPatientDisplayName(gender: string | undefined): string {
  return gender === "female" ? "Jane Doe" : "John Doe";
}
