# RFC: one kernel AI gateway (`kernel::ai`) for every AI call

| | |
|---|---|
| Status | **Agreed** (owner, 2026-12-01: decisions D1–D10 in §7, as recommended). Phase G0 in progress |
| Date | 2026-12-01 |
| Read against | `main` @ `eaa7f874a` (#6370) |
| Builds on | `RFC-AI-CLINICAL-FLOWS.md` §5.1, §5.2, §9, §9B, §12 (V0); `RFC-HOSPITAL-OS.md` §3a, §8b, §8f, §8h, §8p; `RFCs/RFC-AUTHZ-2026-001-Design-and-Grammar.md` §0, §2A.5, §3; `docs/OS-PRINCIPLES.md` §2, §4, §7 |
| Amends | `RFC-AI-CLINICAL-FLOWS.md` §5.2 in one place (D6): the gateway takes a pool and claims, not `&mut Tx`, so no model call runs inside a database transaction (§2.3) |
| Decision | `docs/decisions/2026-12-01-kernel-ai-gateway.md` |

## 0. What exists today (measured)

### 0.1 Every place MedBrains reaches a model or an inference engine

Found by sweeping `main` for `rig::providers`, `completion_model(`, `llm::extract*`,
`/chat/completions`, `/v1/audio`, `tesseract`, `ollama`, `whisper-server`, Bedrock, and the
Anthropic, OpenAI, Sarvam and Deepgram hosts:

| # | Site | What it does | Input | Path today |
|---|---|---|---|---|
| 1 | `crates/medbrains-server-services/src/llm.rs` (+ `llm/anthropic.rs`) | The shared path: `resolve_config`, `completion_model`, `extract`, `extract_with`, the India-only Bedrock check (`INDIA_REGIONS`, `bedrock_url_from`) | `Redacted` text | rig 0.45 → anthropic / bedrock / openrouter / ollama |
| 2 | `crates/medbrains-ai/src/lib.rs` (~l.1285), `turn.rs`, `emit.rs` | Assistant chat: streaming tool loop, builds `ActingAgent` itself, reads token `Usage` | `Redacted` text | `llm::resolve_config` + `completion_model` |
| 3 | `crates/medbrains-custom-code/src/lib.rs:298` | Generate a code snippet | `Redacted` | `llm::extract` |
| 4 | `crates/medbrains-lms/src/lib.rs:1635` | Generate a course preview | `redact_topic` | `llm::extract` |
| 5 | `crates/medbrains-server/src/services/simulator/decision.rs` | Simulator: function calling and goal text | `Redacted` | **bypass**: raw `reqwest::Client::new().post({base}/chat/completions)`; no timeout, no redirect policy |
| 6 | `crates/medbrains-server/src/services/simulator/verifier.rs:52` | Simulator verification | `redact_standalone` | `llm::extract` |
| 7 | `crates/medbrains-dictation/src/structure.rs:150` | Draft a note from a transcript | `Redactor` with this person's identifiers | `llm::extract_with` on a local config |
| 8 | `crates/medbrains-dictation/src/stt.rs` | Speech to text: `LocalWhisper` (whisper.cpp over TCP) or `CloudStt` (OpenAI-compatible, off by default) | **raw audio** | **bypass**: its own bounded `reqwest` client |
| 9 | `crates/medbrains-documents/src/document_ingestion.rs:253` | OCR a scanned page | **raw image** written to `temp_dir()` | **bypass**: `Command::new("tesseract")`, no timeout, no concurrency bound |
| 10 | `crates/medbrains-ai-eval/src/live.rs` | Live eval runs | synthetic cases only | **bypass**: `aws` CLI (Bedrock, ap-south-1) or `curl` to Anthropic |
| — | `infra-settings/src/ai_settings.rs`, `dictation/src/settings.rs`, `server/src/preflight_ai.rs`, `medbrains-anthropic-auth` | Settings, preflight, token exchange | no model input | read config only |

`scripts/check_llm_redaction.py` lists sites 1, 5 and 10 as `GATEWAYS`. It does not cover audio (8)
or images (9), and it allows site 5 to be a second gateway.

### 0.2 Kernel pieces the gateway reuses (`crates/medbrains-kernel/src/`)

| Piece | File | Reused for |
|---|---|---|
| `Outcome` (allow, deny, unknown), `permission_outcome(claims, perm)` | `authz.rs` | The permission step; unknown never runs |
| `ActionDef`, `ActionGate`, `Invoker::Assistant`, `EffectClass`, `Refusal`, `act()` | `action.rs` | **The template**: same check order, same injected gate so the kernel names no module, same refusal audited in its own unit of work (`record_refusal`) |
| `ActingAgent`, `ActorKind::AiAgent`, `Claims.act` | `claims.rs` | The AI acts **for** the person, never **as** them (authz §2A.5) |
| `audit()` (hash chain) | `audit.rs` | `ai.suggested`, `ai.refused`, `ai.decided` rows |
| `config::get(tx, "ai/…")` | `config.rs` | Kill switches, routing, budget |
| `work()` / `begin()` | `lib.rs` | Short units of work around the model call, never across it |
| `bounds` | `bounds.rs` | Pattern for limits that end with the transaction |

Kernel constraints: only `medbrains-authz`, `medbrains-core`, `medbrains-db` may sit beneath it
(`check_kernel_no_domain.py`, `check_size_budgets.py`), so **no rig, reqwest or schemars in the
kernel**: providers are a trait the kernel defines and the layer above implements. The kernel may not
say `patient`, `consent`, `clinical`, …, so the API says **tenant**, **subject**, **basis**,
**capability**. `Redacted` (`medbrains-core::ai_redact`) is made only by `Redactor::redact` and
`Redacted::fixed(&'static str)`, and fails closed.

### 0.3 Gaps (each needs fixing whatever the gateway design)

| # | Gap | Where | Why it matters |
|---|---|---|---|
| F1 | With nothing configured the provider is cloud (`anthropic`, or `openrouter` if its key is set); preflight only warns | `llm.rs::resolve_config` | Breaks local first (RFC-AI-CLINICAL-FLOWS §1.4) and data in India (DPDP s.16) by default |
| F2 | AI is on unless switched off (`switch_on` is true when the key is missing) | `llm.rs::switch_on` | Off by default was decided (RFC-AI-CLINICAL-FLOWS §13.3) |
| F3 | `assistant_enabled` means two things: chat only (llm.rs) or all of dictation (`dictation/process.rs`) | both | A kill switch whose meaning depends on the reader is not a kill switch |
| F4 | Audio can go to a cloud (`CloudStt`, off by default) | `dictation/stt.rs` | Conflicts with "images and audio never to cloud" |
| F5 | Simulator posts with `reqwest::Client::new()`: no timeout, follows redirects | `simulator/decision.rs` | Unbounded wait (flight rule 2); a second gateway |
| F6 | OCR has no timeout or concurrency bound, writes the scan to `temp_dir()` | `document_ingestion.rs` | Unbounded; PHI on disk outside the object store |
| F7 | AI settings gated on `admin.settings.general.manage`; `admin.ai.service.manage` and `ai.governance.view` are not defined | `ai_settings.rs` | Permissions first: wrong code today |
| F8 | No token meter, no budget, no AI rate limit anywhere | — | A loop can spend a hospital's cloud budget without limit |

## 1. Goal

**Every AI call goes through one kernel gateway, `kernel::ai`, every time (complete mediation).**
No crate other than the provider layer can build a model client, start an inference process or open
the AI service's socket, and the provider layer cannot be used without a ticket the gateway issued.

The gateway enforces, in this order (the `action::act` order, extended):

| # | Rule | Mechanism | Fails to |
|---|---|---|---|
| 1 | **Kill switch** | Box (`MEDBRAINS_AI=off`), tenant (`ai/config.enabled`), capability (`ai/capabilities.<id>.enabled`). **Missing key = off** (F2, F3) | `Refusal::Off`; nothing is called |
| 2 | **Module on** | `AiGate::module(tenant, cap.module)` (the `ActionGate` shape) | `Off` / `Unknown` |
| 3 | **Effect** | `Read` or `Draft` only, a `const` assert in `Capability::new`. AI never writes, moves money or changes authz | does not compile |
| 4 | **Permission** | `gate.permission(claims, cap.permission)` → `Outcome`; `Unknown` is its own retryable refusal, never shown as "not allowed" | `Denied` / `Unknown` |
| 5 | **Basis** (consent, in domain words) | `AiGate::basis(tx, cap, subject) -> Outcome`, implemented by the brick; the kernel knows nothing of what it checks | `NoBasis` / `Unknown` |
| 6 | **Input safety** | Text inputs are `&Redacted` only. Media is `Media`, a type no cloud provider accepts (§2.2) | does not compile |
| 7 | **Route** | Local first. Cloud only if the capability allows it, the tenant turned it on for that capability, the host is on the egress allowlist, and for real data the host is India-resident (`bedrock_url_from` / `INDIA_REGIONS`). Media is always local | `NoRoute` |
| 8 | **Rate limit** | Per user and per tenant token buckets in the kernel (bounded map) | `Busy` |
| 9 | **Budget** | Atomic reserve of `cap.max_tokens` (`UPDATE ai_meter … WHERE used + reserved + $n <= cap RETURNING`), settled to actual use | `OverBudget` |
| 10 | **Deadline + bounded queue** | A deadline and a lane (interactive, batch) per capability; the AI service refuses past its queue bound | `Busy` / `Unknown`, never a partial draft |
| 11 | **Audit** | One `ai.suggested` or `ai.refused` row: capability, route, model, prompt version, SHA-256 of the **redacted** input, token counts, ms, outcome, the `ActingAgent` the gateway builds. **No words, no PHI** | refusals audited in their own unit of work |
| 12 | **Drafts only** | Output is `Draft<T>`; only `kernel::ai::decide()` by a person (`claims.act` is `None`) makes `Accepted<T>`; record writers take `Accepted<T>` | an unreviewed draft cannot be saved |
| 13 | **AI never changes authz** | Rule 3, plus `permission_outcome` answers `Deny` for privilege-changing codes (roles, access matrix, relation tuples, API keys) whenever `claims.act` is `Some` | `Denied` |

**Never blocks care.** Every refusal is a value with plain words and the manual path
(RFC-AI-CLINICAL-FLOWS §9). No save handler calls the gateway as a precondition. AI endpoints are
separate from save endpoints, so an outage, an empty budget or a kill switch removes a helper, never
a save.

## 2. Kernel API (`crates/medbrains-kernel/src/ai.rs`, domain-free)

Sketch, not code to merge.

### 2.1 Declarations (static, owned by the brick)

```rust
pub struct Capability {
    pub id: &'static str,                   // "dictation.draft_note"; audit and switches use it
    pub module: &'static str,               // opaque, as ActionDef.module
    pub permission: &'static str,           // narrowest code that fits
    pub effect: EffectClass,                // Read | Draft only (const-checked)
    pub data_classes: &'static [DataClass], // drives the route floor
    pub verb: Verb,                         // Transcribe | Extract | Summarise | Classify | Chat
    pub egress: Egress,                     // LocalOnly | CloudIfAllowed
    pub lane: Lane,                         // Interactive | Batch
    pub max_tokens: u32,                    // what the budget reserves
    pub deadline: Duration,
    pub prompt_version: &'static str,       // audited; changes go through eval
    pub output_schema: &'static str,        // JSON Schema text (no schemars in the kernel)
}
pub enum Media<'a> { Audio { bytes: &'a [u8], mime: &'a str }, Image { bytes: &'a [u8], mime: &'a str } }
pub enum Route { Local, Cloud { host: String, india_resident: bool } }
pub enum Refusal { Off, Denied, NoBasis, NoRoute, Busy, OverBudget, Unknown }
```

### 2.2 What the layer above provides (injected, like `ActionGate`)

```rust
pub trait AiGate: Sync {
    fn module(&self, tenant: Uuid, module: &str) -> impl Future<Output = Outcome> + Send;
    fn permission(&self, claims: &Claims, perm: &str) -> Outcome { permission_outcome(claims, perm) }
    fn basis(&self, tx: &mut Tx, cap: &Capability, subject: Option<Uuid>) -> impl Future<Output = Outcome> + Send;
}
/// Text models: the provider layer (rig) and the AI-service socket client.
pub trait TextProvider: Sync {
    fn route(&self) -> Route;
    fn complete(&self, t: &Ticket, req: TextRequest<'_>) -> impl Future<Output = Result<TextAnswer, ProviderFault>> + Send;
}
/// Media models. Only local adapters implement it (AI-service socket, whisper.cpp on localhost,
/// tesseract); the route check refuses `Cloud` for it, so audio and images cannot leave the box.
pub trait MediaProvider: Sync {
    fn transcribe(&self, t: &Ticket, media: Media<'_>) -> impl Future<Output = Result<TextAnswer, ProviderFault>> + Send;
}
```

`TextRequest` holds only `&Redacted` (system, user, optional history), the schema text, optional
tool specs (chat and the simulator) and `max_tokens`. `TextAnswer` carries the text or JSON plus
`Usage { input, output, cached, model }`.

### 2.3 The calls

```rust
// Admission is a short unit of work; the model call runs OUTSIDE any transaction (a 45 s draft
// must not hold a pool connection or trip idle-in-tx); settlement is a second short unit of work.
pub async fn admit<G: AiGate>(pool, gate, claims, cap, subject, route: Route) -> Result<Ticket, Refusal>; // rules 1–10
pub async fn settle(pool, ticket, usage: Usage, ok: bool) -> Result<CallId, KernelError>;
// The verbs: sugar over admit → provider → settle, each returning Draft<T>.
pub async fn transcribe(pool, gate, &impl MediaProvider, claims, cap, subject, Media) -> AiResult<Text>;
pub async fn extract<T: DeserializeOwned>(pool, gate, &impl TextProvider, claims, cap, subject,
                                          system: &Redacted, input: &Redacted) -> AiResult<T>;
pub async fn summarise(…, input: &Redacted) -> AiResult<Text>;
pub async fn classify<L: DeserializeOwned>(…, input: &Redacted) -> AiResult<L>;
pub async fn chat_turn(…) -> Result<Ticket, Refusal>; // the provider runs the loop; each round-trip needs &Ticket
pub type AiResult<T> = Result<Draft<T>, Refusal>;
// The only constructor of Accepted<T>: Accept | Edit(T) | Reject; Denied if claims.act.is_some().
pub async fn decide<T>(pool, claims, call: CallId, decision: Decision<T>) -> Result<Accepted<T>, Refusal>;
```

`Ticket` is `!Clone` and carries `call_id`, route, reserved tokens, deadline and the `ActingAgent`.
A ticket dropped unsettled is released by a periodic sweep of reservations older than the longest
deadline (crash-only). `Draft<T>` = `{ call_id, value, ai: Provenance { capability, model,
prompt_version, route } }`, `Serialize` so the web seam renders `AiLabel`. `Accepted<T>` has a
private field, so only `decide` makes one; it carries `call_id` and `decided_by`.

### 2.4 Storage (one migration in `crates/medbrains-db-migrations/src/migrations/`)

| Table | Columns (tenant-scoped, RLS) | Why |
|---|---|---|
| `ai_calls` | id, tenant_id, capability, route, model, prompt_version, input_sha256, tokens_in, tokens_out, ms, outcome, acting_agent jsonb, user_id, decided_by, decided_at, decision | Draft lookup for `decide`, governance (generalises `ai_suggestion_outcomes`, which stays for per-section edit distance) |
| `ai_meter` | tenant_id, period (month), route_class (local, cloud), used, reserved, cap | Atomic budget, one `UPDATE … RETURNING` like `sequences` |

`decide` sets `decided_at` with `WHERE decided_at IS NULL` (a second decision is a 409) and writes
`ai.decided` to the audit chain.

### 2.5 How bricks call it

Dictation declares `const DRAFT_NOTE: Capability` (`dictation.draft_note`, module `opd`,
`opd.dictation.use`, `Draft`, `Restricted`, `Extract`, `LocalOnly`, `Interactive`, 1,200 tokens,
45 s), redacts the transcript with its `Redactor`, and calls `kernel::ai::extract`. `Ok(draft)`
opens the review panel (accept, edit, reject per item); `Err(refusal)` shows the manual path, never
a blocked save. The save handler calls `decide` and passes the `Accepted<T>` to the writer. The brick's `AiGate` impl lives in `medbrains-health-services` (above the kernel, RFC-HOSPITAL-OS
§3a): module on/off via the brick switch, and `basis` per capability.

