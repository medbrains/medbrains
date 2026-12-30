#!/usr/bin/env node
/**
 * Generates the canonical GPUI App Shell registry (`app_shell.generated.rs`) directly from
 * `crates/medbrains-core/src/access/screens.rs`, `crates/medbrains-core/src/bricks.rs`,
 * and `docs/desktop-parity-manifest.json`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MEDBRAINS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const CORE_DIR = path.join(MEDBRAINS_DIR, "crates/medbrains-core/src");
const DEFAULT_MANIFEST = path.join(MEDBRAINS_DIR, "docs/desktop-parity-manifest.json");

/** Extract all double-quoted string literals from a slice of Rust source in linear time. */
function extractQuotedStrings(body) {
  const items = [];
  let q = body.indexOf('"');
  while (q !== -1) {
    const qEnd = body.indexOf('"', q + 1);
    if (qEnd === -1) break;
    items.push(body.slice(q + 1, qEnd));
    q = body.indexOf('"', qEnd + 1);
  }
  return items;
}

/** Parse `const NAME: &[&str] = &[ ... ];` string slice tables in linear time. */
function parseConstStrSlices(source) {
  const lists = {};
  let pos = 0;
  while (pos < source.length) {
    const sig = source.indexOf(": &[&str]", pos);
    if (sig === -1) break;
    const lineStart = source.lastIndexOf("\n", sig) + 1;
    const prefix = source.slice(lineStart, sig).trim();
    const open = source.indexOf("&[", sig + 9);
    const close = open === -1 ? -1 : source.indexOf("];", open + 2);
    if (close === -1) break;
    if (prefix.startsWith("const ")) {
      const name = prefix.slice(6).trim();
      if (name) lists[name] = extractQuotedStrings(source.slice(open + 2, close));
    }
    pos = close + 2;
  }
  return lists;
}

/** Decode a single `ScreenDef` Rust field value expression into its JS representation. */
function decodeScreenField(v, lists) {
  if (v === "None") return null;
  if (v === "&[]") return [];
  if (Object.hasOwn(lists, v)) return lists[v];
  if (v.startsWith("ScreenGroup::")) return v.slice(13);
  if (v.startsWith('Some("') && v.endsWith('")')) return v.slice(6, -2);
  if (v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1);
  return v;
}

/** Parse one `ScreenDef { key: val, ... }` interior body into a field map in linear time. */
function parseScreenDefBody(body, lists) {
  const row = {};
  let i = 0;
  while (i < body.length) {
    while (i < body.length && (body[i] === " " || body[i] === "\t" || body[i] === ",")) i += 1;
    if (i >= body.length) break;
    const colon = body.indexOf(":", i);
    if (colon === -1) break;
    const key = body.slice(i, colon).trim();
    i = colon + 1;
    while (i < body.length && (body[i] === " " || body[i] === "\t")) i += 1;
    let end = i;
    let inQuote = false;
    while (end < body.length) {
      const ch = body[end];
      if (ch === '"') inQuote = !inQuote;
      else if (!inQuote && ch === ",") break;
      end += 1;
    }
    if (key) row[key] = decodeScreenField(body.slice(i, end).trim(), lists);
    i = end + 1;
  }
  return row;
}

/** Parse all `ScreenDef` rows and `const *_ANY_OF` permission slices from `screens.rs`. */
export function parseScreensRs(source) {
  const lists = parseConstStrSlices(source);
  const screens = [];
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("ScreenDef")) continue;
    const open = line.indexOf("{");
    const close = line.lastIndexOf("}");
    if (open === -1 || close <= open || !line.slice(close + 1).trim().startsWith(",")) continue;
    screens.push(parseScreenDefBody(line.slice(open + 1, close), lists));
  }
  return screens;
}

/** Parse all brick definitions (`brick(...)` and `Brick { ... }`) from `bricks.rs`. */
export function parseBricksRs(source) {
  const start = source.indexOf("pub const BRICKS");
  const end = source.indexOf("\n];", start);
  const table = start >= 0 && end > start ? source.slice(start, end) : source;
  const bricks = [];
  for (const rawLine of table.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("brick(")) {
      const strs = extractQuotedStrings(line);
      if (strs.length >= 2) bricks.push({ id: strs[0], name: strs[1], addOn: false });
    } else if (line.startsWith("Brick")) {
      const open = line.indexOf("{");
      const close = line.lastIndexOf("}");
      if (open === -1 || close <= open) continue;
      const fields = parseScreenDefBody(line.slice(open + 1, close), {});
      if (fields.id && fields.name) bricks.push({ id: fields.id, name: fields.name, addOn: fields.add_on === "true" });
    }
  }
  return bricks;
}

