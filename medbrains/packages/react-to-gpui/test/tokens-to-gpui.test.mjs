import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { main, tokensToGpui } from "../bin/tokens-to-gpui.mjs";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(PKG_DIR, "bin/tokens-to-gpui.mjs");
const THEME_DIR = path.resolve(PKG_DIR, "../design-system/src/theme");

/** Load the real MedBrains design-system inputs and generate the GPUI Rust module. */
function generateFromRepo() {
  return tokensToGpui(
    JSON.parse(fs.readFileSync(path.join(THEME_DIR, "figma-varspec.json"), "utf8")),
    fs.readFileSync(path.join(THEME_DIR, "tokens.ts"), "utf8"),
    fs.readFileSync(path.join(THEME_DIR, "mantine.ts"), "utf8"),
  );
}

test("emits light, dark neutral-grey (never navy), and fixed emergency tokens", () => {
  const rust = generateFromRepo();
  for (const snippet of [
    "use gpui::{Hsla, Pixels, px, rgb, rgba};",
    "pub struct MbThemeTokens", "pub struct MbPalette", "pub struct MbEmergencyCodes",
    "pub struct MbSpacing", "pub struct MbControlHeights", "pub struct MbThemeColorSlots",
    "surface: hex_rgb(0xf3_f5_f9)", "surface_container_lowest: hex_rgb(0xff_ff_ff)",
    "primary: hex_rgb(0x0f_62_fe)", "pulse: hex_rgb(0x42_be_65)", "tertiary_brand: hex_rgb(0x85_1b_7f)",
    "surface: hex_rgb(0x11_13_15)", "surface_container_low: hex_rgb(0x17_19_1c)",
    "surface_container: hex_rgb(0x1c_1f_23)", "surface_container_high: hex_rgb(0x24_27_2c)",
    "blue: hex_rgb(0x1e_63_b8)", "red: hex_rgb(0xc8_10_2e)", "pink: hex_rgb(0xe2_4c_94)",
    "black: hex_rgb(0x0a_0a_0a)", "yellow: hex_rgb(0xe6_b4_22)", "orange: hex_rgb(0xe8_6a_1f)",
  ]) {
    assert.ok(rust.includes(snippet), `missing token snippet: ${snippet}`);
  }
  for (const navy of ["0x0a_16_30", "0x0f_1f_42", "0x07_10_27"]) assert.ok(!rust.includes(navy), `unexpected navy ${navy}`);
  assert.doesNotMatch(rust, /#[0-9a-f]{6}/i, "raw hex string must not appear in generated Rust");
});

test("emits Carbon sharp 0.0 radii, 8px spacing grid, and control heights", () => {
  const rust = generateFromRepo();
  for (const r of ["none", "xs", "sm", "md", "lg", "xl", "2xl", "3xl"]) assert.ok(rust.includes(`radius_${r}: px(0.0),`), `expected sharp radius_${r}`);
  for (const dim of ["radius_full: px(9999.0),", "space_2xs: px(8.0),", "space_md: px(16.0),", "input_md: px(40.0),", "button_xl: px(64.0),"]) {
    assert.ok(rust.includes(dim), `missing scale token: ${dim}`);
  }
});

test("documents every emitted Rust struct, field, type alias, and function with ///", () => {
  const lines = generateFromRepo().split("\n");
  const itemRe = /^\s*(?:pub\s+(?:struct|fn|type|\w+\s*:)|fn\s+\w+)/;
  for (let i = 0; i < lines.length; i += 1) {
    if (!itemRe.test(lines[i])) continue;
    let prev = i - 1;
    while (prev >= 0 && /^\s*#\[/.test(lines[prev])) prev -= 1;
    assert.match(lines[prev] ?? "", /^\s*\/\/\//, `missing /// doc above line ${i + 1}: ${lines[i]}`);
  }
});

test("maps every css-vars.json entry to a real MbPalette or MbEmergencyCodes field", () => {
  const rust = generateFromRepo();
  const { vars } = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "src/css-vars.json"), "utf8"));
  assert.ok(Object.keys(vars).length >= 60, "expected full --mb-* and --code-* coverage");
  for (const [cssVar, target] of Object.entries(vars)) {
    const [bucket, field] = target.split(".");
    assert.ok(bucket === "palette" || bucket === "emergency", `bad bucket for ${cssVar}: ${target}`);
    assert.ok(rust.includes(`pub ${field}: Hsla,`), `missing Rust field ${target} for ${cssVar}`);
  }
});

test("is deterministic and enforces --out / --check exit codes", () => {
  const first = generateFromRepo();
  assert.equal(first, generateFromRepo());
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tokens-to-gpui-"));
  const outFile = path.join(tmpDir, "tokens.generated.rs");
  try {
    assert.equal(main(["--out", outFile]), 0);
    assert.equal(main(["--check", outFile]), 0);
    assert.equal(execFileSync(process.execPath, [BIN, "--stdout"], { encoding: "utf8" }), first);
    fs.writeFileSync(outFile, `${first}\n// drift\n`, "utf8");
    assert.equal(main(["--check", outFile]), 1);
    assert.equal(main(["--check", path.join(tmpDir, "missing.rs")]), 1);
  } finally { fs.rmSync(tmpDir, { recursive: true, force: true }); }
});