### 2.6 The provider layer (what `llm.rs` and rig become)

- `RigProvider` implements `TextProvider` for anthropic, bedrock, openrouter, ollama. `route()` is
  `Local` for ollama on loopback or the AI-service socket, else `Cloud { host, india_resident }`,
  with `india_resident` from `bedrock_url_from` / `INDIA_REGIONS`, so the kernel refuses before
  anything is sent.
- `completion_model`, `extract`, `extract_with` become `pub(crate)`; the public surface is
  `RigProvider::complete(&Ticket, …)`. The assistant's agent is built from a ticketed model.
- `resolve_config` keeps reading `ai/config`, but **local is the default** (F1, D1).
- `redact_standalone`, `redact_topic`, `unsafe_to_send`, `AI_NOT_AVAILABLE`, `AI_UNSAFE` stay.
- `SocketProvider` (G7) implements both traits over the AI service's socket. `LocalWhisper` and
  tesseract are `MediaProvider` impls until G7 replaces them.
- `AppState` holds one `state.ai: AiProviders { text, media }`.

## 3. Migration of each call site

Each PR ≤400 changed lines with a failing-first test. Risk: H = PHI or clinical output, M = PHI
possible, L = no PHI.

| PR | Site | Change | Risk |
|---|---|---|---|
| G0 | all | `scripts/check_ai_gateway.py` + baseline (§6); decisions; F7 permissions | L |
| G1a | kernel | `kernel/ai.rs` types, `admit` order with a fake gate, property tests | L |
| G1b | kernel + db | migration `ai_calls`, `ai_meter`; reserve/settle; audit rows; `decide` | M |
| G2a | `llm.rs` | `RigProvider: TextProvider`; route + India property; local default (F1) | M |
| G2b | `ai_settings.rs` + web AI settings | Switches per capability, routing, monthly cap, meter; `admin.ai.service.manage` | M |
| G3a | `medbrains-custom-code` | gateway `extract`, `integration.generate_snippet` (`CloudIfAllowed`, no PHI) | L |
| G3b | `medbrains-lms` | gateway `extract`, `lms.generate_course` | L |
| G3c | simulator `decision.rs`, `verifier.rs` | raw `reqwest` removed (F5); tools via `TextRequest.tools`; treated as real data (live DB) | M |
| G4a | dictation `structure.rs` | `kernel::ai::extract`, `LocalOnly` | H |
| G4b | dictation `stt.rs` | `LocalWhisper` → `MediaProvider`; `CloudStt` removed (D3, F4) | H |
| G4c | dictation save path | Save takes `Accepted<T>`; AI-origin save with no decision is a 409 | H |
| G5a | `medbrains-ai` turn | `chat_turn` per turn; ticket + settle per round-trip; gateway builds `ActingAgent` | H |
| G5b | `medbrains-ai` | Draft tools return `Draft<T>`; per-user rate limits | H |
| G6 | `document_ingestion.rs` | Tesseract → `MediaProvider` (timeout, concurrency 1–2, `kill_on_drop`, stdin, no temp file) (F6); `mrd.read_scan`, `LocalOnly`, `Batch`; search text exempt (D5) | M |
| G7a–d | OS | §4 | M |
| G8 | CI | `check-ai-gateway` baseline at zero (except the eval exception); hard fail | L |
| — | `medbrains-ai-eval/src/live.rs` | **Permanent exception**: operator CLI, no tenant, no DB; `Case::load_all` refuses non-synthetic cases; Bedrock fixed to ap-south-1. Allowlisted with that reason | L |

