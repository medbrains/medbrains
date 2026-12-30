import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { auditRustSource } from "../bin/a11y-audit.mjs";
import { emitAppShellRust, parseBricksRs, parseParityManifest, parseScreensRs } from "../bin/app-shell.mjs";
import { convertTsxToGpui } from "../src/convert.mjs";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT_DIR = path.resolve(PKG_DIR, "../..");
const BIN = (name) => path.join(PKG_DIR, "bin", name);

/** Run `rustfmt --edition 2024 --check` on a Rust source string and fail loudly on any diff. */
function assertRustfmt(rust, label) {
  const res = spawnSync("rustfmt", ["--edition", "2024", "--check"], { input: rust, encoding: "utf8" });
  assert.equal(res.status, 0, `${label} failed rustfmt:\n${res.stdout}\n${res.stderr}`);
}

test("convertTsxToGpui converts clinical TSX fixture + SCSS into rustfmt-clean, a11y-clean GPUI Rust", () => {
  const tsx = `import { IconPrinter } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { Badge, ClinicalAlert, IconButton, Input, Modal, PermissionGate, Select, Stack, Table } from "@/components/ui";
import { printHtmlDocument } from "@/lib/print";
import classes from "./ward.module.scss";
export function WardSummaryPage() {
  const q = useQuery({ queryKey: ["ward"] });
  const onPrint = () => printHtmlDocument("<h1>Ward</h1>");
  return (<Stack className={classes.card}><ClinicalAlert tone="code-red" title="Allergy" /><PermissionGate permission="ipd.admissions.view"><Badge tone="danger">Critical</Badge><Input name="uhidSearch" /><Select name="wardId" /><Table id="vitals" /><IconButton icon={<IconPrinter />} aria-label="Print summary" onClick={onPrint} /></PermissionGate><Modal opened={false} title="Confirm" /></Stack>);
}`;
  const scss = ".card { display: flex; flex-direction: column; gap: var(--mb-space-md); background: var(--mb-surface); }";
  const { rust, report } = convertTsxToGpui(tsx, { scssSource: scss });
  assertRustfmt(rust, "WardSummaryPageView");
  assert.equal(report.component, "WardSummaryPageView");
  for (const s of ["pub struct WardSummaryPageView", "uhid_search_input: Entity<InputState>", "ward_id_select: Entity<SelectState>", "vitals_table: Entity<TableState>", "// rust: useQuery ->", "// rust: printHtmlDocument ->", "MbIcon::Printer", "gpui_component::dialog::Dialog", "gpui_component::tag::Tag", 'Some(true) => "Allow"', 'Some(false) => "Deny"', 'None => "Unknown"', "LiveRegion::Assertive", ".bg(tokens.palette.surface)"]) assert.ok(rust.includes(s), `missing: ${s}`);
  for (const bad of ["open_sheet", "gpui_component::badge::Badge", ".unwrap()", ".expect("]) assert.ok(!rust.includes(bad), `forbidden: ${bad}`);
  assert.deepEqual(auditRustSource(rust, "ward_summary_view.rs"), []);
});

test("convertTsxToGpui emits hierarchical JSX trees, handles dynamic aria-label bindings, and emits 3-state authz guard for authz hooks", () => {
  const tsx = `import { IconHeartbeat, IconPrinter } from "@tabler/icons-react";
import { Group, Stack, Text, TextInput, Title } from "@mantine/core";
import { Alert, Button, Crab, IconButton } from "@/components/ui";
import { useRequirePermission } from "@/hooks/useRequirePermission";
export function TriageDeskPage() {
  useRequirePermission("opd.queue.manage");
  const actionLabel = "Record vitals";
  return (
    <Stack>
      <Group>
        <Crab />
        <Title order={1}>Triage desk</Title>
        <Text>Scan appointment slip</Text>
      </Group>
      <TextInput placeholder={t("opd.queue.scanAppointmentCode")} />
      <Alert tone="warning" title="Queue busy" />
      <Group>
        <Button>Call next</Button>
        <IconButton icon={<IconHeartbeat />} aria-label={actionLabel} />
        <IconButton icon={<IconPrinter />} aria-label="Print slip" />
      </Group>
    </Stack>
  );
}`;
  const { rust } = convertTsxToGpui(tsx);
  assertRustfmt(rust, "TriageDeskPageView");
  assert.deepEqual(auditRustSource(rust, "triage_desk_view.rs"), []);
  for (const s of [
    "v_flex()",
    "h_flex()",
    "Crab::new()",
    'div().font_semibold().child("Triage desk")',
    'Button::new("btn_1").label("Call next")',
    'Alert::new("alert_1", "Queue busy")',
    "scan_appointment_code_input: Entity<InputState>",
    "// rust: useRequirePermission ->",
    'Some(true) => "Allow"',
    'Some(false) => "Deny"',
    'None => "Unknown"',
    "// rust: bind aria_label from actionLabel",
    'Button::new("icon_btn_2").aria_label("Print slip")',
  ]) {
    assert.ok(rust.includes(s), `missing: ${s}`);
  }
  assert.ok(!rust.includes('.aria_label("actionLabel")'), "must not emit JS identifier as literal aria_label");
});

