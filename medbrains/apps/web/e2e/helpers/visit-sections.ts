import type { Page } from "@playwright/test";

/** `name` as a whole-label, case-insensitive pattern, so "Physical exam" matches "Physical Exam". */
function wholeLabel(name: string | RegExp): RegExp {
  if (name instanceof RegExp) return name;
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
}

/**
 * Opens a section of the OPD visit by its tab name, whether the section has a
 * tab of its own or sits under "More". The visit keeps four tabs in front and
 * the rest under More (#6289); a journey names the section it wants and is not
 * rewritten each time one moves.
 */
export async function openVisitSection(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("tab", { name: "Consultation" }).first().waitFor();
  const tab = page.getByRole("tab", { name: wholeLabel(name) }).first();
  if (!(await tab.isVisible())) {
    await page
      .getByRole("tab", { name: "More", exact: true })
      .or(page.getByRole("button", { name: /^More \(\d+\)$/ }))
      .first()
      .click();
  }
  await tab.click();
}
