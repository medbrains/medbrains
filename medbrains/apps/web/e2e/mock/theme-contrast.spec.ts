/**
 * Offline mock-mode Light <-> Dark theme toggle, persistence, and WCAG 2.2 AA
 * colour-contrast verification across core clinical screens.
 *
 * Runs with `--project=mock-chromium --no-deps` against `vite preview` — no
 * live backend required.
 */
import { expect, type Page, test } from "@playwright/test";
import axe from "axe-core";
import { waitForSettledScreen } from "../journeys/support/a11y";
import { installMockApi, seedMockSession } from "./mockApi";

const CLINICAL_SCREENS = [
  "/patients",
  "/opd",
  "/ipd",
  "/pharmacy",
  "/lab",
  "/billing",
  "/settings",
] as const;

interface ContrastFailure {
  screen: string;
  pair: string;
  ratio: string;
  sample: string;
}

/** Collects WCAG 2.2 AA colour-contrast violations (`>= 4.5:1` text, `>= 3:1` large) on a page. */
async function scanContrastViolations(page: Page, screen: string): Promise<ContrastFailure[]> {
  await expect(page.locator("main")).toBeVisible({ timeout: 15_000 });
  await waitForSettledScreen(page);
  await page.addScriptTag({ content: axe.source });
  const found = await page.evaluate(async () => {
    const result = await (window as unknown as { axe: typeof axe }).axe.run(document, {
      runOnly: { type: "rule", values: ["color-contrast"] },
      resultTypes: ["violations"],
    });
    return result.violations.flatMap((violation) =>
      violation.nodes.map((node) => {
        const data = (node.any[0]?.data ?? {}) as {
          fgColor?: string;
          bgColor?: string;
          contrastRatio?: number;
        };
        return {
          pair: `${data.fgColor ?? "unknown"} on ${data.bgColor ?? "unknown"}`,
          ratio: String(data.contrastRatio ?? "unknown"),
          sample: node.html.slice(0, 120),
        };
      }),
    );
  });
  return found.map((item) => ({ ...item, screen }));
}

/** Groups contrast failures by foreground/background colour pair for concise reporting. */
function summarizeByPair(failures: ContrastFailure[]) {
  const byPair = new Map<string, ContrastFailure[]>();
  for (const failure of failures) {
    byPair.set(failure.pair, [...(byPair.get(failure.pair) ?? []), failure]);
  }
  return [...byPair.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([pair, hits]) => ({
      pair,
      ratio: hits[0]?.ratio,
      count: hits.length,
      screens: [...new Set(hits.map((hit) => hit.screen))],
      sample: hits[0]?.sample,
    }));
}

test.describe("Mock Theme Toggle & WCAG 2.2 AA Contrast", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installMockApi(page);
    await seedMockSession(page);
  });

  test("toggles Light <-> Dark theme and persists across reloads and routes", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.addInitScript(() => {
      if (!localStorage.getItem("mantine-color-scheme-value")) {
        localStorage.setItem("mantine-color-scheme-value", "light");
      }
    });

    await page.goto("/patients");
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "light");

    await page.getByRole("checkbox", { name: "Switch to dark mode" }).click({ force: true });
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("mantine-color-scheme-value")))
      .toBe("dark");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");

    await page.goto("/opd");
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");

    await page.getByRole("checkbox", { name: "Switch to light mode" }).click({ force: true });
    await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "light");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("mantine-color-scheme-value")))
      .toBe("light");

    expect(pageErrors).toEqual([]);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`core clinical screens hold WCAG 2.2 AA contrast in ${scheme} mode`, async ({ page }) => {
      test.setTimeout(120_000);
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      await page.addInitScript((value) => {
        localStorage.setItem("mantine-color-scheme-value", value);
      }, scheme);

      const failures: ContrastFailure[] = [];
      for (const screen of CLINICAL_SCREENS) {
        await page.goto(screen);
        await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", scheme);
        failures.push(...(await scanContrastViolations(page, screen)));
      }

      const summary = summarizeByPair(failures);
      expect(pageErrors, `${scheme} page errors`).toEqual([]);
      expect(
        summary,
        `${scheme} WCAG 2.2 AA contrast failures:\n${JSON.stringify(summary, null, 2)}`,
      ).toEqual([]);
    });
  }
});
