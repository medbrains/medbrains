/**
 * Deterministic GPUI `Entity<*State>` and handle hoister for converted JSX IR trees.
 * Produces Rust struct fields and `View::new(window, cx)` initializers with deduplicated snake_case names.
 */
import fs from "node:fs";

const MAPPING = JSON.parse(fs.readFileSync(new URL("./mapping.json", import.meta.url), "utf8"));
const MAX_NODES = 10_000;
const MAX_BASE_LEN = 24;
const MAX_INIT_LINE_LEN = 100;
const I18N_CALL_RE = /^\s*(?:[A-Za-z_]\w*\.)?t\(\s*["'`]([^"'`]+)["'`]/;
const RUST_KEYWORDS = new Set("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while".split(" "));
const STATE_SPECS = {
  InputState: ["Entity<InputState>", "input", "cx.new(|cx| InputState::new(window, cx))", ["gpui::Entity", "gpui_component::input::InputState"]],
  NumberInput: ["Entity<NumberInput>", "number", "cx.new(|cx| NumberInput::new(window, cx))", ["gpui::Entity", "gpui_component::input::NumberInput"]],
  TextareaState: ["Entity<TextareaState>", "textarea", "cx.new(|cx| TextareaState::new(window, cx))", ["gpui::Entity", "gpui_component::input::TextareaState"]],
  SelectState: ["Entity<SelectState>", "select", "cx.new(|cx| SelectState::new(Vec::new(), None, window, cx))", ["gpui::Entity", "gpui_component::select::SelectState"]],
  ComboboxState: ["Entity<ComboboxState>", "combobox", "cx.new(|cx| ComboboxState::new(Vec::new(), window, cx))", ["gpui::Entity", "medbrains_gpui_kit::combobox::ComboboxState"]],
  TableState: ["Entity<TableState>", "table", "cx.new(|cx| TableState::new(Default::default(), window, cx))", ["gpui::Entity", "gpui_component::table::TableState"]],
  FocusHandle: ["FocusHandle", "focus", "cx.focus_handle()", ["gpui::FocusHandle"]],
  ScrollHandle: ["ScrollHandle", "scroll", "ScrollHandle::new()", ["gpui::ScrollHandle"]],
};

/** Unwrap an i18n `t("a.b.c")` call to its last key segment when present. */
function unwrapHint(raw) {
  const str = String(raw ?? "").trim();
  const match = I18N_CALL_RE.exec(str);
  if (!match) return str;
  const segments = match[1].split(/[.:/]+/).filter(Boolean);
  return segments.at(-1) ?? str;
}

/** Cap a snake_case identifier to at most `maxLen` characters on a word boundary. */
function capWordBoundary(snake, maxLen = MAX_BASE_LEN) {
  if (snake.length <= maxLen) return snake;
  const parts = snake.split("_").filter(Boolean);
  let out = "";
  for (const part of parts) {
    const next = out ? `${out}_${part}` : part;
    if (next.length > maxLen) break;
    out = next;
  }
  return out || parts[0].slice(0, maxLen);
}

/** Format a struct field initializer, wrapping `cx.new(...)` or multi-arg calls when > 100 cols. */
function formatFieldInitializer(field, init) {
  const single = `${field}: ${init},`;
  if (12 + single.length <= MAX_INIT_LINE_LEN) return single;
  if (init.startsWith("cx.new(")) return `${field}: cx\n                .${init.slice(3)},`;
  const callM = /^([A-Za-z0-9_:]+)\((.+)\)$/.exec(init);
  if (callM) {
    const args = callM[2].split(/,\s*/).map((a) => `                ${a},`).join("\n");
    return `${field}: ${callM[1]}(\n${args}\n            ),`;
  }
  return single;
}

/** Allocate a unique snake_case field name for an exact preferred stem (`modal_open`, `form`, `query_tab`). */
function allocExactName(stem, used) {
  const count = used.get(stem) ?? 0;
  used.set(stem, count + 1);
  return count === 0 ? stem : `${stem}_${count + 1}`;
}

/** Convert a JSX prop/id hint into a safe, deduplicated Rust snake_case field name. */
function allocFieldName(raw, suffix, used) {
  let base =
    unwrapHint(raw)
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .join("_")
      .toLowerCase() || suffix;
  base = capWordBoundary(base, MAX_BASE_LEN);
  if (/^[0-9]/.test(base)) base = capWordBoundary(`n_${base}`, MAX_BASE_LEN);
  if (RUST_KEYWORDS.has(base)) base = `${base}_field`;
  const stem = base === suffix || base.endsWith(`_${suffix}`) ? base : `${base}_${suffix}`;
  return allocExactName(stem, used);
}

/** Append hoisted parity entries (query tabs, modals/disclosures, RHF forms, queries, mutations). */
function appendParityEntries(parity, used, importSet, entries, modalNodeCount) {
  const push = (entry, imports = []) => {
    for (const imp of imports) importSet.add(imp);
    entries.push(entry);
  };
  if (parity.queryTab) {
    const field = allocExactName("query_tab", used);
    const param = JSON.stringify(String(parity.queryTab.param || "tab"));
    const defVal = JSON.stringify(String(parity.queryTab.defaultValue ?? ""));
    push(
      { field, component: "useSearchParams", stateType: "MbQueryTabState", rustType: "MbQueryTabState", doc: "Hoisted URL-synced query tab state (`useSearchParams`).", initializer: formatFieldInitializer(field, `MbQueryTabState::new(${param}, ${defVal})`) },
      ["medbrains_gpui_kit::tabs::MbQueryTabState"],
    );
  }
  const extraDisclosures = Math.max(0, (parity.disclosures?.length ?? 0) - modalNodeCount);
  for (let i = 0; i < extraDisclosures; i += 1) {
    const field = allocExactName("modal_open", used);
    push({ field, component: "useDisclosure", stateType: "ModalOpen", rustType: "bool", doc: "Hoisted modal visibility flag (`useDisclosure`).", initializer: formatFieldInitializer(field, "false") });
  }
  for (const form of parity.forms ?? []) {
    const field = form.hint ? allocFieldName(form.hint, "form", used) : allocExactName("form", used);
    push(
      { field, component: "useForm", stateType: "MbFormState", rustType: "MbFormState", doc: "Hoisted React Hook Form state with field error tracking.", initializer: formatFieldInitializer(field, "MbFormState::with_error_tracking()") },
      ["medbrains_gpui_kit::form::MbFormState"],
    );
  }
  for (const q of parity.queries ?? []) {
    const field = allocFieldName(q.hint || q.method || "data", "query", used);
    const init = `QueryState::idle(${JSON.stringify(q.module || "")}, ${JSON.stringify(q.method || "unknown")})`;
    push(
      { field, component: "useQuery", stateType: "QueryState", rustType: "QueryState<serde_json::Value>", doc: `Hoisted \`useQuery\` state bound to \`${q.module || "api"}::${q.method || "unknown"}\`.`, initializer: formatFieldInitializer(field, init), apiBinding: q },
      ["medbrains_desktop_client::QueryState"],
    );
  }
  for (const m of parity.mutations ?? []) {
    const field = allocFieldName(m.hint || m.method || "action", "mutation", used);
    const init = `MutationState::idle(${JSON.stringify(m.module || "")}, ${JSON.stringify(m.method || "unknown")})`;
    push(
      { field, component: "useMutation", stateType: "MutationState", rustType: "MutationState", doc: `Hoisted \`useMutation\` state bound to \`${m.module || "api"}::${m.method || "unknown"}\`.`, initializer: formatFieldInitializer(field, init), apiBinding: m },
      ["medbrains_desktop_client::MutationState"],
    );
  }
}

