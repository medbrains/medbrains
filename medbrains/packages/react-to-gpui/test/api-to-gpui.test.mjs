import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { auditRustSource } from "../bin/a11y-audit.mjs";
import { buildApiCatalog, emitApiCatalogRust, normalizePathTemplate, parseApiModule } from "../bin/api-to-gpui.mjs";
import { convertTsxToGpui } from "../src/convert.mjs";

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT_DIR = path.resolve(PKG_DIR, "../..");
const BIN = (name) => path.join(PKG_DIR, "bin", name);

/** Run `rustfmt --edition 2024 --check` on a Rust source string and fail loudly on any diff. */
function assertRustfmt(rust, label) {
  const res = spawnSync("rustfmt", ["--edition", "2024", "--check"], { input: rust, encoding: "utf8" });
  assert.equal(res.status, 0, `${label} failed rustfmt:\n${res.stdout}\n${res.stderr}`);
}

test("api-to-gpui extracts >=160 modules, >=2,500 endpoints, and all services deterministically with rustfmt + rustc parity", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mb-api-gpui-"));
  try {
    const link = path.join(tmp, "link-api-to-gpui.mjs");
    fs.symlinkSync(BIN("api-to-gpui.mjs"), link);
    const stats = JSON.parse(execFileSync(process.execPath, [link, "--stats"], { encoding: "utf8" }));
    assert.ok(stats.modules >= 160, `expected >=160 modules, got ${stats.modules}`);
    assert.ok(stats.endpoints >= 2500, `expected >=2500 endpoints, got ${stats.endpoints}`);
    assert.ok(stats.services >= 140, `expected >=140 services, got ${stats.services}`);
    assert.ok(stats.offlineQueueable > 0, "expected offline-queueable Registration/OPD mutations");

    const outDir = path.join(tmp, "gen");
    execFileSync(process.execPath, [link, "--out", outDir], { encoding: "utf8" });
    const outFile = path.join(outDir, "api_catalog.generated.rs");
    const rust = fs.readFileSync(outFile, "utf8");
    assert.equal(spawnSync(process.execPath, [link, "--check", outDir], { encoding: "utf8" }).status, 0);
    assert.equal(emitApiCatalogRust(buildApiCatalog()), rust, "api_catalog.generated.rs must be deterministic");
    assertRustfmt(rust, "api_catalog.generated.rs");
    for (const s of [
      "pub struct ApiEndpointSpec",
      "pub struct ServiceModuleSpec",
      "pub const API_ENDPOINTS: &[ApiEndpointSpec]",
      "pub const SERVICE_MODULES: &[ServiceModuleSpec]",
      'pub const DESKTOP_CLIENT_HEADER: &str = "X-MedBrains-Client";',
      'pub const DESKTOP_CLIENT_VALUE: &str = "medbrains-desktop";',
      "pub async fn call_endpoint(",
      'module: "patients"',
      'module: "opd"',
      "offline_queueable: true",
    ]) {
      assert.ok(rust.includes(s), `missing in api_catalog.generated.rs: ${s}`);
    }
    for (const bad of [".unwrap()", ".expect("]) assert.ok(!rust.includes(bad), `forbidden: ${bad}`);

    if (spawnSync("rustc", ["--version"], { encoding: "utf8" }).status === 0) {
      const testRs = path.join(tmp, "api_catalog_test.rs");
      const testBin = path.join(tmp, "api_catalog_test");
      fs.writeFileSync(
        testRs,
        `${rust}
struct MockTransport;
impl ApiTransport for MockTransport {
    fn execute(&self, req: ApiRequest) -> Result<ApiResponse, ApiError> {
        Ok(ApiResponse { status: 200, body: format!("{} {}", req.method.as_str(), req.url) })
    }
}
#[test]
fn api_catalog_runtime_contract() {
    assert!(API_ENDPOINTS.len() >= 2500);
    assert!(SERVICE_MODULES.len() >= 140);
    let get_patient = find_endpoint("patients", "getPatient").expect("getPatient");
    assert_eq!(get_patient.http_method, HttpMethod::Get);
    assert!(!get_patient.offline_queueable);
    let create_vital = find_endpoint("opd", "createVital").expect("createVital");
    assert_eq!(create_vital.http_method, HttpMethod::Post);
    assert!(create_vital.offline_queueable);
    assert!(!offline_queueable_endpoints().is_empty());
    let sample_tok = String::from("test-session-value");
    let expected_auth = format!("Bearer {sample_tok}");
    let client = ApiClient::new("https://hms.example.test/api/", MockTransport).with_bearer_token(&sample_tok);
    let req = client
        .build_request(get_patient, &[("id", "pat-42")], Some("include=vitals"), None)
        .expect("build_request");
    assert_eq!(req.url, "https://hms.example.test/api/patients/pat-42?include=vitals");
    assert!(req.headers.iter().any(|(k, v)| k == "X-MedBrains-Client" && v == "medbrains-desktop"));
    assert!(req.headers.iter().any(|(k, v)| k == "Authorization" && v == &expected_auth));
}
`,
        "utf8",
      );
      const comp = spawnSync("rustc", ["--edition", "2024", "--test", testRs, "-o", testBin], { encoding: "utf8" });
      assert.equal(comp.status, 0, `rustc failed:\n${comp.stderr}`);
      const run = spawnSync(testBin, [], { encoding: "utf8" });
      assert.equal(run.status, 0, `rust test failed:\n${run.stdout}\n${run.stderr}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("parseApiModule and normalizePathTemplate handle generic types, comments, nested template queries, and all HTTP verbs", () => {
  const sample = `
export const opdApi = {
  // Patient's vitals with generic Record<string, unknown>
  getMeta: (id: string) => request<Record<string, unknown>>(\`/opd/meta/\${encodeURIComponent(id)}\${qs ? \`?\${qs}\` : ""}\`),
  createNote: (id: string, body: unknown) => request(\`/opd/notes/\${id}\`, { method: "POST", body: JSON.stringify(body) }),
  patchFlag: (id: string) => request(\`/opd/flags/\${id}\`, { method: "PATCH" }),
  deleteDraft: (id: string) => request(\`/opd/drafts/\${id}\`, { method: "DELETE" }),
};`;
  const eps = parseApiModule(sample, "opd");
  assert.equal(eps.length, 4);
  assert.deepEqual(
    eps.map((e) => [e.method, e.httpMethod, e.pathTemplate, e.offlineQueueable]),
    [
      ["getMeta", "GET", "/opd/meta/{id}?{query}", false],
      ["createNote", "POST", "/opd/notes/{id}", true],
      ["patchFlag", "PATCH", "/opd/flags/{id}", true],
      ["deleteDraft", "DELETE", "/opd/drafts/{id}", true],
    ],
  );
  assert.equal(normalizePathTemplate(`\${getApiBase()}/abdm/abha/\${id}/qr`), "/abdm/abha/{id}/qr");
});

test("convertTsxToGpui hoists Modal (fullScreen + dialog), useDisclosure, useSearchParams query tabs, useForm, and api_catalog queries/mutations", () => {
  const tsx = `
import { useDisclosure } from "@mantine/hooks";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useSearchParams } from "react-router";
import { Button, Input, Modal, Stack, Tabs } from "@/components/ui";
import { opdApi } from "@medbrains/api/modules/opd";
import { patientsService } from "@/services/patients.service";

export function OpdIntakeParityPage() {
  const [params, setParams] = useSearchParams();
  const activeTab = params.get("tab") ?? "queue";
  const [opened, { open, close }] = useDisclosure(false);
  const [confirmOpened, { open: openConfirm, close: closeConfirm }] = useDisclosure(false);
  const form = useForm({ defaultValues: { patientName: "", chiefComplaint: "" } });
  const patientsQ = useQuery({
    queryKey: ["patients"],
    queryFn: () => patientsService.listPatients({ page: 1 }),
  });
  const vitalsM = useMutation({
    mutationFn: (data) => opdApi.createVital("enc-1", data),
  });
  const onTab = (v: string) => setParams({ tab: v });
  return (
    <Stack>
      <Tabs value={activeTab} onChange={onTab}>
        <Tabs.List>
          <Tabs.Tab value="queue">Queue</Tabs.Tab>
          <Tabs.Tab value="vitals">Vitals</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      <Button onClick={open}>New Intake</Button>
      <Modal opened={opened} onClose={close} title="New OPD Intake" fullScreen>
        <Input name="patientName" />
      </Modal>
      <Modal opened={confirmOpened} onClose={closeConfirm} title="Confirm Close" size="sm">
        <Button onClick={openConfirm}>Confirm</Button>
      </Modal>
    </Stack>
  );
}`;
  const { rust, report } = convertTsxToGpui(tsx);
  assertRustfmt(rust, "OpdIntakeParityPageView");
  assert.deepEqual(auditRustSource(rust, "opd_intake_parity_view.rs"), []);
  for (const s of [
    "pub query_tab: MbQueryTabState,",
    'query_tab: MbQueryTabState::new("tab", "queue"),',
    'MbTabs::query_synced("tabs_1", &self.query_tab)',
    "pub modal_open: bool,",
    "pub modal_open_2: bool,",
    'MbModal::full_screen("modal_1", self.modal_open)',
    '.title("New OPD Intake")',
    ".close_on_escape(true)",
    ".reset_form_on_close(true)",
    'MbModal::dialog("modal_2", self.modal_open_2)',
    '.title("Confirm Close")',
    '.size("sm")',
    "pub form: MbFormState,",
    "form: MbFormState::with_error_tracking(),",
    '// rust: form field-error -> self.form.field_error("patientName")',
    "pub patients_q_query: QueryState<serde_json::Value>,",
    'patients_q_query: QueryState::idle("patients", "listPatients"),',
    "// rust: query patients_q_query -> api_catalog::patients::listPatients (GET /patients?{query})",
    "pub vitals_m_mutation: MutationState,",
    'vitals_m_mutation: MutationState::idle("opd", "createVital"),',
    "// rust: mutation vitals_m_mutation -> api_catalog::opd::createVital (POST /opd/encounters/{encounterId}/vitals) [offline-queueable]",
    "// rust: modal close -> Escape closes modal & resets form state",
  ]) {
    assert.ok(rust.includes(s), `missing parity snippet: ${s}`);
  }
  assert.equal(report.parity.queryTab?.param, "tab");
  assert.equal(report.parity.forms.length, 1);
  assert.equal(report.parity.queries[0].module, "patients");
  assert.equal(report.parity.mutations[0].module, "opd");
  assert.equal(report.parity.mutations[0].offlineQueueable, true);
});

test("convertTsxToGpui converts real MedBrains query-tab, fullScreen modal, and RHF screens cleanly", () => {
  const realScreens = [
    ["apps/web/src/pages/doctor-payouts/index.tsx", "MbTabs::query_synced"],
    ["apps/web/src/pages/indent/patient-consumables-panel.tsx", "MbModal::full_screen"],
    ["apps/web/src/pages/opd/NewConsentModal.tsx", "MbFormState"],
    ["apps/web/src/pages/patients.tsx", "QueryState<serde_json::Value>"],
  ];
  for (const [rel, expected] of realScreens) {
    const full = path.join(ROOT_DIR, rel);
    const { rust } = convertTsxToGpui(fs.readFileSync(full, "utf8"), { filePath: full });
    assertRustfmt(rust, rel);
    assert.ok(rust.includes(expected), `${rel} missing ${expected}`);
    assert.deepEqual(auditRustSource(rust, `${path.basename(rel, ".tsx")}.rs`), []);
  }
});
