import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { emitStyledChain, parseCssModule } from "../src/css-modules.mjs";
import { emitIconEnum, extractTablerImports, resolveTablerIcon } from "../src/icons.mjs";
import { collectHoistedState, emitHoistedView } from "../src/state-hoist.mjs";

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const MAPPING = JSON.parse(fs.readFileSync(path.join(SRC_DIR, "mapping.json"), "utf8"));
const SEAM = "Box Stack Group Flex Center SimpleGrid Grid Grid.Col Affix Fragment Text Title Button UnstyledButton Anchor Link IconButton Input TextInput PasswordField NewPasswordField NumberField TextArea Textarea Select MultiSelect Checkbox Switch Slider Chip ChipGroup SegmentedControl OverflowTabBar Tabs Tabs.List Tabs.Tab Tabs.Panel Modal Alert Loader Skeleton Badge Table Table.Thead Table.Tbody Table.Tr Table.Th Table.Td DataTable Timeline Timeline.Item List List.Item Card Panel Divider Breadcrumb Tooltip ThemeIcon Image PermissionGate DateInput DatePickerInput Controller Navigate Suspense".split(" ");
const KIT = "ClinicalAlert FreshnessBanner WaitingOnBadge TileGroup TokenDashboard SignaturePad RichTextEditor FloorMap FloorMapTable Abbr AiLabel AiOrb AiThinkingLoader Crab ModuleBadge SignatureHero ShortcutLegendModal PageHeader QueryError OperationalSignal VitalsRecorder DoctorSearchSelect PatientContextBanner PrintDocumentIconMenu RecordAccessNotice ClinicalText PhiGuard OrderBasketWorkspace PatientFlowNavigator ClinicalEventProvider".split(" ");
const HOOKS = "useQuery useMutation useForm useNavigate useHotkeys toast printHtmlDocument useRequirePermission useHasPermission useHasAnyPermission useProtectedFieldAccess".split(" ");

