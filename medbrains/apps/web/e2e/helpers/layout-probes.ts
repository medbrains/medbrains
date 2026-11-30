import type { Page } from "@playwright/test";

/** One layout defect the browser measured, before it is tied to a screen and width. */
export interface LayoutProbeFinding {
  rule: LayoutRule;
  selector: string;
  detail: string;
}

/**
 * The layout rules axe-core has no rule for, so they are measured here:
 * - `page-horizontal-scroll`: the document scrolls sideways (SC 1.4.10 Reflow at 320px).
 * - `element-off-viewport`: a box reaches past the viewport with no scroll container of its own.
 * - `text-clipped`: text cut by `overflow: hidden` with no ellipsis + title to recover it (SC 1.4.4, 1.4.12).
 * - `text-overlap`: text drawn over a sibling (SC 1.4.12, Carbon layout).
 * - `icon-size`: a tabler icon rendered outside 16/20/24/32 px (Carbon iconography).
 */
export type LayoutRule =
  | "page-horizontal-scroll"
  | "element-off-viewport"
  | "text-clipped"
  | "text-overlap"
  | "icon-size";

/** The SC 1.4.12 override: line 1.5, paragraphs 2em, letters 0.12em, words 0.16em. */
export const TEXT_SPACING_CSS = `* { line-height: 1.5 !important; letter-spacing: 0.12em !important;
  word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }`;

declare global {
  interface Window {
    __mbDescribe?: (el: Element) => string;
  }
}

/**
 * A short selector without indices or generated ids, so repeated rows share one key.
 * Runs in the page (installed as `window.__mbDescribe`), so it must not reach outside itself.
 */
function describeElement(el: Element): string {
  const parts: string[] = [];
  let current: Element | null = el;
  while (current && current !== document.body && parts.length < 4) {
    let part = current.tagName.toLowerCase();
    const testId = current.getAttribute("data-testid");
    const label = current.getAttribute("aria-label");
    const role = current.getAttribute("role");
    // A CSS-module class (`_alertBody`) or a Mantine static class (`mantine-Button-root`);
    // never Mantine's hashed `m_1a2b3c4d` or the `mantine-focus-*` helpers, which change
    // with a Mantine upgrade and would reset every key.
    const named = [...current.classList].find(
      (c) => /^_[a-z]/i.test(c) || /^mantine-[A-Z]/.test(c),
    );
    if (testId) part += `[data-testid="${testId}"]`;
    else if (label) part += `[aria-label="${label.slice(0, 40)}"]`;
    else if (role) part += `[role="${role}"]`;
    // Vite names module classes `_local_hash5_line`; the line moves with every SCSS edit.
    else if (named) part += `.${named.replace(/_[\w-]{5}_\d+$/, "")}`;
    parts.unshift(part);
    current = current.parentElement;
  }
  return parts.join(" > ");
}

/** Installs `describeElement` in the page, so the probes and the axe keys name an element alike. */
async function installDescribe(page: Page) {
  await page.evaluate(`window.__mbDescribe = ${describeElement.toString()}`);
}

/**
 * Names each axe node by the element it points at, with the same `describeElement` the
 * probes use. axe's own target is usually a bare generated id (`#mantine-r5`) that says
 * nothing once ids are dropped; a target that matches nothing keeps axe's selector.
 */
export async function describeAxeTargets(page: Page, targets: string[][]): Promise<string[]> {
  await installDescribe(page);
  return page.evaluate(
    (list) =>
      list.map((t) => {
        // More than one part is a frame or shadow-root chain; keep axe's selector for those.
        const el = t.length === 1 && t[0] ? document.querySelector(t[0]) : null;
        return el ? (window.__mbDescribe as (el: Element) => string)(el) : t.join(" ");
      }),
    targets,
  );
}

/**
 * Measures the current page for the rules in `rules` and returns what it found.
 * One `page.evaluate`, a single pass over the elements; elements under a scroll
 * container of their own (a data table, a map, code) are exempt from the
 * off-viewport rule, as SC 1.4.10 allows.
 */