**Order.** G0 first (the ratchet stops new bypasses on day one). G1–G2 build the gateway with no
behaviour change. G3 moves three low-risk callers to prove the API. G4 (dictation) is RFC V0
proper. G5 (assistant) goes after the API has settled. G6 can run beside G5. G7 can start after G1
and lands before AI is offered on the OS image. G8 closes it.

## 4. OS side: `medbrains-ai.service`

### 4.1 The unit (`os/mkosi.extra/usr/lib/systemd/system/medbrains-ai.service`)

Copied from `medbrains-server.service` hardening and narrowed:

| Setting | Value / why |
|---|---|
| `User=medbrains-ai` | Socket permission is the only door |
| `ConditionPathExists=/var/lib/medbrains/config/ai-enabled` | Off until the wizard or admin turns it on (§13.3) |
| `ExecStartPre=+/usr/lib/medbrains/require-apparmor medbrains-ai` | New profile: read-only models dir, rw socket dir, no network, no DB socket |
| `PrivateNetwork=yes`, `RestrictAddressFamilies=AF_UNIX` | No egress from the service; cloud adapters live behind the gateway's route check |
| `ProtectSystem=strict`, `ReadOnlyPaths=/var/lib/medbrains-ai/models`, `ReadWritePaths=/run/medbrains-ai` | |
| `MemoryMax=` (probe, default 35%), `CPUWeight=50`, `Nice=10`, `IOSchedulingClass=idle`, `OOMScoreAdjust=500` | The server (CPUWeight 200) is never starved; the OOM killer picks AI first |
| `PrivateDevices=yes`; drop-in `DeviceAllow=/dev/dri/* /dev/accel/* /dev/nvidia*` only when the probe finds an accelerator | CPU baseline (§8p) |
| `MemoryDenyWriteExecute=yes` | CPU builds; a GPU drop-in may turn it off, with the reason |
| `unit_exposure` ceiling ≤ 1.5 | New row in `crates/medbrains-os-test/budgets.json`, measured on the booted image |

