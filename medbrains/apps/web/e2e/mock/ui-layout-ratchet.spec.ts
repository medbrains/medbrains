import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  describeAxeTargets,
  type LayoutRule,
  probeLayout,
  TEXT_SPACING_CSS,
} from "../helpers/layout-probes";
import {
  collectAxeViolations,
  collectTargetGaps,
  collectUnnamedControls,
  readCurrentFocus,
} from "../helpers/wcag";
import { installMockApi, seedMockSession } from "./mockApi";
import { flattenModuleTargets } from "./screens";

// Layout ratchet (docs/decisions/2026-11-30-ui-overflow-and-icon-ratchets.md): every
// routed screen at four widths, 200% zoom and the text-spacing override. Today's
// findings are in e2e/ui-layout-baseline.json; only a finding not listed there fails.
// UI_LAYOUT_UPDATE=1 records without comparing; scripts/ui_layout_ratchet.py --update
// then rewrites the baseline (owner only). Each screen writes its findings to
// test-results/ui-layout/ for the report.

test.describe.configure({ mode: "parallel" });

type Level = "error" | "warning";

interface Finding {
  key: string;
  mode: string;
  rule: string;
  selector: string;
  level: Level;
  detail: string;
}

interface Mode {
  key: string;
  width: number;
  height: number;
  layout: LayoutRule[];
  axe?: string[];
  textSpacing?: boolean;
  phone?: boolean;
  desktop?: boolean;
}

interface Baseline {
  screens: Record<string, string[]>;
  unrendered: string[];
}

const FLOW: LayoutRule[] = [
  "page-horizontal-scroll",
  "element-off-viewport",
  "text-clipped",
  "text-overlap",
];
const TEXT: LayoutRule[] = ["text-clipped", "text-overlap"];

const MODES: Mode[] = [
  {
    key: "1366",
    width: 1366,
    height: 768,
    layout: [...FLOW, "icon-size"],
    axe: ["target-size", "button-name", "link-name", "scrollable-region-focusable"],
    desktop: true,
  },
  { key: "768", width: 768, height: 1024, layout: FLOW },
  { key: "390", width: 390, height: 844, layout: FLOW, phone: true },
  {
    key: "320",
    width: 320,
    height: 640,
    layout: FLOW,
    axe: ["target-size", "scrollable-region-focusable"],
  },
  // 200% zoom of a 1366x768 screen is a 683x384 CSS viewport (SC 1.4.4).
  { key: "1366@200%", width: 683, height: 384, layout: TEXT },
  { key: "1366+text-spacing", width: 1366, height: 768, layout: TEXT, textSpacing: true },
];

// Layout settles after a resize on the next frames; Mantine's media queries fire on resize.
const SETTLE_MS = 300;
const FOCUS_STOPS = 12;
// A mobile or kiosk surface must meet 44px (Apple HIG 44pt, Material 48dp); elsewhere it is a warning.
const TOUCH_SURFACE = /kiosk|mobile|bedside|tablet/;
const BASELINE_PATH = new URL("../ui-layout-baseline.json", import.meta.url);
const RESULTS_DIR = new URL("../../test-results/ui-layout/", import.meta.url);
const UPDATING = process.env.UI_LAYOUT_UPDATE === "1";
// The route error boundary (components/AppErrorBoundary.tsx) replaces the whole app, shell
// included, with this heading; measuring it would record a crash as the screen's layout.
const CRASH_HEADING = "Screen unavailable";

/** The committed baseline, or an empty one while it is being generated for the first time. */
function readBaseline(): Baseline {
  try {
    return JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline;
  } catch {
    return { screens: {}, unrendered: [] };
  }
}

/**
 * Drops nth-child indices, generated ids (kept as `#id`, so a bare id never leaves an
 * empty key), Mantine's hashed classes and Vite's module hash/line suffix, so a selector
 * names a shape, not a row, and an SCSS edit does not reset the key.
 */
