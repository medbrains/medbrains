# RFC-AGENTIC-HOSPITAL-OS — Agentic MedBrains Hospital OS Architecture & Roadmap

- **Status:** Approved (2026-12-18)
- **Scope:** Whole-Hospital Agentic OS, AgentCore-Lite Kernel, Doctor Care View & India DPDP/ICMR/IEC Research Analytics, Multi-Surface Parity, Offline-First + Swappable AI/AWS Enterprise Adapters.
- **Core Principle ("Doctors Wrote the Rules, the AI Just Spoke"):** Deterministic safety, routing, and statutory locks live in Rust (`medbrains-core` + `medbrains-kernel`). LLMs and voice models only draft, explain, translate, or fill inside those guardrails.

---

## 1. Architecture Overview (Offline-First Rust Kernel + Swappable Adapters)

1. **Multi-Surface Layer (Same Familiar Screens + Inline HITL):**
   - Web & Tauri Desktop (`apps/web`, `apps/desktop` — Mantine 9 via `@/components/ui`)
   - Native GPUI Desktop (`apps/desktop-native` — 208 routes on `gpui-kit 1.0`, 6 native GPU chart types)
   - Native Mobile & TV (SwiftUI iOS, Jetpack Compose Android, Compose for TV sharing Rust core via `medbrains-edge-rn` UniFFI)
   - Indic Voice Kiosk & Staff Mic (patients, ward attendants, housekeeping, ambulance drivers)
2. **MedBrains AgentCore-Lite Kernel (Rust, Offline-First, Zero Vendor Lock-in):**
   - **Kernel Tool Gateway:** Every agent tool call passes through `medbrains-kernel` + SpiceDB + PostgreSQL 17 tenant RLS + bounded rate/loop limits.
   - **Module Autonomy Switchboard:** Per-module `Off` / `DraftAndConfirm` (HITL) / `HandsFree` (Auto) stored in `tenant_settings`, fail-safe default `Off`.
   - **Immovable Statutory Hard Locks:** Kernel-enforced locks that can never be switched to `HandsFree`:
     - `ControlledSubstanceDispense` — NDPS Act 1985 & CDSCO Schedule H1/X pharmacist + witness sign-off
     - `StatutoryDiagnosticForm` — PCPNDT Form F / MTP / medico-legal reporting
     - `BloodCrossmatch` — NABH transfusion two-person verification
     - `CriticalLabValue` — immediate clinician read-back and escalation
     - `ClinicalSignOff` — explicit clinician sign-off on consultations, orders, and discharges
   - **Fail-Closed PHI Redaction Door (`medbrains_core::ai_redact` / `medbrains-ai/src/redaction.rs`):** Patient and clinician identifiers are pseudonymized before any LLM call; unredactable output is `WITHHELD`.
   - **Sessions & Observability (`agentic_runs`):** Per-tenant audit ledger recording module, action, autonomy mode, HITL outcome (`auto_applied`, `hitl_approved`, `hitl_rejected`, `statutory_blocked`, `failed`), statutory lock, model provider, latency, token count, and estimated cost.
   - **Clinical Golden Evals (`medbrains-ai-eval`):** Continuous regression suite verifying zero hard-lock bypass, PHI redaction, and deterministic triage/lifecycle/FEFO/panic routing.
3. **4 Execution Modes (Where Screen-Driving Helps vs. Hurts):**
   - **Mode 1 — Co-Pilot Screen Driving (Inside MedBrains):** Typed UI commands fill forms live as clinicians speak and stop on Save/Sign (never pixel-clicking inside our own app).
   - **Mode 2 — Headless Autopilot (Inside Kernel):** Pure deterministic event/SOP execution (zero-order OPD auto-close, IPD discharge chain, unbilled reconciliation, NABH TAT).
   - **Mode 3 — Supervised External Computer Use (Outside MedBrains):** Sandboxed split-pane browser fills third-party Indian portals lacking clean APIs (TPAs, PM-JAY/CMCHIS/CGHS, PCPNDT Form F, IDSP/IHIP) and always pauses for human OTP, CAPTCHA, and Submit.
   - **Mode 4 — Legacy Local Bridge (MedBrains Box):** Watches legacy lab analyser output/print spoolers or local Tally Prime so hospitals keep working hardware.
4. **Swappable AI & Optional Enterprise Cloud Adapters (Behind Rust Traits):**
   - `medbrains-server-core` stays vendor-free behind traits.
   - **Primary India Default:** Deterministic Rust kernel + Gemini Live / Indic ASR & TTS (Tamil, Hindi, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati, English) + local edge models.
   - **Optional Enterprise Cloud Adapters:** AWS Bedrock AgentCore Runtime/Gateway, AWS HealthScribe (English/HIPAA), AWS HealthImaging (DICOM), AWS Device Farm (QA), Amazon Macie (S3 PHI scan).

---

## 2. Foundation Already Landed on `main`

