/**
 * The hospital a journey runs in: its own department, people logged in as
 * their real roles in separate browsers, and settings put back afterwards.
 *
 * Starting data (a department, a setting) is created through the API; every
 * step the journey is *about* is done through the screen, by the role that
 * does it in a real hospital.
 */
import { test as base, type Browser, expect, type Page } from "@playwright/test";
import { loginAsRole, routeApiDirect } from "../../helpers";
import { type AuthContext, api, getAuthContextFromCookies } from "../../helpers/api";
import { saveCoverage, startCoverage } from "../../helpers/coverage";
import { authStatePath, getE2EIdentity } from "../../helpers/e2e-identities";

export interface Department {
  id: string;
  name: string;
}

export interface Hospital {
  /** Admin API context, for starting data only. */
  admin: AuthContext;
  /** A department nobody else's test uses. */
  department: (label: string) => Promise<Department>;
  /** A page logged in as this built-in role, in its own browser. */
  as: (role: string) => Promise<Page>;
  /** An administrator's page (the setup project's session). */
  asAdmin: () => Promise<Page>;
  /** A page signed in to nothing: a patient or a member of the public. */
  asPublic: () => Promise<Page>;
  /** A new staff member in this role, logged in in their own browser. */
  newStaff: (
    role: string,
    fullName: string,
    /** Per-user grants on top of the role, set before they first sign in. */
    extraPermissions?: string[],
    /** Departments they work in — where work handed to a department reaches them. */
    departmentIds?: string[],
    /** Permissions taken away from what the role gives (a cashier who may not collect). */
    deniedPermissions?: string[],
  ) => Promise<{ id: string; page: Page; username: string; password: string }>;
  /** Set a tenant setting for this test; the old value is restored after. */
  setting: (category: string, key: string, value: unknown) => Promise<void>;
  /**
   * The hospital's online provider and fallback for this test, through their own
   * endpoint (the generic one refuses `payments`); the old choice is restored after.
   * The chosen providers' keys must already be set.
   */
  onlineProviders: (active: string, fallback: string | null) => Promise<void>;
  /** The billing screen's UPI ID for this test ("" clears it); the old one is restored after. */
  upiVpa: (value: string) => Promise<void>;
  /** The doctor this run logs in as, by the name the desk picks them by. */
  doctor: () => Promise<{ id: string; fullName: string }>;
  /**
   * Another doctor, in this department, logged in in their own browser —
   * with `fieldAccess` restrictions, when the test is about them. The
   * username and password are for steps that sign in again or confirm it's them.
   */
  colleague: (
    department: Department,
    fieldAccess?: Record<string, "view" | "mask" | "hidden">,
  ) => Promise<{ id: string; fullName: string; page: Page; username: string; password: string }>;
}

const unique = () => crypto.randomUUID().slice(0, 8).toUpperCase();

/**
 * A password the server's rule (#6070) accepts for an account named `<anything>_<suffix>`.
 * It must not hold the username in any form, and the rule ignores case and punctuation, so
 * the role must not lead the suffix: `Staff-<suffix>` was refused for the `staff` role.
 */
const staffPassword = (suffix: string) => `Ward-Round-${suffix}-7!`;

async function openPage(browser: Browser, storageState?: string): Promise<Page> {
  const context = await browser.newContext(storageState ? { storageState } : {});
  const page = await context.newPage();
  await startCoverage(page);
  await routeApiDirect(page);
  return page;
}