function normalizeSelector(selector: string): string {
  return selector
    .replace(/:nth-(of-type|child)\(\d+\)/g, "")
    .replace(/#(mantine-|_r_|r\d|:r)[^\s>.:[]*/g, "#id")
    .replace(/\.m_[0-9a-f]{8}/g, "")
    .replace(/(\._[A-Za-z][\w-]*?)_[\w-]{5}_\d+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Builds one finding with its ratchet key, mode|rule|selector. */
function finding(
  mode: string,
  rule: string,
  selector: string,
  detail: string,
  level: Level = "error",
): Finding {
  const normalized = normalizeSelector(selector);
  return { key: `${mode}|${rule}|${normalized}`, mode, rule, selector: normalized, level, detail };
}

/** Waits two frames and a beat, so a resize or a new style has been laid out. */
async function settle(page: Page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await page.waitForTimeout(SETTLE_MS);
}

/** Tabs through the first stops and lists the ones that draw no outline or box-shadow (SC 2.4.13). */
async function collectFocusGaps(page: Page, mode: string): Promise<Finding[]> {
  const gaps: Finding[] = [];
  for (let i = 0; i < FOCUS_STOPS; i += 1) {
    await page.keyboard.press("Tab");
    const focus = await readCurrentFocus(page);
    if (focus.reason === "No active keyboard-focusable element") break;
    if (!("drawsIndicator" in focus) || focus.drawsIndicator) continue;
    gaps.push(
      finding(mode, "focus-not-visible", focus.reason.trim(), `outline ${focus.outlineStyle}`),
    );
  }
  return gaps;
}

/** Every finding for one mode: custom layout probes plus the reused axe and wcag.ts collectors. */
async function measureMode(page: Page, mode: Mode, touchSurface: boolean): Promise<Finding[]> {
  const out = (await probeLayout(page, mode.layout)).map((f) =>
    finding(mode.key, f.rule, f.selector, f.detail),
  );
  for (const v of mode.axe ? await collectAxeViolations(page, mode.axe) : []) {
    const names = await describeAxeTargets(page, v.nodes.map((n) => n.target));
    for (const name of names) out.push(finding(mode.key, `axe:${v.id}`, name, v.help));
  }
  if (mode.desktop) {
    for (const c of await collectUnnamedControls(page, "body")) {
      out.push(
        finding(mode.key, "unnamed-control", c.selector, `${c.role} ${c.width}x${c.height}`),
      );
    }
    out.push(...(await collectFocusGaps(page, mode.key)));
  }
  if (mode.phone) {
    const level: Level = touchSurface ? "error" : "warning";
    for (const g of await collectTargetGaps(page, "body")) {
      out.push(
        finding(
          mode.key,
          "target-below-44",
          g.selector,
          `${g.width}x${g.height} ${g.label}`,
          level,
        ),
      );
    }
  }
  return out;
}

/** Writes one screen's findings for scripts/ui_layout_ratchet.py to report and baseline. */
function writeResult(path: string, label: string, rendered: boolean, findings: Finding[]) {
  mkdirSync(RESULTS_DIR, { recursive: true });
  const unique = [...new Map(findings.map((f) => [f.key, f])).values()];
  const file = new URL(`${path.replace(/[^a-z0-9]+/gi, "_") || "root"}.json`, RESULTS_DIR);
  writeFileSync(file, `${JSON.stringify({ path, label, rendered, findings: unique }, null, 2)}\n`);
  return unique;
}

const baseline = readBaseline();

test.describe("UI layout ratchet (mock)", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installMockApi(page);
    await seedMockSession(page);
  });

  for (const screen of flattenModuleTargets()) {
    test(`${screen.label} (${screen.path}) adds no layout finding`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(screen.path);
      const rendered = await page
        .getByRole("heading")
        .first()
        .waitFor({ timeout: 15_000 })
        .then(
          () => true,
          () => false,
        );
      if (!rendered) {
        writeResult(screen.path, screen.label, false, []);
        test.skip(true, "screen does not render in mock mode");
        return;
      }
      await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);

      const findings: Finding[] = [];
      for (const mode of MODES) {
        await page.setViewportSize({ width: mode.width, height: mode.height });
        if (mode.textSpacing) await page.addStyleTag({ content: TEXT_SPACING_CSS });
        await settle(page);
        findings.push(...(await measureMode(page, mode, TOUCH_SURFACE.test(screen.path))));
      }

      // A screen listed as unrendered is known to crash in mock mode and is skipped; any
      // other screen that crashes fails, so a new crash is never measured as a layout.
      const crashed = await page.getByRole("heading", { name: CRASH_HEADING }).isVisible();
      if (crashed) {
        writeResult(screen.path, screen.label, false, []);
        test.skip(baseline.unrendered.includes(screen.path), "known to crash in mock mode");
        expect(crashed, `${screen.path} fell into the route error boundary`).toBe(false);
      }

      const unique = writeResult(screen.path, screen.label, true, findings);
      if (UPDATING || baseline.unrendered.includes(screen.path)) return;
      const known = new Set(baseline.screens[screen.path] ?? []);
      const added = unique.filter((f) => f.level === "error" && !known.has(f.key));
      expect(
        added.map((f) => `${f.key}  (${f.detail})`),
        `New layout findings on ${screen.path}. Fix them; see python3 scripts/ui_layout_ratchet.py report`,
      ).toEqual([]);
    });
  }
});
