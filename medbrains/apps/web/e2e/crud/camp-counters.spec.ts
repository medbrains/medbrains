import { expect, test } from "@playwright/test";
import { navigateTo } from "../helpers";
import { api, getAuthContextFromCookies } from "../helpers/api";

/**
 * The camp board is built entirely from counters.
 *
 * `camp_board` selects FROM camp_department_counters JOIN departments, so a
 * camp with no counters yields an empty board however complete the TV screen
 * reading it is. That was the state for the life of the feature: a finished
 * board and no way for anyone to give it a row.
 *
 * These drive the maker through the screen, because a passing query is not
 * evidence the feature exists.
 */
test.describe("camp counters", () => {
  // Every test opens a camp, and a worker's hospital starts with none, so the
  // "View details" button these wait for never appeared.
  test.beforeEach(async ({ request }) => {
    const ctx = await getAuthContextFromCookies(request);
    const camps = await api<unknown[]>(ctx, "GET", "/api/camp/camps");
    if (camps.length > 0) return;
    await api(ctx, "POST", "/api/camp/camps", {
      name: "Counters camp",
      camp_type: "general_health",
      scheduled_date: new Date().toISOString().slice(0, 10),
    });
  });

  test("a camp offers a way to add the rooms its board will show", async ({ page }) => {
    await navigateTo(page, "/camp");
    // Rows open via a "View Details" button, not a link — the camps table
    // navigates with onClick rather than an anchor.
    await page.getByRole("button", { name: /view details/i }).first().click();

    await expect(
      page.getByRole("button", { name: /add counter/i }),
      "a board built from counters needs somewhere to create one",
    ).toBeVisible();
  });

  test("a counter added on the screen reaches the board API", async ({ page, request }) => {
    await navigateTo(page, "/camp");
    await page.getByRole("button", { name: /view details/i }).first().click();
    await page.waitForURL(/\/camp\//);
    const campId = page.url().split("/camp/")[1]?.split(/[/?#]/)[0] ?? "";
    expect(campId, "could not read a camp id from the url").toMatch(/[0-9a-f-]{36}/);

    const name = `Consultation room ${Date.now() % 100000}`;
    await page.getByLabel("Counter", { exact: true }).fill(name);
    // Role, not label: a Mantine Select renders the visible combobox AND a
    // hidden input, both carrying the label, so getByLabel matches two nodes.
    //
    // Keyboard rather than clicking the option: the dropdown is portalled and
    // animating, so a click races it. This is also the path a keyboard user
    // takes, which is the one that has to work.
    const department = page.getByRole("combobox", { name: /serves department/i });
    await department.click();
    await department.press("ArrowDown");
    await department.press("Enter");
    await expect(department, "a department must be selected").not.toHaveValue("");
    await page.getByLabel("Where").fill("School block A");
    await page.getByRole("button", { name: /add counter/i }).click();

    // On the screen first...
    await expect(page.getByText(name)).toBeVisible();

    // ...then the thing the TV actually reads. A row in the table that never
    // reaches the board is the exact failure this work exists to fix.
    const board = await request.get(`/api/tokens/camp-board?camp_id=${campId}`);
    expect(board.ok(), "the camp board must answer").toBe(true);
    const rows = (await board.json()) as Array<{ counter_name: string | null }>;
    expect(
      rows.some((row) => row.counter_name?.includes(name)),
      "a counter created on the screen must appear on the board",
    ).toBe(true);
  });

  test("an unmapped counter is called out rather than hidden", async ({ page }) => {
    // A counter with no department cannot reach the board. Hiding it would
    // leave someone building the same room a second time.
    await navigateTo(page, "/camp");
    await page.getByRole("button", { name: /view details/i }).first().click();
    await expect(page.getByText(/the camp board shows one card per counter/i)).toBeVisible();
  });
});
