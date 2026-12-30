/**
 * Zero-dependency TSX-to-GPUI Rust view converter (PR 3 of #6992).
 * Parses React/Mantine TSX into a parent-child JSX tree, applies `mapping.json`, hoists GPUI
 * entity state, resolves Tabler icons and `*.module.scss` chains, and emits `rustfmt`-valid Rust.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanApiModules } from "../bin/api-to-gpui.mjs";
import { emitStyledChain, parseCssModule } from "./css-modules.mjs";
import { extractTablerImports, resolveTablerIcon } from "./icons.mjs";
import { collectHoistedState, emitHoistedView } from "./state-hoist.mjs";

const MAPPING = JSON.parse(fs.readFileSync(new URL("./mapping.json", import.meta.url), "utf8"));
const API_MODULES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../api/src/modules");
let cachedApiIndex = null;
const MAX_NODES = 10_000;
const MAX_RENDER_DEPTH = 4;
const MAX_RENDER_CHILDREN = 64;
const MAX_LINE_WIDTH = 100;
const MAX_CHAIN_WIDTH = 60;
const INTERACTIVE = new Set(
  "Button UnstyledButton Anchor Link IconButton Input TextInput PasswordField NewPasswordField NumberField TextArea Textarea Select MultiSelect Checkbox Switch Slider Tabs SegmentedControl Modal DateInput DatePickerInput".split(" "),
);
const AUTHZ_TAGS = new Set(["PermissionGate", "PhiGuard", "RecordAccessNotice"]);
const STATE_WIDGETS = {
  InputState: ["gpui_component::input::Input", "Input"],
  NumberInput: ["gpui_component::input::NumberInput", "NumberInput"],
  TextareaState: ["gpui_component::input::Input", "Input"],
  SelectState: ["gpui_component::select::Select", "Select"],
  ComboboxState: ["medbrains_gpui_kit::combobox::MultiCombobox", "MultiCombobox"],
  TableState: ["gpui_component::table::Table", "Table"],
};
const LAYOUT_SPECS = {
  Stack: ["v_flex()", [], "gpui_component::v_flex"],
  "Table.Tbody": ["v_flex()", [], "gpui_component::v_flex"],
  Timeline: ["v_flex()", [], "gpui_component::v_flex"],
  "Timeline.Item": ["v_flex()", [], "gpui_component::v_flex"],
  List: ["v_flex()", [], "gpui_component::v_flex"],
  Group: ["h_flex()", [], "gpui_component::h_flex"],
  ChipGroup: ["h_flex()", [], "gpui_component::h_flex"],
  "Table.Tr": ["h_flex()", [], "gpui_component::h_flex"],
  "List.Item": ["h_flex()", [], "gpui_component::h_flex"],
  Flex: ["div()", [".flex()"], null],
  "Table.Thead": ["div()", [".flex()"], null],
  Center: ["div()", [".flex()", ".items_center()", ".justify_center()"], null],
  ThemeIcon: ["div()", [".flex()", ".items_center()", ".justify_center()"], null],
  SimpleGrid: ["div()", [".grid()"], null],
  Grid: ["div()", [".grid()", ".grid_cols(12)"], null],
  Affix: ["div()", [".absolute()"], null],
  Box: ["div()", [], null],
  Card: ["div()", [], null],
  Panel: ["div()", [], null],
  "Tabs.Panel": ["div()", [], null],
  "Grid.Col": ["div()", [], null],
};
/** Compare two strings in deterministic ASCII / code-point order (matching `rustfmt`). */
function compareCodePoint(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

const rustStr = (v) => JSON.stringify(String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 40));
const toSnake = (v) => String(v || "item").replace(/([a-z0-9])([A-Z])/g, "$1_$2").split(/[^a-zA-Z0-9]+/).filter(Boolean).join("_").toLowerCase() || "item";
const stripJsComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s;({[,])\/\/[^\n]*/g, "$1");

/** Convert a component or filename stem into a valid PascalCase GPUI `*View` struct name. */
function toViewName(raw) {
  const pascal = String(raw || "Converted").replace(/\.[^.]+$/, "").split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("") || "Converted";
  return pascal.endsWith("View") ? pascal : `${pascal}View`;
}

/** Advance past a quoted string literal or balanced delimiter pair (`{}` / `<>`) starting at `pos`. */
function skipDelim(src, pos, openCh, closeCh) {
  if (!closeCh) {
    let i = pos + 1;
    while (i < src.length) {
      if (src[i] === "\\") i += 2;
      else if (src[i] === openCh) return i + 1;
      else i += 1;
    }
    return src.length;
  }
  let depth = 0;
  let i = pos;
  while (i < src.length) {
    if ("'\"`".includes(src[i])) { i = skipDelim(src, i, src[i], null); continue; }
    if (src[i] === openCh) depth += 1;
    else if (src[i] === closeCh) { depth -= 1; if (depth === 0) return i + 1; }
    i += 1;
  }
  return src.length;
}