/** Inspect converted JSX IR nodes and produce hoisted Rust struct fields and View::new initializers. */
export function collectHoistedState(nodes, opts = {}) {
  const stack = [...(Array.isArray(nodes) ? nodes : nodes ? [nodes] : [])].reverse();
  const [visited, used, importSet, entries] = [new Set(), new Map(), new Set(), []];
  let modalNodeCount = 0;
  let steps = 0;
  while (stack.length > 0 && steps < MAX_NODES) {
    const node = stack.pop();
    if (!node || typeof node !== "object" || visited.has(node)) continue;
    visited.add(node);
    steps += 1;
    const comp = node.component ?? node.type ?? node.tag ?? "";
    const spec = MAPPING.seam[comp] ?? MAPPING.kit[comp];
    if (comp === "Modal") {
      modalNodeCount += 1;
      const field = allocExactName("modal_open", used);
      const entry = { field, component: "Modal", stateType: "ModalOpen", rustType: "bool", doc: "Hoisted open state for `Modal` (`Escape` closes and resets form).", initializer: formatFieldInitializer(field, "false") };
      if (opts.nodeMap) opts.nodeMap.set(node, entry);
      entries.push(entry);
    }
    const requested = [];
    const primary = STATE_SPECS[node.stateType] ? node.stateType : STATE_SPECS[comp] ? comp : STATE_SPECS[spec?.state] ? spec.state : null;
    if (primary) requested.push(primary);
    if (node.focusable && !requested.includes("FocusHandle")) requested.push("FocusHandle");
    if (node.scrollable && !requested.includes("ScrollHandle")) requested.push("ScrollHandle");
    const props = node.props ?? {};
    const hint = node.fieldName ?? node.name ?? node.id ?? props.name ?? props.id ?? props.label ?? props.placeholder;
    for (const stateType of requested) {
      const [rustType, suffix, baseInit, imports] = STATE_SPECS[stateType];
      const field = allocFieldName(hint, suffix, used);
      const init = spec?.masked && stateType === "InputState" ? "cx.new(|cx| InputState::new(window, cx).masked(true))" : baseInit;
      for (const imp of imports) importSet.add(imp);
      const entry = { field, component: comp || stateType, stateType, rustType, doc: `Hoisted \`${stateType}\` for \`${comp || stateType}\`.`, initializer: formatFieldInitializer(field, init) };
      if (opts.nodeMap && stateType === primary) opts.nodeMap.set(node, entry);
      entries.push(entry);
    }
    if (Array.isArray(node.children)) for (let i = node.children.length - 1; i >= 0; i -= 1) stack.push(node.children[i]);
  }
  if (opts.parity) appendParityEntries(opts.parity, used, importSet, entries, modalNodeCount);
  return {
    entries, imports: [...importSet].sort((a, b) => a.localeCompare(b)),
    structFields: entries.map((e) => `    /// ${e.doc}\n    pub ${e.field}: ${e.rustType},`),
    initializers: entries.map((e) => `            ${e.initializer}`),
  };
}

/** Emit a documented GPUI view struct and `View::new(window, cx)` constructor for hoisted state. */
export function emitHoistedView(viewName, hoisted) {
  const fields = hoisted.structFields.length ? `\n${hoisted.structFields.join("\n")}\n` : "\n";
  const inits = hoisted.initializers.length ? `\n${hoisted.initializers.join("\n")}\n        ` : "";
  return `/// GPUI view holding hoisted entity state for \`${viewName}\`.\npub struct ${viewName} {${fields}}\n\nimpl ${viewName} {\n    /// Construct \`${viewName}\` and initialize its hoisted GPUI state entities.\n    #[must_use]\n    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {\n        Self {${inits}}\n    }\n}`;
}
