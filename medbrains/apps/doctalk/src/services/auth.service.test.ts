import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getCsrfToken,
  registerClinicOnServer,
  setCsrfToken,
  signInToServer,
  signOutFromServer,
  verifyAuthSession,
} from "./auth.service";

describe("auth.service", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("posts standalone_clinic onboarding payload with country and specialty to /api/onboarding/init", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          tenant_id: "t-123",
          user_id: "u-1",
          role: "hospital_admin",
          trial_ends_at: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const out = await registerClinicOnServer("https://api.docta.lk/", {
      hospitalName: "City Care Clinic",
      hospitalCode: "CITYCARE",
      hospitalType: "standalone_clinic",
      adminUsername: "admin",
      adminEmail: "admin@citycare.in",
      adminPassword: "StrongPassword123!",
      adminFullName: "Dr. Kavitha R.",
      countryCode: "LK",
      specialtySystem: "ayurveda",
    });
    expect(out.tenant_id).toBe("t-123");
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.docta.lk/api/onboarding/init",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
  });

  it("throws on non-OK signInToServer responses and resolves on HTTP 200", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("ok", { status: 200 }));
    await expect(
      signInToServer("https://api.docta.lk", "admin", "secret"),
    ).resolves.toBeUndefined();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("denied", { status: 401 }));
    await expect(signInToServer("https://api.docta.lk", "admin", "bad")).rejects.toThrow(
      "HTTP 401",
    );
  });

  it("verifies active session via /api/auth/me and clears cookies + CSRF on signOutFromServer", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ username: "test", role: "hospital_admin" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const session = await verifyAuthSession("https://api.docta.lk");
    expect(session).toEqual({
      authenticated: true,
      username: "test",
      role: "hospital_admin",
      tenantCode: undefined,
    });

    setCsrfToken("tok-123");
    const logoutSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    await signOutFromServer("https://api.docta.lk");
    expect(logoutSpy).toHaveBeenCalledWith(
      "https://api.docta.lk/api/auth/logout",
      expect.objectContaining({ method: "POST", credentials: "include" }),
    );
    expect(getCsrfToken()).toBe("");
  });
});
