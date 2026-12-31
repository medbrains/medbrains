/**
 * Shareable public doctor profile URL builder shared by directory, growth, and public pages.
 */
import type { ClinicProfile } from "../store/clinicTypes";

export type PublicDoctorUrlInput = Pick<
  ClinicProfile,
  | "code"
  | "name"
  | "doctor"
  | "specialty"
  | "country"
  | "consultFee"
  | "opdMorning"
  | "opdEvening"
  | "qualification"
  | "locality"
  | "city"
  | "phone"
>;

/** Builds a self-contained shareable public doctor profile URL on docta.lk. */
export function buildPublicDoctorUrl(clinic: PublicDoctorUrlInput): string {
  const slug = clinic.code.toLowerCase().replace(/[^a-z0-9]/g, "") || "clinic";
  const params = new URLSearchParams({
    n: clinic.name,
    d: clinic.doctor,
    s: clinic.specialty,
    c: clinic.country,
    f: String(clinic.consultFee),
    m: clinic.opdMorning,
    e: clinic.opdEvening,
  });
  if (clinic.qualification) params.set("q", clinic.qualification);
  if (clinic.locality) params.set("loc", clinic.locality);
  if (clinic.city) params.set("city", clinic.city);
  if (clinic.phone) params.set("p", clinic.phone);
  return `https://docta.lk/dr/${slug}?${params.toString()}`;
}