/** Return the inner string when a braced JSX expression is a pure quoted string literal, else `null`. */
function unwrapQuotedLiteral(expr) {
  if (expr.length < 2) return null;
  const q = expr[0];
  if ((q !== '"' && q !== "'") || expr.at(-1) !== q) return null;
  let i = 1;
  while (i < expr.length - 1) {
    if (expr[i] === "\\") i += 2;
    else if (expr[i] === q) return null;
    else i += 1;
  }
  return expr.slice(1, -1);
}

/** Parse JSX attribute props and literal-vs-expression kinds from a tag opening header at `pos`. */
function parseProps(src, pos) {
  const [props, propKinds] = [{}, {}];
  let i = src[pos] === "<" ? skipDelim(src, pos, "<", ">") : pos;
  while (i < src.length) {
    while (i < src.length && /\s/.test(src[i])) i += 1;
    if (src[i] === ">" || (src[i] === "/" && src[i + 1] === ">")) break;
    if (src[i] === "{") { i = skipDelim(src, i, "{", "}"); continue; }
    const m = /^([A-Za-z_][A-Za-z0-9_:-]*)/.exec(src.slice(i));
    if (!m) return null;
    i += m[0].length;
    while (i < src.length && /\s/.test(src[i])) i += 1;
    if (src[i] !== "=") { props[m[1]] = true; propKinds[m[1]] = "bool"; continue; }
    i += 1;
    while (i < src.length && /\s/.test(src[i])) i += 1;
    if (src[i] === '"' || src[i] === "'") {
      const end = skipDelim(src, i, src[i], null);
      props[m[1]] = src.slice(i + 1, end - 1);
      propKinds[m[1]] = "literal";
      i = end;
    } else if (src[i] === "{") {
      const end = skipDelim(src, i, "{", "}");
      const rawExpr = src.slice(i + 1, end - 1).trim();
      const lit = unwrapQuotedLiteral(rawExpr);
      props[m[1]] = lit ?? rawExpr;
      propKinds[m[1]] = lit !== null ? "literal" : "expr";
      i = end;
    } else return null;
  }
  const selfClosing = src[i] === "/" && src[i + 1] === ">";
  return selfClosing || src[i] === ">" ? { props, propKinds, selfClosing, next: selfClosing ? i + 2 : i + 1 } : null;
}

/** Parse TSX source into a parent-child JSX tree forest, preserving prop kinds and static text. */
export function parseJsxTree(source, budget = undefined) {
  const activeBudget = budget ?? { count: 0 };
  const [clean, roots, stack] = [stripJsComments(source), [], []];
  const attach = (node) => (stack.length ? stack.at(-1).children : roots).push(node);
  let i = 0;
  while (i < clean.length && activeBudget.count < MAX_NODES) {
    const ch = clean[i];
    if (stack.length === 0 && "'\"`".includes(ch)) { i = skipDelim(clean, i, ch, null); continue; }
    if (stack.length > 0 && ch === "{") {
      const end = skipDelim(clean, i, "{", "}");
      const inner = clean.slice(i + 1, end - 1);
      if (inner.includes("<")) for (const sub of parseJsxTree(inner, activeBudget)) attach(sub);
      i = end;
      continue;
    }
    if (ch !== "<") {
      if (stack.length === 0) { i += 1; continue; }
      let j = i;
      while (j < clean.length && clean[j] !== "<" && clean[j] !== "{") j += 1;
      const txt = clean.slice(i, j).replace(/\s+/g, " ").trim();
      if (txt && !stack.at(-1).text) stack.at(-1).text = txt;
      i = j;
      continue;
    }
    if (clean.startsWith("</>", i)) { i += 3; continue; }
    if (clean.startsWith("<>", i)) { i += 2; continue; }
    const closeM = /^<\/([A-Za-z][A-Za-z0-9_.]*)\s*>/.exec(clean.slice(i));
    if (closeM) {
      for (let k = stack.length - 1; k >= 0; k -= 1) {
        if (stack[k].component === closeM[1]) { stack.length = k; break; }
      }
      i += closeM[0].length;
      continue;
    }
    if (stack.length > 0) {
      const htmlM = /^<([a-z][a-z0-9-]*)(?=[\s/>])/.exec(clean.slice(i));
      if (htmlM) {
        const hp = parseProps(clean, i + 1 + htmlM[1].length);
        if (hp) {
          for (const [k, v] of Object.entries(hp.props)) {
            if (hp.propKinds[k] === "expr" && typeof v === "string" && v.includes("<")) {
              for (const sub of parseJsxTree(v, activeBudget)) attach(sub);
            }
          }
          i = hp.next;
          continue;
        }
      }
    }
    const openM = /^<([A-Z][A-Za-z0-9_.]*)(?=[\s/><])/.exec(clean.slice(i));
    if (!openM || (stack.length === 0 && /[A-Za-z0-9_$)'"`]/.test(clean[i - 1] ?? ""))) { i += 1; continue; }
    const parsed = parseProps(clean, i + 1 + openM[1].length);
    if (!parsed) { i += 1; continue; }
    if (parsed.selfClosing || clean.includes(`</${openM[1]}>`)) {
      const node = { component: openM[1], props: parsed.props, propKinds: parsed.propKinds, text: "", children: [] };
      activeBudget.count += 1;
      attach(node);
      for (const [k, v] of Object.entries(parsed.props)) {
        if (parsed.propKinds[k] === "expr" && typeof v === "string" && v.includes("<")) {
          node.children.push(...parseJsxTree(v, activeBudget));
        }
      }
      if (!parsed.selfClosing) stack.push(node);
    }
    i = parsed.next;
  }
  return roots;
}

/** Flatten a parsed JSX tree forest in deterministic DFS pre-order. */
function flattenTree(roots) {
  const [out, stack] = [[], [...roots].reverse()];
  while (stack.length > 0 && out.length < MAX_NODES) {
    const node = stack.pop();
    out.push(node);
    for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]);
  }
  return out;
}

