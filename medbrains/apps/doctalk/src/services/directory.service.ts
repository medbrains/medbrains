/**
 * Public hyperlocal doctor directory API client for `/api/public/doctors`.
 */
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
  const data = (await res.json()) as { doctors?: unknown };
  return Array.isArray(data.doctors) ? (data.doctors as PublicDirectoryDoctor[]) : [];
}
