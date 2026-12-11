import { expect, type Page, test } from "@playwright/test";

const AUDIT_ROUTES = [
  "/",
  "/os",
  "/pricing",
  "/download",
  "/compare",
  "/benchmarks",
  "/blog",
  "/blog/how-medbrains-is-built-to-run-lean",
  "/ai-and-data-safety",
  "/trust",
  "/patient-app-and-devices",
  "/partners",
  "/sponsors",
  "/readiness",
  "/404",
  "/marg-pharmacy-alternative-for-hospitals",
  "/creliohealth-alternative",
] as const;

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

const CONTRAST_SELECTORS = [
  "a", "button", ".btn", ".btn-ghost", ".btn-primary", ".btn-accent", ".btn-outline",
  "h1", "h2", "h3", "h4", ".eyebrow", ".consent p", ".consent button",
  "p", "li", "dt", "dd", "th", "td", "label", ".ip-tag", ".ip-who", ".ip-label",
].join(", ");

interface ContrastSample {
  tag: string;
  text: string;
  fg: string;
  bg: string;
  ratio: number;
  minRatio: number;
}

/** Block third-party network traffic so local preview journeys stay fast and deterministic. */
async function blockExternalRequests(page: Page): Promise<void> {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    const local = url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost");
    return local || url.startsWith("data:") || url.startsWith("blob:")
      ? route.continue()
      : route.abort();
  });
}

/** Settle scroll-reveal sections and optionally expose the analytics consent banner for auditing. */
async function preparePageForAudit(page: Page, showConsent = true): Promise<void> {
  await page.evaluate(async (exposeConsent) => {
    await document.fonts.ready;
    for (const el of document.querySelectorAll(".reveal")) el.classList.add("in");
    if (exposeConsent) {
      const consent = document.getElementById("analytics-consent");
      if (consent) consent.hidden = false;
    }
  }, showConsent);
}

/**
 * Browser-side WCAG 2.2 AA contrast evaluator shared by single-element and full-page checks.
 * Accepts `{ selector, onlyFirst, failingOnly }` and returns matching contrast samples.
 */
function evaluateContrastInDom(opts: {
  selector: string;
  onlyFirst: boolean;
  failingOnly: boolean;
}): ContrastSample[] {
  const parse = (s: string): number[] | null => {
    if (!s || s === "transparent") return [0, 0, 0, 0];
    const m = s.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)/);
    if (!m) return null;
    const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number.parseFloat(m[4]) / 100 : Number.parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  };
  const over = (fg: number[], bg: number[]) => [
    fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]),
    fg[2] * fg[3] + bg[2] * (1 - fg[3]), 1,
  ];
  const lum = (c: number[]) => {
    const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  };
  const bgOf = (el: Element): number[] => {
    const layers: number[][] = [];
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      const bg = parse(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 0.999) break; }
    }
    let acc = document.documentElement.dataset.theme === "dark" ? [17, 19, 21, 1] : [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
    return acc;
  };
  const out: ContrastSample[] = [];
  const nodes = opts.onlyFirst ? [document.querySelector(opts.selector)].filter(Boolean) : [...document.querySelectorAll(opts.selector)];
  for (const el of nodes as Element[]) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number.parseFloat(cs.opacity) < 0.05) continue;
    if (el.closest("[hidden]") || el.classList.contains("sr-only") || (cs.pointerEvents === "none" && el.classList.contains("big"))) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    const text = (el.matches("a, button, .btn, h1, h2, h3, h4, .eyebrow")
      ? (el.textContent ?? "")
      : [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join(" ")
    ).replace(/\s+/g, " ").trim();
    const fgRaw = text ? parse(cs.color) : null;
    if (!fgRaw) continue;
    const bg = bgOf(el);
    const fg = fgRaw[3] < 1 ? over(fgRaw, bg) : fgRaw;
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = Number.parseFloat(cs.fontSize);
    const minRatio = size >= 24 || (size >= 18.66 && (Number.parseInt(cs.fontWeight, 10) || 400) >= 700) ? 3.0 : 4.5;
    if (!opts.failingOnly || ratio < minRatio) {
      out.push({
        tag: `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).trim().split(/\s+/).slice(0, 2).join(".")}` : ""}`,
        text: text.slice(0, 50), fg: cs.color,
        bg: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`,
        ratio: Number(ratio.toFixed(2)), minRatio,
      });
    }
  }
  return out;
}

/** Collect all WCAG 2.2 AA contrast violations on the current page. */
async function collectContrastViolations(page: Page): Promise<ContrastSample[]> {
  return page.evaluate(evaluateContrastInDom, {
    selector: CONTRAST_SELECTORS,
    onlyFirst: false,
    failingOnly: true,
  });
}

