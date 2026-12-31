/**
 * The camp board is built entirely from counters.
 *
 * `camp_board` selects FROM camp_department_counters JOIN departments, so a
 * camp with no counters yields an empty board however complete the TV screen
 * reading it is.
 *
 * Runs inside an isolated hospital from `support/world` so creating a camp
 * never flips the empty-camp skip guard in sibling `e2e/crud/` specs (#6739).
 */
import { api } from "../helpers/api";
import { expect, test } from "./support/world";

/** Creates a fresh department and camp inside the test's isolated hospital. */
async function createOwnCamp(hospital: {
  department: (name: string) => Promise<{ id: string; name: string }>;
  admin: Parameters<typeof api>[0];
}) {
  const dept = await hospital.department("Counters OPD");
  const camp = await api<{ id: string }>(hospital.admin, "POST", "/api/camp/camps", {
    name: `Counters camp ${dept.name.split(" ").at(-1)}`,
    camp_type: "general_health",
    scheduled_date: new Date().toISOString().slice(0, 10),
    organizing_department_id: dept.id,
  });
  return { dept, camp };
}

test.describe("camp counters", () => {
  test("a camp offers a way to add the rooms its board will show", async ({ hospital }) => {
    const { camp } = await createOwnCamp(hospital);
    const coordinator = await hospital.as("camp_coordinator");
    await coordinator.goto(`/camp/${camp.id}`);

    await expect(
      coordinator.getByTestId("btn-add-counter"),
      "a board built from counters needs somewhere to create one",
    ).toBeVisible();
  });

  test("a counter added on the screen reaches the board API", async ({ hospital }) => {
    const { dept, camp } = await createOwnCamp(hospital);
    const coordinator = await hospital.as("camp_coordinator");
    await coordinator.goto(`/camp/${camp.id}`);

    const name = `Consultation room ${Date.now() % 100000}`;
    await coordinator.getByTestId("field-counter-name").fill(name);
    await coordinator.getByTestId("picker-counter-department").click();
    await coordinator.getByTestId("picker-counter-department").fill(dept.name);
    await coordinator.getByRole("option", { name: dept.name, exact: true }).click();
    await coordinator.getByLabel("Where").fill("School block A");
    await coordinator.getByTestId("btn-add-counter").click();

    await expect(coordinator.getByText(name)).toBeVisible();

    const rows = await api<Array<{ counter_name: string | null }>>(
      hospital.admin,
      "GET",
      `/api/tokens/camp-board?camp_id=${camp.id}`,
    );
    expect(
      rows.some((row) => row.counter_name?.includes(name)),
      "a counter created on the screen must appear on the board",
    ).toBe(true);
  });

  test("an unmapped counter is called out rather than hidden", async ({ hospital }) => {
    const { camp } = await createOwnCamp(hospital);
    const coordinator = await hospital.as("camp_coordinator");
    await coordinator.goto(`/camp/${camp.id}`);
    await expect(coordinator.getByText(/the camp board shows one card per counter/i)).toBeVisible();
  });
});