export const test = base.extend<{ hospital: Hospital }>({
  hospital: async ({ browser, request }, use) => {
    const admin = await getAuthContextFromCookies(request);
    const pages: Page[] = [];
    const restore: Array<() => Promise<void>> = [];

    await use({
      admin,
      department: async (label) => {
        const suffix = unique();
        const name = `${label} ${suffix}`;
        const dept = await api<{ id: string }>(admin, "POST", "/api/setup/departments", {
          code: `J${suffix}`,
          name,
          department_type: "clinical",
        });
        return { id: dept.id, name };
      },
      as: async (role) => {
        const page = await openPage(browser);
        const identity = getE2EIdentity(role);
        await loginAsRole(page, identity.username, identity.password);
        pages.push(page);
        return page;
      },
      asPublic: async () => {
        const page = await openPage(browser);
        pages.push(page);
        return page;
      },
      newStaff: async (role, fullName, extraPermissions, departmentIds, deniedPermissions) => {
        const suffix = unique().toLowerCase();
        // Usernames are at most 30 characters; long role codes are cut.
        const username = `${role.slice(0, 20)}_${suffix}`;
        const password = staffPassword(suffix);
        const user = await api<{ id: string }>(admin, "POST", "/api/setup/users", {
          username,
          email: `${username}@e2e.medbrains.localhost`,
          password,
          full_name: fullName,
          role,
          ...(extraPermissions || deniedPermissions
            ? {
                access_matrix: { extra: extraPermissions ?? [], denied: deniedPermissions ?? [] },
              }
            : {}),
          ...(departmentIds ? { department_ids: departmentIds } : {}),
        });
        const page = await openPage(browser);
        await loginAsRole(page, username, password);
        pages.push(page);
        // The password, for screens that ask the user to confirm it's them.
        return { id: user.id, page, username, password };
      },
      asAdmin: async () => {
        const page = await openPage(browser, authStatePath);
        pages.push(page);
        return page;
      },
      doctor: async () => {
        const identity = getE2EIdentity("doctor");
        const doctors = await api<Array<{ id: string; full_name: string }>>(
          admin,
          "GET",
          "/api/setup/doctors",
        );
        const me = doctors.find((d) => d.id === identity.id);
        if (!me) throw new Error("the E2E doctor is not in the consultant list");
        return { id: me.id, fullName: me.full_name };
      },
      colleague: async (department, fieldAccess) => {
        const suffix = unique().toLowerCase();
        const username = `colleague_${suffix}`;
        const password = staffPassword(suffix);
        const person = freshPerson();
        const fullName = `${person.firstName} ${person.lastName}`;
        const user = await api<{ id: string }>(admin, "POST", "/api/setup/users", {
          username,
          email: `${username}@e2e.medbrains.localhost`,
          password,
          full_name: fullName,
          role: "doctor",
          department_ids: [department.id],
          specialization: department.name,
          medical_registration_number: `E2E-COL-${suffix}`,
          qualification: "MD",
          ...(fieldAccess && {
            access_matrix: { extra: [], denied: [], field_access: fieldAccess },
          }),
        });
        const page = await openPage(browser);
        await loginAsRole(page, username, password);
        pages.push(page);
        return { id: user.id, fullName, page, username, password };
      },
      setting: async (category, key, value) => {
        const rows = await api<Array<{ key: string; value: unknown }>>(
          admin,
          "GET",
          `/api/setup/settings?category=${category}`,
        );
        const previous = rows.find((row) => row.key === key)?.value ?? null;
        await api(admin, "PUT", "/api/setup/settings", { category, key, value });
        restore.push(async () => {
          await api(admin, "PUT", "/api/setup/settings", { category, key, value: previous });
        });
      },
      onlineProviders: async (active, fallback) => {
        const url = "/api/payments/online-settings";
        const { active_provider, fallback_provider } = await api<{
          active_provider: string;
          fallback_provider: string | null;
        }>(admin, "GET", url);
        await api(admin, "PUT", url, { active_provider: active, fallback_provider: fallback });
        restore.push(async () => {
          await api(admin, "PUT", url, { active_provider, fallback_provider });
        });
      },
      upiVpa: async (value) => {
        const url = "/api/billing/payment-settings";
        const { upi_vpa } = await api<{ upi_vpa: string | null }>(admin, "GET", url);
        await api(admin, "PUT", url, { upi_vpa: value });
        restore.push(async () => {
          await api(admin, "PUT", url, { upi_vpa: upi_vpa ?? "" });
        });
      },
    });

    for (const undo of restore.reverse()) await undo();
    for (const page of pages) {
      await saveCoverage(page);
      await page.context().close();
    }
  },
});

export { expect } from "@playwright/test";

/**
 * Answer the "Confirm it's you" prompt a signature raises (step-up). It comes
 * once per person per five minutes, so call it after the first signature a
 * person makes in a journey.
 */
export async function confirmItsYou(page: Page, password: string): Promise<void> {
  const confirm = page.getByRole("dialog", { name: "Confirm it's you" });
  await confirm.getByLabel("Password").fill(password);
  await confirm.getByRole("button", { name: "Confirm" }).click();
  await expect(confirm).toBeHidden({ timeout: 15_000 });
}

const SYLLABLES = ["ka", "ri", "mo", "tha", "vel", "shan", "ni", "ra", "lu", "dev", "an", "ya"];

/**
 * A person no earlier run registered. Registration's duplicate check compares
 * names and dates of birth fuzzily, so digits on a fixed name are not enough:
 * two runs' "Walkin160236" and "Walkin160911" are the same person to it.
 */
export function freshPerson(): { firstName: string; lastName: string; phone: string; ageYears: number } {
  const pick = () => SYLLABLES[Math.floor(Math.random() * SYLLABLES.length)] ?? "ka";
  const word = (n: number) => {
    const w = Array.from({ length: n }, pick).join("");
    return w.charAt(0).toUpperCase() + w.slice(1);
  };
  const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
  return {
    firstName: word(2),
    lastName: word(3),
    phone: `9${digits.slice(0, 1) === "0" ? "1" : digits.slice(0, 1)}${digits}`,
    ageYears: 20 + Math.floor(Math.random() * 60),
  };
}