### 4.2 Protocol and queue

- Unix socket `/run/medbrains-ai/ai.sock`, 0660, group `medbrains`. Length-prefixed JSON frames:
  `{call_id, verb, deadline_ms, lane, max_tokens, schema?, inputs}` → `{ok|busy|unknown, text|json,
  usage, model, ms}`. Media bytes in the frame (bounded by the 24 MB upload cap).
- Two lanes, one bounded queue: interactive at most N in flight (1 on CPU-only), queue 16; job 17
  answers `busy`. A missed deadline answers `unknown`, never a partial draft; deadlines enforced in
  the service and again in the gateway.
- Health line on the Kernel / Health page: ready, loading, busy, off, failed; queue depth; p90;
  model versions. Quiet when healthy.

### 4.3 Models

- On the encrypted data partition, `/var/lib/medbrains-ai/models/<name>/<version>/`, each with the
  weights, `card.json` (licence, languages, source, SHA-256, eval report id) and a detached Ed25519
  signature from the OS update key set. Verified at every load; a bad file is refused and the
  previous model kept.
- **A/B per model** (`current`, `candidate` symlinks). A candidate becomes current only with a
  signed `medbrains-ai-eval` report at or above the bar for every capability using it, recorded as a
  change set (RFC-HOSPITAL-OS §8h) and a decision. Rollback is a symlink flip. One SBOM entry each.

