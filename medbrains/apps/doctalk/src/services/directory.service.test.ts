import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDirectoryUrl, fetchPublicDoctors } from "./directory.service";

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

  it("throws on non-OK HTTP responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("err", { status: 503 }));
    await expect(fetchPublicDoctors({ q: "", specialty: "all" })).rejects.toThrow("HTTP 503");
  });
});
