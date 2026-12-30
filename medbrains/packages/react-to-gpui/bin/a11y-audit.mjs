#!/usr/bin/env node
/**
 * Static WCAG 2.2 AA / AccessKit hygiene auditor for generated GPUI `.rs` views.
 * Checks icon-only Buttons, FocusHandle/.track_focus, ClinicalAlert LiveRegion, and raw hex.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_FILES = 2_000;
const INTERACTIVE_RE = /\b(?:Button::new|Input::new|NumberInput::new|Select::new|Checkbox::new|Switch::new|Slider::new|TabBar::new|Dialog::new)\b|\.on_click\s*\(/;
const RAW_HEX_RE = /(?<![0-9a-zA-Z_])0x(?:[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?|[0-9a-fA-F]{2}_[0-9a-fA-F]{2}_[0-9a-fA-F]{2}(?:_[0-9a-fA-F]{2})?)\b/;
const ARIA_CAMEL_IDENT_RE = /^[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/;
const ARIA_SNAKE_IDENT_RE = /^[a-z][a-z0-9]*_[a-z0-9_]+$/;
const ARIA_DOTTED_RE = /^[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$.]*$/;
const ARIA_CALL_RE = /^(?:[A-Za-z_]\w*\.)?t\s*\(/;

/** Return true if an `.aria_label("...")` literal looks like a leaked JS identifier or expression. */
function isPlaceholderAriaLabel(lit) {
  const s = lit.trim();
  if (!s) return true;
  if (ARIA_CAMEL_IDENT_RE.test(s) || ARIA_SNAKE_IDENT_RE.test(s) || ARIA_DOTTED_RE.test(s) || ARIA_CALL_RE.test(s)) return true;
  return s.includes("=>") || /\?\s*["']/.test(s);
}

/** Audit one GPUI Rust source string and return all WCAG 2.2 AA / AccessKit violations. */
export function auditRustSource(source, filePath = "<memory>") {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/[^\n]*/g, "");
  const violations = [];
  const add = (line, rule, message) => violations.push({ file: filePath, line, rule, message });
  const lineAt = (idx) => code.slice(0, idx).split("\n").length;
  for (const m of code.matchAll(/\bButton::new\s*\(/g)) {
    let [depth, i] = [0, m.index];
    for (; i < code.length && i < m.index + 400; i += 1) {
      if (code[i] === "(") depth += 1;
      else if (code[i] === ")") { if (depth === 0) break; depth -= 1; }
      else if (depth === 0 && ";,}".includes(code[i])) break;
    }
    const ch = code.slice(m.index, i);
    if ((/\.icon\s*\(/.test(ch) || /\bMbIcon::/.test(ch)) && !/\.label\s*\(/.test(ch) && !/\.aria_label\s*\(/.test(ch)) add(lineAt(m.index), "icon-button-missing-aria-label", "Icon-only Button::new(...) must declare .aria_label(...).");
  }
  for (const m of code.matchAll(/\.aria_label\s*\(\s*(?:"((?:\\.|[^"\\])*)"|([^)\s]+))\s*\)/g)) {
    const [lit, rawArg] = [m[1], m[2]];
    if (lit !== undefined && isPlaceholderAriaLabel(lit)) {
      add(lineAt(m.index), "aria-label-identifier-placeholder", `Suspicious placeholder in .aria_label("${lit}") — bind a real label instead of a JS identifier/expression.`);
    } else if (rawArg !== undefined && ARIA_CAMEL_IDENT_RE.test(rawArg)) {
      add(lineAt(m.index), "aria-label-identifier-placeholder", `Unquoted JS identifier placeholder in .aria_label(${rawArg}) — bind a real Rust label.`);
    }
  }
  if (/\bimpl\s+Render\s+for\b/.test(code) && INTERACTIVE_RE.test(code)) {
    if (!/\bFocusHandle\b/.test(code)) add(1, "missing-focus-handle", "Interactive Render view must hold a FocusHandle.");
    if (!/\.track_focus\s*\(/.test(code)) add(1, "missing-track-focus", "Interactive Render view must attach .track_focus(...).");
  }
  if (/\bClinicalAlert\b/.test(code) && !/\bLiveRegion\b/.test(code)) add(lineAt(code.search(/\bClinicalAlert\b/)), "clinical-alert-missing-live-region", "ClinicalAlert hard-stop must wire a LiveRegion announcement.");
  if (path.basename(filePath) !== "tokens.generated.rs") {
    code.split("\n").forEach((line, idx) => { const hm = RAW_HEX_RE.exec(line); if (hm) add(idx + 1, "raw-hex-color", `Raw hex literal ${hm[0]} disallowed outside tokens.generated.rs.`); });
  }
  return violations;
}

/** Audit a `.rs` file or directory tree (bounded by `MAX_FILES`) and return scan summary. */
export function auditPath(targetPath) {
  const abs = path.resolve(targetPath);
  const files = fs.statSync(abs).isFile() ? [abs] : [];
  for (const stack = files.length ? [] : [abs]; stack.length > 0 && files.length < MAX_FILES; ) {
    const dir = stack.pop();
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.name === "target" || ent.name === "node_modules") continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) stack.push(full); else if (ent.isFile() && ent.name.endsWith(".rs")) files.push(full);
    }
  }
  return { filesScanned: files.length, violations: files.flatMap((file) => auditRustSource(fs.readFileSync(file, "utf8"), file)) };
}

/** Execute the `a11y-audit` CLI (`a11y-audit <path...> [--strict]`) and return a POSIX exit code. */
export function main(argv) {
  const [targets, strict] = [argv.filter((a) => !a.startsWith("--")), argv.includes("--strict")];
  for (const arg of argv) if (arg.startsWith("--") && arg !== "--strict") throw new Error(`Unknown flag: ${arg}`);
  if (!targets.length) throw new Error("Usage: a11y-audit <file-or-dir...> [--strict]");
  const results = targets.map(auditPath);
  const summary = { filesScanned: results.reduce((s, r) => s + r.filesScanned, 0), violations: results.flatMap((r) => r.violations) };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return strict && summary.violations.length > 0 ? 1 : 0;
}

/** Return true when invoked directly as a CLI, resolving symlinks (e.g. macOS `/tmp`). */
const isDirectRun = () => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } };

if (isDirectRun()) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) { process.stderr.write(`a11y-audit: ${err.message}\n`); process.exitCode = 1; }
}
