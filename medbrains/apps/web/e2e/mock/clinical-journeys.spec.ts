/**
 * Offline mock-mode multi-screen clinical UI journeys covering:
 * - Patient Registration & Legacy Edit compatibility (MB-289)
 * - Lab Westgard QC workbench in Light & Dark modes (MB-15 / MB-264)
 * - OPD Appointment Booking & permission-gated NHCX Coverage eligibility (MB-26)
 * - Pharmacy & Billing navigation, focus usability, and UI seam hygiene
 */
import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { expectUsable, waitForSettledScreen } from "../journeys/support/a11y";
import { installMockApi, seedMockSession } from "./mockApi";

const LEGACY_PATIENT = {
  id: "legacy-pat-1", tenant_id: "t", uhid: "HOSP-2025-00042", abha_id: null,
  prefix: null, first_name: "Lakshmi", middle_name: null, last_name: "Narayanan",
  suffix: null, full_name_local: null, father_name: null, mother_name: null,
  spouse_name: null, guardian_name: null, guardian_relation: null,
  date_of_birth: "1974-06-15", is_dob_estimated: false, gender: "female",
  gender_identity: null, marital_status: null, religion: null, nationality_id: null,
  preferred_language: null, birth_place: null, blood_group: null,
  blood_group_verified: false, no_known_allergies: false, occupation: null,
  education_level: null, phone: "9876543210", phone_secondary: null, email: null,
  is_active: true, category: "general", registration_type: "new",
  registration_source: "walk_in", financial_class: "self_pay", is_medico_legal: false,
  mlc_number: null, is_vip: false, is_unknown_patient: false, attributes: {},
  created_at: "2025-02-10T09:00:00Z", updated_at: "2025-02-10T09:00:00Z",
};

const WESTGARD_LOTS = [
  { id: "lot-gluc-1", tenant_id: "t", reagent_name: "Glucose Hexokinase", lot_number: "GL-2026-01", manufacturer: "Roche", test_id: "test-gluc-0001", received_date: "2026-10-01", expiry_date: "2027-06-30", quantity: "50", quantity_unit: "kits", is_active: true, reorder_level: 10, consumption_per_test: 1, notes: null, created_at: "2026-10-01T08:00:00Z", updated_at: "2026-10-01T08:00:00Z" },
  { id: "lot-hb-2", tenant_id: "t", reagent_name: "HbA1c Control", lot_number: "HB-2026-02", manufacturer: "Bio-Rad", test_id: "test-hba1c-0002", received_date: "2026-10-01", expiry_date: "2027-06-30", quantity: "30", quantity_unit: "kits", is_active: true, reorder_level: 5, consumption_per_test: 1, notes: null, created_at: "2026-10-01T08:00:00Z", updated_at: "2026-10-01T08:00:00Z" },
];

const WESTGARD_QC_RESULTS = [
  { id: "qc-1", tenant_id: "t", test_id: "test-gluc-0001", lot_id: "lot-gluc-1", level: "L1", observed_value: "111.5", target_mean: "100", target_sd: "5", sd_index: "2.30", westgard_violations: ["1_2s"], run_date: "2026-12-10", run_time: "08:00:00", performed_by: null, reviewer_notes: null, reviewed_by: null, status: "warning", created_at: "2026-12-10T08:00:00Z" },
  { id: "qc-2", tenant_id: "t", test_id: "test-gluc-0001", lot_id: "lot-gluc-1", level: "L2", observed_value: "89.0", target_mean: "100", target_sd: "5", sd_index: "-2.20", westgard_violations: ["R_4s"], run_date: "2026-12-10", run_time: "08:05:00", performed_by: null, reviewer_notes: null, reviewed_by: null, status: "rejected", created_at: "2026-12-10T08:05:00Z" },
  { id: "qc-3", tenant_id: "t", test_id: "test-hba1c-0002", lot_id: "lot-hb-2", level: "L1", observed_value: "5.5", target_mean: "5.5", target_sd: "0.2", sd_index: "0.00", westgard_violations: [], run_date: "2026-12-10", run_time: "08:10:00", performed_by: null, reviewer_notes: null, reviewed_by: null, status: "accepted", created_at: "2026-12-10T08:10:00Z" },
];

/** Clicks a tab in `<OverflowTabBar>`, opening the `More` menu if folded on narrower viewports. */
async function selectOverflowTab(page: Page, label: string | RegExp): Promise<void> {
  await expect(page.getByRole("tablist").first()).toBeVisible({ timeout: 15_000 });
  const tab = page.getByRole("tab", { name: label });
  if (await tab.isVisible()) {
    await tab.click();
    return;
  }
  await page.getByRole("button", { name: /^More \(\d+\)$/ }).click();
  await page.getByRole("menuitem", { name: label }).click();
}

