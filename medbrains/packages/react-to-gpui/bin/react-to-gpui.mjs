#!/usr/bin/env node
/**
 * CLI converting a React/Mantine `.tsx` file into a `rustfmt`-valid GPUI Rust view.
 * Usage: `node packages/react-to-gpui/bin/react-to-gpui.mjs <input.tsx> [--out <out.rs>] [--report]`
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { convertTsxToGpui } from "../src/convert.mjs";

/** Parse CLI flags for `react-to-gpui` and execute conversion, returning a POSIX exit code. */
export function main(argv) {
  const opts = { input: null, out: null, report: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--report") opts.report = true;
    else if (argv[i] === "--out") { if (!argv[i + 1]) throw new Error("Missing value for --out"); opts.out = argv[++i]; }
    else if (argv[i].startsWith("--")) throw new Error(`Unknown flag: ${argv[i]}`);
    else if (!opts.input) opts.input = argv[i];
    else throw new Error(`Unexpected positional argument: ${argv[i]}`);
  }
  if (!opts.input) throw new Error("Usage: react-to-gpui <input.tsx> [--out <out.rs>] [--report]");
  const inputPath = path.resolve(opts.input);
  const { rust, report } = convertTsxToGpui(fs.readFileSync(inputPath, "utf8"), { filePath: inputPath });
  if (opts.out) { fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true }); fs.writeFileSync(opts.out, rust, "utf8"); }
  if (opts.report) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else if (!opts.out) process.stdout.write(rust);
  return 0;
}

/** Return true when invoked directly as a CLI, resolving symlinks (e.g. macOS `/tmp`). */
const isDirectRun = () => { try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url); } };

if (isDirectRun()) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (err) { process.stderr.write(`react-to-gpui: ${err.message}\n`); process.exitCode = 1; }
}