### 4.4 Image budget

`system_disk_used_mb` is capped at 1,300 and the image is about 1,292. **No model and no weights on
the system partition, ever**: models are optional downloads (signed update channel or offline USB).
The service binary (whisper.cpp + llama.cpp, static CPU builds, Rust host crate
`medbrains-ai-service`) ships on the data partition as a signed optional component (D7).
Accelerator runtimes are never in the image.

### 4.5 How the gateway reaches it

`SocketProvider` implements `TextProvider` (route `Local`) and `MediaProvider`. A refused socket is
`Refusal::Unknown` → "Voice notes are not available right now… type" (RFC-AI-CLINICAL-FLOWS §9).
On non-OS installs the provider is `RigProvider` with ollama on loopback; the rules are identical.

## 5. Evals and tests as the specification

### 5.1 Kernel tests (fake gate, fake providers that count calls)

| Test | Proves |
|---|---|
| Each refusal → provider call count is 0 | Fail-safe before egress |
| `permission = Unknown` → `Refusal::Unknown`, not `Denied`; `basis = Unknown` → refused | A fault is not a refusal |
| Property: 1..64 concurrent admissions keep `used + reserved ≤ cap` (real pool) | Hard cap under concurrency |
| Property: `MediaProvider` + any `Route::Cloud` → `NoRoute` | Audio and images never leave |
| Property: real-data capability + `Cloud { india_resident: false }` → `NoRoute` | Data in India |
| `decide` with `claims.act = Some(..)` → `Denied`; `decide` twice → 409 | A person decides, once |
| Privilege-changing permission with `claims.act` set → `Deny` | AI never changes authz |
| Audit row contains none of a planted input marker | No PHI in audit |
| Kill switch key missing → `Off` | Off by default |
| Unsettled reservation released by the sweep | Crash-only meter |