test("mapping.json covers every MedBrains seam component, kit widget, and hook marker", () => {
  for (const name of SEAM) assert.ok(MAPPING.seam[name]?.gpui, `missing seam component: ${name}`);
  for (const name of KIT) assert.ok(MAPPING.kit[name]?.gpui?.startsWith("medbrains_gpui_kit::"), `missing kit widget: ${name}`);
  for (const name of HOOKS) assert.ok(MAPPING.hooks[name]?.gpui, `missing hook marker: ${name}`);
  assert.doesNotMatch(JSON.stringify(MAPPING), /#[0-9a-f]{6}/i, "mapping.json must not contain raw hex");
});

test("mapping.json enforces MedBrains UI and authz laws (Modal-only, Badge->Tag, 3-state PermissionGate)", () => {
  assert.equal(MAPPING.seam.Modal.gpui, "gpui_component::dialog::Dialog");
  assert.equal(MAPPING.seam.Modal.opener, "gpui_component::WindowExt::open_dialog");
  for (const e of [...Object.values(MAPPING.seam), ...Object.values(MAPPING.kit)]) {
    assert.ok(!String(e.gpui).includes("open_sheet") && !String(e.opener ?? "").includes("open_sheet"), "open_sheet forbidden");
  }
  assert.equal(MAPPING.seam.Badge.gpui, "gpui_component::tag::Tag");
  assert.notEqual(MAPPING.seam.Badge.gpui, "gpui_component::badge::Badge");
  assert.deepEqual(MAPPING.seam.PermissionGate.authzStates, ["Allow", "Deny", "Unknown"]);
  assert.equal(MAPPING.seam.PermissionGate.forbidCollapseUnknown, true);
});

test("collectHoistedState hoists all 8 GPUI stateful types, deduplicates snake_case names, and emits View::new", () => {
  const tree = {
    component: "Stack", props: { id: "patientForm" }, focusable: true, scrollable: true,
    children: [
      { component: "Input", props: { name: "patientName" } }, { component: "Input", props: { name: "patientName" } },
      { component: "PasswordField", props: { name: "type" } }, { component: "NumberField", props: { name: "ageYears" } },
      { component: "TextArea", props: { name: "clinicalNotes" } }, { component: "Select", props: { name: "wardId" } },
      { component: "MultiSelect", props: { name: "allergies" } }, { component: "DataTable", props: { id: "vitals" } },
    ],
  };
  const hoisted = collectHoistedState(tree);
  assert.deepEqual(hoisted.entries.map((e) => [e.field, e.rustType]), [
    ["patient_form_focus", "FocusHandle"], ["patient_form_scroll", "ScrollHandle"],
    ["patient_name_input", "Entity<InputState>"], ["patient_name_input_2", "Entity<InputState>"],
    ["type_field_input", "Entity<InputState>"], ["age_years_number", "Entity<NumberInput>"],
    ["clinical_notes_textarea", "Entity<TextareaState>"], ["ward_id_select", "Entity<SelectState>"],
    ["allergies_combobox", "Entity<ComboboxState>"], ["vitals_table", "Entity<TableState>"],
  ]);
  assert.deepEqual(collectHoistedState(tree), hoisted, "state hoisting must be deterministic");
  const view = emitHoistedView("PatientFormView", hoisted);
  for (const s of ["pub struct PatientFormView", "pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self", ".masked(true)", "ScrollHandle::new()", "cx.focus_handle()"]) {
    assert.ok(view.includes(s), `missing hoisted view snippet: ${s}`);
  }
});

test("collectHoistedState unwraps t() hints, caps bases to 24 chars on word boundary, hoists TextInput/Textarea, and wraps >100-col initializers", () => {
  const tree = {
    component: "Stack", props: { id: "queueFilters" }, focusable: true,
    children: [
      { component: "TextInput", props: { placeholder: 't("frontOffice.tokenConsole.searchPatientByNameOrUhid")' } },
      { component: "Textarea", props: { label: "t('opd.notes.clinicalAssessmentSummary')" } },
      { component: "Select", props: { label: "t(\"frontOffice.tokenConsole.departmentFilter\")" } },
      { component: "Select", props: { label: "start_a_consultation_room" } },
      { component: "DoctorSearchSelect", props: { id: "attendingDoctor" } },
    ],
  };
  const hoisted = collectHoistedState(tree);
  assert.deepEqual(hoisted.entries.map((e) => [e.field, e.rustType]), [
    ["queue_filters_focus", "FocusHandle"],
    ["search_patient_by_name_input", "Entity<InputState>"],
    ["clinical_assessment_textarea", "Entity<TextareaState>"],
    ["department_filter_select", "Entity<SelectState>"],
    ["start_a_consultation_select", "Entity<SelectState>"],
    ["attending_doctor_select", "Entity<SelectState>"],
  ]);
  const wrapped = hoisted.entries.find((e) => e.field === "start_a_consultation_select");
  assert.ok(wrapped.initializer.includes("cx\n                .new("), "long initializer should wrap for 100-col rustfmt");
  for (const line of emitHoistedView("QueueFiltersView", hoisted).split("\n")) {
    assert.ok(line.length <= 100, `line exceeds 100 cols (${line.length}): ${line}`);
  }
});

test("parseCssModule maps --mb-*/--code-* vars to GPUI Styled chains, blocks raw hex, and flags unsupported rules", () => {
  const scss = `// Card layout
    .patientCard { display: flex; flex-direction: column; gap: 16px; padding: var(--mb-space-md); background: var(--mb-surface); border: 1px solid var(--mb-border); border-radius: var(--mb-radius-none); color: var(--code-red); backdrop-filter: blur(8px); :global(.inner) { svg { width: 16px; } } }
    .badHex { background: #111315; }`;
  const rules = parseCssModule(scss);
  assert.equal(rules.patientCard.chain, ".flex().flex_col().gap(px(16.0)).p(tokens.spacing.space_md).bg(tokens.palette.surface).border_1().border_color(tokens.palette.outline_variant).rounded(tokens.spacing.radius_none).text_color(tokens.emergency.red)");
  assert.ok(rules.patientCard.todos.some((t) => t.includes("css-todo: backdrop-filter: blur(8px)")));
  assert.ok(rules.patientCard.todos.some((t) => t.includes("css-todo: nested rule :global(.inner)")));
  assert.equal(rules.badHex.chain, "");
  assert.ok(rules.badHex.todos[0].includes("raw colour disallowed"));
  assert.doesNotMatch(rules.patientCard.chain + rules.badHex.chain, /#[0-9a-f]{3,8}/i);
  assert.ok(emitStyledChain(rules.patientCard).includes(".bg(tokens.palette.surface)"));
});

test("parseCssModule supports expanded --mb-* tokens, border-bottom/border:none, white-space:nowrap, and min-height:100vh", () => {
  const scss = `
    .stage { min-height: 100vh; background: var(--mb-stage-bg); color: var(--mb-text-primary); border: 1px solid var(--mb-stage-line); box-shadow: var(--mb-stage-shadow); }
    .chrome { background: var(--mb-bg-subtle); color: var(--mb-text-secondary); border-bottom: 1px solid var(--mb-border-subtle); white-space: nowrap; }
    .flat { border: none; background: none; box-shadow: none; }
  `;
  const rules = parseCssModule(scss);
  assert.equal(rules.stage.todos.length, 0);
  assert.equal(rules.stage.chain, ".min_h_full().bg(tokens.palette.surface).text_color(tokens.palette.on_surface).border_1().border_color(tokens.palette.outline_variant).shadow_md()");
  assert.equal(rules.chrome.todos.length, 0);
  assert.equal(rules.chrome.chain, ".bg(tokens.palette.surface_container_low).text_color(tokens.palette.on_surface_variant).border_b_1().border_color(tokens.palette.outline_variant).whitespace_nowrap()");
  assert.equal(rules.flat.todos.length, 0);
  assert.equal(rules.flat.chain, ".border_0().bg(gpui::transparent_black()).shadow_none()");
});

test("icons.mjs resolves Tabler icons to SVG paths + MbIcon variants and emits documented Rust", () => {
  assert.deepEqual(resolveTablerIcon("IconUserPlus"), { importName: "IconUserPlus", variant: "UserPlus", qualified: "MbIcon::UserPlus", svgPath: "icons/user-plus.svg" });
  assert.equal(resolveTablerIcon("IconPrinter").svgPath, "icons/printer.svg");
  assert.equal(resolveTablerIcon("IconStethoscope").qualified, "MbIcon::Stethoscope");
  assert.deepEqual(resolveTablerIcon("Icon2fa"), { importName: "Icon2fa", variant: "Icon2fa", qualified: "MbIcon::Icon2fa", svgPath: "icons/2fa.svg" });
  assert.deepEqual(extractTablerImports('import { IconPrinter as P, IconUserPlus } from "@tabler/icons-react";'), ["IconPrinter", "IconUserPlus"]);
  const rust = emitIconEnum(["IconStethoscope", "IconUserPlus", "IconPrinter", "IconUserPlus"]);
  assert.equal(rust, emitIconEnum(["IconPrinter", "IconStethoscope", "IconUserPlus"]), "enum emission must be deterministic");
  for (const s of ["pub enum MbIcon", "/// Tabler icon `IconUserPlus` (`icons/user-plus.svg`).", 'Self::UserPlus => "icons/user-plus.svg",', "impl IconNamed for MbIcon"]) {
    assert.ok(rust.includes(s), `missing icon enum snippet: ${s}`);
  }
});
