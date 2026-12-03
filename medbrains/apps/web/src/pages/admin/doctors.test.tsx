import type { DoctorProfile, SetupUser } from "@medbrains/types";
import { describe, expect, it, vi } from "vitest";
import { render, screen, userEvent, within } from "@/test/test-utils";

vi.mock("@/hooks/useRequirePermission", () => ({ useRequirePermission: () => {} }));
vi.mock("@medbrains/stores", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useHasPermission: (code: string) => code !== "abdm.hpr.manage",
}));

const created = {
  id: "u-new",
  full_name: "Dr Meena Raj",
  username: "meena",
  role: "doctor",
  is_active: true,
} as unknown as SetupUser;

/** The profile the users trigger made, with the typed registration copied in. */
const profile = {
  id: "p-new",
  user_id: "u-new",
  display_name: "Dr Meena Raj",
  mci_number: "TN-54321",
  qualification_string: "MBBS",
  is_active: true,
} as unknown as DoctorProfile;

let doctors: DoctorProfile[] = [];
let profileMade = true;
vi.mock("@/services/adminDoctors.service", () => ({
  adminDoctorsService: {
    listDoctors: () => Promise.resolve(doctors),
    listSignatureCredentials: () => Promise.resolve([]),
    listSetupUsers: () => Promise.resolve([]),
    listDepartments: () => Promise.resolve([]),
    createSetupUser: () => {
      doctors = profileMade ? [profile] : [];
      return Promise.resolve(created);
    },
  },
}));

const { AdminDoctorsPage } = await import("./doctors");

/** Add doctor → Create user, filled and submitted. */
async function createDoctorUser(user: ReturnType<typeof userEvent.setup>) {
  render(<AdminDoctorsPage />);
  await user.click(await screen.findByRole("button", { name: "Add doctor" }));
  await user.click(await screen.findByRole("button", { name: "Create user" }));
  const form = await screen.findByRole("dialog", { name: "Create doctor user" });
  await user.type(within(form).getByLabelText(/Full name/), "Dr Meena Raj");
  await user.type(within(form).getByLabelText(/Username/), "meena");
  await user.type(within(form).getByLabelText(/Email/), "meena@example.test");
  await user.type(within(form).getByLabelText(/Temporary password/), "Meena#Key2026");
  await user.type(within(form).getByLabelText("MCI / NMC registration"), "TN-54321");
  await user.click(within(form).getByRole("button", { name: "Create doctor user" }));
}

describe("creating a doctor user from Add doctor", () => {
  it("opens the new doctor's own registration, not a form that shows the user disabled", async () => {
    doctors = [];
    profileMade = true;
    await createDoctorUser(userEvent.setup());

    const registration = await screen.findByRole("dialog", { name: /Registration — Dr Meena Raj/ });
    expect(within(registration).getByLabelText("NMC / MCI number")).toHaveValue("TN-54321");
    expect(screen.queryByRole("dialog", { name: "Add doctor profile" })).toBeNull();
  });

  it("falls back to selecting the new user when no profile was made for it", async () => {
    doctors = [];
    profileMade = false;
    await createDoctorUser(userEvent.setup());
    const add = await screen.findByRole("dialog", { name: "Add doctor profile" });
    expect(await within(add).findByDisplayValue("Dr Meena Raj")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Registration — / })).toBeNull();
  });
});