test("react-to-gpui CLI converts 7 pilot MedBrains web screens with 100% rustfmt, a11y --strict, and non-empty render", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-rtg-"));
  const pilots = [
    ["apps/web/src/pages/token-board.tsx", "useRequirePermission", "Select"],
    ["apps/web/src/pages/token-console.tsx", "useHasPermission", "DataTable"],
    ["apps/web/src/pages/opd/page-inner.tsx", "useProtectedFieldAccess", "TextInput"],
    ["apps/web/src/pages/opd/consultation.tsx", "useHasPermission", "Select"],
    ["apps/web/src/pages/login.tsx", "useQuery", "Loader"],
    ["apps/web/src/pages/launcher.tsx", null, "Skeleton"],
    ["apps/web/src/pages/kiosk/self-checkin.tsx", "useMutation", "TextInput"],
    ["apps/web/src/pages/opd.tsx", "useMutation", "Badge"],
    ["apps/web/src/pages/patients.tsx", "useQuery", "DataTable"],
  ];
  try {
    for (const [page, hook, comp] of pilots) {
      const outFile = path.join(tmp, `${page.replace(/[^a-zA-Z0-9]+/g, "_")}.rs`);
      const report = JSON.parse(execFileSync(process.execPath, [BIN("react-to-gpui.mjs"), path.join(ROOT_DIR, page), "--out", outFile, "--report"], { encoding: "utf8" }));
      const rust = fs.readFileSync(outFile, "utf8");
      assertRustfmt(rust, page);
      assert.ok(rust.includes(".child("), `empty render() body for ${page}`);
      if (hook) assert.ok(report.hooks.some((h) => h.hook === hook), `missing hook ${hook} in ${page}`);
      assert.ok(report.mappedComponents.some((c) => c.component === comp), `missing mapped ${comp} in ${page}`);
      assert.equal(spawnSync(process.execPath, [BIN("a11y-audit.mjs"), outFile, "--strict"], { encoding: "utf8" }).status, 0, `a11y failed for ${page}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("all 4 CLI binaries execute main() when invoked through symlinks (macOS /tmp and node_modules/.bin)", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-sym-"));
  try {
    const linkOf = (name) => {
      const link = path.join(tmp, `link-${name}`);
      fs.symlinkSync(BIN(name), link);
      return link;
    };
    const tokensOut = execFileSync(process.execPath, [linkOf("tokens-to-gpui.mjs"), "--stdout"], { encoding: "utf8" });
    assert.ok(tokensOut.includes("pub struct MbThemeTokens"));
    const shellOut = execFileSync(process.execPath, [linkOf("app-shell.mjs"), "--stdout"], { encoding: "utf8" });
    assert.ok(shellOut.includes("pub const SHELL_SCREENS"));
    const rsOut = path.join(tmp, "kiosk.rs");
    execFileSync(process.execPath, [linkOf("react-to-gpui.mjs"), path.join(ROOT_DIR, "apps/web/src/pages/kiosk/self-checkin.tsx"), "--out", rsOut], { encoding: "utf8" });
    assert.ok(fs.existsSync(rsOut));
    const auditOut = JSON.parse(execFileSync(process.execPath, [linkOf("a11y-audit.mjs"), rsOut, "--strict"], { encoding: "utf8" }));
    assert.equal(auditOut.filesScanned, 1);
    assert.deepEqual(auditOut.violations, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("app-shell CLI reads canonical 131 screens, 26 bricks, and parity manifest routes, passing --check, rustfmt, and match_route", () => {
  const screens = parseScreensRs(fs.readFileSync(path.join(ROOT_DIR, "crates/medbrains-core/src/access/screens.rs"), "utf8"));
  const bricks = parseBricksRs(fs.readFileSync(path.join(ROOT_DIR, "crates/medbrains-core/src/bricks.rs"), "utf8"));
  assert.equal(screens.length, 131);
  assert.equal(bricks.length, 26);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-shell-"));
  try {
    const outFile = path.join(tmp, "app_shell.generated.rs");
    const repoManifest = path.join(ROOT_DIR, "docs/desktop-parity-manifest.json");
    const extraRoutes = [
      ...screens.map((s) => ({ path: s.route, brick: s.brick })),
      { path: "/patients/register", brick: "registration" },
      { path: "/patients/:id", brick: "registration" },
      { path: "/patients/:id/edit", brick: "registration" },
      { path: "/opd/encounters/:encounterId", brick: "opd" },
      { path: "/opd/queue/:queueEntryId/vitals", brick: "opd" },
      { path: "/login", brick: null },
      { path: "/demo/dicom/*", brick: null },
    ];
    const manifestPath = fs.existsSync(repoManifest) ? repoManifest : path.join(tmp, "manifest.json");
    if (manifestPath !== repoManifest) fs.writeFileSync(manifestPath, JSON.stringify({ schema_version: 1, screens: extraRoutes }), "utf8");
    const parsedRoutes = parseParityManifest(fs.readFileSync(manifestPath, "utf8"), screens);
    if (manifestPath === repoManifest) assert.equal(parsedRoutes.length, 208);
    else assert.equal(parsedRoutes.length, screens.length + 7);
    execFileSync(process.execPath, [BIN("app-shell.mjs"), "--manifest", manifestPath, "--out", outFile]);
    assert.equal(spawnSync(process.execPath, [BIN("app-shell.mjs"), "--manifest", manifestPath, "--check", outFile]).status, 0);
    const rust = fs.readFileSync(outFile, "utf8");
    assertRustfmt(rust, "app_shell.generated.rs");
    for (const s of [
      "pub struct ShellScreen", "pub const SHELL_SCREENS: &[ShellScreen]", "pub const SHELL_BRICKS: &[ShellBrick]",
      "pub struct ShellRoute", "pub const ALL_WEB_ROUTES: &[ShellRoute]", "pub fn screens_for_bricks(",
      "pub fn routes_for_bricks(", "pub fn match_route(", 'path: "/patients/:id"', 'path: "/opd/encounters/:encounterId"',
    ]) assert.ok(rust.includes(s), `missing: ${s}`);
    assert.equal(emitAppShellRust(screens, bricks, parsedRoutes), rust);
    if (spawnSync("rustc", ["--version"], { encoding: "utf8" }).status === 0) {
      const testRs = path.join(tmp, "shell_test.rs");
      const testBin = path.join(tmp, "shell_test");
      fs.writeFileSync(testRs, `${rust}\n#[test]\nfn route_matching_works() {\n    assert_eq!(ALL_WEB_ROUTES.len(), ${parsedRoutes.length});\n    assert_eq!(match_route("/patients/register").map(|r| r.path), Some("/patients/register"));\n    assert_eq!(match_route("/patients/123").map(|r| r.path), Some("/patients/:id"));\n    assert_eq!(match_route("/patients/123/edit").map(|r| r.path), Some("/patients/:id/edit"));\n    assert_eq!(match_route("/opd/encounters/abc?tab=notes").map(|r| r.path), Some("/opd/encounters/:encounterId"));\n    assert_eq!(match_route("/opd/queue/q1/vitals").map(|r| r.path), Some("/opd/queue/:queueEntryId/vitals"));\n    assert_eq!(match_route("/demo/dicom/study/1").map(|r| r.path), Some("/demo/dicom/*"));\n    assert!(match_route("/unknown/path").is_none());\n    let pilot = routes_for_bricks(&["registration", "opd"]);\n    assert!(pilot.iter().any(|r| r.path == "/patients/:id"));\n    assert!(pilot.iter().any(|r| r.path == "/login"));\n    assert!(!pilot.iter().any(|r| r.path == "/pharmacy"));\n}\n`, "utf8");
      const comp = spawnSync("rustc", ["--edition", "2024", "--test", testRs, "-o", testBin], { encoding: "utf8" });
      assert.equal(comp.status, 0, `rustc failed:\n${comp.stderr}`);
      const run = spawnSync(testBin, [], { encoding: "utf8" });
      assert.equal(run.status, 0, `rust test failed:\n${run.stdout}\n${run.stderr}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a11y-audit catches icon-only Button, placeholder aria_label, missing FocusHandle, ClinicalAlert without LiveRegion, and raw hex", () => {
  const bad = [
    "impl Render for Bad {",
    "  fn render(&mut self) {",
    "    let _ = rgb(0x111315);",
    '    let _ = Button::new("x").icon(MbIcon::Printer);',
    '    let _ = Button::new("y").aria_label("actionLabel");',
    '    let _ = Button::new("z").aria_label(actionLabel);',
    '    let _ = Button::new("w").aria_label("t(\\"nav.close\\")");',
    "    let _ = ClinicalAlert::new();",
    "  }",
    "}",
    "",
  ].join("\n");
  const violations = auditRustSource(bad, "bad_view.rs");
  const rules = new Set(violations.map((v) => v.rule));
  for (const r of ["icon-button-missing-aria-label", "aria-label-identifier-placeholder", "missing-focus-handle", "missing-track-focus", "clinical-alert-missing-live-region", "raw-hex-color"]) assert.ok(rules.has(r), `missing ${r}`);
  assert.equal(violations.filter((v) => v.rule === "aria-label-identifier-placeholder").length, 3);
  assert.deepEqual(auditRustSource('let _ = Button::new("ok").aria_label("Print summary");\nlet _ = Button::new("ok2").aria_label(action_label);\n', "ok_view.rs"), []);
  assert.deepEqual(auditRustSource("const X: u32 = 0x111315;\n", "tokens.generated.rs"), []);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-a11y-"));
  const badFile = path.join(tmp, "bad.rs");
  fs.writeFileSync(badFile, bad, "utf8");
  const res = spawnSync(process.execPath, [BIN("a11y-audit.mjs"), badFile, "--strict"], { encoding: "utf8" });
  assert.equal(res.status, 1);
  assert.ok(JSON.parse(res.stdout).violations.length >= 8);
  fs.rmSync(tmp, { recursive: true, force: true });
});