/** Asserts that `main` has zero raw unstyled native HTML controls outside Mantine/seam classes. */
async function expectNoRawHtmlControls(page: Page, screen: string): Promise<void> {
  const rawControls = await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return [];
    const controls = main.querySelectorAll("button, input, select, textarea, table");
    const offenders: string[] = [];
    for (const el of controls) {
      if ((el as HTMLElement).offsetParent === null) continue;
      const cls = typeof el.className === "string" ? el.className : "";
      const hasDesignClass = cls.includes("mantine-") || /\b(mb|seam)-/.test(cls);
      if (!hasDesignClass) {
        offenders.push(`${el.tagName.toLowerCase()}: ${el.outerHTML.slice(0, 90)}`);
      }
    }
    return offenders;
  });
  expect(rawControls, `${screen}: raw unstyled HTML controls found`).toEqual([]);
}

/** Runs axe `color-contrast` inside `main` and expects zero WCAG 2.2 AA violations. */
async function expectMainContrastClean(page: Page, label: string): Promise<void> {
  await waitForSettledScreen(page);
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const root = document.querySelector("main") ?? document;
    const res = await (window as unknown as { axe: typeof axe }).axe.run(root, {
      runOnly: { type: "rule", values: ["color-contrast"] },
      resultTypes: ["violations"],
    });
    return res.violations.flatMap((v) =>
      v.nodes.map((n) => ({ html: n.html.slice(0, 100), summary: n.failureSummary })),
    );
  });
  expect(violations, `${label}: contrast violations`).toEqual([]);
}

