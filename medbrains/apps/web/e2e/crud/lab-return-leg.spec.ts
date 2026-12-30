import { expect, type Page, test } from "@playwright/test";
import { navigateTo } from "../helpers";
import { getAuthContextFromCookies } from "../helpers/api";
import { createLabOrderToOpen } from "../helpers/journey-steps";

/** Opens the order's patient actions and their menu, where the ways back are listed. */
async function openPatientActions(page: Page) {
  await page.getByRole("button", { name: "Patient actions" }).click();
  await page.getByRole("button", { name: "Actions", exact: true }).click();
}

/**
 * The way back from a result to the patient waiting on it.
 *
 * The audit's headline gap in the outpatient pipeline: a verified result had
 * no route to the encounter that ordered it, so whoever read it here went and
 * found the patient again in a list they had just come from.
 *
 * The ways back sit in the "Actions" menu behind the header's "Patient
 * actions" toggle, so each test opens both: with either closed, "not offered"
 * would pass on nothing.
 */

test.describe("lab order return leg", () => {
  test("a lab order offers named ways back into the patient's care", async ({ page, request }) => {
    const order = await createLabOrderToOpen(await getAuthContextFromCookies(request), {
      collected: true,
    });
    await navigateTo(page, `/lab/orders/${order}`);
    await openPatientActions(page);
    await expect(page.getByRole("menuitem", { name: /new opd visit|open .*visit/i }).first())
      .toBeVisible({ timeout: 15000 });
  });

  test("it does not offer a route back to the order already open", async ({ page, request }) => {
    const order = await createLabOrderToOpen(await getAuthContextFromCookies(request), {
      collected: true,
    });
    await navigateTo(page, `/lab/orders/${order}`);
    await openPatientActions(page);
    await expect(page.getByRole("menuitem", { name: /^Open lab order$/i })).toHaveCount(0);
  });
});