- **#7059:** `medbrains_core::agentic` deterministic engine, 6-module `AutonomyPolicy`, 5 statutory hard locks, strict vitals validation, triage classifier, 8-state OPD lifecycle, 192-case exhaustive safety matrix.
- **#7065:** 4 kernel-audited `/api/opd/agentic/*` backend endpoints (`policy` GET/PUT, `triage/classify`, `lifecycle/evaluate`).
- **#7067, #7068, #7070:** In-place Web/Tauri OPD Switchboard modal, Vitals Triage HITL strip, and Order-Aware Auto-Finish HITL modal.
- **Existing crates:** `medbrains-ai` (PHI redaction + permission-scoped `aggregate.rs`), `medbrains-ai-eval` (golden eval runner), `medbrains-research` (maker-checker de-identified exports citing DPDP s.17(2)(b) + ICMR 2017).

---

## 3. India Governance & Doctor Analytics Policy (Approved)

- **WHO (2024) + ICMR (2023) + DPDP Act 2023:**
  - Every AI clinical draft and patient explainer carries an explicit advisory AI disclosure (`AiLabel`).
  - **Care View (Live, In-App, Doctor-Scoped):** Treating doctors analyze their own authorized cohort (`visible_patient_ids` intersected with `doctor_id`) for care and internal NABH quality audit — zero raw PHI export, restricted classes withheld, `<5` small-cell suppression for non-listers.
  - **Research / Thesis View (`medbrains-research`):** De-identified cohort exports require maker-checker approval (`requested_by != decided_by`), structured `study_category` (`internal_nabh_audit`, `retrospective_waiver`, `prospective_consented`, `clinical_trial_ctri`), `consent_basis`, and `ctri_number` (when clinical trial). Uploading an **IEC Approval / Consent-Waiver PDF (`iec_document_id`) is required** for `retrospective_waiver` and `clinical_trial_ctri` exports, and **optional** for `internal_nabh_audit`. Every approved export ships an auto-generated **De-identification & Governance Manifest** alongside the CSV + Data Dictionary.

---

## 4. Sequenced Implementation Roadmap (Small ≤400-line PRs)

### Phase 1 — AgentCore-Lite Observability Spine + Pharmacy & Lab HITL
- **PR 1A (Rust):** `agentic_runs` tenant-scoped RLS table + `medbrains-kernel` run recorder + wire OPD agentic endpoints to emit structured run telemetry.
- **PR 1B (Web/Tauri):** **Activity & Audit** tab inside the OPD AI Autonomy Switchboard modal (runs, HITL accept/reject rate, statutory blocks, p95 latency, token/cost).
- **PR 1C (Rust):** Deterministic `evaluate_pharmacy_staging` in `medbrains_core::agentic` (FEFO earliest valid batch, expired/quarantine hold, severe DDI/allergy block, immovable NDPS / Schedule H1/X lock) + `POST /api/pharmacy/agentic/stage/evaluate`.
- **PR 1D (Web/Tauri):** In-place **Stage FEFO (HITL)** + NDPS / Schedule H1/X hard-lock shield in `fulfilment-queue.tsx`.
- **PR 1E (Rust):** Deterministic `evaluate_lab_dispatch` (strict normal auto-dispatch vs abnormal vs panic hard block) + `POST /api/lab/agentic/dispatch/evaluate`.
- **PR 1F (Web/Tauri):** In-place **Verify & Dispatch Normal (HITL)** + critical panic read-back shield in Lab verification.

### Phase 2 — Doctor Care View, IEC Research Governance & Indic Patient Companion
- **PR 2A–2B:** Doctor-scoped `my_patients` Care View metrics (`missed_followups`, `pending_report_reviews`, `uncontrolled_chronic_labs`) in `medbrains-ai::aggregate` + clean doctor Care View panel.
- **PR 2C–2D:** `study_category`, `consent_basis`, `ctri_number`, mandatory/optional `iec_document_id`, and auto-generated De-identification Manifest on `medbrains-research` + Research Exports UI.
- **PR 2E:** 15-second plain-language Indic Voice Rx & Normal Report Explainer (only on signed prescriptions & verified normal results, with ICMR/WHO AI disclosure).

### Phase 3 — Hospital-Wide Chains & Supervised External Portal Co-Pilot
- **PR 3A–3B:** IPD Discharge Sign-Off fan-out (pharmacy return + bill check + housekeeping bed-clean) + 1-tap Indic voice housekeeping task.
- **PR 3C–3D:** Billing unbilled-event reconciliation + Mode 3 Supervised External Portal Co-Pilot (TPA / PM-JAY / CMCHIS / PCPNDT Form F — pauses on OTP/CAPTCHA/Submit).
- **PR 3E:** Expand `medbrains-ai-eval` golden safety suite across all statutory locks and PHI redaction edge cases.

### Phase 4 — Multi-Surface Convergence & Optional AWS Enterprise Adapters
- **PR 4A–4C:** Land upgraded 208-route `apps/desktop-native` (`gpui-kit 1.0.0`, 6 GPU charts, 7 inline AI+HITL screens) cleanly onto `main` wired to live `/api/*/agentic/*` endpoints.
- **PR 4D:** Expose `medbrains_core::agentic` via `medbrains-edge-rn` UniFFI for iOS SwiftUI, Android Jetpack Compose, and Compose TV.
- **PR 4E:** Optional AWS Bedrock AgentCore / HealthScribe / HealthImaging enterprise adapter trait seam.