/** Parse `desktop-parity-manifest.json` routes and cross-link them with sidebar `screens`. */
export function parseParityManifest(manifestSource, screens = []) {
  const parsed = typeof manifestSource === "string" ? JSON.parse(manifestSource) : manifestSource;
  const byRoute = new Map(screens.map((s) => [s.route, s]));
  const [routes, seen] = [[], new Set()];
  for (const entry of parsed?.screens ?? []) {
    if (!entry?.path || seen.has(entry.path)) continue;
    seen.add(entry.path);
    const screen = byRoute.get(entry.path) ?? null;
    routes.push({
      path: entry.path,
      brick: entry.brick ?? screen?.brick ?? null,
      is_parameterized: entry.path.includes(":") || entry.path.includes("*"),
      in_sidebar: screen !== null,
      screen_code: screen?.code ?? null,
    });
  }
  for (const screen of screens) {
    if (seen.has(screen.route)) continue;
    seen.add(screen.route);
    routes.push({
      path: screen.route,
      brick: screen.brick ?? null,
      is_parameterized: screen.route.includes(":") || screen.route.includes("*"),
      in_sidebar: true,
      screen_code: screen.code ?? null,
    });
  }
  return routes;
}

/** Emit the complete `rustfmt --edition 2024`-valid `app_shell.generated.rs` module. */
export function emitAppShellRust(screens, bricks, routes = null) {
  const allRoutes = routes ?? parseParityManifest({ screens: [] }, screens);
  const opt = (v) => (v == null ? "None" : `Some(${JSON.stringify(v)})`);
  const slice = (items) => {
    if (!items.length) return "&[]";
    const one = `&[${items.map((s) => JSON.stringify(s)).join(", ")}]`;
    return 16 + one.length <= 99 ? one : `&[\n${items.map((s) => `            ${JSON.stringify(s)},`).join("\n")}\n        ]`;
  };
  const brickRows = bricks.map((b) => `    ShellBrick {\n        id: ${JSON.stringify(b.id)},\n        name: ${JSON.stringify(b.name)},\n        add_on: ${b.addOn},\n    },`);
  const screenRows = screens.map((s) => `    ShellScreen {\n        code: ${JSON.stringify(s.code)},\n        label: ${JSON.stringify(s.label)},\n        route: ${JSON.stringify(s.route)},\n        module: ${JSON.stringify(s.module)},\n        required_permission: ${opt(s.required_permission)},\n        icon: ${JSON.stringify(s.icon)},\n        nav_key: ${JSON.stringify(s.nav_key)},\n        brick: ${opt(s.brick)},\n        any_of: ${slice(s.any_of ?? [])},\n        group: ShellGroup::${s.group},\n    },`);
  const routeRows = allRoutes.map((r) => `    ShellRoute {\n        path: ${JSON.stringify(r.path)},\n        brick: ${opt(r.brick)},\n        is_parameterized: ${Boolean(r.is_parameterized)},\n        in_sidebar: ${Boolean(r.in_sidebar)},\n        screen_code: ${opt(r.screen_code)},\n    },`);
  return [
    "//! Generated MedBrains GPUI App Shell screen, route, and brick registry.\n//!\n//! GENERATED by `@medbrains/react-to-gpui` (`app-shell.mjs`) from\n//! `crates/medbrains-core/src/access/screens.rs`, `crates/medbrains-core/src/bricks.rs`,\n//! and `docs/desktop-parity-manifest.json`.\n//! Do not edit by hand; regenerate with `--out`.",
    "/// Menu visibility group for a shell screen.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub enum ShellGroup {\n    /// Standard navigation entry.\n    Essential,\n    /// Collapsible Administration advanced entry.\n    Advanced,\n    /// Development-build-only diagnostic entry.\n    DevOnly,\n}",
    "/// One installable MedBrains app brick in canonical setup order.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct ShellBrick {\n    /// Canonical brick code (`module_config.code`).\n    pub id: &'static str,\n    /// Human-readable brick name.\n    pub name: &'static str,\n    /// Whether this brick is a licensed add-on.\n    pub add_on: bool,\n}",
    `/// All canonical MedBrains app bricks (${bricks.length}).\npub const SHELL_BRICKS: &[ShellBrick] = &[\n${brickRows.join("\n")}\n];`,
    "/// One navigable sidebar screen entry for the GPUI App Shell.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct ShellScreen {\n    /// Unique stable screen code.\n    pub code: &'static str,\n    /// Human-readable screen label.\n    pub label: &'static str,\n    /// Canonical route path.\n    pub route: &'static str,\n    /// Owning module code.\n    pub module: &'static str,\n    /// Primary permission required to open this screen.\n    pub required_permission: Option<&'static str>,\n    /// Tabler icon identifier (`Icon*`).\n    pub icon: &'static str,\n    /// Navigation i18n key.\n    pub nav_key: &'static str,\n    /// Owning app brick ID, or `None` for core screens.\n    pub brick: Option<&'static str>,\n    /// Additional permissions where any one grants access.\n    pub any_of: &'static [&'static str],\n    /// Menu visibility group.\n    pub group: ShellGroup,\n}",
    `/// Every canonical MedBrains sidebar screen (${screens.length}).\npub const SHELL_SCREENS: &[ShellScreen] = &[\n${screenRows.join("\n")}\n];`,
    "/// One web-parity route entry for the GPUI App Shell router.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct ShellRoute {\n    /// Canonical route path (may include `:param` or trailing `*` segments).\n    pub path: &'static str,\n    /// Owning app brick ID, or `None` for core/public routes.\n    pub brick: Option<&'static str>,\n    /// Whether this route contains dynamic `:param` or `*` segments.\n    pub is_parameterized: bool,\n    /// Whether this route appears in the primary sidebar navigation.\n    pub in_sidebar: bool,\n    /// Matching sidebar [`ShellScreen::code`], if any.\n    pub screen_code: Option<&'static str>,\n}",
    `/// Every canonical MedBrains web-parity route (${allRoutes.length}).\npub const ALL_WEB_ROUTES: &[ShellRoute] = &[\n${routeRows.join("\n")}\n];`,
    "/// Return every shell screen active for `enabled_bricks`, always keeping core screens (`brick: None`).\n#[must_use]\npub fn screens_for_bricks(enabled_bricks: &[&str]) -> Vec<&'static ShellScreen> {\n    SHELL_SCREENS\n        .iter()\n        .filter(|screen| match screen.brick {\n            None => true,\n            Some(brick) => enabled_bricks.contains(&brick),\n        })\n        .collect()\n}",
    "/// Return every web-parity route active for `bricks`, always keeping core routes (`brick: None`).\n#[must_use]\npub fn routes_for_bricks(bricks: &[&str]) -> Vec<&'static ShellRoute> {\n    ALL_WEB_ROUTES\n        .iter()\n        .filter(|route| match route.brick {\n            None => true,\n            Some(brick) => bricks.contains(&brick),\n        })\n        .collect()\n}",
    "/// Return `true` when `path` matches `pattern` (supporting `:param` segments and trailing `*`).\n#[must_use]\nfn route_matches(pattern: &str, path: &str) -> bool {\n    let mut pat_segs = pattern.trim_start_matches('/').split('/');\n    let mut path_segs = path.trim_start_matches('/').split('/');\n    loop {\n        match (pat_segs.next(), path_segs.next()) {\n            (Some(\"*\"), Some(seg)) => return !seg.is_empty(),\n            (Some(p), Some(s)) if p.starts_with(':') => {\n                if s.is_empty() {\n                    return false;\n                }\n            }\n            (Some(p), Some(s)) if p == s => {}\n            (None, None) => return true,\n            _ => return false,\n        }\n    }\n}",
    "/// Match a URL `path` (ignoring `?query` / `#hash`) against [`ALL_WEB_ROUTES`].\n///\n/// Exact static routes take precedence over parameterized (`:param` / `*`) routes.\n#[must_use]\npub fn match_route(path: &str) -> Option<&'static ShellRoute> {\n    let raw = path.split(['?', '#']).next().unwrap_or(\"\");\n    let clean = if raw.len() > 1 {\n        raw.trim_end_matches('/')\n    } else {\n        raw\n    };\n    if let Some(exact) = ALL_WEB_ROUTES\n        .iter()\n        .find(|route| !route.is_parameterized && route.path == clean)\n    {\n        return Some(exact);\n    }\n    ALL_WEB_ROUTES\n        .iter()\n        .find(|route| route.is_parameterized && route_matches(route.path, clean))\n}\n",
  ].join("\n\n");
}