/** Scan TSX source for JSX elements in DFS order, supporting generic tags while skipping comments. */
export function parseJsxElements(source) {
  return flattenTree(parseJsxTree(source));
}

/** Lazily load and index all repo API endpoints for `useQuery`/`useMutation` catalog binding. */
function getApiCatalogIndex() {
  if (cachedApiIndex) return cachedApiIndex;
  const [byMethod, byModMethod] = [new Map(), new Map()];
  if (fs.existsSync(API_MODULES_DIR)) {
    for (const ep of scanApiModules(API_MODULES_DIR).endpoints) {
      if (!byMethod.has(ep.method)) byMethod.set(ep.method, ep);
      byModMethod.set(`${ep.module}:${ep.method}`, ep);
    }
  }
  cachedApiIndex = { byMethod, byModMethod };
  return cachedApiIndex;
}

/** Resolve an API/service call (`opdService.createVital`, `patientsApi.listPatients`) against `api_catalog`. */
function resolveApiBinding(receiver, method) {
  const index = getApiCatalogIndex();
  const slug = String(receiver || "").replace(/(?:Api|Service)$/, "").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  const exact = (slug && index.byModMethod.get(`${slug}:${method}`)) || index.byMethod.get(method);
  if (exact) return { module: exact.module, method: exact.method, httpMethod: exact.httpMethod, pathTemplate: exact.pathTemplate, offlineQueueable: exact.offlineQueueable };
  return { module: slug || "api", method: method || "unknown", httpMethod: null, pathTemplate: null, offlineQueueable: false };
}

/** Extract balanced argument blocks for every call to `hookName(...)` in comment-stripped source. */
function scanHookCalls(clean, hookName) {
  const calls = [];
  const re = new RegExp(`(?:const\\s+([A-Za-z_$]\\w*)\\s*=\\s*)?\\b${hookName}\\s*(?:<[^>]*>\\s*)?\\(`, "g");
  for (let m = re.exec(clean); m; m = re.exec(clean)) {
    const openPos = m.index + m[0].length - 1;
    const endPos = skipDelim(clean, openPos, "(", ")");
    calls.push({ binding: m[1] ?? "", args: clean.slice(openPos + 1, endPos - 1) });
  }
  return calls;
}

