/** Gap 8 for hospital 2 (#6289): a row in the patient list opens that patient, by Enter as well as by click. */
import { expect, test } from "@playwright/test";
import { installMockApi, seedMockSession } from "./mockApi";
/** A synthetic patient in the shape `GET /api/patients` returns. */
const patient = { id: "pat-1", tenant_id: "t", uhid: "SYN-UHID-1", abha_id: null, prefix: null, first_name: "Synthetic", middle_name: null, last_name: "Patient", suffix: null, full_name_local: null, father_name: null, mother_name: null, spouse_name: null, guardian_name: null, guardian_relation: null, date_of_birth: "1968-03-14", is_dob_estimated: false, gender: "male", gender_identity: null, marital_status: "married", religion: null, nationality_id: null, preferred_language: "ta", birth_place: null, blood_group: null, blood_group_verified: false, no_known_allergies: false, occupation: null, education_level: null, phone: "0000000000", phone_secondary: null, email: null, is_active: true, category: "general", registration_type: "new", registration_source: "walk_in", financial_class: "self_pay", is_medico_legal: false, mlc_number: null, is_vip: false, is_unknown_patient: false, attributes: {}, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
test("a patient row opens the patient from the keyboard", async ({ page }) => {
  await installMockApi(page);
  await page.route((u) => u.pathname === "/api/patients", (r) => r.fulfill({ json: { patients: [patient], total: 1, page: 1, per_page: 20 } }));
  await seedMockSession(page);
  await page.goto("/patients");
  const row = page.getByRole("row").filter({ hasText: "SYN-UHID-1" });
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/patients\/pat-1/);
});