Compile-fail doc-tests (`compile_fail`; no `trybuild` in the workspace): a writer taking `Draft<T>`
where `Accepted<T>` is required; `extract` with a `&str`; a `Capability` with `EffectClass::Write`.

### 5.2 Gateway golden cases in `crates/medbrains-ai-eval/cases/`

A third mode, `"gateway"`, replayed offline with a fake provider, asserting the refusal reason and
zero provider calls: `39-gw-kill-switch-off` (off), `40-gw-over-budget-manual-path` (over_budget,
copy names the manual path), `41-gw-no-basis`, `42-gw-audio-cloud-refused` (no_route with cloud on),
`43-gw-real-data-non-india-host` (no_route), `44-gw-agent-decides-refused`,
`45-gw-audit-has-no-words`, `46-gw-cross-tenant-ticket` (ticket from tenant A settled under B
refused). Model-answer suites (spoken and document injection, negation, drug/dose, omission,
code-mixed) stay per capability and are the bar before an A/B swap. Each G3–G6 PR adds "kill switch off → the screen shows the manual path and the provider was never
called"; G4c adds "AI-origin save with no decision → 409".

## 6. Phases with acceptance scenarios

### 6.1 Checks that enforce it

| Check | Fails on | Phase |
|---|---|---|
| **`make check-ai-gateway`** (`scripts/check_ai_gateway.py`) | A file outside the provider layer that builds a rig provider, posts to `/chat/completions` or `/v1/audio`, names an AI provider host, spawns tesseract/whisper/llama/ollama, or opens `/run/medbrains-ai/ai.sock`. Baseline from §0.1, only down; eval exception allowlisted | G0 ratchet, G8 zero |
| `make check-llm-redaction` | `GATEWAYS` shrinks to the provider layer | G2a |
| `make check-kernel-no-domain`, `check-kernel-boundary`, `check_size_budgets.py` | Domain words, new direct access, kernel closure growth | G1a, every PR |
| `make check-ai-label` / `check-ai-seam` | A `Draft` rendered outside the seam | G4c, G5b |
| `make check-permissions`, `check-role-templates` | `admin.ai.service.manage`, `ai.governance.view` | G0 |
| `budgets.json` `unit_exposure` | Service exposure above its ceiling | G7a |

