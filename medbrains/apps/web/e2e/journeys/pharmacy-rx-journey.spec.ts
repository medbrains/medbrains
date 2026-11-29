/**
 * The pharmacy's day, as the pharmacist does it: a doctor's prescription
 * arrives in the Rx queue, the pharmacist reviews and dispenses it from the
 * right batch, the patient pays at the counter, and the day is closed.
 *
 * Starting data goes through the API — the drugs and their stock, the
 * patient, and the doctor's signed prescription (the doctor's own screens are
 * walked in opd-visit-journey). Every pharmacy step is a click by a
 * pharmacist provisioned for this test.
 */
import type { APIRequestContext, Page } from "@playwright/test";
import { type AuthContext, api, E2E_BACKEND_URL, withStepUp } from "../helpers/api";
import { admitToIpd, createPatientApi, freshWardBeds } from "../helpers/journey-steps";
import { expectScreenAccessible } from "./support/a11y";
import { dbExec, sqlId } from "./support/db";
import {
  addByKeyboard,
  keepSheetsOpen,
  newCounter,
  openCounter,
  openDrawer,
  payCashForThree,
  receiveStock,
} from "./support/pos-counter";
import { expect, freshPerson, type Hospital, test } from "./support/world";
import { ownClientHeaders } from "../helpers/worker-tenant";

// Each test stands alone (its own page, sign-in and data), so workers and shards may split them.
test.describe.configure({ mode: "parallel" });

const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

interface Drug {
  id: string;
  name: string;
}

/** A catalogue drug with its regulatory flags, as the pharmacy master holds it. */
async function addDrug(
  admin: AuthContext,
  opts: {
    generic: string;
    schedule: string;
    controlled?: boolean;
    lasaGroup?: string;
    price?: number;
  },
): Promise<Drug> {
  const tag = stamp();
  const name = `${opts.generic} ${tag}`;
  const drug = await api<{ id: string }>(admin, "POST", "/api/pharmacy/catalog", {
    code: `E2E-RX-${tag}`,
    name,
    generic_name: opts.generic,
    unit: "tablet",
    base_price: opts.price ?? 10,
    tax_percent: 5,
    current_stock: 0,
    reorder_level: 5,
    drug_schedule: opts.schedule,
    is_controlled: opts.controlled ?? false,
    formulary_status: "approved",
    is_lasa: Boolean(opts.lasaGroup),
    lasa_group: opts.lasaGroup,
    batch_tracking_required: true,
  });
  return { id: drug.id, name };
}

async function receiveBatch(
  admin: AuthContext,
  drug: Drug,
  batch: { number: string; expiry: string; quantity: number },
): Promise<void> {
  await api(admin, "POST", "/api/pharmacy/batches", {
    catalog_item_id: drug.id,
    batch_number: batch.number,
    expiry_date: batch.expiry,
    quantity_received: batch.quantity,
    selling_rate: 10,
  });
}

/** Signs in through the API as a user provisioned for this test. */
async function signIn(
  request: APIRequestContext,
  username: string,
  password: string,
): Promise<AuthContext> {
  const post = () =>
    request.post(`${E2E_BACKEND_URL}/api/auth/login`, { headers: ownClientHeaders(), data: { username, password } });
  let resp = await post();
  // Five sign-ins a minute per address; a journey with several staff meets it.
  for (let attempt = 0; resp.status() === 429 && attempt < 4; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 15_000));
    resp = await post();
  }
  expect(resp.status(), `${username} signs in`).toBe(200);
  const body = await resp.json();
  const cookieHeader = (resp.headersArray() ?? [])
    .filter((h) => h.name.toLowerCase() === "set-cookie")
    .map((h) => h.value.split(";")[0])
    .join("; ");
  return {
    csrfToken: body.csrf_token ?? "",
    cookieHeader,
    request,
    userId: body.user?.id ?? "",
    tenantId: body.user?.tenant_id ?? "",
    password,
  };
}

interface Prescribed {
  patientId: string;
  encounterId: string;
  prescriptionId: string;
  uhid: string;
  name: string;
}

/** A patient seen by the doctor today, with the prescription the doctor signed. */
async function prescribe(
  hospital: Hospital,
  request: APIRequestContext,
  rx: {
    lines: Array<{ drug: Drug; quantity: number }>;
    /** A documented drug allergy, recorded before the visit. */
    allergy?: string;
    /** The doctor is authorised to prescribe Schedule X (NDPS). */
    scheduleX?: boolean;
  },
): Promise<Prescribed> {
  const { lines, allergy, scheduleX } = rx;
  const dept = await hospital.department("Rx OPD");
  const doctor = await hospital.colleague(dept);
  if (scheduleX) {
    await api(hospital.admin, "POST", "/api/admin/doctors", {
      user_id: doctor.id,
      display_name: doctor.fullName,
      specialty_ids: [],
      can_prescribe_schedule_x: true,
    });
  }
  const person = freshPerson();
  const patient = await api<{ id: string; uhid: string }>(hospital.admin, "POST", "/api/patients", {
    first_name: person.firstName,
    last_name: person.lastName,
    gender: "male",
    date_of_birth: "1980-06-15",
    phone: person.phone,
  });
  if (allergy) {
    await api(hospital.admin, "POST", `/api/patients/${patient.id}/allergies`, {
      allergy_type: "drug",
      allergen_name: allergy,
      reaction: "Urticaria",
      severity: "moderate",
    });
  }
  const doctorCtx = await signIn(request, doctor.username, doctor.password);
  const visit = await api<{ encounter: { id: string } }>(doctorCtx, "POST", "/api/opd/encounters", {
    patient_id: patient.id,
    department_id: dept.id,
    doctor_id: doctor.id,
    visit_type: "walk_in",
  });
  const signed = await api<{ prescription: { id: string } }>(
    await withStepUp(doctorCtx),
    "POST",
    `/api/opd/encounters/${visit.encounter.id}/prescriptions`,
    {
    items: lines.map(({ drug, quantity }) => ({
      drug_name: drug.name,
      catalog_item_id: drug.id,
      dosage: "1 tab",
      frequency: "TID",
      duration: `${Math.ceil(quantity / 3)} days`,
      route: "oral",
      quantity,
    })),
    ...(allergy ? { allergy_override_reason: "Prescribed knowingly; pharmacist to confirm" } : {}),
    },
  );
  return {
    patientId: patient.id,
    encounterId: visit.encounter.id,
    prescriptionId: signed.prescription.id,
    uhid: patient.uhid,
    name: `${person.firstName} ${person.lastName}`,
  };
}