test.describe("Mock Clinical UI Journeys", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installMockApi(page);
    await seedMockSession(page);
  });

  test("MB-289: legacy patient record edits cleanly without forcing newly added fields", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    let savedPayload: Record<string, unknown> | null = null;
    await page.route(
      (url) => url.pathname === `/api/patients/${LEGACY_PATIENT.id}`,
      async (route) => {
        if (route.request().method() === "PUT") {
          savedPayload = route.request().postDataJSON() as Record<string, unknown>;
          await route.fulfill({ json: { ...LEGACY_PATIENT, ...savedPayload } });
          return;
        }
        await route.fulfill({ json: LEGACY_PATIENT });
      },
    );

    await page.goto("/patients/register");
    await expect(page.getByTestId("field-first_name")).toBeVisible({ timeout: 15_000 });

    await page.goto(`/patients/${LEGACY_PATIENT.id}/edit`);
    const lastNameInput = page.getByTestId("field-last_name");
    await expect(lastNameInput).toHaveValue("Narayanan", { timeout: 15_000 });
    await lastNameInput.fill("Sundaram");

    for (let step = 0; step < 4; step++) {
      await page.getByTestId("btn-next").click();
    }
    await page.getByTestId("btn-register").click();

    await expect(page).toHaveURL(new RegExp(`/patients/${LEGACY_PATIENT.id}$`));
    expect(savedPayload).toMatchObject({ first_name: "Lakshmi", last_name: "Sundaram" });
    expect(pageErrors).toEqual([]);
  });

  test("MB-15: Lab Westgard QC workbench evaluates multirules in Light and Dark modes", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.route(
      (url) => url.pathname === "/api/lab/reagent-lots",
      (route) => route.fulfill({ json: WESTGARD_LOTS }),
    );
    await page.route(
      (url) => url.pathname === "/api/lab/qc-results",
      (route) => route.fulfill({ json: WESTGARD_QC_RESULTS }),
    );

    await page.goto("/lab");
    await selectOverflowTab(page, /QC/i);
    await page.getByRole("tab", { name: "QC Results & Westgard" }).click();

    await expect(page.getByText("Patient release locked on 1 reagent lot(s)")).toBeVisible();
    await expect(page.getByRole("cell", { name: "Glucose Hexokinase · GL-2026-01" })).toBeVisible();
    await expect(page.getByText("LOCKED", { exact: true })).toBeVisible();
    await expect(page.getByText("OPEN", { exact: true })).toBeVisible();
    await expect(page.getByText("Six Sigma Analyte Quality Metric")).toBeVisible();
    await expect(page.getByText(/World Class/)).toBeVisible();

    await expectMainContrastClean(page, "Lab Westgard QC (light)");
    await page.getByRole("checkbox", { name: "Switch to dark mode" }).click({ force: true });
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");
    await expectMainContrastClean(page, "Lab Westgard QC (dark)");
    expect(pageErrors).toEqual([]);
  });

  test("MB-26: OPD appointment booking modal and permission-gated NHCX coverage", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    let bookedBody: Record<string, unknown> | null = null;
    await page.route(
      (url) => url.pathname === "/api/setup/departments",
      (route) => route.fulfill({ json: [{ id: "dept-med", name: "General Medicine" }] }),
    );
    await page.route(
      (url) => url.pathname === "/api/setup/users",
      (route) =>
        route.fulfill({
          json: [{ id: "doc-1", full_name: "Dr. Kavitha Rao", role: "doctor", is_active: true }],
        }),
    );
    await page.route(
      (url) => url.pathname === "/api/patients",
      (route) =>
        route.fulfill({ json: { patients: [LEGACY_PATIENT], total: 1, page: 1, per_page: 20 } }),
    );
    await page.route(
      (url) => url.pathname === "/api/opd/doctors/doc-1/slots",
      (route) =>
        route.fulfill({
          json: [{ start_time: "09:00:00", end_time: "09:15:00", is_available: true }],
        }),
    );
    await page.route(
      (url) => url.pathname === "/api/opd/appointments",
      async (route) => {
        if (route.request().method() === "POST") {
          bookedBody = route.request().postDataJSON() as Record<string, unknown>;
          await route.fulfill({ json: { id: "appt-1", ...bookedBody } });
          return;
        }
        await route.fulfill({ json: [] });
      },
    );

    await page.goto("/opd/appointments");
    const bookButton = page.getByRole("button", { name: "Book Appointment" });
    await expectUsable(bookButton, "Book Appointment");
    await bookButton.click();

    const dialog = page.getByRole("dialog", { name: "Book Appointment" });
    await expect(dialog).toBeVisible();
    await dialog.getByPlaceholder("Select patient").click();
    await page.getByRole("option", { name: /Lakshmi Narayanan/ }).click();
    await dialog.getByPlaceholder("Select department").click();
    await page.getByRole("option", { name: "General Medicine" }).click();
    await dialog.getByPlaceholder("Select doctor").click();
    await page.getByRole("option", { name: "Dr. Kavitha Rao" }).click();
    await dialog.getByRole("button", { name: "Date" }).click();
    await page.locator(".mantine-DatePickerInput-day:not([data-disabled])").first().click();

    await dialog.getByRole("button", { name: "Select Time Slot" }).click();
    await dialog.getByRole("button", { name: /9:00/ }).click();
    await dialog.getByRole("button", { name: "Confirm Booking" }).click();
    await expect(dialog).toBeHidden();
    expect(bookedBody).toMatchObject({ patient_id: LEGACY_PATIENT.id, doctor_id: "doc-1" });

    // Permission-gated NHCX coverage eligibility strip on Insurance Verification
    await page.route(
      (url) => url.pathname === "/api/insurance/verifications",
      (route) =>
        route.fulfill({
          json: [
            {
              id: "ver-1",
              patient_id: LEGACY_PATIENT.id,
              payer_name: "Star Health",
              status: "active",
              trigger_point: "scheduling",
              scheme_type: "NHCX",
              coverage_start: "2026-01-01",
              coverage_end: "2026-12-31",
              created_at: "2026-12-01T10:00:00Z",
            },
          ],
        }),
    );
    await page.route(
      (url) => url.pathname === "/api/insurance/nhcx/eligibility",
      (route) =>
        route.fulfill({
          json: [
            {
              id: "elig-1",
              nhcx_status: "completed",
              nhcx_result: { in_force: true, benefits: [] },
              payer_name: "Star Health",
              coverage_start: "2026-01-01",
              coverage_end: "2026-12-31",
              nhcx_response_at: "2026-12-01T10:01:00Z",
            },
          ],
        }),
    );
    await page.goto("/insurance");
    await page.getByRole("tab", { name: /Verification|Eligibility/i }).click();
    await page.getByRole("button", { name: "Document" }).first().click();
    await expect(page.getByText("Coverage eligibility (NHCX)")).toBeVisible();

    // Without `insurance.nhcx.view`, the NHCX eligibility card must remain hidden.
    const restrictedUser = {
      id: "u-no-nhcx", tenant_id: "t", username: "clerk", email: "clerk@medbrains.local",
      full_name: "Desk Clerk", role: "receptionist", field_access: {},
      permissions: ["insurance.verification.list", "insurance.verification.view"],
    };
    await page.route((u) => u.pathname === "/api/auth/me", (r) => r.fulfill({ json: restrictedUser }));
    await page.evaluate(
      (user) => localStorage.setItem("auth-storage", JSON.stringify({ state: { user }, version: 0 })),
      restrictedUser,
    );
    await page.goto("/insurance");
    await page.getByRole("tab", { name: /Verification|Eligibility/i }).click();
    await page.getByRole("button", { name: "Document" }).first().click();
    await expect(page.getByText("Verification Details")).toBeVisible();
    await expect(page.getByText("Coverage eligibility (NHCX)")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test("Pharmacy and Billing navigation stay error-free with accessible seam controls", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    for (const routePath of ["/pharmacy", "/billing"]) {
      await page.goto(routePath);
      await waitForSettledScreen(page);
      await expect(page.getByRole("heading").first()).toBeVisible({ timeout: 15_000 });
      const firstInteractive = page.locator("main button:visible, main [role='tab']:visible").first();
      await expectUsable(firstInteractive, `${routePath} primary control`);
      await expectNoRawHtmlControls(page, routePath);
    }

    expect(pageErrors).toEqual([]);
  });
});