/** Find the first matching `api_catalog` endpoint called inside a `queryFn`/`mutationFn` slice. */
function findFnApiBinding(fnSection) {
  const dotted = /\b([A-Za-z_$]\w*(?:Api|Service)|api)\.([A-Za-z_]\w*)\s*\(/.exec(fnSection);
  if (dotted) return { called: dotted[2], bound: resolveApiBinding(dotted[1], dotted[2]) };
  const index = getApiCatalogIndex();
  for (const m of fnSection.matchAll(/\b([a-z][A-Za-z0-9_]{2,})\s*\(/g)) {
    const ep = index.byMethod.get(m[1]);
    if (ep) return { called: ep.method, bound: { module: ep.module, method: ep.method, httpMethod: ep.httpMethod, pathTemplate: ep.pathTemplate, offlineQueueable: ep.offlineQueueable } };
  }
  return null;
}

/** Extract query-tab, disclosure, React Hook Form, `useQuery`, and `useMutation` parity metadata. */
export function extractParitySpecs(source, nodes = []) {
  const clean = stripJsComments(source);
  const hasTabWidget = nodes.some((n) => n.component === "Tabs" || n.component === "OverflowTabBar" || n.component === "SegmentedControl");
  let queryTab = null;
  if (/\buseSearchParams\s*\(/.test(clean)) {
    const getM = /\.get\(\s*["']([^"']+)["']\s*\)(?:\s*(?:\?\?|\|\|)\s*["']([^"']+)["'])?/.exec(clean);
    const setsTab = [...scanHookCalls(clean, "setParams"), ...scanHookCalls(clean, "setSearchParams")]
      .some((c) => c.args.includes('"tab"') || c.args.includes("'tab'"));
    if (getM?.[1] === "tab" || setsTab || (hasTabWidget && getM)) {
      const tabNode = nodes.find((n) => n.component === "Tabs" && n.propKinds?.defaultValue === "literal");
      queryTab = { param: getM?.[1] ?? "tab", defaultValue: getM?.[2] ?? tabNode?.props?.defaultValue ?? "" };
    }
  }
  const disclosures = scanHookCalls(clean, "useDisclosure").map((c) => ({ hint: c.binding }));
  const formFields = [...new Set([...clean.matchAll(/\bregister\(\s*["']([^"']+)["']/g)].map((m) => m[1]))];
  const forms = scanHookCalls(clean, "useForm").map((c, idx) => {
    const defM = /\bdefaultValues\s*:\s*\{/.exec(c.args);
    let defKeys = [];
    if (defM) {
      const openPos = defM.index + defM[0].length - 1;
      const closePos = skipDelim(c.args, openPos, "{", "}");
      defKeys = [...c.args.slice(openPos + 1, closePos - 1).matchAll(/\b([A-Za-z_]\w*)\s*:/g)].map((k) => k[1]);
    }
    return { hint: idx === 0 ? "" : c.binding, fields: [...new Set([...formFields, ...defKeys])].slice(0, 16) };
  });
  const queries = scanHookCalls(clean, "useQuery").map((c) => {
    const keyM = /\bqueryKey\s*:\s*\[\s*["']([^"']+)["']/.exec(c.args);
    const fnM = /\bqueryFn\s*:/.exec(c.args);
    const fnSection = fnM ? c.args.slice(fnM.index) : c.args;
    const hit = findFnApiBinding(fnSection);
    const bound = hit?.bound ?? { module: keyM?.[1] ?? "api", method: keyM?.[1] ?? "query", httpMethod: "GET", pathTemplate: null, offlineQueueable: false };
    return { hint: c.binding || hit?.called || keyM?.[1] || "data", ...bound };
  });
  const mutations = scanHookCalls(clean, "useMutation").map((c) => {
    const fnM = /\bmutationFn\s*:/.exec(c.args);
    const fnSection = fnM ? c.args.slice(fnM.index) : c.args;
    const hit = findFnApiBinding(fnSection);
    const bound = hit?.bound ?? { module: "api", method: c.binding || "mutate", httpMethod: "POST", pathTemplate: null, offlineQueueable: false };
    return { hint: c.binding || hit?.called || "action", ...bound };
  });
  return { queryTab, disclosures, forms, queries, mutations };
}

/** Extract mapped React hook calls (`useQuery`, `useMutation`, authz hooks, etc.) in order. */
export function extractHooks(source) {
  const clean = stripJsComments(source);
  return Object.entries(MAPPING.hooks)
    .filter(([hook]) => (hook === "toast" ? /\btoast(?:\.[a-z]+)?\s*\(/ : new RegExp(`\\b${hook}\\s*(?:<[^>]*>\\s*)?\\(`)).test(clean))
    .map(([hook, spec]) => ({ hook, gpui: spec.gpui, runtime: spec.runtime ?? null, kind: spec.kind }));
}

/** Build hierarchical GPUI element IR nodes from a list of JSX nodes, respecting depth/child bounds. */
function buildChildren(jsxNodes, ctx, depth) {
  const out = [];
  for (const child of jsxNodes) {
    if (out.length >= MAX_RENDER_CHILDREN) break;
    for (const elem of buildElement(child, ctx, depth)) {
      if (out.length >= MAX_RENDER_CHILDREN) break;
      out.push(elem);
    }
  }
  return out;
}

const SIMPLE_LEAVES = {
  Loader: ["gpui_component::spinner::Spinner", "Spinner::new()"],
  Skeleton: ["gpui_component::skeleton::Skeleton", "Skeleton::new()"],
  Divider: ["gpui_component::divider::Divider", "Divider::horizontal()"],
  Crab: ["medbrains_gpui_kit::crab::Crab", "Crab::new()"],
  AiOrb: ["medbrains_gpui_kit::ai_orb::AiOrb", "AiOrb::new()"],
  AiThinkingLoader: ["medbrains_gpui_kit::ai_thinking_loader::AiThinkingLoader", "AiThinkingLoader::new()"],
};

/** Emit a GPUI `Button::new("icon_btn_N")` while preserving dynamic `aria-label` expressions as bindings. */
function buildIconButton(node, ctx) {
  ctx.otherUses.push("gpui_component::button::Button");
  const id = `icon_btn_${++ctx.counters.iconBtn}`;
  const ariaKind = node.propKinds["aria-label"];
  let prefix = [];
  if (ariaKind === "literal" && node.props["aria-label"]) prefix = [`.aria_label(${rustStr(node.props["aria-label"])})`];
  else if (ariaKind !== "expr") {
    const fallback = node.propKinds.title === "literal" && node.props.title ? node.props.title : `Action ${ctx.counters.iconBtn}`;
    prefix = [`.aria_label(${rustStr(fallback)})`];
  }
  return [{ base: `Button::new(${rustStr(id)})`, prefix, children: [] }];
}

/** Emit a GPUI feedback, display, or control widget for non-layout seam/kit tags, or `null` if unhandled. */
function buildWidgetLeaf(node, ctx, depth) {
  const t = node.component;
  if (SIMPLE_LEAVES[t]) {
    const [imp, base] = SIMPLE_LEAVES[t];
    ctx.otherUses.push(imp);
    return [{ base, prefix: [], children: [] }];
  }
  if (t === "Button" || t === "UnstyledButton" || t === "Anchor" || t === "Link") {
    ctx.otherUses.push("gpui_component::button::Button");
    return [{ base: `Button::new(${rustStr(`btn_${++ctx.counters.btn}`)})`, prefix: node.text ? [`.label(${rustStr(node.text)})`] : [], children: [] }];
  }
  if (t === "IconButton") return buildIconButton(node, ctx);
  if (t === "Badge" || t === "Chip") {
    ctx.otherUses.push("gpui_component::tag::Tag");
    return [{ base: "Tag::new()", prefix: [], children: node.text ? [{ literal: rustStr(node.text) }] : [] }];
  }
  if (t === "Alert") {
    ctx.otherUses.push("gpui_component::alert::Alert");
    const title = node.propKinds.title === "literal" && node.props.title ? node.props.title : node.text || "Notice";
    return [{ base: `Alert::new(${rustStr(`alert_${++ctx.counters.alert}`)}, ${rustStr(title)})`, prefix: [], children: buildChildren(node.children, ctx, depth + 1) }];
  }
  if (t === "ClinicalAlert") {
    ctx.otherUses.push("medbrains_gpui_kit::a11y::LiveRegion", "medbrains_gpui_kit::clinical_alert::ClinicalAlert");
    return [{ base: "ClinicalAlert::new()", prefix: [".live_region(LiveRegion::Assertive)"], children: [] }];
  }
  if (t === "Checkbox") { ctx.otherUses.push("gpui_component::checkbox::Checkbox"); return [{ base: `Checkbox::new(${rustStr(`checkbox_${++ctx.counters.check}`)})`, prefix: [], children: [] }]; }
  if (t === "Switch") { ctx.otherUses.push("gpui_component::switch::Switch"); return [{ base: `Switch::new(${rustStr(`switch_${++ctx.counters.sw}`)})`, prefix: [], children: [] }]; }
  if (t === "Modal") {
    ctx.otherUses.push("medbrains_gpui_kit::modal::MbModal");
    const id = `modal_${++ctx.counters.modal}`;
    const field = ctx.hoistedByNode.get(node)?.field ?? "modal_open";
    const isFull = node.props.fullScreen !== undefined && node.props.fullScreen !== false && node.props.fullScreen !== "false";
    const title = node.propKinds.title === "literal" && node.props.title ? node.props.title : "Dialog";
    const size = node.propKinds.size === "literal" && node.props.size ? node.props.size : "md";
    const base = isFull ? `MbModal::full_screen(${rustStr(id)}, self.${field})` : `MbModal::dialog(${rustStr(id)}, self.${field})`;
    const prefix = [`.title(${rustStr(title)})`, ...(isFull ? [] : [`.size(${rustStr(size)})`]), ".close_on_escape(true)", ...(ctx.hasForm ? [".reset_form_on_close(true)"] : [])];
    return [{ base, prefix, children: buildChildren(node.children, ctx, depth + 1) }];
  }
  if (t === "Tabs" || t === "SegmentedControl" || t === "OverflowTabBar") {
    const id = `tabs_${++ctx.counters.tabs}`;
    let bar;
    if (ctx.queryTabField) {
      ctx.otherUses.push("medbrains_gpui_kit::tabs::MbTabs");
      bar = { base: `MbTabs::query_synced(${rustStr(id)}, &self.${ctx.queryTabField})`, prefix: [], children: [] };
    } else {
      ctx.otherUses.push("gpui_component::tab::TabBar");
      bar = { base: `TabBar::new(${rustStr(id)})`, prefix: [], children: [] };
    }
    const rest = buildChildren(node.children, ctx, depth + 1);
    if (rest.length === 0) return [bar];
    ctx.otherUses.push("gpui_component::v_flex");
    return [{ base: "v_flex()", prefix: [], children: [bar, ...rest] }];
  }
  return t === "Tabs.List" || t === "Tabs.Tab" ? [] : null;
}

/** Convert one JSX node into zero or more GPUI element IR nodes preserving layout hierarchy. */
function buildElement(node, ctx, depth) {
  const t = node.component;
  if (!MAPPING.seam[t] && !MAPPING.kit[t] && /^Icon[A-Za-z0-9]+$/.test(t)) return [];
  const hoistedEntry = ctx.hoistedByNode.get(node);
  if (hoistedEntry && STATE_WIDGETS[hoistedEntry.stateType]) {
    const [imp, ctor] = STATE_WIDGETS[hoistedEntry.stateType];
    ctx.otherUses.push(imp);
    const widget = { base: `${ctor}::new(&self.${hoistedEntry.field})`, prefix: [], children: [] };
    return [widget, ...(node.children.length ? buildHoistedDescendants(node.children, ctx) : [])];
  }
  if (LAYOUT_SPECS[t]) {
    const [base, prefix, imp] = LAYOUT_SPECS[t];
    const children = buildChildren(node.children, ctx, depth + 1);
    if (depth >= MAX_RENDER_DEPTH) return children;
    if (children.length === 0 && node.text) children.push({ literal: rustStr(node.text) });
    if (children.length === 0 && base === "div()" && prefix.length === 0) return [];
    if (imp) ctx.otherUses.push(imp);
    return [{ base, prefix, children }];
  }
  if (t === "Text" || t === "Title" || t === "Table.Th" || t === "Table.Td") {
    const prefix = t === "Title" || t === "Table.Th" ? [".font_semibold()"] : [];
    const children = buildChildren(node.children, ctx, depth + 1);
    if (node.text) children.unshift({ literal: rustStr(node.text) });
    return children.length === 0 && prefix.length === 0 ? [] : [{ base: "div()", prefix, children }];
  }
  return buildWidgetLeaf(node, ctx, depth) ?? buildChildren(node.children, ctx, depth);
}

/** Collect any hoisted state widgets nested inside an already-hoisted parent (e.g. inputs inside a Table). */
function buildHoistedDescendants(jsxNodes, ctx) {
  const out = [];
  for (const n of flattenTree(jsxNodes)) {
    const entry = ctx.hoistedByNode.get(n);
    if (entry && STATE_WIDGETS[entry.stateType]) {
      const [imp, ctor] = STATE_WIDGETS[entry.stateType];
      ctx.otherUses.push(imp);
      out.push({ base: `${ctor}::new(&self.${entry.field})`, prefix: [], children: [] });
    }
  }
  return out;
}

/** Try formatting an element IR node as a single-line Rust chain if allowed by `rustfmt`. */
function trySingleLine(elem, maxTotalLen) {
  if (elem.literal !== undefined) return elem.literal;
  const childStrs = [];
  for (const c of elem.children) {
    const s = trySingleLine(c, MAX_LINE_WIDTH);
    if (s === null) return null;
    childStrs.push(`.child(${s})`);
  }
  const steps = [...elem.prefix, ...childStrs];
  const single = elem.base + steps.join("");
  if (single.length > maxTotalLen) return null;
  if (steps.length >= 2 && single.length > MAX_CHAIN_WIDTH) return null;
  return single;
}

/** Format an element IR node with exact `rustfmt --edition 2024` chain and indentation rules. */
function formatElement(elem, indent, availWidth = MAX_LINE_WIDTH - indent) {
  if (elem.literal !== undefined) return elem.literal;
  const single = trySingleLine(elem, availWidth);
  if (single !== null) return single;
  const [pad, stepPad] = [" ".repeat(indent), " ".repeat(indent + 4)];
  const head = elem.base + elem.prefix.join("");
  const headFits = (elem.prefix.length <= 1 || head.length <= MAX_CHAIN_WIDTH) && indent + head.length + 7 <= MAX_LINE_WIDTH;
  if (elem.children.length === 1 && headFits) {
    const only = elem.children[0];
    const onlySingle = trySingleLine(only, MAX_LINE_WIDTH - (indent + 4) - 8);
    if (onlySingle === null) {
      const body = formatElement(only, indent + 4, MAX_LINE_WIDTH - (indent + 4) - 1);
      return `${head}.child(\n${stepPad}${body},\n${pad})`;
    }
  }
  const lines = [elem.base];
  for (const p of elem.prefix) lines.push(`${stepPad}${p}`);
  for (const c of elem.children) {
    const cSingle = trySingleLine(c, MAX_LINE_WIDTH - (indent + 4) - 8);
    if (cSingle !== null) {
      lines.push(`${stepPad}.child(${cSingle})`);
    } else {
      const cBody = formatElement(c, indent + 8, MAX_LINE_WIDTH - (indent + 8) - 1);
      lines.push(`${stepPad}.child(\n${" ".repeat(indent + 8)}${cBody},\n${stepPad})`);
    }
  }
  return lines.join("\n");
}

/** Format a `use gpui::{...};` group so it stays within 100 columns under `rustfmt --edition 2024`. */
function formatGpuiUse(items) {
  const sorted = [...new Set(items)].sort(compareCodePoint);
  const single = `use gpui::{${sorted.join(", ")}};`;
  if (single.length <= MAX_LINE_WIDTH) return single;
  const lines = [];
  let current = "   ";
  for (const item of sorted) {
    const piece = ` ${item},`;
    if (current.trim() && current.length + piece.length > MAX_LINE_WIDTH) {
      lines.push(current);
      current = `    ${item},`;
    } else {
      current += piece;
    }
  }
  if (current.trim()) lines.push(current);
  return `use gpui::{\n${lines.join("\n")}\n};`;
}

/** Convert a React/Mantine TSX source string into a `rustfmt`-valid GPUI Rust view and report. */
export function convertTsxToGpui(source, opts = {}) {
  const fn = /export\s+(?:default\s+)?function\s+([A-Za-z_]\w*)/.exec(source) ?? /\bfunction\s+([A-Z]\w*)/.exec(source);
  const viewName = toViewName(opts.viewName ?? fn?.[1] ?? (opts.filePath ? path.basename(opts.filePath) : "Converted"));
  const [roots, hooks, icons] = [parseJsxTree(source), extractHooks(source), extractTablerImports(source).map(resolveTablerIcon)];
  const nodes = flattenTree(roots);
  const scssImp = /import\s+([A-Za-z_$][\w$]*)\s+from\s+["']([^"']+\.module\.scss)["']/.exec(source);
  const scssPath = !opts.scssSource && scssImp && opts.filePath ? path.resolve(path.dirname(opts.filePath), scssImp[2]) : null;
  const cssRules = opts.scssSource ? parseCssModule(opts.scssSource) : scssPath && fs.existsSync(scssPath) ? parseCssModule(fs.readFileSync(scssPath, "utf8")) : {};
  const cssBind = scssImp?.[1] ?? (opts.scssSource ? "classes" : null);
  const [mappedSet, kitSet, unmappedSet, cssUsed, ariaBinds] = [new Map(), new Map(), new Set(), new Set(), new Set()];
  const flags = { modal: false, authz: hooks.some((h) => h.kind === "authz"), interactive: false };
  for (const n of nodes) {
    const t = n.component;
    if (INTERACTIVE.has(t)) flags.interactive = true;
    if (t === "Modal") flags.modal = true;
    if (AUTHZ_TAGS.has(t)) flags.authz = true;
    if (n.propKinds["aria-label"] === "expr" && n.props["aria-label"]) {
      ariaBinds.add(String(n.props["aria-label"]).replace(/\s+/g, " ").trim());
    }
    if (MAPPING.seam[t]) mappedSet.set(t, MAPPING.seam[t].gpui);
    else if (MAPPING.kit[t]) kitSet.set(t, MAPPING.kit[t].gpui);
    else if (!/^Icon[A-Za-z0-9]+$/.test(t)) unmappedSet.add(t);
  }
  if (cssBind) {
    for (const cm of stripJsComments(source).matchAll(new RegExp(`\\b${cssBind}\\.([A-Za-z_][A-Za-z0-9_-]*)`, "g"))) {
      if (cssRules[cm[1]]) cssUsed.add(cm[1]);
    }
  }
  const parity = extractParitySpecs(source, nodes);
  const hoistedByNode = new Map();
  const hoisted = collectHoistedState({ component: "Stack", props: { id: toSnake(viewName) }, focusable: true, children: roots }, { nodeMap: hoistedByNode, parity });
  const focusField = hoisted.entries.find((e) => e.stateType === "FocusHandle")?.field ?? "root_focus";
  const queryTabField = hoisted.entries.find((e) => e.stateType === "MbQueryTabState")?.field ?? null;
  const hasForm = parity.forms.length > 0;
  const [gpuiUses, otherUses] = [["Context", "IntoElement", "ParentElement", "Render", "Styled", "Window", "div"], []];
  for (const imp of hoisted.imports) (imp.startsWith("gpui::") ? gpuiUses.push(imp.slice(6)) : otherUses.push(imp));
  const ctx = { hoistedByNode, otherUses, queryTabField, hasForm, counters: { btn: 0, iconBtn: 0, alert: 0, check: 0, sw: 0, tabs: 0, modal: 0 } };
  const treeChildren = buildChildren(roots, ctx, 0);
  if (treeChildren.length === 0) {
    otherUses.push("gpui_component::v_flex");
    treeChildren.push({ base: "v_flex()", prefix: [], children: [] });
  }
  const apiNotes = hoisted.entries
    .filter((e) => e.apiBinding)
    .map((e) => {
      const b = e.apiBinding;
      const route = b.httpMethod && b.pathTemplate ? ` (${b.httpMethod} ${b.pathTemplate})` : "";
      const offline = b.offlineQueueable ? " [offline-queueable]" : "";
      return `// rust: ${e.stateType === "QueryState" ? "query" : "mutation"} ${e.field} -> api_catalog::${b.module}::${b.method}${route}${offline}`;
    });
  const formNotes = parity.forms.flatMap((f) => f.fields.map((name) => `// rust: form field-error -> self.form.field_error(${rustStr(name)})`));
  const modalNotes = flags.modal
    ? ["// dialog: Modal -> gpui_component::dialog::Dialog via WindowExt::open_dialog", "// rust: modal close -> Escape closes modal & resets form state"]
    : [];
  const notes = [
    ...hooks.map((h) => `// rust: ${h.hook} -> ${h.gpui} (${h.runtime ?? h.kind})`),
    ...apiNotes,
    ...formNotes,
    ...[...ariaBinds].map((expr) => `// rust: bind aria_label from ${expr}`),
    ...icons.map((ic) => `// icon: ${ic.importName} -> ${ic.qualified} (${ic.svgPath})`),
    ...[...kitSet.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `// kit: ${k} -> ${v}`),
    ...modalNotes,
    ...[...cssUsed].sort((a, b) => a.localeCompare(b)).flatMap((cls) => emitStyledChain(cssRules[cls]).split("\n").map((l) => `// css(.${cls}): ${l}`)),
    ...[...unmappedSet].sort((a, b) => a.localeCompare(b)).map((tag) => `// unmapped: <${tag}>`),
  ].map((n) => `        ${n}`).join("\n");
  const authz = flags.authz ? '        let _authz_gate = |allowed: Option<bool>| match allowed {\n            Some(true) => "Allow",\n            Some(false) => "Deny",\n            None => "Unknown",\n        };\n' : "";
  const rootElem = { base: "div()", prefix: [`.id(${rustStr(toSnake(viewName))})`, `.track_focus(&self.${focusField})`], children: treeChildren };
  const expr = `        ${formatElement(rootElem, 8, MAX_LINE_WIDTH - 8)}`;
  const imports = [formatGpuiUse(gpuiUses), ...[...new Set(otherUses)].sort(compareCodePoint).map((u) => `use ${u};`)].join("\n");
  const rust = [
    `//! Generated GPUI view for \`${viewName}\`.\n//!\n//! GENERATED by \`@medbrains/react-to-gpui\` (\`convert.mjs\`). Review \`// rust:\` markers.`,
    imports,
    emitHoistedView(viewName, hoisted),
    `impl Render for ${viewName} {\n    /// Render the converted GPUI element tree for \`${viewName}\`.\n    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {\n${notes ? `${notes}\n` : ""}${authz}${expr}\n    }\n}\n`,
  ].join("\n\n");
  return {
    rust,
    report: {
      component: viewName,
      interactive: flags.interactive,
      mappedComponents: [...mappedSet.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([component, gpui]) => ({ component, gpui })),
      kitWidgets: [...kitSet.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([component, gpui]) => ({ component, gpui })),
      hooks,
      icons,
      parity,
      cssClasses: [...cssUsed].sort((a, b) => a.localeCompare(b)).map((name) => ({ name, chain: cssRules[name].chain, todos: cssRules[name].todos })),
      hoistedState: hoisted.entries.map(({ field, rustType, component }) => ({ field, rustType, component })),
      unmappedTags: [...unmappedSet].sort((a, b) => a.localeCompare(b)),
    },
  };
}
