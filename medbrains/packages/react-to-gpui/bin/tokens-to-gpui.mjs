#!/usr/bin/env node
/**
 * Generates a deterministic GPUI Rust design-token module from MedBrains' design system
 * (`figma-varspec.json`, `tokens.ts`, `mantine.ts`). Zero external npm dependencies.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const THEME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../design-system/src/theme");
const BREAKPOINTS = { xs: 576, sm: 768, md: 992, lg: 1200, xl: 1408 };
const MANTINE_INPUT_HEIGHTS = { xs: 30, xl: 60 };
const SIZES = ["xs", "sm", "md", "lg", "xl"];
const THEME_SLOTS = (
  "background:surface foreground:on_surface muted:surface_container muted_foreground:on_surface_variant "
  + "border:outline_variant primary:primary primary_foreground:on_primary secondary:surface_container_low "
  + "secondary_foreground:on_surface accent:tertiary_brand accent_foreground:on_tertiary danger:error "
  + "danger_foreground:on_error success:success success_foreground:on_success warning:warning "
  + "warning_foreground:on_warning ring:primary input:outline sidebar:surface_container_low "
  + "sidebar_border:outline_variant table:surface_container_lowest table_hover:state_on_surface_8 "
  + "table_active:state_primary_12"
).split(" ").map((pair) => pair.split(":"));

/** Convert camelCase or kebab-case token names to Rust snake_case identifiers. */
function toSnakeCase(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^a-zA-Z0-9]+/g, "_").toLowerCase();
}

/** Map a figma-varspec semantic token name into its Rust bucket and snake_case field. */
function classifyToken(specName) {
  const [group, role] = specName.split("/");
  if (group === "emergency") return { bucket: "emergency", field: toSnakeCase(role) };
  return { bucket: "palette", field: `${group === "clinical" || group === "state" ? `${group}_` : ""}${toSnakeCase(role)}` };
}

/** Format a 6-digit or 8-digit hex colour string as a clippy-clean GPUI helper call. */
function formatColorCall(hex) {
  const clean = hex.replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(clean)) return `hex_rgb(0x${clean.match(/../g).join("_")})`;
  if (/^[0-9a-f]{8}$/.test(clean)) return `hex_rgba(0x${clean.match(/../g).join("_")})`;
  throw new Error(`Invalid hex colour: ${hex}`);
}

/** Format a numeric pixel value as a Rust `px(f32)` expression. */
function formatPx(value) {
  const num = Number.parseFloat(String(value));
  if (!Number.isFinite(num)) throw new Error(`Invalid pixel value: ${value}`);
  return `px(${Number.isInteger(num) ? `${num}.0` : String(num)})`;
}

/** Resolve semantic colour roles, state layers, pulse, and emergency tokens from figma-varspec. */
export function parseSpec(spec) {
  const prim = new Map(spec.P);
  const resolve = (ref) => (typeof ref === "string" && ref.startsWith("#") ? ref : prim.get(ref));
  const [paletteLight, paletteDark, emergency] = [new Map(), new Map(), new Map()];
  const [lightByCamel, darkByCamel] = [new Map(), new Map()];
  for (const [name, lightRef, darkRef] of spec.S) {
    const [light, dark] = [resolve(lightRef), resolve(darkRef) ?? resolve(lightRef)];
    if (!light) throw new Error(`Unresolved colour primitive: ${lightRef}`);
    const { bucket, field } = classifyToken(name);
    if (bucket === "emergency") {
      if (light.toLowerCase() !== dark.toLowerCase()) throw new Error(`Emergency token ${name} varies`);
      emergency.set(field, light);
    } else {
      paletteLight.set(field, light); paletteDark.set(field, dark);
      lightByCamel.set(name.split("/")[1], light); darkByCamel.set(name.split("/")[1], dark);
    }
  }
  const pulse = prim.get("Site/pulse");
  if (!pulse) throw new Error("Missing Site/pulse primitive in figma-varspec.json");
  paletteLight.set("pulse", pulse); paletteDark.set("pulse", pulse);
  for (const [name, role, alphaPct] of spec.STATE ?? []) {
    const alpha = Math.round((alphaPct / 100) * 255).toString(16).padStart(2, "0");
    const [lBase, dBase] = [lightByCamel.get(role), darkByCamel.get(role)];
    if (!lBase || !dBase) throw new Error(`State ${name}: unknown role ${role}`);
    const { field } = classifyToken(name);
    paletteLight.set(field, `${lBase}${alpha}`); paletteDark.set(field, `${dBase}${alpha}`);
  }
  return { paletteLight, paletteDark, emergency };
}

