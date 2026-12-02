/** The doctor finishes a visit inside it, and one left open yesterday from the queue. */
import { createEncounter, createPatientApi } from "../helpers/journey-steps";
import { OpdWorklist } from "./pages/opd-worklist";
import { RegistrationDesk } from "./pages/registration-desk";
import { dbExec, sqlId } from "./support/db";
import { expect, freshPerson, test } from "./support/world";

test("the doctor records a diagnosis and finishes the visit without leaving it", async ({
  hospital,
}) => {
  test.setTimeout(180_000);
  const dept = await hospital.department("Finish OPD");
  const doctor = await hospital.colleague(dept);

  const deskStaff = await hospital.newStaff("receptionist", "Front Desk");
  const desk = new RegistrationDesk(deskStaff.page);
  await desk.open();
  await desk.register({
    ...freshPerson(),
    sex: "Female",
    department: dept.name,
    consultant: doctor.fullName,
  });
  const toast = deskStaff.page.getByText(/UHID: \S+ · token \S+/).first();
  await expect(toast).toBeVisible({ timeout: 15_000 });
  const uhid = (await toast.innerText()).match(/UHID: (\S+)/)?.[1] ?? "";

  const clinic = new OpdWorklist(doctor.page);
  await clinic.open(dept.name);
  await clinic.act(uhid, "call_patient");
  await clinic.act(uhid, "start_consultation");
  await (await clinic.row(uhid)).getByRole("button", { name: "Open OPD visit" }).click();
  const visit = doctor.page;
  await expect(visit).toHaveURL(/\/opd\/encounters\//, { timeout: 15_000 });

  await visit.getByRole("tab", { name: "Diagnoses" }).click();
  const diagnoses = visit.getByRole("tabpanel", { name: "Diagnoses" });
  await diagnoses.getByRole("textbox", { name: "Diagnosis description" }).fill("Viral fever");
  await diagnoses.getByRole("button", { name: "Add" }).click();
  await expect(diagnoses.getByText("Viral fever").first()).toBeVisible();

  await visit.getByRole("button", { name: "Finish visit" }).click();
  await expect(visit).toHaveURL(/\/opd$/, { timeout: 15_000 });
  await clinic.open(dept.name);
  await expect(await clinic.row(uhid)).toContainText("Completed");
});

test("a visit left open yesterday is listed under earlier days and can be finished", async ({
  hospital,
}) => {
  test.setTimeout(180_000);
  const dept = await hospital.department("Earlier OPD");
  const doctor = await hospital.colleague(dept);
  const patient = await createPatientApi(hospital.admin);
  const encounterId = await createEncounter(hospital.admin, patient.id, {
    departmentId: dept.id,
    doctorId: doctor.id,
  });
  dbExec(
    `UPDATE encounters SET encounter_date = encounter_date - 1 WHERE id = ${sqlId(encounterId)};
     UPDATE opd_queues SET queue_date = queue_date - 1, status = 'in_consultation'
      WHERE encounter_id = ${sqlId(encounterId)}`,
  );

  const clinic = new OpdWorklist(doctor.page);
  await clinic.open(dept.name);
  const earlier = doctor.page.getByTestId("earlier-open-visits");
  const row = earlier.getByTestId(`row-earlier-${patient.uhid}`);
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Open OPD visit" }).click();

  const visit = doctor.page;
  await expect(visit).toHaveURL(/\/opd\/encounters\//, { timeout: 15_000 });
  await visit.getByRole("button", { name: "Finish visit" }).click();
  const check = visit.getByRole("dialog", { name: "Finish this visit?" });
  await expect(check).toContainText("No diagnosis recorded");
  await check.getByRole("button", { name: "Finish anyway" }).click();
  await expect(visit).toHaveURL(/\/opd$/, { timeout: 15_000 });

  await clinic.open(dept.name);
  await expect(earlier).toContainText("No open visits from earlier days");
});
