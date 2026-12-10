import type { SignInOptions } from "@medbrains/types";
import { fireEvent } from "@testing-library/react";
import { useState } from "react";
import { Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@/test/test-utils";
import pkg from "../../package.json" with { type: "json" };
import { LoginPage } from "./login";

/**
 * A refused sign-in must leave the person where they were. The hospital
 * chosen in step 1 used to live only in the page's own state, so anything
 * that remounted the page — a dev-server reload, a Suspense or error-boundary
 * reset — dropped them back to "which hospital?" with the attempt forgotten.
 */

const DEFAULT: SignInOptions = {
  single_hospital: false,
  code: "DEFAULT",
  name: "Default Hospital",
  password: true,
  providers: [],
};

/** The public demo: the only server that sends its logins. */
const DEMO: SignInOptions = {
  ...DEFAULT,
  code: "DEMO",
  name: "Demo Hospital",
  demo_login: {
    password: "medbrains123",
    users: [
      { label: "Admin", username: "admin" },
      { label: "Doctor", username: "dr_arjun" },
      { label: "Nurse", username: "nurse_priya" },
    ],
  },
};

/** What the server answers with no code; set for a single-hospital install. */
const noCodeAnswer: { current: SignInOptions | null } = vi.hoisted(() => ({ current: null }));

vi.mock("@medbrains/api/modules/public", () => ({
  publicApi: {
    getTurnstileConfig: async () => ({ sitekey: null }),
  },
}));

vi.mock("@medbrains/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@medbrains/api")>();
  return {
    ...actual,
    publicApi: {
      ...actual.publicApi,
      getTurnstileConfig: async () => ({ sitekey: null }),
    },
    api: {
      ...actual.api,
      getSignInOptions: async (code?: string) => {
        if (!code && noCodeAnswer.current) return noCodeAnswer.current;
        if (code?.toUpperCase() === "DEFAULT") return DEFAULT;
        if (code?.toUpperCase() === "DEMO") return DEMO;
        throw new actual.ApiError("not found", 404);
      },
      onboardingStatus: async () => ({ needs_setup: false, trial_open: false }),
      getTenantByHost: async () => null,
      login: async () => {
        throw new actual.ApiError("Invalid username or password", 401);
      },
    },
  };
});

/** The real English strings, so the test reads what a visitor reads. */
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  const en = (await import("../../public/locales/en/common.json")).default;
  const lookup = (key: string): unknown =>
    key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
  const t = (key: string, opts?: string | Record<string, string>) => {
    const vars = typeof opts === "object" ? opts : {};
    const text = lookup(key) ?? (typeof opts === "string" ? opts : (vars.defaultValue ?? key));
    return String(text).replace(/\{\{(\w+)\}\}/g, (_, name: string) => vars[name] ?? "");
  };
  return { ...actual, useTranslation: () => ({ t, i18n: { language: "en" } }) };
});

/** A host that can remount the login page while the router (the URL) stays. */
function Remountable() {
  const [generation, setGeneration] = useState(0);
  return (
    <>
      <button type="button" onClick={() => setGeneration((g) => g + 1)}>
        remount
      </button>
      <Routes>
        <Route path="/login" element={<LoginPage key={generation} />} />
      </Routes>
    </>
  );
}

async function chooseHospital(code: string) {
  fireEvent.change(await screen.findByTestId("login-hospital-code"), { target: { value: code } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

describe("LoginPage", () => {
  it("shows the version of the app that is running", async () => {
    render(<Remountable />, { initialEntries: ["/login"] });
    expect(await screen.findByText(`MedBrains v${pkg.version}`)).toBeInTheDocument();
  });

  it("asks a single-hospital machine for no code and offers no way to change hospital", async () => {
    noCodeAnswer.current = { ...DEFAULT, single_hospital: true };
    try {
      render(<Remountable />, { initialEntries: ["/login"] });
      await waitFor(() =>
        expect(screen.getByTestId("login-hospital-name")).toHaveTextContent("Default Hospital"),
      );
      expect(screen.getByLabelText(/Username/)).toBeInTheDocument();
      expect(screen.queryByTestId("login-hospital-code")).not.toBeInTheDocument();
      expect(screen.queryByTestId("login-change-hospital")).not.toBeInTheDocument();
    } finally {
      noCodeAnswer.current = null;
    }
  });

  it("keeps the chosen hospital across a refused attempt and a remount", async () => {
    render(<Remountable />, { initialEntries: ["/login"] });

    await chooseHospital("NO-SUCH");
    expect(await screen.findByText(/No hospital uses the code "NO-SUCH"/)).toBeInTheDocument();

    await chooseHospital("default");
    await waitFor(() =>
      expect(screen.getByTestId("login-hospital-name")).toHaveTextContent("Default Hospital"),
    );
    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: "nurse" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "wrong" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByTestId("login-error")).toHaveTextContent("Invalid username");

    fireEvent.click(screen.getByRole("button", { name: "remount" }));
    expect(await screen.findByLabelText(/Username/)).toBeInTheDocument();
    expect(screen.getByTestId("login-hospital-name")).toHaveTextContent("Default Hospital");
    expect(screen.queryByTestId("login-hospital-code")).toBeNull();
  });

  it("forgets the hospital when the person changes it", async () => {
    render(<Remountable />, { initialEntries: ["/login?hospital=default"] });
    fireEvent.click(await screen.findByTestId("login-change-hospital"));
    fireEvent.click(screen.getByRole("button", { name: "remount" }));
    await waitFor(() => expect(screen.getByTestId("login-hospital-code")).toBeInTheDocument());
  });

  it("shows no demo logins on a hospital install", async () => {
    render(<Remountable />, { initialEntries: ["/login?hospital=default"] });
    expect(await screen.findByLabelText(/Username/)).toBeInTheDocument();
    expect(screen.queryByTestId("login-demo")).toBeNull();
  });

  it("prints the demo logins and fills the form with the role a visitor picks", async () => {
    render(<Remountable />, { initialEntries: ["/login?hospital=demo"] });
    const demo = await screen.findByTestId("login-demo");
    expect(demo).toHaveTextContent("Demo credentials");
    expect(demo).toHaveTextContent("medbrains123");
    expect(demo).toHaveTextContent("nurse_priya");

    fireEvent.click(screen.getByRole("button", { name: "Use the Doctor demo login" }));
    await waitFor(() => expect(screen.getByLabelText(/Username/)).toHaveValue("dr_arjun"));
    expect(screen.getByLabelText(/^Password/)).toHaveValue("medbrains123");
  });
});
