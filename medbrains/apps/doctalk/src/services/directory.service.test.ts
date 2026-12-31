import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildDirectoryUrl,
  extractDoctorSlug,
  fetchPublicDoctorBySlug,
  fetchPublicDoctors,
} from "./directory.service";

describe("directory.service", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("omits empty query params and specialty=all", () => {
    expect(buildDirectoryUrl({ q: "   ", specialty: "all" })).toBe(
      "https://api.docta.lk/api/public/doctors",
    );
  });

  it("encodes search, specialty, and coordinates cleanly", () => {
    const url = buildDirectoryUrl(
      { q: "Indiranagar", specialty: "ayurveda", lat: 12.9716, lng: 77.5946 },
      "https://api.example.com/",
    );
    expect(url).toBe(
      "https://api.example.com/api/public/doctors?lat=12.9716&lng=77.5946&specialty=ayurveda&q=Indiranagar",
    );
  });

  it("forwards AbortSignal and returns an empty list on non-array payloads", async () => {
    const controller = new AbortController();
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ doctors: "bad" }), { status: 200 }));

    const rows = await fetchPublicDoctors({ q: "delhi", specialty: "all" }, controller.signal);
    expect(rows).toEqual([]);
    expect(spy).toHaveBeenCalledWith("https://api.docta.lk/api/public/doctors?q=delhi", {
      signal: controller.signal,
    });
  });

  it("extracts doctor slugs from /dr/<slug> and /d/<slug> paths", () => {
    expect(extractDoctorSlug("/dr/sharma-clinic")).toBe("sharma-clinic");
    expect(extractDoctorSlug("/d/Dr%20Meera/")).toBe("Dr Meera");
    expect(extractDoctorSlug("/directory")).toBeNull();
  });

  it("fetchPublicDoctorBySlug returns exact case-insensitive code match", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          total: 1,
          doctors: [{ code: "Sharma-Clinic", name: "Sharma Clinic", city: "Jaipur" }],
        }),
        { status: 200 },
      ),
    );
    const match = await fetchPublicDoctorBySlug("sharma-clinic");
    expect(match?.name).toBe("Sharma Clinic");
    expect(await fetchPublicDoctorBySlug("   ")).toBeNull();
  });

  it("maps snake_case backend payloads cleanly and derives profile/booking URLs", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          total: 1,
          locality_seo_indexable: false,
          doctors: [
            {
              name: "Sunrise Clinic",
              code: "sun-01",
              doctor: "Dr. Meera Rao",
              qualification: "MBBS, MD",
              reg_number: "KMC-98765",
              specialty: "ayurveda",
              country: "in",
              city: "Bengaluru",
              locality: "Indiranagar",
              postal_code: "560038",
              phone: "9876543210",
              languages: ["English", "Kannada"],
              consult_fee: "650",
              opd_morning: "09:00-13:00",
              opd_evening: "17:00-20:00",
              lat: 12.97,
              lng: 77.64,
              distance_km: 1.4,
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const rows = await fetchPublicDoctors({ q: "Indiranagar", specialty: "all" });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "Sunrise Clinic",
      code: "sun-01",
      doctor: "Dr. Meera Rao",
      regNumber: "KMC-98765",
      postalCode: "560038",
      specialty: "ayurveda",
      country: "IN",
      languages: "English, Kannada",
      consultFee: 650,
      opdMorning: "09:00-13:00",
      opdEvening: "17:00-20:00",
      distanceKm: 1.4,
    });
    expect(rows[0]?.profileUrl).toContain("https://docta.lk/dr/sun01?");
    expect(rows[0]?.bookingUrl).toBe(rows[0]?.profileUrl);
  });

  it("throws on non-OK HTTP responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("err", { status: 503 }));
    await expect(fetchPublicDoctors({ q: "", specialty: "all" })).rejects.toThrow("HTTP 503");
  });
});
