/**
 * Parses `*.module.scss` rule blocks into ordered GPUI `Styled` method chains using `css-vars.json`.
 * Never emits raw hex colours; unsupported declarations are preserved as `// css-todo: ...` comments.
 */
import fs from "node:fs";

const CSS_VARS = JSON.parse(fs.readFileSync(new URL("./css-vars.json", import.meta.url), "utf8")).vars;
const SPACE_TIERS = new Set("3xs 2xs xs sm md lg xl 2xl 3xl 4xl 5xl".split(" "));
const RADIUS_TIERS = new Set("none xs sm md lg xl 2xl 3xl full".split(" "));
const RAW_COLOR_RE = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
const KEYWORD_MAP = {
  display: { flex: ".flex()", grid: ".grid()", block: ".block()", none: ".hidden()" },
  "flex-direction": { column: ".flex_col()", row: ".flex_row()", "column-reverse": ".flex_col_reverse()", "row-reverse": ".flex_row_reverse()" },
  "flex-wrap": { wrap: ".flex_wrap()", nowrap: ".flex_nowrap()" }, "flex-shrink": { "0": ".flex_shrink_0()", "1": ".flex_shrink()" }, "flex-grow": { "0": ".flex_grow_0()", "1": ".flex_grow()" },
  flex: { "1": ".flex_1()", "1 1 0": ".flex_1()", "1 1 0%": ".flex_1()", none: ".flex_none()", auto: ".flex_auto()" },
  "align-items": { center: ".items_center()", "flex-start": ".items_start()", start: ".items_start()", "flex-end": ".items_end()", end: ".items_end()", stretch: ".items_stretch()", baseline: ".items_baseline()" },
  "justify-content": { center: ".justify_center()", "flex-start": ".justify_start()", start: ".justify_start()", "flex-end": ".justify_end()", end: ".justify_end()", "space-between": ".justify_between()", "space-around": ".justify_around()" },
  "font-weight": { "400": ".font_normal()", "440": ".font_normal()", normal: ".font_normal()", "500": ".font_medium()", "600": ".font_semibold()", "700": ".font_bold()", bold: ".font_bold()" },
  cursor: { pointer: ".cursor_pointer()", "not-allowed": ".cursor_not_allowed()" }, position: { relative: ".relative()", absolute: ".absolute()" }, "text-align": { left: ".text_left()", center: ".text_center()", right: ".text_right()" },
  "white-space": { nowrap: ".whitespace_nowrap()", normal: ".whitespace_normal()" },
  overflow: { hidden: ".overflow_hidden()", auto: ".overflow_scroll()", scroll: ".overflow_scroll()" }, "overflow-x": { hidden: ".overflow_x_hidden()", auto: ".overflow_x_scroll()", scroll: ".overflow_x_scroll()" }, "overflow-y": { hidden: ".overflow_y_hidden()", auto: ".overflow_y_scroll()", scroll: ".overflow_y_scroll()" },
};
const BORDER_SIDES = { border: "", "border-top": "_t", "border-right": "_r", "border-bottom": "_b", "border-left": "_l" };
const LENGTH_PROPS = Object.fromEntries(
  "gap:gap row-gap:gap_y column-gap:gap_x width:w min-width:min_w max-width:max_w height:h min-height:min_h max-height:max_h font-size:text_size padding-top:pt padding-right:pr padding-bottom:pb padding-left:pl padding-inline:px padding-block:py margin-top:mt margin-right:mr margin-bottom:mb margin-left:ml margin-inline:mx margin-block:my"
    .split(" ").map((p) => p.split(":")),
);
const COLOR_PROPS = { background: "bg", "background-color": "bg", color: "text_color", "border-color": "border_color" };