/** A pharmacist on the pharmacy's staff: orders reach the Pharmacy department. */
async function newPharmacist(hospital: Hospital, fullName: string) {
  const departments = await api<Array<{ id: string; code: string }>>(
    hospital.admin,
    "GET",
    "/api/setup/departments",
  );
  const pharmacy = departments.find((d) => d.code === "PHARMACY");
  if (!pharmacy) throw new Error("the hospital has no Pharmacy department");
  return hospital.newStaff("pharmacist", fullName, undefined, [pharmacy.id]);
}

async function openRxQueue(page: Page): Promise<void> {
  await page.goto("/pharmacy");
  await page.getByRole("tab", { name: /Rx queue/i }).click();
  await expectScreenAccessible(page, "pharmacy-rx-queue");
}

test("a prescription is reviewed, dispensed from the earliest-expiring batch, billed and the day closed", async ({
  hospital,
  request,
}) => {
  test.setTimeout(300_000);
  // Schedule H, and a look-alike of another drug on the shelf.
  const amox = await addDrug(hospital.admin, { generic: "Amoxicillin", schedule: "H", lasaGroup: "AMOX-AMOXAPINE" });
  await receiveBatch(hospital.admin, amox, { number: `LATE-${stamp()}`, expiry: inDays(400), quantity: 50 });
  const early = `EARLY-${stamp()}`;
  await receiveBatch(hospital.admin, amox, { number: early, expiry: inDays(90), quantity: 50 });
  const rx = await prescribe(hospital, request, { lines: [{ drug: amox, quantity: 15 }] });

  const pharmacist = await newPharmacist(hospital, "Counter Pharmacist");
  const page = pharmacist.page;
  await openRxQueue(page);
  await page.getByRole("textbox", { name: /search/i }).first().fill(rx.uhid);
  const row = page.getByRole("row").filter({ hasText: rx.uhid });
  await expect(row).toHaveCount(1, { timeout: 15_000 });

  // Review: the detail names the look-alike before the pharmacist approves.
  await row.getByRole("button", { name: "View prescription details" }).click();
  const detail = page.getByRole("dialog").last();
  await expect(detail.getByText(amox.name).first()).toBeVisible();
  await expect(
    detail.getByText(/look-alike sound-alike medicine \(group AMOX-AMOXAPINE\)/).first(),
    "the look-alike is named before approval",
  ).toBeVisible();
  await expectScreenAccessible(page, "pharmacy-rx-detail");
  await detail.getByRole("button", { name: "Approve & Create Billing" }).click();
  const review = page.getByRole("dialog").last();
  await expectScreenAccessible(page, "pharmacy-rx-approve");
  await review.getByRole("button", { name: /Approve/ }).last().click();
  await expect(review).toBeHidden({ timeout: 15_000 });

  // Dispense from the order the approval made.
  await page.getByRole("tab", { name: "Orders" }).click();
  await expectScreenAccessible(page, "pharmacy-orders");
  const order = page.getByRole("row").filter({ hasText: rx.uhid });
  await order.getByRole("button", { name: "View pharmacy order" }).click();
  await expect(page.getByRole("heading", { name: "Pharmacy Order" })).toBeVisible();
  await expectScreenAccessible(page, "pharmacy-order");
  // FEFO: the earliest-expiring batch is the one suggested.
  await expect(page.getByRole("row").filter({ hasText: `Batch ${early}` })).toBeVisible();
  await page.getByRole("button", { name: "Dispense", exact: true }).click();
  const dispense = page.getByRole("dialog", { name: "Dispense order" });
  await expectScreenAccessible(page, "pharmacy-dispense");
  await expect(dispense.getByText(/look-alike sound-alike medicine \(group AMOX-AMOXAPINE\)/)).toBeVisible();
  await dispense.getByRole("button", { name: "Dispense", exact: true }).click();

  // The OPD bill is the cashier's; the pharmacist hands over against a reason.
  const unpaid = page.getByRole("dialog", { name: "Dispense unpaid?" });
  await expect(unpaid).toBeVisible({ timeout: 15_000 });
  await unpaid
    .getByRole("textbox", { name: "Why dispense before payment" })
    .fill("Paying at the main billing counter");
  await unpaid.getByRole("button", { name: "Dispense unpaid" }).click();
  await expect(page.getByText("dispensed", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  const handed = await api<{ items: Array<{ batch_number: string | null; quantity_dispensed: number }> }>(
    hospital.admin,
    "GET",
    `/api/pharmacy/orders/${new URL(page.url()).pathname.split("/").pop()}`,
  );
  expect(handed.items[0]?.batch_number, "FEFO: the earliest-expiring batch went out").toBe(early);
  expect(handed.items[0]?.quantity_dispensed).toBe(15);

  // The counter: a walk-in buys over the counter, and the day is closed.
  const counter = await newCounter(hospital.admin);
  const otc = await receiveStock(hospital.admin, {
    generic: "Cetirizine",
    schedule: "OTC",
    price: 12,
    quantity: 30,
  });
  await keepSheetsOpen(page);
  await openCounter(page);
  await expectScreenAccessible(page, "pharmacy-pos");
  await openDrawer(page, counter);
  await addByKeyboard(page, otc);
  await payCashForThree(page, otc);
  await page.getByRole("button", { name: "Close drawer and cash up" }).click();
  const cashUp = page.getByRole("dialog", { name: "Close cash drawer" });
  await cashUp.getByRole("textbox", { name: "Actual cash counted (₹)" }).fill("536");
  await cashUp.getByRole("button", { name: /Close/ }).last().click();
  await expect(cashUp).toBeHidden();

  await page.goto("/pharmacy/finance?tab=day-close");
  // A hospital with many counters finds its own by name.
  await page.getByRole("textbox", { name: "Find a counter" }).fill(counter);
  const day = page.getByRole("row").filter({ hasText: counter });
  await day.getByRole("button", { name: "Open day" }).click();
  const panel = page.getByRole("dialog", { name: new RegExp(counter) });
  await expect(panel.getByText("₹536.00").first()).toBeVisible();
  await expectScreenAccessible(page, "pharmacy-day-close");
  const count = (note: string, pieces: string) =>
    panel.getByRole("textbox", { name: `Number of ₹${note}`, exact: true }).fill(pieces);
  await count("500", "1");
  await count("20", "1");
  await count("10", "1");
  await count("5", "1");
  await count("1", "1");
  await expect(panel.getByTestId("day-variance")).toHaveText(/No difference|Balanced|₹0\.00/);
  await panel.getByRole("button", { name: "Close the day" }).click();
  await expect(panel.getByText(/Closed ·/)).toBeVisible();
});

/** Reviews the prescription in the Rx queue and opens the order it made. */
async function reviewAndOpen(page: Page, uhid: string, safetyReason?: string): Promise<void> {
  await openRxQueue(page);
  await page.getByRole("textbox", { name: /search/i }).first().fill(uhid);
  const row = page.getByRole("row").filter({ hasText: uhid });
  await row.getByRole("button", { name: "View prescription details" }).click();
  const detail = page.getByRole("dialog").last();
  await detail.getByRole("button", { name: "Approve & Create Billing" }).click();
  const review = page.getByRole("dialog").last();
  if (safetyReason) {
    await review.getByRole("textbox", { name: "Override reason", exact: true }).fill(safetyReason);
  }
  await review.getByRole("button", { name: /Approve/ }).last().click();
  await expect(review).toBeHidden({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Orders" }).click();
  await page
    .getByRole("row")
    .filter({ hasText: uhid })
    .getByRole("button", { name: "View pharmacy order" })
    .click();
  await expect(page.getByRole("heading", { name: "Pharmacy Order" })).toBeVisible();
}

async function dispenseUnpaid(page: Page): Promise<void> {
  const unpaid = page.getByRole("dialog", { name: "Dispense unpaid?" });
  await expect(unpaid).toBeVisible({ timeout: 15_000 });
  await unpaid
    .getByRole("textbox", { name: "Why dispense before payment" })
    .fill("Paying at the main billing counter");
  await unpaid.getByRole("button", { name: "Dispense unpaid" }).click();
}

test("a Schedule X controlled drug is refused without a witness, the refusal is filed, and the witnessed dispense reaches the NDPS register", async ({
  hospital,
  request,
}) => {
  test.setTimeout(300_000);
  const morphine = await addDrug(hospital.admin, { generic: "Morphine", schedule: "X", controlled: true });
  await receiveBatch(hospital.admin, morphine, { number: `NDPS-${stamp()}`, expiry: inDays(300), quantity: 20 });
  const rx = await prescribe(hospital, request, {
    lines: [{ drug: morphine, quantity: 6 }],
    scheduleX: true,
  });
  const pharmacist = await newPharmacist(hospital, "Charge Pharmacist");
  const witnessName = `Witness ${stamp()}`;
  const witness = await newPharmacist(hospital, witnessName);
  await witness.page.context().close();
  const page = pharmacist.page;
  await reviewAndOpen(page, rx.uhid);

  // The quick dispense from the order list sends no witness: refused, and filed.
  await page.getByRole("button", { name: "Orders", exact: true }).click();
  await page
    .getByRole("row")
    .filter({ hasText: rx.uhid })
    .getByRole("button", { name: "Dispense pharmacy order" })
    .click();
  await expect(page.getByText(/Schedule X dispense requires a witness/).first()).toBeVisible({
    timeout: 15_000,
  });
  await page
    .getByRole("row")
    .filter({ hasText: rx.uhid })
    .getByRole("button", { name: "View pharmacy order" })
    .click();
  const record = page.getByRole("region", { name: "Safety record" });
  await expect(record.getByRole("row").filter({ hasText: "Refused" })).toContainText(
    "Schedule X dispense requires a witness",
  );

  // The server checks the witness, not the screen: the dispenser cannot be
  // their own witness, and a wrong password is not a confirmation.
  const orderId = new URL(page.url()).pathname.split("/").pop() ?? "";
  const pharmacistApi = await signIn(request, pharmacist.username, pharmacist.password);
  const tryWitness = (witnessedBy: string, password: string) =>
    pharmacistApi.request.put(`${E2E_BACKEND_URL}/api/pharmacy/orders/${orderId}/dispense`, {
      headers: { Cookie: pharmacistApi.cookieHeader, "x-csrf-token": pharmacistApi.csrfToken },
      data: {
        witnessed_by: witnessedBy,
        witness_password: password,
        unpaid_override_reason: "Paying at the main billing counter",
      },
    });
  const self = await tryWitness(pharmacist.id, pharmacist.password);
  expect(self.status(), "the dispenser is not their own witness").toBe(400);
  expect(await self.text()).toContain("second person");
  const wrong = await tryWitness(witness.id, "not-their-password");
  expect(wrong.status(), "a wrong witness password is refused").toBe(400);
  expect(await wrong.text()).toContain("not the witness's password");

  // The dispense screen will not go without the second pharmacist.
  await page.getByRole("button", { name: "Dispense", exact: true }).click();
  const dispense = page.getByRole("dialog", { name: "Dispense order" });
  await expect(dispense.getByRole("button", { name: "Dispense", exact: true })).toBeDisabled();
  // The picker searches the server by name: a large team does not fit one list.
  await dispense.getByRole("combobox", { name: /Witness/ }).fill(witnessName);
  await page.getByRole("option", { name: witnessName, exact: true }).click();
  await expect(dispense.getByRole("button", { name: "Dispense", exact: true })).toBeDisabled();
  // The witness types their own password at this screen.
  await dispense.getByLabel("Witness's password").fill(witness.password);
  await expectScreenAccessible(page, "pharmacy-dispense-controlled");
  await dispense.getByRole("button", { name: "Dispense", exact: true }).click();
  await dispenseUnpaid(page);
  await expect(page.getByText("dispensed", { exact: true }).first()).toBeVisible({ timeout: 15_000 });

  // The NDPS register carries the receipt and the witnessed issue, and its
  // balance matches the shelf: 20 received, 6 dispensed.
  await page.goto("/pharmacy");
  await page.getByRole("tab", { name: "NDPS Register" }).click();
  await expectScreenAccessible(page, "pharmacy-ndps-register");
  const register = page.getByRole("tabpanel", { name: "NDPS Register" });
  await expect(register.getByText(`${morphine.name}: 14`)).toBeVisible({ timeout: 15_000 });
  await expect(register.getByRole("row").filter({ hasText: /Dispensed\s*6\s*14/ }).first()).toBeVisible();
});

test("a documented allergy stops the dispense until the pharmacist records why, and the override is filed", async ({
  hospital,
  request,
}) => {
  test.setTimeout(300_000);
  const cotrim = await addDrug(hospital.admin, { generic: "Cotrimoxazole", schedule: "H" });
  await receiveBatch(hospital.admin, cotrim, { number: `ALG-${stamp()}`, expiry: inDays(300), quantity: 30 });
  const rx = await prescribe(hospital, request, {
    lines: [{ drug: cotrim, quantity: 10 }],
    allergy: cotrim.name,
  });
  const pharmacist = await newPharmacist(hospital, "Ward Pharmacist");
  const page = pharmacist.page;
  // The review stops on the allergy too: approving it takes a clinical reason.
  await reviewAndOpen(page, rx.uhid, "Prescriber confirmed: tolerated a full course in March");

  await page.getByRole("button", { name: "Dispense", exact: true }).click();
  const dispense = page.getByRole("dialog", { name: "Dispense order" });
  await expect(dispense.getByText("Documented drug allergy").first()).toBeVisible();
  const go = dispense.getByRole("button", { name: "Dispense", exact: true });
  await expect(go, "no dispense without a reason").toBeDisabled();
  await dispense
    .getByRole("textbox", { name: "Override reason" })
    .first()
    .fill("Patient tolerated this course in March; prescriber confirmed");
  await expectScreenAccessible(page, "pharmacy-dispense-allergy");
  await go.click();
  await dispenseUnpaid(page);
  await expect(page.getByText("dispensed", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  // The allergy override is on the order's safety record, with its reason.
  await expect(
    page
      .getByRole("region", { name: "Safety record" })
      .getByRole("row")
      .filter({ hasText: "tolerated" }),
  ).toContainText("Overridden");
});

test("a Schedule H drug is not sold at the counter until the prescription's patient is recorded", async ({
  hospital,
}) => {
  test.setTimeout(180_000);
  const counter = await newCounter(hospital.admin);
  const drug = await receiveStock(hospital.admin, {
    generic: "Azithromycin",
    schedule: "H",
    price: 12,
    quantity: 30,
  });
  const pharmacist = await newPharmacist(hospital, "Counter Pharmacist");
  const page = pharmacist.page;
  await keepSheetsOpen(page);
  await openCounter(page);
  await openDrawer(page, counter);
  await addByKeyboard(page, drug);
  const takePayment = page.getByRole("button", { name: "Take payment" });
  await expect(takePayment, "no sale until the prescription's patient is recorded").toBeDisabled();
  await expect(
    page.getByText(
      "Schedule H/H1: pick the patient, or enter their name and mobile from the prescription.",
    ),
  ).toBeVisible();
  await expectScreenAccessible(page, "pharmacy-pos-schedule-h");
});

test("the pharmacy reaches only what dispensing needs, and only for patients it serves", async ({
  hospital,
  request,
}) => {
  test.setTimeout(240_000);
  const drug = await addDrug(hospital.admin, { generic: "Ondansetron", schedule: "H" });
  await receiveBatch(hospital.admin, drug, { number: `GATE-${stamp()}`, expiry: inDays(300), quantity: 30 });
  const served = await prescribe(hospital, request, {
    lines: [{ drug, quantity: 6 }],
    allergy: "Penicillin",
  });
  const pharmacist = await newPharmacist(hospital, "Gate Pharmacist");
  const api2 = await signIn(request, pharmacist.username, pharmacist.password);
  const get = (path: string) =>
    api2.request.get(`${E2E_BACKEND_URL}${path}`, { headers: { Cookie: api2.cookieHeader } });

  // A patient whose only link to the pharmacy is an order raised at the
  // counter (no visit, no admission): the dispensing view, and nothing else.
  const walkIn = freshPerson();
  const counterPatient = await api<{ id: string }>(hospital.admin, "POST", "/api/patients", {
    first_name: walkIn.firstName,
    last_name: walkIn.lastName,
    gender: "male",
    date_of_birth: "1975-05-05",
    phone: walkIn.phone,
  });
  await api(hospital.admin, "POST", `/api/patients/${counterPatient.id}/allergies`, {
    allergy_type: "drug",
    allergen_name: "Sulfa",
    reaction: "Rash",
    severity: "mild",
  });
  await api(hospital.admin, "POST", "/api/pharmacy/orders", {
    patient_id: counterPatient.id,
    items: [{ catalog_item_id: drug.id, drug_name: drug.name, quantity: 1, unit_price: 10 }],
    dispensing_type: "otc",
  });
  const view = await get(`/api/pharmacy/patients/${counterPatient.id}/dispense-context`);
  expect(view.status()).toBe(200);
  const body = (await view.json()) as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(
    ["drug_allergies", "full_name", "no_known_allergies", "patient_id", "uhid"].sort(),
  );
  expect(JSON.stringify(body)).toContain("Sulfa");
  // ...and nothing else of the record: not the chart, the context, notes or bills.
  for (const path of [
    `/api/patients/${counterPatient.id}`,
    `/api/patients/${counterPatient.id}/context`,
    `/api/patients/${counterPatient.id}/allergies`,
    `/api/opd/patients/${counterPatient.id}/diagnoses`,
    `/api/billing/patients/${counterPatient.id}/dues`,
  ]) {
    const refused = await get(path);
    expect([403, 404], `${path} stays closed`).toContain(refused.status());
  }

  // A patient the pharmacy does not serve: no view, and no order to open one.
  const stranger = freshPerson();
  const other = await api<{ id: string }>(hospital.admin, "POST", "/api/patients", {
    first_name: stranger.firstName,
    last_name: stranger.lastName,
    gender: "female",
    date_of_birth: "1990-03-03",
    phone: stranger.phone,
  });
  expect((await get(`/api/pharmacy/patients/${other.id}/dispense-context`)).status()).toBe(404);
  const order = await api2.request.post(`${E2E_BACKEND_URL}/api/pharmacy/orders`, {
    headers: { Cookie: api2.cookieHeader, "x-csrf-token": api2.csrfToken },
    data: {
      patient_id: other.id,
      items: [{ catalog_item_id: drug.id, drug_name: drug.name, quantity: 1, unit_price: 10 }],
    },
  });
  expect(order.status(), "no order for a patient the pharmacist cannot reach").toBe(404);

  // Another patient's prescription cannot back an order, even for an administrator.
  const borrowed = await hospital.admin.request.post(`${E2E_BACKEND_URL}/api/pharmacy/orders`, {
    headers: { Cookie: hospital.admin.cookieHeader, "x-csrf-token": hospital.admin.csrfToken },
    data: {
      patient_id: other.id,
      prescription_id: served.prescriptionId,
      items: [{ catalog_item_id: drug.id, drug_name: drug.name, quantity: 1, unit_price: 10 }],
    },
  });
  expect(borrowed.status()).toBe(400);
  expect(await borrowed.text()).toContain("prescription does not belong to this patient");
});

test("a prescription in the Rx queue opens the dispensing view and an order, never the visit", async ({
  hospital,
  request,
}) => {
  test.setTimeout(240_000);
  const drug = await addDrug(hospital.admin, { generic: "Pantoprazole", schedule: "H" });
  await receiveBatch(hospital.admin, drug, { number: `QUEUE-${stamp()}`, expiry: inDays(300), quantity: 30 });
  const rx = await prescribe(hospital, request, { lines: [{ drug, quantity: 6 }], allergy: "Aspirin" });
  const pharmacist = await newPharmacist(hospital, "Queue Pharmacist");
  const ctx = await signIn(request, pharmacist.username, pharmacist.password);
  const get = (path: string) =>
    ctx.request.get(`${E2E_BACKEND_URL}${path}`, { headers: { Cookie: ctx.cookieHeader } });

  // The prescription is waiting in the queue, nothing dispensed yet: what
  // dispensing needs is open, and an order can be raised for the patient.
  const view = await get(`/api/pharmacy/patients/${rx.patientId}/dispense-context`);
  expect(view.status(), "the queue opens the dispensing view").toBe(200);
  expect(JSON.stringify(await view.json())).toContain("Aspirin");
  const order = await ctx.request.post(`${E2E_BACKEND_URL}/api/pharmacy/orders`, {
    headers: { Cookie: ctx.cookieHeader, "x-csrf-token": ctx.csrfToken },
    data: {
      patient_id: rx.patientId,
      prescription_id: rx.prescriptionId,
      items: [{ catalog_item_id: drug.id, drug_name: drug.name, quantity: 6, unit_price: 10 }],
    },
  });
  expect(order.status(), "the queue lets the pharmacist raise the order").toBeLessThan(300);

  // The visit was not handed to the pharmacy: record, notes, diagnoses and
  // documents stay closed, before and after the order.
  for (const path of [
    `/api/patients/${rx.patientId}`,
    `/api/patients/${rx.patientId}/context`,
    `/api/patients/${rx.patientId}/documents`,
    `/api/encounters/${rx.encounterId}/clinical-notes`,
    `/api/opd/encounters/${rx.encounterId}/diagnoses`,
    `/api/opd/encounters/${rx.encounterId}/consultation`,
  ]) {
    const refused = await get(path);
    expect([403, 404], `${path} stays closed to the pharmacy`).toContain(refused.status());
  }
});

test("a witness's password is guarded by their sign-in lockout", async ({ hospital, request }) => {
  test.setTimeout(300_000);
  const pethidine = await addDrug(hospital.admin, { generic: "Pethidine", schedule: "X", controlled: true });
  await receiveBatch(hospital.admin, pethidine, { number: `LOCK-${stamp()}`, expiry: inDays(300), quantity: 20 });
  // Two patients: a second controlled-drug order for one patient needs its own reason.
  const rxs = [
    await prescribe(hospital, request, { lines: [{ drug: pethidine, quantity: 2 }], scheduleX: true }),
    await prescribe(hospital, request, { lines: [{ drug: pethidine, quantity: 2 }], scheduleX: true }),
  ];
  const staff = await Promise.all(
    ["Lockout A", "Lockout B", "Lockout C", `Lockout Witness ${stamp()}`].map((n) => newPharmacist(hospital, n)),
  );
  await Promise.all(staff.map((p) => p.page.context().close()));
  const [first, second, third, witness] = staff;
  const newOrder = async (rx: Prescribed) =>
    (
      await api<{ order: { id: string } }>(hospital.admin, "POST", "/api/pharmacy/orders", {
        patient_id: rx.patientId,
        prescription_id: rx.prescriptionId,
        items: [{ catalog_item_id: pethidine.id, drug_name: pethidine.name, quantity: 2, unit_price: 10 }],
        safety_override_reason: "Post-operative pain; NDPS register to be signed",
      })
    ).order.id;
  /** Dispense `orderId` as `who`, naming the witness with `password`. */
  const dispenseAs = async (who: { username: string; password: string }) => {
    const ctx = await signIn(request, who.username, who.password);
    return (orderId: string, password: string) =>
      ctx.request.put(`${E2E_BACKEND_URL}/api/pharmacy/orders/${orderId}/dispense`, {
        headers: { Cookie: ctx.cookieHeader, "x-csrf-token": ctx.csrfToken },
        data: {
          witnessed_by: witness.id,
          witness_password: password,
          unpaid_override_reason: "Paying at the main billing counter",
        },
      });
  };
  const [one, two] = [await newOrder(rxs[0]), await newOrder(rxs[1])];
  const [byFirst, bySecond, byThird] = [
    await dispenseAs(first),
    await dispenseAs(second),
    await dispenseAs(third),
  ];

  // Four wrong, then the witness types it right: the dispense goes, and the
  // count is cleared.
  for (let i = 0; i < 4; i += 1) {
    const wrong = await byFirst(one, `wrong-${i}`);
    expect(wrong.status()).toBe(400);
    expect(await wrong.text()).toContain("not the witness's password");
  }
  expect((await byFirst(one, witness.password)).status(), "the right password confirms").toBe(200);

  // Cleared: five more wrong guesses are each just wrong (had the four
  // counted, the account would lock on the second of these).
  for (let i = 0; i < 5; i += 1) {
    const wrong = await bySecond(two, `guess-${i}`);
    expect(wrong.status()).toBe(400);
    expect(await wrong.text(), `guess ${i + 1} is only wrong`).toContain("not the witness's password");
  }
  // The same dispenser is now held to five failures in fifteen minutes.
  expect((await bySecond(two, "guess-5")).status(), "per-dispenser limit").toBe(429);

  // The sixth wrong guess finds the witness locked, and so does the right password.
  const sixth = await byThird(two, "guess-6");
  expect(sixth.status()).toBe(400);
  expect(await sixth.text()).toContain("locked");
  const rightButLocked = await byThird(two, witness.password);
  expect(rightButLocked.status(), "a locked witness is refused with the right password").toBe(400);
  expect(await rightButLocked.text()).toContain("locked");
  // It is their sign-in lockout: the witness cannot sign in either.
  const signInLocked = await request.post(`${E2E_BACKEND_URL}/api/auth/login`, {
    headers: ownClientHeaders(),
    data: { username: witness.username, password: witness.password },
  });
  expect(signInLocked.status(), "the witness's sign-in is locked").not.toBe(200);
});

/** An admitted patient, under a doctor, with a draft discharge summary listing one Schedule H drug. */
async function dischargeWithSummary(hospital: Hospital, request: APIRequestContext, listed: Drug) {
  const patient = await createPatientApi(hospital.admin);
  const [bed] = await freshWardBeds(hospital.admin, 1);
  const doctor = await hospital.colleague(await hospital.department("Rx Ward"));
  const admissionId = await admitToIpd(hospital.admin, {
    patientId: patient.id,
    bedId: bed?.bed_id,
    admittingDoctorId: doctor.id,
  });
  const base = `/api/ipd/admissions/${admissionId}/discharge-summary`;
  const summary = await api<{ id: string }>(hospital.admin, "POST", base, {
    final_diagnosis: "Community-acquired pneumonia",
    condition_at_discharge: "Stable",
    course_in_hospital: "IV antibiotics, switched to oral",
    follow_up_instructions: "Review in 1 week",
    medications_on_discharge: [{ drug_name: listed.name, catalog_item_id: listed.id, quantity: 4 }],
  });
  /** Finalize as the admitting doctor, or as the administrator (no doctor profile). */
  const finalize = async (by: "doctor" | "admin") => {
    const ctx = by === "doctor" ? await signIn(request, doctor.username, doctor.password) : hospital.admin;
    await api(ctx, "POST", `${base}/finalize`, {});
  };
  return { patientId: patient.id, summaryId: summary.id, admissionId, doctorId: doctor.id, finalize };
}

/**
 * Sign the summary as `signerId`: the signature record the documents module
 * writes, set straight in the database (the e-sign flow needs a signing
 * credential the journey does not provision). Returns the record's id.
 */
function signSummary(hospital: Hospital, summaryId: string, signerId: string): string {
  return dbExec(
    `WITH s AS (INSERT INTO signed_records (tenant_id, record_type, record_id, signer_user_id, signer_role, payload_hash, signature_bytes, legal_class)
       VALUES (${sqlId(hospital.admin.tenantId)}, 'discharge_summary', ${sqlId(summaryId)}, ${sqlId(signerId)}, 'primary', '\\x00', '\\x00', 'clinical') RETURNING id),
     u AS (UPDATE ipd_discharge_summaries SET is_signed = true, signed_record_id = (SELECT id FROM s) WHERE id = ${sqlId(summaryId)})
     SELECT id FROM s`,
  );
}

/** Discharge medicines from `summaryId`, raised on the discharge desk's own route. */
async function dischargeOrder(hospital: Hospital, rx: { patientId: string; summaryId: string }, drug: Drug) {
  const order = await api<{ order: { id: string } }>(hospital.admin, "POST", "/api/pharmacy/discharge-dispensing", {
    patient_id: rx.patientId,
    discharge_summary_id: rx.summaryId,
    items: [{ catalog_item_id: drug.id, drug_name: drug.name, quantity: 2, unit_price: 8 }],
  });
  return order.order.id;
}

/**
 * Dispense an order as the administrator, unpaid with a reason. These patients
 * have no allergy recorded and none noted as asked, so the pharmacist
 * acknowledges that, as the dispense screen asks.
 */
function dispenseAsAdmin(hospital: Hospital, orderId: string) {
  return hospital.admin.request.put(`${E2E_BACKEND_URL}/api/pharmacy/orders/${orderId}/dispense`, {
    headers: { Cookie: hospital.admin.cookieHeader, "x-csrf-token": hospital.admin.csrfToken },
    data: { unpaid_override_reason: "Settled on the final IPD bill", allergy_status_acknowledged: true },
  });
}

/** The Schedule H gate refuses the dispense, and its reason contains `says`. */
async function expectGateRefusal(hospital: Hospital, orderId: string, check: { why: string; says: string }) {
  const refused = await dispenseAsAdmin(hospital, orderId);
  expect(refused.status(), check.why).toBe(400);
  expect(await refused.text()).toContain(check.says);
}

/** Refused because nothing on the order prescribes the drug for this patient. */
async function expectNoPrescription(hospital: Hospital, orderId: string, why: string) {
  await expectGateRefusal(hospital, orderId, { why, says: "no prescription for this patient" });
}

/** Refused because the summary behind the order prescribes other medicines, not this one. */
async function expectNotListed(hospital: Hospital, orderId: string, why: string) {
  await expectGateRefusal(hospital, orderId, { why, says: "not on the discharge summary" });
}

test("the doctor lists discharge medicines from the formulary, and a Schedule H one dispenses once the summary is finalized", async ({
  hospital,
}) => {
  test.setTimeout(240_000);
  const drug = await addDrug(hospital.admin, { generic: "Amoxicillin", schedule: "H" });
  await receiveBatch(hospital.admin, drug, { number: `DIS-${stamp()}`, expiry: inDays(300), quantity: 30 });
  const patient = await createPatientApi(hospital.admin);
  const [bed] = await freshWardBeds(hospital.admin, 1);
  const doctor = await hospital.colleague(await hospital.department("Rx Ward"));
  const admissionId = await admitToIpd(hospital.admin, { patientId: patient.id, bedId: bed?.bed_id, admittingDoctorId: doctor.id });

  // The doctor writes the summary on the admission screen, picking the
  // medicine from the formulary.
  const page = doctor.page;
  await page.goto(`/ipd/admissions/${admissionId}#discharge-summary`);
  await page.getByLabel("Final Diagnosis").fill("Community-acquired pneumonia");
  await page.getByLabel("Condition at Discharge").fill("Stable");
  await page.getByLabel("Course in Hospital").fill("IV antibiotics, switched to oral");
  await page.getByLabel("Follow-up Instructions").fill("Review in 1 week");
  await page.getByRole("textbox", { name: "Add a medicine" }).fill(drug.name);
  await page.getByRole("option", { name: new RegExp(drug.name) }).first().click();
  await page.getByLabel("Quantity").fill("4");
  await page.getByLabel("How to take").fill("1 capsule three times a day");
  await expectScreenAccessible(page, "ipd-discharge-summary-edit");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(`${drug.name} × 4 — 1 capsule three times a day`)).toBeVisible({ timeout: 15_000 });
  const summary = await api<{ id: string; medications_on_discharge: Array<{ catalog_item_id: string }> }>(
    hospital.admin,
    "GET",
    `/api/ipd/admissions/${admissionId}/discharge-summary`,
  );
  expect(summary.medications_on_discharge.map((m) => m.catalog_item_id)).toEqual([drug.id]);

  const orderId = await dischargeOrder(hospital, { patientId: patient.id, summaryId: summary.id }, drug);
  // A draft summary is not a prescription.
  await expectNoPrescription(hospital, orderId, "a draft discharge summary does not back Schedule H");
  // Signed off by the doctor, on the screen: the same order now dispenses.
  await page.getByRole("button", { name: "Finalize", exact: true }).click();
  await expect(page.getByText("finalized", { exact: true })).toBeVisible({ timeout: 15_000 });
  expect((await dispenseAsAdmin(hospital, orderId)).status(), "a finalized summary backs its medicines").toBe(200);
});

test("a discharge summary backs only its own patient's discharge medicines, listed on it, signed off by a doctor, within the week", async ({
  hospital,
  request,
}) => {
  test.setTimeout(300_000);
  const listed = await addDrug(hospital.admin, { generic: "Cefuroxime", schedule: "H" });
  const unlisted = await addDrug(hospital.admin, { generic: "Linezolid", schedule: "H" });
  for (const drug of [listed, unlisted]) {
    await receiveBatch(hospital.admin, drug, { number: `DSC-${stamp()}`, expiry: inDays(300), quantity: 30 });
  }
  const rx = await dischargeWithSummary(hospital, request, listed);
  await rx.finalize("doctor");

  // 5. Another patient's summary cannot be attached to an order.
  const stranger = await createPatientApi(hospital.admin);
  const borrowed = await hospital.admin.request.post(`${E2E_BACKEND_URL}/api/pharmacy/orders`, {
    headers: { Cookie: hospital.admin.cookieHeader, "x-csrf-token": hospital.admin.csrfToken },
    data: {
      patient_id: stranger.id,
      discharge_summary_id: rx.summaryId,
      dispensing_type: "discharge",
      items: [{ catalog_item_id: listed.id, drug_name: listed.name, quantity: 2, unit_price: 8 }],
    },
  });
  expect(borrowed.status(), "another patient's summary is refused when the order is raised").toBe(400);
  expect(await borrowed.text()).toContain("does not belong to this patient");

  // 1. Only a discharge dispense: the same summary on an ordinary order backs nothing.
  const ordinary = await api<{ order: { id: string } }>(hospital.admin, "POST", "/api/pharmacy/orders", {
    patient_id: rx.patientId,
    discharge_summary_id: rx.summaryId,
    items: [{ catalog_item_id: listed.id, drug_name: listed.name, quantity: 2, unit_price: 8 }],
  });
  await expectNoPrescription(hospital, ordinary.order.id, "a summary on a non-discharge order");

  // 2. Only what the summary lists, by the stock's catalogue item: a line for
  // the unlisted drug fails even when it is named after the listed one.
  await expectNotListed(hospital, await dischargeOrder(hospital, rx, unlisted), "a drug the summary does not list");
  const renamed = await api<{ order: { id: string } }>(hospital.admin, "POST", "/api/pharmacy/discharge-dispensing", {
    patient_id: rx.patientId,
    discharge_summary_id: rx.summaryId,
    items: [{ catalog_item_id: unlisted.id, drug_name: listed.name, quantity: 2, unit_price: 8 }],
  });
  await expectNotListed(hospital, renamed.order.id, "an unlisted drug's stock under the listed drug's name");

  // 3. Only within the week: the same summary, finalized and discharged eight days ago.
  const stale = await dischargeOrder(hospital, rx, listed);
  dbExec(
    `UPDATE ipd_discharge_summaries SET finalized_at = now() - interval '8 days' WHERE id = ${sqlId(rx.summaryId)}`,
  );
  dbExec(
    `UPDATE admissions SET discharged_at = now() - interval '8 days' WHERE id = (SELECT admission_id FROM ipd_discharge_summaries WHERE id = ${sqlId(rx.summaryId)})`,
  );
  await expectNoPrescription(hospital, stale, "a summary signed off more than a week ago");

  // 4. A signature alone counts only when the signer is a doctor: a draft
  // summary signed by the administrator (no doctor profile) backs nothing.
  const signedRx = await dischargeWithSummary(hospital, request, listed);
  const admin = hospital.admin.userId;
  expect(dbExec(`SELECT count(*) FROM doctor_profiles WHERE user_id = ${sqlId(admin)}`)).toBe("0");
  signSummary(hospital, signedRx.summaryId, admin);
  await expectNoPrescription(
    hospital,
    await dischargeOrder(hospital, signedRx, listed),
    "a summary signed by someone with no doctor profile",
  );

  // 6. Finalizing counts only when a doctor finalized it: the finalize
  // permission alone (here, the administrator) does not make a prescription.
  const adminFinalized = await dischargeWithSummary(hospital, request, listed);
  await adminFinalized.finalize("admin");
  await expectNoPrescription(
    hospital,
    await dischargeOrder(hospital, adminFinalized, listed),
    "a summary finalized by someone with no doctor profile",
  );
});

test("editing a signed discharge summary takes the signature off, and a finalized one cannot be edited", async ({
  hospital,
  request,
}) => {
  test.setTimeout(240_000);
  const drug = await addDrug(hospital.admin, { generic: "Doxycycline", schedule: "H" });
  const added = await addDrug(hospital.admin, { generic: "Azithromycin", schedule: "H" });
  for (const d of [drug, added]) {
    await receiveBatch(hospital.admin, d, { number: `SGN-${stamp()}`, expiry: inDays(300), quantity: 30 });
  }
  const rx = await dischargeWithSummary(hospital, request, drug);
  const base = `/api/ipd/admissions/${rx.admissionId}/discharge-summary`;

  // Signed by the admitting doctor: the signature backs the listed medicine.
  const firstSignature = signSummary(hospital, rx.summaryId, rx.doctorId);
  const before = await dischargeOrder(hospital, rx, drug);
  expect((await dispenseAsAdmin(hospital, before)).status(), "the doctor's signature backs it").toBe(200);

  // Someone adds a medicine after the doctor signed: the signature comes off,
  // and its record stays as history, with the clearing audited.
  const edited = await api<{ is_signed: boolean }>(hospital.admin, "PUT", base, {
    medications_on_discharge: [
      { drug_name: drug.name, catalog_item_id: drug.id, quantity: 4 },
      { drug_name: added.name, catalog_item_id: added.id, quantity: 4 },
    ],
  });
  expect(edited.is_signed, "an edit removes the signature").toBe(false);
  expect(dbExec(`SELECT count(*) FROM signed_records WHERE id = ${sqlId(firstSignature)} AND deleted_at IS NULL`)).toBe("1");
  expect(
    dbExec(
      `SELECT count(*) FROM audit_log WHERE action = 'ipd.discharge_summary.signature_cleared' AND entity_id = ${sqlId(rx.summaryId)}`,
    ),
  ).toBe("1");

  // Until it is signed again, neither the added medicine nor the original backs a dispense.
  const addedOrder = await dischargeOrder(hospital, rx, added);
  await expectNoPrescription(hospital, addedOrder, "an added medicine under a removed signature");
  await expectNoPrescription(hospital, await dischargeOrder(hospital, rx, drug), "the edited summary, unsigned");
  signSummary(hospital, rx.summaryId, rx.doctorId);
  expect((await dispenseAsAdmin(hospital, addedOrder)).status(), "signed again, it backs the added medicine").toBe(200);

  // Finalized by the doctor: no more edits.
  await rx.finalize("doctor");
  const late = await hospital.admin.request.put(`${E2E_BACKEND_URL}${base}`, {
    headers: { Cookie: hospital.admin.cookieHeader, "x-csrf-token": hospital.admin.csrfToken },
    data: { warning_signs: "Fever above 101F" },
  });
  expect(late.status(), "a finalized summary cannot be edited").toBe(409);
  expect(await late.text()).toContain("finalized and can no longer be edited");
});
