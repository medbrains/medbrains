/**
 * A doctor records an examination finding at a place picked on the body;
 * it is saved with the consultation and still there on the next load.
 */
import { loginAsRoleApi } from "../helpers/api";
import { createEncounter, createPatientApi } from "../helpers/journey-steps";
import { getOpdDept } from "../helpers/seed-resolvers";
import { openVisitSection } from "../helpers/visit-sections";
import { expect, test } from "./support/world";

test("a doctor records a finding at a site picked on the body", async ({ hospital, request }) => {
  test.setTimeout(120_000); // the anatomy model is ~33 MB on first open
  const doctorCtx = await loginAsRoleApi(request, "doctor");
  const patient = await createPatientApi(hospital.admin);
  const encounterId = await createEncounter(doctorCtx, patient.id, {
    departmentId: (await getOpdDept(doctorCtx)).id,
  });

  const page = await hospital.as("doctor");
  await page.goto(`/opd/encounters/${encounterId}`);
  await openVisitSection(page, "Physical exam");

  await page.getByRole("button", { name: "Pick site on the body" }).click();
  const picker = page.getByRole("dialog", { name: "Pick site" });
  await picker.getByLabel("Find a region or structure").fill("Left patella");
  await page.getByRole("option", { name: "Left patella", exact: true }).click();
  await picker.getByRole("button", { name: "Use this site" }).click();
  await page.getByRole("textbox", { name: "Finding" }).fill("Swelling, warm");
  await page.getByRole("button", { name: "Add finding" }).click();

  // The case sheet repeats the finding in the doctor's note; read the exam.
  const finding = page
    .getByRole("tabpanel", { name: "Physical Exam" })
    .getByText("Left patella: Swelling, warm");
  await expect(finding).toBeVisible();
  await page.reload();
  await openVisitSection(page, "Physical exam");
  await expect(finding).toBeVisible({ timeout: 10_000 });
});