/** Resolve a CSS `var(--mb-*)` or `var(--code-*)` colour reference to a `tokens.*` path. */
export function resolveColorToken(raw) {
  const val = raw.trim();
  if (val === "transparent" || val === "none") return "gpui::transparent_black()";
  if (RAW_COLOR_RE.test(val)) return null;
  const m = /^var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]*)?\)$/i.exec(val);
  return m && CSS_VARS[m[1]] ? `tokens.${CSS_VARS[m[1]]}` : null;
}

/** Resolve a CSS length (`16px`, `1.5rem`, `0`, `var(--mb-space-md)`) to a GPUI length expression. */
export function resolveLengthExpr(raw) {
  const val = raw.trim();
  const vm = /^var\(\s*(--[a-z0-9-]+)(?:\s*,[^)]*)?\)$/i.exec(val);
  if (vm) {
    const sm = /^--(?:mb-space|mantine-spacing)-([a-z0-9]+)$/.exec(vm[1]);
    if (sm && SPACE_TIERS.has(sm[1])) return `tokens.spacing.space_${sm[1]}`;
    const rm = /^--(?:mb-radius|mantine-radius)-([a-z0-9]+)$/.exec(vm[1]);
    return rm && RADIUS_TIERS.has(rm[1]) ? `tokens.spacing.radius_${rm[1]}` : null;
  }
  if (val === "0") return "px(0.0)";
  const m = /^(-?\d+(?:\.\d+)?)(px|rem)$/i.exec(val);
  return m ? `${m[2].toLowerCase() === "px" ? "px" : "rems"}(${m[1].includes(".") ? m[1] : `${m[1]}.0`})` : null;
}

/** Split CSS shorthand values by whitespace outside `(...)` without backtracking regexes. */
function splitCssTokens(value) {
  const tokens = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    const isSpace = ch === " " || ch === "\t" || ch === "\n" || ch === "\r";
    if (depth === 0 && isSpace) {
      if (start !== -1) {
        tokens.push(value.slice(start, i));
        start = -1;
      }
    } else if (start === -1) {
      start = i;
    }
  }
  if (start !== -1) tokens.push(value.slice(start));
  return tokens;
}

/** Translate one CSS `property: value` declaration into GPUI `Styled` calls or a `css-todo` flag. */
function translateDeclaration(prop, rawValue) {
  let value = rawValue.trim();
  if (value.toLowerCase().endsWith("!important")) {
    value = value.slice(0, -10).trim();
  }
  if (KEYWORD_MAP[prop]?.[value]) return { chains: [KEYWORD_MAP[prop][value]] };
  if (prop === "padding" || prop === "margin") {
    const pfx = prop[0];
    const exprs = splitCssTokens(value).map((p) => (p === "auto" && pfx === "m" ? "auto" : resolveLengthExpr(p)));
    if (exprs.every(Boolean) && [1, 2, 4].includes(exprs.length)) {
      const sides = exprs.length === 1 ? [pfx] : exprs.length === 2 ? [`${pfx}y`, `${pfx}x`] : [`${pfx}t`, `${pfx}r`, `${pfx}b`, `${pfx}l`];
      return { chains: sides.map((s, idx) => (exprs[idx] === "auto" ? `.${s}_auto()` : `.${s}(${exprs[idx]})`)) };
    }
  }
  if (LENGTH_PROPS[prop]) {
    if ((value === "100%" || value === "auto") && (prop === "width" || prop === "height")) return { chains: [`.${LENGTH_PROPS[prop]}_${value === "100%" ? "full" : "auto"}()`] };
    if ((value === "100vh" || value === "100dvh") && (prop === "min-height" || prop === "height")) return { chains: [`.${LENGTH_PROPS[prop]}_full()`] };
    if (resolveLengthExpr(value)) return { chains: [`.${LENGTH_PROPS[prop]}(${resolveLengthExpr(value)})`] };
  }
  if (prop === "border-radius") {
    const sfx = value === "0" || value === "0px" ? "_none()" : value === "50%" || value === "9999px" ? "_full()" : resolveLengthExpr(value) ? `(${resolveLengthExpr(value)})` : null;
    if (sfx) return { chains: [`.rounded${sfx}`] };
  }
  if (COLOR_PROPS[prop]) {
    if (RAW_COLOR_RE.test(value)) return { todo: `// css-todo: raw colour disallowed (${prop}: ${value}) — use --mb-* token` };
    if (resolveColorToken(value)) return { chains: [`.${COLOR_PROPS[prop]}(${resolveColorToken(value)})`] };
  }
  if (prop in BORDER_SIDES) {
    const side = BORDER_SIDES[prop];
    if (value === "none" || value === "0" || value === "0px") return { chains: [`.border${side}_0()`] };
    const parts = splitCssTokens(value);
    const widthMatch = parts.length >= 3 && parts[1].toLowerCase() === "solid" ? /^(\d+)px$/i.exec(parts[0]) : null;
    const borderColor = widthMatch ? parts.slice(2).join(" ") : null;
    if (borderColor && RAW_COLOR_RE.test(borderColor)) return { todo: `// css-todo: raw colour disallowed (${prop}: ${value}) — use --mb-* token` };
    if (widthMatch && borderColor && resolveColorToken(borderColor)) return { chains: [`.border${side}_${widthMatch[1]}()`, `.border_color(${resolveColorToken(borderColor)})`] };
  }
  if (prop === "box-shadow") {
    if (value === "none") return { chains: [".shadow_none()"] };
    if (/^var\(\s*--mb-stage-shadow(?:\s*,[^)]*)?\)$/i.test(value)) return { chains: [".shadow_md()"] };
  }
  if (prop === "opacity" && /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) return { chains: [`.opacity(${value.includes(".") ? value : `${value}.0`})`] };
  return { todo: `// css-todo: ${prop}: ${value}` };
}

