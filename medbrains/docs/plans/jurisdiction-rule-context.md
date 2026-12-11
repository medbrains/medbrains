# Jurisdiction Rule Context (`RuleCtx`) — Design Plan (MB-212)

Distilled from the 2026-12-01 country-packs research (`whose-rules.md`) and grounded in
`crates/medbrains-core/src/country_packs/mod.rs` (`CountryPack`, `PackRegistry`,
`ClaimsStandard`, `EuComplianceOverlay`, `emergency_stabilization_mandate`).

## 1. Core Principles

1. **Rules come from the event record, never the user's session.** Build `RuleCtx` from a
   record ID (`RuleCtx::for_encounter`, `for_invoice`, `for_lab_result`, `for_birth`) at
   event time `as_of`. Never read `Claims` to pick legal rules: a Chennai billing desk
   printing a Bengaluru invoice still gets Karnataka rules. The logged-in user's facility
   drives UI locale and defaults only for newly created records.
2. **Every rule declares one anchor.** The anchor names which jurisdiction the rule reads:
   - `facility` (default): registration, rate display, births/deaths portal, MLC register
     and local police intimation, notifiable-disease duty, BMW, retention floor, GST,
     invoice format, and FRRO Form C duty.
   - `performing_facility`: cross-state lab/imaging/pharmacy signatory, lab registration,
     NABL scope, dispense-label licence.
   - `patient_residence`: domicile scheme eligibility, resident entitlements, extra
     notifiable-disease recipients.
   - `patient_location`: telemedicine legality across borders.
   - `incident_place`: state road-accident scheme eligibility and zero-FIR routing data.
   - `practitioner`: telemedicine drug lists, council registration number on Rx, and
     cross-state practice advisories.
   - `payer`: pre-authorisation, claim windows, wallet stack, home-state approver.
3. **Different anchors stack; same-path contributions merge safely.** PM-JAY portability
   splits cleanly into `payer.pmjay.rates` (`facility` anchor — treating state's HBP rates)
   and `payer.pmjay.wallet`/`approver` (`payer` anchor — home state SHA). Same-path merges
   follow the path's kind within one protected party (e.g., `Set` union for notifiable
   disease DSO recipients; `Ordered{max}` for cross-state record retention).
4. **Two global floors sit above every anchor:**
   - Emergency stabilisation (`emergency_stabilization_mandate`) is never blocked by payer,
     residence, or identity checks; payer rules turn into post-hoc tasks.
   - Statutory reports (births/deaths, MLC, Form C, notifiable diseases) never wait on
     billing or scheme status.

## 2. Key Context Dimensions

### Patient Residence
- Read at `as_of` from existing dated `patient_addresses` (`valid_from <= as_of < valid_until`,
  precedence `current > temporary > permanent`), so moving later never rewrites rules on
  past encounters.
- Drives domicile checks (e.g., CMCHIS stays home-state; merged PM-JAY base stays portable
  with home-state SHA payment) and optional extra recipients on notifiable diseases (set
  union of facility DSO + residence DSO so no report is missed).
- Births, deaths, and MLC stay `facility`-anchored. Foreign nationals (`nationality_id`
  mismatch) trigger `facility`-anchored FRRO Form C and passport/visa tracking as desk
  tasks, never clinical blocks.

### Teleconsult Patient Location
- `setting.patient_location` (`country`, `state?`) gates whether a teleconsult is lawful.
- Under India's Telemedicine Practice Guidelines 2020 (§1.2, §1.3.1), an Indian RMP may
  consult patients anywhere in India without target-state registration, but consultations
  for patients outside India are out of scope. Foreign regimes (e.g., UAE DHA) require
  local licensing and affiliation.
- Until a target foreign country pack exists, scheduling a teleconsult with
  `patient_location.country != facility.country` returns a clear refusal (`422`), rather
  than guessing foreign law.
- Drug-list enforcement reads `pharmacy_catalog.drug_schedule` plus `modality`
  (`video | audio | text`) and `is_follow_up`: Schedule X and NDPS are hard-blocked (`422`),
  List A drugs on audio/text first consults raise a recorded advisory, and the Rx prints
  consult mode plus council registration number.

### Practitioner Registration
- Store a set of registrations `(council, state, number, valid_until)` via
  `employee_credentials` rather than relying solely on the single-state
  `doctor_profiles.state_council_*` columns.
- Teleconsults in India accept any valid Indian medical register (`practitioner` anchor).
- Physical practice in a state without a matching registration logs a warning for the
  medical superintendent and creates an HR task; it never blocks clinical care or OT lists.

## 3. Current Repo State & Sequencing After `encounters.facility_id`

`country_packs/mod.rs` already defines static national packs (`PackRegistry`, currency,
timezone, privacy law, `ClaimsStandard`, `EuComplianceOverlay`,
`emergency_stabilization_mandate`). `facilities` already carries geography and `shared_*`
flags, and `patient_addresses` already tracks dated residence. However, `encounters`,
`admissions`, `invoices`, `lab_orders`, and `prescriptions` carry only `department_id` —
none record which facility an event happened at.

| Phase | Change | Depends on |
|---|---|---|
| **1. Facility anchor (first)** | Add nullable `encounters.facility_id REFERENCES facilities(id)` + batched per-tenant backfill, facility picker/badge, print-header lookup, and `RuleCtx::for_encounter`. One column covers admissions, invoices, lab orders, and prescriptions via `encounter_id`. | None (unblocks all state rules) |
| **2. Teleconsult context** | Add `patient_country_id`, `patient_state_id`, `modality`, `is_follow_up` on `tele_consultations`; ship pure `tele_rx_check` (TPG §1.2 scope refusal, Schedule X/NDPS block, List A advisory) and Rx mode print. | Phase 1 (`encounters.facility_id`) |
| **3. Deferred anchors (by trigger)** | `performing_facility_id` on lab/imaging reports (first cross-state chain lab); visa identifier + FRRO Form C desk task (first international desk); structured `mlc_cases` incident state/district (accident-scheme adapter); multi-state `employee_credentials` check (cross-state visiting staff); `payers[*].home_state` (Who-pays / PM-JAY portability). | Phase 1 + named trigger |
