/** The doctor opens a waiting patient in one click: the token is called and started for them. */
import { createEncounter, createPatientApi } from "../helpers/journey-steps";
import { OpdWorklist } from "./pages/opd-worklist";
import { RegistrationDesk } from "./pages/registration-desk";
import { dbExec, sqlId } from "./support/db";
import { expect, freshPerson, test } from "./support/world";

test("a doctor opens a waiting patient from My patients in one click and finishes the visit", async ({
  hospital,
}) => {
  test.setTimeout(180_000);
  const dept = await hospital.department("One-click OPD");
  const doctor = await hospital.colleague(dept);

  const deskStaff = await hospital.newStaff("receptionist", "Front Desk");
  const desk = new RegistrationDesk(deskStaff.page);
  await desk.open();
  await desk.register({
    ...freshPerson(),
    sex: "Male",
    department: dept.name,
    consultant: doctor.fullName,
  });
  const toast = deskStaff.page.getByText(/UHID: \S+ · token \S+/).first();
  await expect(toast).toBeVisible({ timeout: 15_000 });
  const uhid = (await toast.innerText()).match(/UHID: (\S+)/)?.[1] ?? "";

  // The doctor's queue starts on their own patients, and the patient is still waiting.
  const page = doctor.page;
  const clinic = new OpdWorklist(page);
  await clinic.open(dept.name);
  await expect(page.getByRole("switch", { name: "My Patients" })).toBeChecked();
  const row = await clinic.row(uhid);
  await expect(row).toContainText("Waiting");
  await page.screenshot({ path: test.info().outputPath("doctor-queue.png") });

  // One click: no Call, no Start.
  await row.getByRole("button", { name: "Open OPD visit" }).click();
  await expect(page).toHaveURL(/\/opd\/encounters\//, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Finish visit" })).toBeVisible();
  await expect(page.getByText(uhid).first()).toBeVisible({ timeout: 15_000 });
  await page.screenshot({ path: test.info().outputPath("opened-visit.png") });

  // The queue says the patient is with the doctor.
  await page.goBack();
  await expect(await clinic.row(uhid)).toContainText("In consultation");
  await page.goForward();

  await page.getByRole("button", { name: "Finish visit" }).click();
  const check = page.getByRole("dialog", { name: "Finish this visit?" });
  await check.getByRole("button", { name: "Finish anyway" }).click();
  await expect(page).toHaveURL(/\/opd$/, { timeout: 15_000 });
  await clinic.open(dept.name);
  await expect(await clinic.row(uhid)).toContainText("Completed");
});

test("a patient registered without a consultant is in the doctor's My patients, marked Unassigned", async ({
  hospital,
}) => {
  test.setTimeout(180_000);
  // As at the first hospital: one desk account registers everyone, and with no doctor in
  // the department yet, registration assigns nobody.
  const dept = await hospital.department("Desk-only OPD");
  const deskStaff = await hospital.newStaff("receptionist", "Front Desk");
  const desk = new RegistrationDesk(deskStaff.page);
  await desk.open();
  await desk.register({ ...freshPerson(), sex: "Female", department: dept.name });
  const toast = deskStaff.page.getByText(/UHID: \S+ · token \S+/).first();
  await expect(toast).toBeVisible({ timeout: 15_000 });
  const uhid = (await toast.innerText()).match(/UHID: (\S+)/)?.[1] ?? "";

  // The department's doctor, there to see the visit (My patients lists only visits in their care).
  const doctor = await hospital.colleague(dept);
  const page = doctor.page;
  const clinic = new OpdWorklist(page);
  await clinic.open(dept.name);
  await expect(page.getByRole("switch", { name: "My Patients" })).toBeChecked();
  const row = await clinic.row(uhid);
  await expect(row.getByText("Unassigned", { exact: true })).toBeVisible();
  await expect(row).toContainText("Waiting");
  await page.screenshot({ path: test.info().outputPath("my-patients-unassigned.png") });

  await row.getByRole("button", { name: "Open OPD visit" }).click();
  await expect(page).toHaveURL(/\/opd\/encounters\//, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Finish visit" })).toBeVisible();
});

test("a patient left waiting yesterday opens in one click without the token being called", async ({
  hospital,
}) => {
  test.setTimeout(180_000);
  const dept = await hospital.department("Earlier one-click OPD");
  const doctor = await hospital.colleague(dept);
  const patient = await createPatientApi(hospital.admin);
  const encounterId = await createEncounter(hospital.admin, patient.id, {
    departmentId: dept.id,
    doctorId: doctor.id,
  });
  dbExec(
    `UPDATE encounters SET encounter_date = encounter_date - 1 WHERE id = ${sqlId(encounterId)};
     UPDATE opd_queues SET queue_date = queue_date - 1 WHERE encounter_id = ${sqlId(encounterId)}`,
  );

  // Calling would announce the number on the waiting-room board; nobody holding it is there now.
  const page = doctor.page;
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && /\/opd\/queue\/[^/]+\/call$/.test(r.url())) calls.push(r.url());
  });
  const clinic = new OpdWorklist(page);
  await clinic.open(dept.name);
  const row = page.getByTestId("earlier-open-visits").getByTestId(`row-earlier-${patient.uhid}`);
  await expect(row).toContainText("Waiting");
  await page.screenshot({ path: test.info().outputPath("earlier-waiting.png") });
  await row.getByRole("button", { name: "Open OPD visit" }).click();
  await expect(page).toHaveURL(/\/opd\/encounters\//, { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Finish visit" })).toBeVisible();

  expect(calls).toEqual([]);
  // Started straight from waiting: the row was never called.
  expect(
    dbExec(
      `SELECT status || ':' || (called_at IS NULL) FROM opd_queues
        WHERE encounter_id = ${sqlId(encounterId)}`,
    ),
  ).toBe("in_consultation:true");
});