/** Find the index immediately after the closing brace matching `{` at `openIdx`. */
function findMatchingBrace(text, openIdx) {
  let [depth, j] = [1, openIdx + 1];
  for (; j < text.length && depth > 0; j += 1) depth += text[j] === "{" ? 1 : text[j] === "}" ? -1 : 0;
  return j;
}

/** Parse a `*.module.scss` file into ordered GPUI `Styled` method chains per class name. */
export function parseCssModule(scssSource) {
  const clean = scssSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
  const rules = {};
  for (let i = 0; i < clean.length; ) {
    const open = clean.indexOf("{", i);
    if (open === -1) break;
    const [selector, end] = [clean.slice(i, open).trim(), findMatchingBrace(clean, open)];
    const [body, cls] = [clean.slice(open + 1, end - 1), /^\.([A-Za-z_][A-Za-z0-9_-]*)$/.exec(selector)];
    i = end;
    if (!cls) continue;
    const [chains, todos] = [[], []];
    let [flat, k] = ["", 0];
    while (k < body.length) {
      const nOpen = body.indexOf("{", k);
      if (nOpen === -1) { flat += body.slice(k); break; }
      const start = Math.max(k, body.lastIndexOf(";", nOpen) + 1);
      flat += body.slice(k, start);
      todos.push(`// css-todo: nested rule ${body.slice(start, nOpen).trim()} { ... }`);
      k = findMatchingBrace(body, nOpen);
    }
    for (const stmt of flat.split(";").map((s) => s.trim()).filter(Boolean)) {
      const c = stmt.indexOf(":");
      const res = c === -1 ? { todo: `// css-todo: ${stmt}` } : translateDeclaration(stmt.slice(0, c).trim().toLowerCase(), stmt.slice(c + 1).trim());
      if (res.chains) chains.push(...res.chains); else if (res.todo) todos.push(res.todo);
    }
    rules[cls[1]] = { selector, chains, todos, chain: chains.join("") };
  }
  return rules;
}

/** Format a parsed CSS module rule as a GPUI Rust chain plus any `// css-todo:` comments. */
export function emitStyledChain(rule) { return [...rule.todos, rule.chain].filter(Boolean).join("\n"); }