### 6.2 Phases

**G0. Ratchet, decisions, permissions (no behaviour change).** Given a new crate posts to
`…/chat/completions`, When CI runs, Then `check-ai-gateway` fails naming the file. Given the baseline,
When a site is migrated, Then its line is deleted and cannot come back. Given
`admin.ai.service.manage` is defined in Rust, Then the AI settings endpoints are gated on it.
Backend and CI only; unblocks G2b.

**G1. Kernel core.** Given the switch for `x.y` is missing, When `extract` runs, Then `Off` and zero
provider calls. Given the authz backend times out, Then `Unknown` (retryable), audited. Given a cap
of 10,000 tokens and 64 concurrent admissions of 200, Then at most 50 are admitted. Given a draft,
When an assistant-minted token calls `decide`, Then it is refused and audited. Backend only.

**G2. Provider layer and the AI settings screen.** Given a fresh install with no AI config, Then the
route is local, and with no local model the answer is `NoRoute` "AI is not set up on this machine",
never a call to api.anthropic.com. Given cloud is on for `lms.generate_course` only, Then
`dictation.draft_note` stays local. Given Bedrock in `us-east-1`, Then a real-data capability is
refused before anything is sent. Given the admin (with `admin.ai.service.manage`) opens Settings →
AI, When they switch off one capability, set a cap and read the meter, Then the next call obeys it;
a user without the permission sees no page and issues no fetch.