/** Measure WCAG contrast ratio for the first visible element matching `selector`. */
async function measureElementContrast(page: Page, selector: string): Promise<number> {
  const [sample] = await page.evaluate(evaluateContrastInDom, {
    selector,
    onlyFirst: true,
    failingOnly: false,
  });
  expect(sample, `element not measurable for ${selector}`).toBeDefined();
  return sample.ratio;
}

/** Verify loaded CSSOM stylesheets explicitly style dark-section `.hw` `a.btn-ghost:visited` with light ink. */
async function hasDarkSectionVisitedGhostRule(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    for (const sheet of document.styleSheets) {
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of rules) {
        if (!(rule instanceof CSSStyleRule)) continue;
        const sel = rule.selectorText;
        const color = rule.style.color.replace(/\s+/g, "").toLowerCase();
        const isLight = color === "rgb(245,247,250)" || color === "rgb(255,255,255)" || color === "#f5f7fa" || color === "#fff";
        if (sel.includes(".hw") && sel.includes(".btn-ghost:visited") && isLight) return true;
      }
    }
    return false;
  });
}

test.describe("Website Visitor Journeys", () => {
  test.beforeEach(async ({ page }) => {
    await blockExternalRequests(page);
  });

  test("Journey 1: Home landing, Light/Dark theme persistence, and cookie consent banner", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await page.locator("[data-theme-toggle]").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(await page.evaluate(() => localStorage.getItem("mb-site-theme"))).toBe("dark");

    await page.reload({ waitUntil: "load" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    const consent = page.locator("#analytics-consent");
    await expect(consent).toBeVisible();
    expect(await measureElementContrast(page, '#analytics-consent [data-consent="denied"]')).toBeGreaterThanOrEqual(4.5);
    expect(await measureElementContrast(page, '#analytics-consent [data-consent="granted"]')).toBeGreaterThanOrEqual(4.5);
    await consent.locator('[data-consent="denied"]').click();
    await expect(consent).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("mb-analytics"))).toBe("denied");
  });

  test("Journey 2: OS Appliance & Hardware navigation and dark-section ghost button contrast", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });
    const osBtn = page.locator('section.hw a.btn-ghost[href="/os"]');
    await osBtn.scrollIntoViewIfNeeded();
    await expect(osBtn).toBeVisible();
    expect(await measureElementContrast(page, 'section.hw a.btn-ghost[href="/os"]')).toBeGreaterThanOrEqual(4.5);
    await osBtn.hover();
    expect(await measureElementContrast(page, 'section.hw a.btn-ghost[href="/os"]')).toBeGreaterThanOrEqual(4.5);

    // Browsers hide :visited colours from getComputedStyle for privacy, so verify the
    // loaded CSSOM rule directly alongside rest and :hover computed contrast above.
    expect(await hasDarkSectionVisitedGhostRule(page)).toBe(true);

    await osBtn.click();
    await expect(page).toHaveURL(/\/os\/?$/);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".sizes dd").first()).toBeVisible();
    await expect(page.locator('a[href="/download"]').first()).toBeVisible();
  });

  test("Journey 3: Per-Bed Pricing plans, interactive calculator, and zero broken internal links", async ({ page }) => {
    await page.goto("/pricing", { waitUntil: "load" });
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator(".plan-card").first()).toBeVisible();

    const radios = page.locator('.calc input[type="radio"]');
    if ((await radios.count()) > 1) {
      await radios.nth(1).check({ force: true });
      await expect(page.locator(".calc-result .big")).toBeVisible();
    }

    const internalHrefs = await page.evaluate(() =>
      [...new Set([...document.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')].map((a) => a.getAttribute("href") ?? ""))]
        .filter((h) => h && !h.startsWith("/#")),
    );
    for (const href of internalHrefs.slice(0, 12)) {
      const res = await page.request.get(href);
      expect(res.status(), `broken link ${href} on /pricing`).toBeLessThan(400);
    }
  });

  test("Journey 4: Competitive comparison and Rust benchmark pages render cleanly", async ({ page }) => {
    for (const route of ["/compare", "/benchmarks", "/marg-pharmacy-alternative-for-hospitals", "/creliohealth-alternative"]) {
      const res = await page.goto(route, { waitUntil: "load" });
      expect(res?.status(), `status on ${route}`).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
      await expect(page.locator("main")).toBeVisible();
    }
  });

  test("Journey 5: Blog index, topic filter, pagination, search, and article view", async ({ page }) => {
    await page.goto("/blog", { waitUntil: "load" });
    await expect(page.locator("h1").first()).toBeVisible();

    const filterPill = page.locator('a.blog-filter-pill[href^="/blog/category/"]').first();
    await expect(filterPill).toBeVisible();
    await filterPill.click();
    await expect(page).toHaveURL(/\/blog\/category\//);
    await expect(page.locator("h1").first()).toBeVisible();

    await page.goto("/blog", { waitUntil: "load" });
    const nextBtn = page.locator('a.pager-btn[href="/blog/page/2"]');
    if (await nextBtn.isVisible()) {
      await nextBtn.click();
      await expect(page).toHaveURL(/\/blog\/page\/2\/?$/);
    }

    await page.goto("/blog/search", { waitUntil: "load" });
    await expect(page.locator("main")).toBeVisible();

    await page.goto("/blog/how-medbrains-is-built-to-run-lean", { waitUntil: "load" });
    await expect(page.locator("article h1, main h1").first()).toBeVisible();
  });

  test("Journey 6: Download, AI & Data Safety, Patient App & Devices, and 404 recovery", async ({ page }) => {
    for (const route of ["/download", "/ai-and-data-safety", "/patient-app-and-devices"]) {
      const res = await page.goto(route, { waitUntil: "load" });
      expect(res?.status(), `status on ${route}`).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
    }

    await page.goto("/404", { waitUntil: "load" });
    await expect(page.locator("h1").first()).toBeVisible();
    const homeLink = page.locator('a[href="/"]').first();
    await expect(homeLink).toBeVisible();
    await homeLink.click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("Journey 8: Public Enterprise Trust Center (/trust) zero console errors and WCAG AA in Light and Dark", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const src = msg.location().url;
      if (msg.text() === "Failed to load resource: net::ERR_FAILED" && !src.startsWith("http://127.0.0.1")) return;
      errors.push(`${msg.text()} (${src})`);
    });
    page.on("pageerror", (err) => errors.push(err.message));

    const res = await page.goto("/trust", { waitUntil: "load" });
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toContainText("Verifiable security");
    for (const href of [
      "https://tests.medbrains.in",
      "https://sonarcloud.io/summary/new_code?id=medbrains_medbrains",
      "https://scorecard.dev/viewer/?uri=github.com/medbrains/medbrains",
      "https://github.com/medbrains/medbrains/blob/main/SECURITY.md",
    ]) {
      await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
    }
    await expect(page.locator(".terminal code")).toContainText("cosign verify");
    await expect(page.locator("table tbody tr")).toHaveCount(5);
    await expect(page.locator("#research-title")).toBeVisible();
    await expect(page.locator("#seva-title")).toBeVisible();

    const ldTypes = await page.evaluate(() =>
      [...document.querySelectorAll('script[type="application/ld+json"]')]
        .flatMap((el) => (JSON.parse(el.textContent ?? "{}")["@graph"] ?? []).map((n: { "@type": string }) => n["@type"])),
    );
    expect(ldTypes).toEqual(expect.arrayContaining(["BreadcrumbList", "WebPage", "FAQPage"]));

    await preparePageForAudit(page, true);
    expect(await collectContrastViolations(page), "light mode WCAG 2.2 AA contrast").toEqual([]);

    await page.locator("[data-theme-toggle]").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await preparePageForAudit(page, true);
    expect(await collectContrastViolations(page), "dark mode WCAG 2.2 AA contrast").toEqual([]);
    expect(errors, "console/page errors on /trust").toEqual([]);
  });
});

test.describe("Journey 7: Automated WCAG 2.2 AA Contrast Gate", () => {
  for (const theme of ["light", "dark"] as const) {
    for (const vp of VIEWPORTS) {
      test(`all major routes pass WCAG 2.2 AA contrast (${theme} / ${vp.name})`, async ({ browser }) => {
        test.setTimeout(90_000);
        const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
        const page = await context.newPage();
        await blockExternalRequests(page);
        await page.addInitScript((t) => {
          localStorage.setItem("mb-site-theme", t);
          localStorage.removeItem("mb-analytics");
        }, theme);

        const allFailures: Array<{ route: string; failure: ContrastSample }> = [];
        for (const route of AUDIT_ROUTES) {
          await page.goto(route, { waitUntil: "load" });
          await preparePageForAudit(page, true);
          for (const failure of await collectContrastViolations(page)) {
            allFailures.push({ route, failure });
          }
        }
        await context.close();
        expect(allFailures, `${theme}/${vp.name} WCAG 2.2 AA failures`).toEqual([]);
      });
    }
  }
});