/** Parse a single `key: "value"` entry from a TS object literal line without backtracking regexes. */
function parseKvEntry(rawLine) {
  const colon = rawLine.indexOf(":");
  if (colon === -1) return null;
  const key = rawLine.slice(0, colon).trim().replace(/^["']|["']$/g, "");
  const valPart = rawLine.slice(colon + 1).trim().replace(/,$/, "").trim();
  if (valPart.length < 2) return null;
  const quote = valPart[0];
  if ((quote !== '"' && quote !== "'") || valPart[valPart.length - 1] !== quote) return null;
  return key ? [key, valPart.slice(1, -1)] : null;
}

/** Parse string key/value pairs from an exported `const <name> = { ... }` block in TS source. */
export function parseConstObject(source, constName) {
  const marker = `export const ${constName}`;
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`Missing exported object: ${constName}`);
  const open = source.indexOf("{", start);
  const close = source.indexOf("} as const", open);
  if (open === -1 || close === -1) throw new Error(`Missing exported object: ${constName}`);
  const body = source.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = {};
  for (const line of body.split(/\r?\n/)) {
    const clean = line.replace(/\/\/[^\n]*/, "").trim();
    const pair = parseKvEntry(clean);
    if (pair) out[pair[0]] = pair[1];
  }
  return out;
}

/** Extract Input and Button control heights (in px) from `mantine.ts`. */
export function parseControlHeights(themeSource) {
  const readOwner = (owner) => {
    const ownerPos = themeSource.indexOf(`${owner}:`);
    const heightsPos = ownerPos === -1 ? -1 : themeSource.indexOf("const heights", ownerPos);
    const open = heightsPos === -1 ? -1 : themeSource.indexOf("{", heightsPos);
    const close = open === -1 ? -1 : themeSource.indexOf("};", open);
    if (open === -1 || close === -1) throw new Error(`Missing ${owner} heights in mantine.ts`);
    const out = {};
    for (const part of themeSource.slice(open + 1, close).split(",")) {
      const pair = parseKvEntry(part.trim());
      if (pair?.[1].endsWith("px")) {
        const num = Number.parseInt(pair[1].slice(0, -2), 10);
        if (!Number.isNaN(num)) out[pair[0]] = num;
      }
    }
    return out;
  };
  return { input: { ...MANTINE_INPUT_HEIGHTS, ...readOwner("Input") }, button: readOwner("Button") };
}

/** Render a documented Rust struct with documented public fields. */
function emitStruct(doc, name, fields) {
  const rows = fields.map(([field, ty, fdoc]) => `    /// ${fdoc}\n    pub ${field}: ${ty},`);
  return `/// ${doc}\n#[derive(Debug, Clone, Copy, PartialEq)]\npub struct ${name} {\n${rows.join("\n")}\n}`;
}

/** Render a documented Rust struct-returning method. */
function emitBuilder(sig, structName, doc, entries) {
  const rows = entries.map(([field, expr]) => `            ${field}: ${expr},`);
  return `    /// ${doc}\n    #[must_use]\n    pub fn ${sig} {\n        ${structName} {\n${rows.join("\n")}\n        }\n    }`;
}

/** Render a documented struct paired with its `impl` block. */
function emitType(doc, name, fields, methods) {
  return `${emitStruct(doc, name, fields)}\n\nimpl ${name} {\n${methods.join("\n\n")}\n}`;
}

/** Generate the full `cargo fmt`-clean GPUI Rust token module from design-system sources. */
export function tokensToGpui(spec, tokensSource, themeSource) {
  const { paletteLight, paletteDark, emergency } = parseSpec(spec);
  for (const [k, hex] of Object.entries(parseConstObject(tokensSource, "emergencyCodes"))) {
    if ((emergency.get(k) ?? "").toLowerCase() !== hex.toLowerCase()) throw new Error(`Emergency code mismatch for ${k}`);
  }
  const heights = parseControlHeights(themeSource);
  const spacingEntries = [
    ...Object.entries(parseConstObject(tokensSource, "space")).map(([k, v]) => [`space_${toSnakeCase(k)}`, formatPx(v), `Carbon spacing \`${k}\`.`]),
    ...Object.entries(parseConstObject(tokensSource, "radius")).map(([k, v]) => [`radius_${toSnakeCase(k)}`, formatPx(v), `Carbon corner radius \`${k}\`.`]),
    ...Object.entries(BREAKPOINTS).map(([k, v]) => [`breakpoint_${k}`, formatPx(v), `Responsive breakpoint \`${k}\`.`]),
  ];
  const heightEntries = [
    ...SIZES.map((s) => [`input_${s}`, formatPx(heights.input[s]), `Input height \`${s}\`.`]),
    ...SIZES.map((s) => [`button_${s}`, formatPx(heights.button[s]), `Button height \`${s}\`.`]),
  ];
  const bundle = (m) => [["palette", `MbPalette::${m}()`], ["emergency", "MbEmergencyCodes::fixed()"], ["spacing", "MbSpacing::standard()"], ["heights", "MbControlHeights::standard()"]];
  return `${[
    "//! Generated MedBrains GPUI design tokens.\n//!\n//! GENERATED by `@medbrains/react-to-gpui` (`tokens-to-gpui.mjs`) from\n//! `packages/design-system/src/theme/{figma-varspec.json,tokens.ts,mantine.ts}`.\n//! Do not edit by hand; change the design-system sources and regenerate.",
    "use gpui::{Hsla, Pixels, px, rgb, rgba};",
    "/// Convert a 24-bit `0xRR_GG_BB` colour literal into GPUI `Hsla`.\n#[inline]\nfn hex_rgb(hex: u32) -> Hsla {\n    Hsla::from(rgb(hex))\n}",
    "/// Convert a 32-bit `0xRR_GG_BB_AA` colour literal into GPUI `Hsla`.\n#[inline]\nfn hex_rgba(hex: u32) -> Hsla {\n    Hsla::from(rgba(hex))\n}",
    emitType("Themeable semantic colour palette for light and dark schemes.", "MbPalette",
      [...paletteLight.keys()].map((k) => [k, "Hsla", `Semantic colour role \`${k}\`.`]), [
        emitBuilder("light() -> Self", "Self", "Construct the locked MedBrains light colour palette.", [...paletteLight.entries()].map(([k, v]) => [k, formatColorCall(v)])),
        emitBuilder("dark() -> Self", "Self", "Construct the locked MedBrains dark colour palette (neutral greys, never navy).", [...paletteDark.entries()].map(([k, v]) => [k, formatColorCall(v)])),
        emitBuilder("theme_color_slots(&self) -> MbThemeColorSlots", "MbThemeColorSlots", "Map this palette onto `gpui-component` `ThemeColor` slots without raw hex literals.", THEME_SLOTS.map(([slot, src]) => [slot, `self.${src}`])),
      ]),
    emitStruct("`gpui-component` `ThemeColor`-aligned colour slots derived from [`MbPalette`].", "MbThemeColorSlots",
      THEME_SLOTS.map(([slot, src]) => [slot, "Hsla", `\`gpui-component\` ThemeColor \`${slot}\` mapped from \`${src}\`.`])),
    emitType("Patient-safety emergency code colours (fixed across light and dark schemes).", "MbEmergencyCodes",
      [...emergency.keys()].map((k) => [k, "Hsla", `Fixed emergency code \`${k}\` (non-themeable).`]),
      [emitBuilder("fixed() -> Self", "Self", "Construct the fixed, non-themeable emergency code palette.", [...emergency.entries()].map(([k, v]) => [k, formatColorCall(v)]))]),
    emitType("Carbon spacing, sharp corner radii, and responsive breakpoints.", "MbSpacing", spacingEntries.map(([k, , d]) => [k, "Pixels", d]),
      [emitBuilder("standard() -> Self", "Self", "Construct the MedBrains Carbon spacing, radius, and breakpoint scale.", spacingEntries.map(([k, e]) => [k, e]))]),
    emitType("Carbon input and button control heights across size tiers.", "MbControlHeights", heightEntries.map(([k, , d]) => [k, "Pixels", d]),
      [emitBuilder("standard() -> Self", "Self", "Construct the standard MedBrains input and button heights.", heightEntries.map(([k, e]) => [k, e]))]),
    emitType("Complete MedBrains GPUI design token bundle.", "MbThemeTokens", [
      ["palette", "MbPalette", "Active light or dark semantic colour palette."],
      ["emergency", "MbEmergencyCodes", "Fixed patient-safety emergency code colours."],
      ["spacing", "MbSpacing", "Carbon spacing, radii, and responsive breakpoints."],
      ["heights", "MbControlHeights", "Input and button control heights."],
    ], [
      emitBuilder("light() -> Self", "Self", "Construct the light-mode MedBrains GPUI token bundle.", bundle("light")),
      emitBuilder("dark() -> Self", "Self", "Construct the dark-mode MedBrains GPUI token bundle (locked default).", bundle("dark")),
      "    /// Construct the token bundle for the requested scheme (`true` for dark, `false` for light).\n    #[must_use]\n    pub fn for_scheme(dark: bool) -> Self {\n        if dark { Self::dark() } else { Self::light() }\n    }",
    ]),
    "impl Default for MbThemeTokens {\n    /// Return the locked dark-mode default token bundle.\n    fn default() -> Self {\n        Self::dark()\n    }\n}",
    "/// Short alias matching `MbTokens` naming across MedBrains desktop crates.\npub type MbTokens = MbThemeTokens;",
    "/// Short alias matching `EmergencyCodes` naming across MedBrains desktop crates.\npub type EmergencyCodes = MbEmergencyCodes;",
  ].join("\n\n")}\n`;
}

/** Parse CLI arguments for `tokens-to-gpui`. */
function parseCliArgs(argv) {
  const opts = { spec: path.join(THEME_DIR, "figma-varspec.json"), tokens: path.join(THEME_DIR, "tokens.ts"), theme: path.join(THEME_DIR, "mantine.ts"), out: null, check: null, stdout: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--stdout") opts.stdout = true;
    else if (["--spec", "--tokens", "--theme", "--out", "--check"].includes(argv[i])) {
      if (!argv[i + 1]) throw new Error(`Missing value for ${argv[i]}`);
      opts[argv[i].slice(2)] = argv[++i];
    } else throw new Error(`Unknown flag: ${argv[i]}`);
  }
  return opts;
}

/** Run the `tokens-to-gpui` CLI and return a POSIX exit status. */
export function main(argv) {
  const opts = parseCliArgs(argv);
  const generated = tokensToGpui(JSON.parse(fs.readFileSync(opts.spec, "utf8")), fs.readFileSync(opts.tokens, "utf8"), fs.readFileSync(opts.theme, "utf8"));
  if (opts.check) {
    if (fs.existsSync(opts.check) && fs.readFileSync(opts.check, "utf8") === generated) return 0;
    process.stderr.write(`tokens-to-gpui: ${opts.check} is missing or out of date; regenerate with --out.\n`);
    return 1;
  }
  if (opts.out) {
    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, generated, "utf8");
  } else process.stdout.write(generated);
  return 0;
}

/** Return true when invoked directly as a CLI, resolving symlinks (e.g. macOS `/tmp`). */
const isDirectRun = () => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } };

if (isDirectRun()) {
  try { process.exitCode = main(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`tokens-to-gpui: ${err.message}\n`); process.exitCode = 1; }
}
