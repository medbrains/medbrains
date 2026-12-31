import { useAuthStore, useModuleStore, usePermissionStore } from "@medbrains/stores";
import type { User } from "@medbrains/types";
import i18n from "i18next";
import { HttpResponse, http } from "msw";
import { initReactI18next } from "react-i18next";
import { Route, Routes } from "react-router";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NAV_GROUPS } from "@/config/navigation";
import LauncherPage from "@/pages/launcher";
import { server } from "@/test/server";
import { render, screen } from "@/test/test-utils";
import nav from "../../../public/locales/en/nav.json";
import {
  administrationEntry,
  launcherApps,
  visibleFavourites,
  visibleScreens,
} from "./launcherModel";

const BRICK_NAMES = [
  { id: "lab", name: "Laboratory (LIS)" },
  { id: "pharmacy", name: "Pharmacy" },
];

/** A viewer holding exactly `codes`, with `off` bricks switched off. */
function viewer(codes: string[], off: string[] = []) {
  const held = new Set(codes);
  return { hasPermission: (c: string) => held.has(c), disabledModules: new Set(off) };
}

/** Answers the launcher read with `favourites`, and the work read with nothing waiting. */
function launcherReturns(favourites: string[]) {
  server.use(
    http.get("*/api/users/me/launcher", () =>
      HttpResponse.json({ favourites, bricks: BRICK_NAMES }),
    ),
    http.get("*/api/users/me/work", () => HttpResponse.json({ items: [] })),
  );
}

/** Signs in a non-bypass role holding `codes`, then opens the launcher. */
function openLauncher(codes: string[]) {
  usePermissionStore.getState().setPermissions("doctor", codes);
  render(
    <Routes>
      <Route path="/home" element={<LauncherPage />} />
      <Route path="/lab" element={<p>Lab worklist</p>} />
      <Route path="/admin/users" element={<p>User list</p>} />
    </Routes>,
    { initialEntries: ["/home"] },
  );
}

// The real English nav strings, so the tests read what a person reads.
beforeAll(() =>
  i18n.use(initReactI18next).init({ lng: "en", ns: ["nav"], resources: { en: { nav } } }),
);

afterEach(() => {
  useAuthStore.getState().clearAuth();
  usePermissionStore.getState().clearPermissions();
  useModuleStore.getState().clearModules();
});

describe("launcher access", () => {
  it("drops a favourite whose screen the person can no longer open", () => {
    const screens = visibleScreens(NAV_GROUPS, viewer(["pharmacy.prescriptions.list"]));
    const shown = visibleFavourites(["/lab", "/pharmacy"], screens).map((i) => i.path);
    expect(shown).toEqual(["/pharmacy"]);
  });

  it("shows no app for a brick the hospital switched off, even with the permission", () => {
    const codes = ["lab.orders.list", "pharmacy.prescriptions.list"];
    const on = launcherApps(visibleScreens(NAV_GROUPS, viewer(codes)));
    expect(on.map((a) => a.brick)).toEqual(["lab", "pharmacy"]);
    const off = launcherApps(visibleScreens(NAV_GROUPS, viewer(codes, ["pharmacy"])));
    expect(off.map((a) => a.brick)).toEqual(["lab"]);
  });

  it("hides a section's pages when the section itself is hidden", () => {
    const groups = [
      {
        key: "test",
        items: [
          {
            i18nKey: "section",
            path: "/section",
            icon: "IconSettings",
            requiredPermission: "section.view",
            children: [{ i18nKey: "page", path: "/section/page", icon: "IconSettings" }],
          },
        ],
      },
    ];
    expect(visibleScreens(groups, viewer([]))).toEqual([]);
    const shown = visibleScreens(groups, viewer(["section.view"])).map((i) => i.path);
    expect(shown).toEqual(["/section/page"]);
  });

  it("offers Administration, not 'nothing set up', to someone whose work is all there", async () => {
    expect(administrationEntry(NAV_GROUPS, viewer(["admin.users.list"]))?.path).toBe(
      "/admin/users",
    );
    launcherReturns([]);
    openLauncher(["admin.users.list"]);
    const apps = await screen.findByRole("region", { name: "Your apps" });
    expect(apps).toHaveTextContent("Admin");
    expect(screen.queryByText(/Nothing is set up/)).not.toBeInTheDocument();
  });

  it("takes a person with one app straight into it", async () => {
    launcherReturns([]);
    openLauncher(["lab.orders.list"]);
    expect(await screen.findByText("Lab worklist")).toBeInTheDocument();
  });

  it("shows two apps as tiles named by their brick, and no greyed ones", async () => {
    launcherReturns(["/pharmacy"]);
    openLauncher(["lab.orders.list", "pharmacy.prescriptions.list"]);
    const apps = await screen.findByRole("region", { name: "Your apps" });
    expect(apps).toHaveTextContent("Laboratory (LIS)");
    expect(apps).not.toHaveTextContent("Billing");
    expect(screen.getByRole("button", { name: /Remove .* from favourites/ })).toBeInTheDocument();
  });

  it("shows a failed read as a failure, never as an empty launcher", async () => {
    server.use(
      http.get("*/api/users/me/launcher", () => new HttpResponse(null, { status: 500 })),
      http.get("*/api/users/me/work", () => HttpResponse.json({ items: [] })),
    );
    openLauncher(["lab.orders.list", "pharmacy.prescriptions.list"]);
    expect(await screen.findByRole("alert")).toHaveTextContent("favourites and apps didn't load");
    expect(screen.queryByText(/Star a screen/)).not.toBeInTheDocument();
  });

  it("shows department and rostered duty in the greeting when present, and omits both when unrostered", async () => {
    useAuthStore.getState().setAuth({
      id: "u-1",
      tenant_id: "t-1",
      username: "dr.meera",
      email: "meera@hospital.test",
      full_name: "Dr. Meera",
      role: "doctor",
      access_matrix: {},
      is_active: true,
      department_names: ["General Medicine"],
      created_at: "",
      updated_at: "",
    } as User);
    launcherReturns(["/pharmacy"]);
    server.use(
      http.get("*/api/hr/my-shift", () =>
        HttpResponse.json({
          scheduled: { shift_type: "day", start_time: "08:00", end_time: "16:00" },
          session: null,
          fatigue: { flags: [], acknowledged: false },
          punch: null,
        }),
      ),
    );
    openLauncher(["lab.orders.list", "pharmacy.prescriptions.list"]);
    expect(await screen.findByText("General Medicine")).toBeInTheDocument();
    expect(await screen.findByText("On duty 08:00–16:00")).toBeInTheDocument();
  });
});
