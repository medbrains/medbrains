/**
 * Setting the hospital logo on Settings → Branding, end to end through the screen.
 *
 * Go-live check for hospital 2 (#6289): a PNG picked into the page header's
 * "Import config" picker used to toast "Unexpected token … PNG is not valid
 * JSON", which read as the logo upload failing. The emblem picker itself saves a
 * resized data URL and shows it again after a reload; Import config now refuses a
 * picture with words that point to the emblem picker.
 */
import { expect, type Page, test } from "@playwright/test";
import { installMockApi, seedMockSession } from "./mockApi";

/** A 1×1 PNG: a neutral placeholder, not any hospital's mark. */
const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** The branding rows as the server keeps them, answering GET and PUT like it does. */
async function serveBranding(page: Page) {
  const rows = new Map<string, unknown>([["display_name", "Hospital 2"]]);
  const saved: Array<{ key: string; value: unknown }> = [];
  await page.route("**/api/setup/branding", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON() as { key: string; value: unknown };
      rows.set(body.key, body.value);
      saved.push(body);
      await route.fulfill({ json: { key: body.key, value: body.value, category: "branding" } });
      return;
    }
    const json = [...rows].map(([key, value]) => ({ key, value, category: "branding" }));
    await route.fulfill({ json });
  });
  return saved;
}

test.describe("hospital logo on Settings → Branding", () => {
  test.beforeEach(async ({ page }) => {
    await installMockApi(page);
    await seedMockSession(page);
  });

  test("the emblem picker saves the image and it is still there after a reload", async ({
    page,
  }) => {
    const saved = await serveBranding(page);
    await page.goto("/admin/settings#branding");
    const chooser = page.waitForEvent("filechooser");
    await page.getByLabel("Choose emblem image").click();
    await (await chooser).setFiles({
      name: "emblem.png",
      mimeType: "image/png",
      buffer: PLACEHOLDER_PNG,
    });
    await expect(page.getByRole("img", { name: "Emblem preview" })).toBeVisible();
    await page.getByRole("button", { name: "Save Branding" }).click();
    await expect(page.getByText("Branding saved")).toBeVisible();
    expect(saved.find((row) => row.key === "logo_url")?.value).toMatch(/^data:image\/(webp|png);/);

    await page.reload();
    await expect(page.getByRole("img", { name: "Emblem preview" })).toBeVisible();
    await expect(page.getByPlaceholder("Using the chosen image")).toBeVisible();
  });

  test("a picture dropped on Import config is refused with where it belongs", async ({ page }) => {
    await serveBranding(page);
    await page.goto("/admin/settings#branding");
    await page
      .locator('input[type="file"][accept=".json"]')
      .setInputFiles({ name: "emblem.png", mimeType: "image/png", buffer: PLACEHOLDER_PNG });
    await expect(page.getByText(/use Branding → Choose emblem image/)).toBeVisible();
    await expect(page.getByText(/is not valid JSON/)).toHaveCount(0);
  });
});