/** Execute the `app-shell` generator CLI (`--stdout`, `--out <file>`, `--check <file>`, `--manifest <file>`). */
export function main(argv) {
  const opts = { screens: path.join(CORE_DIR, "access/screens.rs"), bricks: path.join(CORE_DIR, "bricks.rs"), manifest: DEFAULT_MANIFEST, explicitManifest: false, out: null, check: null };
  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === "--stdout") {
      i += 1;
      continue;
    }
    if (["--screens", "--bricks", "--manifest", "--out", "--check"].includes(arg)) {
      if (!argv[i + 1]) throw new Error(`Missing value for ${arg}`);
      const key = arg.slice(2);
      opts[key] = argv[i + 1];
      if (key === "manifest") opts.explicitManifest = true;
      i += 2;
    } else throw new Error(`Unknown flag: ${arg}`);
  }
  const screens = parseScreensRs(fs.readFileSync(opts.screens, "utf8"));
  const bricks = parseBricksRs(fs.readFileSync(opts.bricks, "utf8"));
  const manifestRaw = opts.explicitManifest || fs.existsSync(opts.manifest) ? fs.readFileSync(opts.manifest, "utf8") : null;
  const routes = manifestRaw ? parseParityManifest(manifestRaw, screens) : parseParityManifest({ screens: [] }, screens);
  const rust = emitAppShellRust(screens, bricks, routes);
  if (opts.check) { if (fs.existsSync(opts.check) && fs.readFileSync(opts.check, "utf8") === rust) return 0; process.stderr.write(`app-shell: ${opts.check} is missing or out of date; regenerate with --out.\n`); return 1; }
  if (opts.out) { fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true }); fs.writeFileSync(opts.out, rust, "utf8"); }
  else process.stdout.write(rust);
  return 0;
}

/** Return true when invoked directly as a CLI, resolving symlinks (e.g. macOS `/tmp`). */
const isDirectRun = () => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } };

if (isDirectRun()) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) { process.stderr.write(`app-shell: ${err.message}\n`); process.exitCode = 1; }
}