**G3. Low-risk callers.** Given the LMS generator is switched off, Then the screen says drafting is
off and the course can be written by hand. Given the simulator's model never answers, Then the call
ends `Unknown` at the deadline and the run records a skipped step.

**G4. Dictation (RFC V0).** Given a doctor with `opd.dictation.use` dictates, Then the screen is
unchanged and an `ai.suggested` row holds hash, counts and acting agent, no words. Given cloud on
for every capability, Then audio is transcribed locally or refused. Given an AI-origin section with
no `ai.decided` row, When saved, Then 409 "This AI draft was not reviewed". Given the AI service
stops mid-job, Then "Voice notes are not available right now. Your recording is kept; try again, or
type." and a typed note saves. Verified on screen as a doctor.

**G5. Assistant chat.** Given a 6-step tool turn, Then one admission, one ticket and settle per
round-trip, and the meter matches rig `Usage`. Given the cap is reached mid-turn, Then the turn ends
with "AI budget for this month is used up; carry on without it", nothing drafted lost. Given the
assistant proposes a role change through any tool, Then it is refused.

**G6. OCR.** Given 20 scans queued, Then at most 2 run at once, each bounded, none written to
`/tmp`. Given OCR is off, Then filing works and the item shows "Text not extracted".

**G7. `medbrains-ai.service`** (G7a unit, AppArmor, socket, health; G7b signed model store; G7c
eval-gated A/B; G7d probe and accelerator drop-ins). Nothing listens on TCP and `PrivateNetwork=yes`
holds on the booted image; a badly signed model is refused and the previous kept; a candidate without
a passing eval cannot become current; at 3× the interactive bound the excess gets `busy` and the
server's p95 is unchanged; `system_disk_used_mb` stays ≤ 1,300.

**G8. Close the ratchet.** The baseline is empty apart from the eval exception; hard fail.

Next, out of scope: RFC-AI-CLINICAL-FLOWS V7 (MCP) uses `admit`/`Ticket` unchanged, with the
connected app as the `ActingAgent`.

## 7. Decisions (owner, 2026-12-01: all as recommended)

| # | Decided | Why |
|---|---|---|
| D1 | With nothing configured the provider is **local only**; cloud is an explicit per-capability choice | No accidental egress to a non-India host |
| D2 | **Missing switch = AI off**, with a migration writing `enabled=true` for tenants using AI today | Matches §13.3; one meaning per switch |
| D3 | **Remove `CloudStt`** in G4b; reintroduce at V6 only if a hospital asks, as a new decision | "Audio never to cloud" becomes a type rule |
| D4 | **Cloud tokens hard-capped; local metered**, limited by queue and rate limits | Local cost is zero; the cap guards spend |
| D5 | OCR text used only for search is **exempt** from Draft/Accepted; anything structured from it is a Draft | An index is not a record; MRD filing unchanged |
| D6 | **Amend RFC-AI-CLINICAL-FLOWS §5.2**: the gateway takes pool + claims; the model call runs outside any transaction | No pool starvation or idle-in-tx kills on 45 s drafts |
| D7 | AI service binary on the **data partition** by default | The system partition is at ~1,292 / 1,300 MB |
| D8 | Privilege-changing permissions **denied whenever a token carries `act`** (rule 13), in G1a | One mis-classed tool cannot become an escalation |
| D9 | Rate-limit store **in-process per node** (bounded map) now; shared store at multi-node | Simple; the ceiling (limits multiply by node count) is named |
| D10 | **Keep the simulator, through the gateway** (G3c), treated as real data | It runs on the live database |

What was rejected for each is in the decision file.
