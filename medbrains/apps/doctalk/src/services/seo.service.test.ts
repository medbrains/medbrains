import { describe, expect, it } from "vitest";
import { buildRouteSeo } from "./seo.service";

describe("seo.service", () => {
  it("indexes public landing, directory, and doctor pages with canonical URLs", () => {
    const home = buildRouteSeo("landing", "/");
    expect(home.robots).toContain("index, follow");
    expect(home.canonical).toBe("https://docta.lk/");

    const find = buildRouteSeo("find_doctors", "/find?q=chennai");
    expect(find.robots).toContain("index, follow");
    expect(find.canonical).toBe("https://docta.lk/find");

    const dr = buildRouteSeo("public_doctor", "/dr/city-clinic?n=City", "Dr. Rao · City Clinic");
    expect(dr.robots).toContain("index, follow");
    expect(dr.canonical).toBe("https://docta.lk/dr/city-clinic");
    expect(dr.title).toContain("Dr. Rao · City Clinic");
  });

  it("strictly marks private patient call, dashboard, and Meet add-on routes noindex", () => {
    expect(buildRouteSeo("patient_call", "/call/secret-room-123").robots).toBe("noindex, nofollow");
    expect(buildRouteSeo("dashboard", "/dashboard").robots).toBe("noindex, nofollow");
    expect(buildRouteSeo("meet_addon", "/meet-addon").robots).toBe("noindex, nofollow");
  });
});
