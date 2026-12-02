/**
 * Regulatory and Documents show each role only the tabs the server serves it
 * (authorization rule 8). The daily crawl found a nurse opening tabs whose list
 * reads came back 403; now she sees fewer tabs and every read she sends is
 * answered, while an admin still sees every tab and its data.
 */
import { expect, type Page, test } from "@playwright/test";
import { loginAsRole, routeApiDirect } from "../helpers";
import { getE2EIdentity } from "../helpers/e2e-identities";
import { waitForSettledScreen } from "../journeys/support/a11y";

const SHOTS = process.env.E2E_SHOT_DIR;
const REGULATORY_GATED = ["Checklists", "PCPNDT Forms", "Submissions", "Mock Surveys"];
const DOCUMENTS_GATED = ["Generated Documents", "Review Schedule"];

/** Signs in as the role and records every refused API call the page makes. */
async function signIn(page: Page, role: string): Promise<string[]> {
  const refused: string[] = [];
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (url.pathname.startsWith("/api/") && r.status() === 403) refused.push(url.pathname);
  });
  await routeApiDirect(page);
  const identity = getE2EIdentity(role);
  await loginAsRole(page, identity.username, identity.password);
  return refused;
}

/** Opens the page, then each tab on it, and returns the tab names shown. */
async function openEveryTab(page: Page, path: string, shot: string): Promise<string[]> {
  await page.goto(path);
  await waitForSettledScreen(page);
  const tabs = page.locator("main").getByRole("tab");
  const names = (await tabs.allInnerTexts()).map((n) => n.trim());
  for (const name of names) {
    await tabs.filter({ hasText: name }).first().click();
    await waitForSettledScreen(page);
  }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: true });
  return names;
}

test("a nurse sees only the tabs she may read, and no read is refused", async ({ page }) => {
  test.setTimeout(180_000);
  const refused = await signIn(page, "nurse");
  const regulatory = await openEveryTab(page, "/regulatory", "nurse-regulatory");
  expect(regulatory).toContain("ADR & Device Reports");
  for (const tab of REGULATORY_GATED) expect(regulatory).not.toContain(tab);
  const documents = await openEveryTab(page, "/admin/documents", "nurse-documents");
  expect(documents).toContain("Templates");
  for (const tab of DOCUMENTS_GATED) expect(documents).not.toContain(tab);
  expect(refused).toEqual([]);
});

test("an admin sees every tab, and their lists load", async ({ page }) => {
  test.setTimeout(180_000);
  const refused = await signIn(page, "super_admin");
  const reads = new Set<string>();
  page.on("response", (r) => {
    if (r.ok()) reads.add(new URL(r.url()).pathname);
  });
  const regulatory = await openEveryTab(page, "/regulatory", "admin-regulatory");
  for (const tab of REGULATORY_GATED) expect(regulatory).toContain(tab);
  const documents = await openEveryTab(page, "/admin/documents", "admin-documents");
  for (const tab of DOCUMENTS_GATED) expect(documents).toContain(tab);
  for (const path of [
    "/api/regulatory/checklists",
    "/api/regulatory/pcpndt-forms",
    "/api/regulatory/submissions",
    "/api/documents/outputs",
    "/api/documents/review-schedule",
  ]) {
    expect([path, reads.has(path)]).toEqual([path, true]);
  }
  expect(refused).toEqual([]);
});