export async function probeLayout(page: Page, rules: LayoutRule[]): Promise<LayoutProbeFinding[]> {
  await installDescribe(page);
  return page.evaluate((wanted) => {
    const on = new Set(wanted);
    const found: Array<{ rule: LayoutRule; selector: string; detail: string }> = [];
    const vw = document.documentElement.clientWidth;
    const ICON_SIZES = new Set([16, 20, 24, 32]);

    const describe = window.__mbDescribe as (el: Element) => string;

    /** Not drawn: hidden, zero-size (a visually-hidden label), or inside a hidden/inert subtree. */
    function isInvisible(el: Element, style: CSSStyleDeclaration, rect: DOMRect): boolean {
      return (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0 ||
        rect.width < 2 ||
        rect.height < 2 ||
        el.closest("[hidden], [inert]") !== null
      );
    }

    /**
     * Whether an ancestor scrolls sideways (the table/map/code exception SC 1.4.10 allows).
     * An ancestor that only hides the overflow does not count: that content is lost.
     * ponytail: anything under a fixed layer is skipped too (drawers, toasts), so a
     * fixed header that overflows is not seen; measure those if one ever ships.
     */
    function hasOwnScroller(el: Element): boolean {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const aStyle = getComputedStyle(a);
        if (/auto|scroll/.test(aStyle.overflowX) || aStyle.position === "fixed") return true;
      }
      return false;
    }

    /** Whether the element holds text of its own, not only through children. */
    function ownText(el: Element): string {
      return [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? "")
        .join("")
        .trim();
    }

    if (on.has("page-horizontal-scroll")) {
      const doc = document.documentElement;
      if (doc.scrollWidth > doc.clientWidth + 1) {
        found.push({
          rule: "page-horizontal-scroll",
          selector: "document",
          detail: `scrollWidth ${doc.scrollWidth} > ${doc.clientWidth}`,
        });
      }
    }

    const offViewport = new Set<Element>();
    for (const el of document.body.querySelectorAll("*")) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (isInvisible(el, style, rect) || el.closest("[aria-hidden='true']")) continue;

      if (on.has("element-off-viewport") && (rect.right > vw + 1 || rect.left < -1)) {
        // Only the outermost box that overflows: its children overflow because it does.
        const parentOver = el.parentElement && offViewport.has(el.parentElement);
        offViewport.add(el);
        if (!parentOver && style.position !== "fixed" && !hasOwnScroller(el)) {
          found.push({
            rule: "element-off-viewport",
            selector: describe(el),
            detail: `left ${Math.round(rect.left)} right ${Math.round(rect.right)} viewport ${vw}`,
          });
        }
      }

      const text = ownText(el);
      if (!text) continue;

      if (on.has("text-clipped")) {
        const clipsX = style.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1;
        const clipsY = style.overflowY === "hidden" && el.scrollHeight > el.clientHeight + 1;
        const recoverable =
          (style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none") &&
          el.closest("[title], [aria-label]") !== null;
        const scrolls = /auto|scroll/.test(style.overflowX + style.overflowY);
        if ((clipsX || clipsY) && !recoverable && !scrolls) {
          found.push({
            rule: "text-clipped",
            selector: describe(el),
            detail: `"${text.slice(0, 40)}" scroll ${el.scrollWidth}x${el.scrollHeight} box ${el.clientWidth}x${el.clientHeight}`,
          });
        }
      }

      // Inline boxes that wrap report a rectangle wider than their text, so they are skipped.
      const isBlock = style.position === "static" && style.display !== "inline";
      if (on.has("text-overlap") && el.parentElement && isBlock) {
        // ponytail: siblings only (O(n·k), k ≤ 30); overlap across unrelated subtrees is not seen.
        const siblings = [...el.parentElement.children].slice(0, 30);
        for (const sib of siblings) {
          if (sib === el) continue;
          const sStyle = getComputedStyle(sib);
          const s = sib.getBoundingClientRect();
          if (sStyle.position !== "static" || sStyle.display === "inline") continue;
          if (isInvisible(sib, sStyle, s)) continue;
          const w = Math.min(rect.right, s.right) - Math.max(rect.left, s.left);
          const h = Math.min(rect.bottom, s.bottom) - Math.max(rect.top, s.top);
          if (w > 2 && h > 2) {
            found.push({
              rule: "text-overlap",
              selector: describe(el),
              detail: `"${text.slice(0, 40)}" overlaps ${describe(sib)} by ${Math.round(w)}x${Math.round(h)}`,
            });
            break;
          }
        }
      }
    }

    if (on.has("icon-size")) {
      for (const svg of document.querySelectorAll("svg.tabler-icon")) {
        const rect = svg.getBoundingClientRect();
        const style = getComputedStyle(svg);
        if (isInvisible(svg, style, rect)) continue;
        const size = Math.round(Math.max(rect.width, rect.height));
        if (!ICON_SIZES.has(size)) {
          const name =
            [...svg.classList].find((c) => c.startsWith("tabler-icon-")) ?? "tabler-icon";
          found.push({
            rule: "icon-size",
            selector: `${describe(svg.parentElement ?? svg)} > svg.${name}`,
            detail: `${size}px`,
          });
        }
      }
    }

    return found;
  }, rules);
}
