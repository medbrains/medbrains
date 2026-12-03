/**
 * The doctor's visit shows four tabs for the visit's work; desk and reference
 * sections wait under "More", and journey steps the doctor may not take are not
 * offered at all.
 */
import { loginAsRoleApi } from "../helpers/api";
import { createEncounter, createPatientApi } from "../helpers/journey-steps";
import { getOpdDept } from "../helpers/seed-resolvers";
import { expect, test } from "./support/world";

test("the visit leads with four tabs and folds the rest under More", async ({
  hospital,
  request,
}) => {
  const doctorCtx = await loginAsRoleApi(request, "doctor");
  const patient = await createPatientApi(hospital.admin);
  const encounterId = await createEncounter(doctorCtx, patient.id, {
    departmentId: (await getOpdDept(doctorCtx)).id,
  });

  const page = await hospital.as("doctor");
  await page.goto(`/opd/encounters/${encounterId}`);
  for (const name of ["Consultation", "Diagnoses", "Prescriptions", "Orders", "More"]) {
    await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("tab", { name: "Timeline", exact: true })).toBeHidden();

  await page.getByRole("tab", { name: "More", exact: true }).click();
  await page.getByRole("tab", { name: "Timeline", exact: true }).click();

  // Opened from a link, a section under More is shown with More selected.
  await page.reload();
  await expect(page.getByRole("tab", { name: "More", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("tab", { name: "Timeline", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // No step is offered that the doctor would be refused.
  await expect(page.getByText(/^Permission/)).toHaveCount(0);
});
