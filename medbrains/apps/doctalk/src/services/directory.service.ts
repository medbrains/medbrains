/**
 * Public hyperlocal doctor directory API client for `/api/public/doctors`.
 */
import { z } from "zod";
import { buildPublicDoctorUrl } from "../data/doctorUrls";
import type { CountryCode, SpecialtySystem } from "../data/packs";

export interface PublicDirectoryDoctor {
  name: string;
  code: string;
  doctor: string;
  qualification?: string;
  regNumber?: string;
  specialty: SpecialtySystem;
  country: CountryCode;
  locality?: string;
  city?: string;
  postalCode?: string;
  phone?: string;
  languages?: string;
  consultFee: number;
  opdMorning: string;
  opdEvening: string;
  lat?: number;
  lng?: number;
  distanceKm?: number;
  bookingUrl: string;
  profileUrl: string;
}

export interface DirectoryQueryParams {
  q: string;
  specialty: string;
  lat?: number;
  lng?: number;
}

const DEFAULT_API_BASE = "https://api.docta.lk";

const countrySchema = z.enum(["IN", "LK", "AE", "SA", "SG", "GB"]);
const specialtySchema = z.enum([
  "allopathy",
  "ayurveda",
  "siddha",
  "homeopathy",
  "unani",
  "dental",
  "pediatrics",
  "obgyn",
]);

const optionalText = z
  .string()
  .nullable()
  .optional()
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed ? trimmed : undefined;
  });

const rawDoctorSchema = z.object({
  name: z.string().trim().min(1),
  code: z.string().trim().min(1),
  doctor: optionalText,
  qualification: optionalText,
  reg_number: optionalText,
  specialty: z.string().nullable().optional(),
  country: z.string().nullable().optional(),
  city: optionalText,
  locality: optionalText,
  postal_code: optionalText,
  phone: optionalText,
  languages: z
    .union([z.array(z.string()), z.string()])
    .nullable()
    .optional(),
  consult_fee: z.union([z.string(), z.number()]).nullable().optional(),
  opd_morning: optionalText,
  opd_evening: optionalText,
  lat: z.number().finite().nullable().optional(),
  lng: z.number().finite().nullable().optional(),
  distance_km: z.number().finite().nullable().optional(),
});

const rawDirectoryResponseSchema = z.object({
  doctors: z.array(z.unknown()),
});

/** Parses a fee string or number from the directory API into a safe non-negative number. */
function parseConsultFee(raw: string | number | null | undefined): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  }
  if (typeof raw === "string") {
    const cleaned = raw.replace(/[^0-9.]/g, "");
    const parsed = Number.parseFloat(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }
  return 0;
}

/** Normalizes the backend `languages` field (array or string) for display. */
function formatLanguages(raw: string[] | string | null | undefined): string | undefined {
  if (Array.isArray(raw)) {
    const joined = raw
      .map((item) => item.trim())
      .filter(Boolean)
      .join(", ");
    return joined || undefined;
  }
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

/** Maps a validated snake_case backend doctor record to the UI model with derived URLs. */
function mapRawDoctor(input: unknown): PublicDirectoryDoctor | null {
  const parsed = rawDoctorSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  const row = parsed.data;
  const country = countrySchema.safeParse(row.country?.trim().toUpperCase());
  const specialty = specialtySchema.safeParse(row.specialty?.trim().toLowerCase());
  const doctorName = row.doctor ?? row.name;
  const consultFee = parseConsultFee(row.consult_fee);
  const opdMorning = row.opd_morning ?? "";
  const opdEvening = row.opd_evening ?? "";
  const url = buildPublicDoctorUrl({
    code: row.code,
    name: row.name,
    doctor: doctorName,
    specialty: specialty.success ? specialty.data : "allopathy",
    country: country.success ? country.data : "IN",
    consultFee,
    opdMorning,
    opdEvening,
    qualification: row.qualification ?? "",
    locality: row.locality ?? "",
    city: row.city ?? "",
    phone: row.phone ?? "",
  });

  return {
    name: row.name,
    code: row.code,
    doctor: doctorName,
    qualification: row.qualification,
    regNumber: row.reg_number,
    specialty: specialty.success ? specialty.data : "allopathy",
    country: country.success ? country.data : "IN",
    locality: row.locality,
    city: row.city,
    postalCode: row.postal_code,
    phone: row.phone,
    languages: formatLanguages(row.languages),
    consultFee,
    opdMorning,
    opdEvening,
    lat: row.lat ?? undefined,
    lng: row.lng ?? undefined,
    distanceKm: row.distance_km ?? undefined,
    bookingUrl: url,
    profileUrl: url,
  };
}

/** Builds the query string for `/api/public/doctors`. */
export function buildDirectoryUrl(params: DirectoryQueryParams, base = DEFAULT_API_BASE): string {
  const cleanBase = base.trim().replace(/\/+$/, "");
  const qs = new URLSearchParams();
  if (typeof params.lat === "number" && typeof params.lng === "number") {
    qs.set("lat", String(params.lat));
    qs.set("lng", String(params.lng));
  }
  if (params.specialty && params.specialty !== "all") {
    qs.set("specialty", params.specialty);
  }
  const trimmed = params.q.trim();
  if (trimmed) {
    qs.set("q", trimmed);
  }
  const suffix = qs.toString();
  return suffix ? `${cleanBase}/api/public/doctors?${suffix}` : `${cleanBase}/api/public/doctors`;
}

/** Fetches verified public clinic listings with abort support for stale searches. */
export async function fetchPublicDoctors(
  params: DirectoryQueryParams,
  signal?: AbortSignal,
  base = DEFAULT_API_BASE,
): Promise<PublicDirectoryDoctor[]> {
  const res = await fetch(buildDirectoryUrl(params, base), { signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const envelope = rawDirectoryResponseSchema.safeParse(await res.json());
  if (!envelope.success) {
    return [];
  }
  return envelope.data.doctors.flatMap((item) => {
    const mapped = mapRawDoctor(item);
    return mapped ? [mapped] : [];
  });
}

/** Extracts the clinic slug from `/dr/<slug>` or `/d/<slug>` paths, or `null` when absent. */
export function extractDoctorSlug(pathname: string): string | null {
  const match = /^\/(?:dr|d)\/([^/?#]+)/i.exec(pathname.trim());
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded || null;
  } catch {
    return match[1].trim() || null;
  }
}

/** Fetches a single published clinic profile matching `slug` (`code`), or `null` if not found. */
export async function fetchPublicDoctorBySlug(
  slug: string,
  signal?: AbortSignal,
  base = DEFAULT_API_BASE,
): Promise<PublicDirectoryDoctor | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  const rows = await fetchPublicDoctors({ q: slug.trim(), specialty: "all" }, signal, base);
  return rows.find((doc) => doc.code.toLowerCase() === clean) ?? null;
}
