# Regulation, Licences and Audits Map: running a hospital in India (first country pack)

Date: 2026-12-01. Scope: what a private multi-specialty hospital in India must hold, obey, prove and survive, mapped to MedBrains code.

> **Not legal advice.** This is a product-research map. Validity periods, fees and penalties differ by state and change through notifications. Anything not confirmed against an official source is marked **[unverified]**. Check with the issuing authority or counsel before relying on any row.

**Overlaps, cited rather than repeated:**
- `medbrains/RFCs/COMPLIANCE-GAP-2026-10.md`: the per-criterion NABH (ACMSRC checklist, 1,405 rows), DPDP and ABDM gap review, plus a 25-item fix list.
- `medbrains/docs/compliance/certification-readiness.md`: the SOC 2, ISO and HIPAA control map and the proposed "Compliance Center" UI.
- `medbrains/docs/compliance/EVIDENCE-PACK.md`, `INCIDENT-RESPONSE.md`, `ACCESS-REVIEW.md`, `pharmacy-returns.md`, `nabh-case-sheet-mrd-linkage.md`.

This file adds what those leave out: the **licence and registration layer**, the **recurring audit and inspection layer**, a **compliance calendar**, and a **software-role classification** for each obligation. A few points in the October gap doc have moved since it was written. For example, the NHCX handler is now registered at `crates/medbrains-server/src/main.rs:956`, and `dpdp_consents` now has a writer at `crates/medbrains-patients/src/dpdp_consent.rs:111`. I re-checked only the items cited below.

Status key for "MedBrains today":
- **Exists**: there is a writer, a screen, and the rule is enforced or the evidence is produced.
- **Partial**: some of that exists, but there is no enforcement, no screen, or no output.
- **Missing**: nothing found in `crates/`, `apps/web/src`, or the migrations.

---

## 1. Licences and registrations

Most licences are state subjects, so the issuing body and the renewal cycle differ by state. The table gives the usual central pattern.

| # | Licence / registration | Issuing authority | Validity / renewal | Key documents | Typical suspension / cancellation triggers | MedBrains today |
|---|---|---|---|---|---|---|
| 1 | **Clinical establishment registration.** Central: Clinical Establishments (Registration and Regulation) Act 2010, in force in the states and UTs that adopted it. Others have their own Acts, e.g. TN Private Clinical Establishments (Regulation) Act 1997, Karnataka KPME Act 2007, Maharashtra Nursing Homes Act, WB CE Act 2017, Kerala CE Act 2018 | District registering authority (CEA states) or state DHS / DMS | CEA: provisional registration first, then permanent once minimum standards are met. Provisional renewal and permanent validity periods: **[unverified]**, they vary by state | Ownership and staff lists, infrastructure, minimum-standards self-declaration, fee display, BMW authorisation | Failing minimum standards, operating unregistered, not displaying rates (CEA rules require display of charges and adherence to a state-fixed range where notified) | **Partial.** A generic licence row in `facility_regulatory_compliance` (`0360_regulatory.sql:346`), with no licence type and no document upload |
| 2 | **Building plan approval + occupancy / completion certificate** | Municipal corporation / town planning | One-time (occupancy). Re-approval after structural change | Sanctioned plan, structural stability, NBC compliance | Unauthorised construction, change of use | **Missing.** No field for it |
| 3 | **Fire NOC** (state Fire Service Act; NBC 2016 Part 4) | State fire and emergency services | Renewal is periodic, often 1 to 3 years by state: **[unverified]** | Fire-fighting system layout, drill records, extinguisher service, electrical safety | Failed inspection, lapsed renewal, blocked exits. Post-fire sealing orders are common | **Partial.** `fms_fire_noc` table plus `crates/medbrains-facilities/src/facilities.rs`, and the web tabs `pages/facilities/fire-safety-tab.tsx` and `fire-drills-section.tsx` |
| 4 | **Bio-Medical Waste authorisation** (BMW Management Rules 2016, Form II application) | State Pollution Control Board / Pollution Control Committee | The term is set in the authorisation itself. Renewal is applied for before expiry (state guidance cites 90 days) **[validity term unverified]** | CBWTF agreement, segregation plan, training records, BMW register | Failing to file the annual report, no CBWTF tie-up, mixing waste, no barcoded bags | **Partial.** `pages/infection-control/biowaste-tab.tsx`, `bmw_*` tables. No Form II record, no expiry tracking |
| 5 | **Consent to Establish / Operate** (Water Act 1974, Air Act 1981). Needed for the ETP/STP, the DG set and the incinerator | SPCB | Consent to Operate is renewed periodically, with the term set by SPCB category (hospitals are usually Orange or Red by bed count) **[unverified]** | Effluent analysis, stack monitoring, DG stack height | Exceeding discharge limits, operating without consent | **Missing.** `water-quality-tab.tsx` covers potable water only |
| 6 | **Retail drug licence** (D&C Rules 1945, Forms 20/21; Form 20-F/20-G for Schedule X; Form 20B/21B wholesale). Application form numbers vary by state portal | State Drugs Control / Licensing Authority | Perpetual as long as a **retention fee is paid before each 5-year period ends** (Rule 63, amended). Schedule X licences need a 5-yearly self-declaration (Delhi guidance) | Registered pharmacist (full-time), premises area, refrigeration, layout | Selling without a pharmacist, Schedule H/H1/X record lapses, sale of NSQ or expired stock, missing H1 register | **Partial.** Licence row only. No retention-fee due date, and no pharmacist-on-duty check at sale |
| 7 | **NDPS: Recognised Medical Institution (RMI)** under the NDPS (Amendment) Act 2014 and the 2015 Rules, for Essential Narcotic Drugs (morphine, fentanyl, methadone) | State Drugs Controller (the designated authority) | **[unverified]**, state practice varies | Named responsible person, storage (double-lock), consumption records | Register discrepancies, loss or diversion, missing the annual return | **Exists (register).** NDPS register with balance, report and a witness field: `crates/medbrains-pharmacy/src/lib.rs:4610-4866`, `:376`. The RMI licence itself is only a generic row |
| 8 | **Blood centre licence** (D&C Rules Part XII-B; Form 27C application, Form 28C licence) | State Licensing Authority + CDSCO (Central Licence Approving Authority) | Fixed term with renewal **[unverified: commonly cited as 5 years]** | Medical officer and technical staff, equipment, NACO/NBTC standards, SOPs | TTI testing lapses, expired components issued, no qualified MO | **Partial.** Blood-bank module present. The licence is a generic row. TTI block is gap item #3 in COMPLIANCE-GAP |
| 9 | **PC-PNDT registration** (PCPNDT Act 1994, Rules 1996). Covers every USG machine, genetic clinic and lab | District Appropriate Authority | **5 years**, renewed on Form E (verified, indiacode notification) | Machine list with serials, qualified sonologist, Form F capability, signage ("sex determination not done") | Missing or incomplete Form F (courts treat that as a violation in itself), an unregistered machine, a sonologist not registered. Machines can be sealed | **Exists.** `pcpndt_equipment`, `pcpndt_forms`, and `crates/medbrains-regulatory/src/form_f.rs`, which blocks report verification until both declarations are recorded; `pages/regulatory/pcpndt-tab.tsx` |
| 10 | **MTP site approval** (MTP Act 1971, amended 2021; MTP Rules) | District-level committee / CMO | **[unverified]** | Trained RMP, equipment, Form A approval | Procedures at an unapproved site, missing opinion forms and register | **Missing.** No MTP module (only AI-redaction references in `crates/medbrains-core/src/ai_redact/sensitive.rs`) |
| 11 | **AERB licence / registration** (Atomic Energy Act 1962; AE (Radiation Protection) Rules 2004) for X-ray, CT, C-arm, cath lab, mammography, and for nuclear medicine and radiotherapy | AERB through the **eLORA** portal | Expiry is printed on the licence. The renewal window opens 30 days before expiry (AERB guidance). Term **[unverified]** | Type-approved equipment, QA test reports, a nominated RSO, TLD badges for staff, room shielding layout | Unlicensed operation, no RSO, no dosimetry, overexposure | **Exists.** `crates/medbrains-radiology/src/radiation_safety.rs` tracks the equipment licence, eLORA ID, expiry, RSO, QA dates and TLD dosimetry against the 20/30 mSv limits (migration 1330) |
| 12 | **Lift licence** (state Lifts Act / Rules) | State electrical inspectorate / lift inspector | Annual renewal in many states **[unverified]** | Maintenance contract, load test | Lapsed inspection | **Missing** |
| 13 | **DG set and electrical installation approval** (CEA (Measures relating to Safety and Electric Supply) Regulations 2023; state rules) | Electrical Inspectorate | Periodic inspection **[unverified]** | Single-line diagram, earthing tests | Unsafe installation | **Missing** (BME covers medical equipment, not plant) |
| 14 | **FSSAI registration or licence** for the kitchen and canteen (FSS Act 2006) | FSSAI / state food safety commissioner (on the FoSCoS portal) | Chosen term of 1 to 5 years; registration vs licence depends on turnover **[thresholds unverified]** | FoSTaC-trained supervisor, water test, pest control | Hygiene failures, an expired licence | **Partial.** FSSAI audits in `crates/medbrains-diet/src/lib.rs:866`, plus an FSSAI field in procurement |
| 15 | **Trade licence** (municipal) | Municipal corporation | Usually annual **[unverified]** | Property documents | Non-renewal | **Missing** |
| 16 | **GST registration** (CGST Act 2017) | GSTN | Ongoing; returns are periodic | PAN, premises | Non-filing leads to cancellation | **Partial.** E-invoice and GSTR mapping in `crates/medbrains-billing/src/{lib,accounting}.rs` |
| 17 | **Shops & Establishments registration** (state Act) | State labour department | Varies by state, some lifetime **[unverified]** | Employee count | Non-registration | **Missing** |
| 18 | **ESI and EPF codes** (ESI Act 1948, EPF Act 1952; consolidated into the Code on Social Security 2020) | ESIC, EPFO | Ongoing; monthly contributions | Employee master | Late deposit brings damages and interest | **Partial.** PF/ESI/PT computed in `crates/medbrains-payroll/src/lib.rs:21`. No ECR or challan file |
| 19 | **Ambulance**: transport permit, fitness certificate, insurance, PUC; state ambulance norms (AIS-125 build standard) | RTO / state transport | Permit and fitness run on RTO cycles | Vehicle documents, equipment list | Expired fitness or permit | **Partial.** Fitness, insurance and permit expiry fields in `crates/medbrains-ambulance/src/lib.rs:53-56`. No alert verified |
| 20 | **ABDM Health Facility Registry (HFR) ID** | NHA (ABDM) | Ongoing; voluntary but needed for ABDM, DHIS incentives and PM-JAY/NHCX | Facility profile, verified by the state | Non-verification | **Partial.** Permission `abdm.hfr.register` (`crates/medbrains-core/src/permissions.rs:4296`). The outbox handler gap is item #24 in COMPLIANCE-GAP |
| 21 | **Professional registrations** for each doctor, nurse and pharmacist (NMC/SMC, INC/SNC, PCI/SPC) | Councils | Renewal cycles by council **[unverified]** | Certificates | Practising on a lapsed registration | **Exists.** `pages/regulatory/staff-credentials-tab.tsx` |
| 22 | **Ethics Committee registration** (NDCT Rules 2019, Rule 8 for clinical trials; DHR for biomedical research) | CDSCO / DHR | Fixed term **[unverified]** | EC composition, SOPs | Non-compliant composition | **Partial.** IRB submission tracking in `crates/medbrains-ancillary/src/clinical_trials.rs:843`. EC registration itself is not tracked |
| 23 | **THOA registration** for transplant centres and retrieval sites (THOA 1994; Rules 2014) | State Appropriate Authority | Fixed term **[unverified]** | Authorisation committee, brain-stem death certification board | Commercial dealing, missing committee approval | **Missing.** Only consent print fragments in `crates/medbrains-print-data/src/consent.rs` |

Also needed but not detailed here:
- Narcotic and spirit (rectified spirit) permits under the state excise department.
- A radiation source permit for Cs/Co sources.
- Medical gas cylinder storage licence from PESO (Gas Cylinders Rules 2016), which applies above set storage quantities.
- Legal metrology verification of weighing scales.
- Petroleum licence for HSD storage above threshold.
- Registration as a "Data Fiduciary" is **not** a licence under DPDP. Significant Data Fiduciary status comes by government notification.

**Other countries, briefly.** The same layering applies everywhere: a facility licence, building and fire, waste, controlled drugs, radiation, a pharmacy permit, food, labour, and payer enrolment.
- **US**: state facility licence and CON (some states); CMS certification via Conditions of Participation (often deemed through Joint Commission); DEA registration; state pharmacy board; NRC or Agreement State radiation licences; CLIA lab certificate.
- **UK**: CQC registration; MHRA (blood, devices); Home Office controlled-drugs licences; IR(ME)R and IRR17 for radiation.
- **UAE**: DoH Abu Dhabi, DHA or MOHAP facility licence, with Malaffi/NABIDH HIE connection mandatory.
- **KSA**: MOH licence, CBAHI accreditation (mandatory), NPHIES for claims.

So the product needs one licence model that is typed, authority-scoped, document-backed and expiry-driven, with a country pack that seeds the types. It should not be per-country code.

---

## 2. Laws that govern daily operations

| Law | What it demands operationally | Software touchpoint | MedBrains today |
|---|---|---|---|
| **DPDP Act 2023 + DPDP Rules 2025** (notified 13/14 Nov 2025). Rules 1, 2 and 17-21 apply at once; Rule 4 (consent managers) after 12 months; Rules 3, 5-16, 22 and 23 after 18 months, around **May 2027** | Notice and consent with stated purposes; easy withdrawal; security safeguards; breach notice to the Data Protection Board and to affected persons (detailed report within 72 h); 1-year log retention; principal rights (access, correction, erasure, nominee, grievance); verifiable parental consent for children; processor contracts; published DPO contact | Consent ledger, rights desk, breach timer, log retention, processor register | **Partial.** Consent ledger with withdrawal as a new row (`crates/medbrains-patients/src/dpdp_consent.rs`); privacy requests (migration 1083); breach register with 6 h CERT-In and 72 h DPB clocks (`crates/medbrains-security/src/breach.rs`); processors (`crates/medbrains-security/src/processors.rs`); officers, policies and drills (`crates/medbrains-regulatory/src/dpdp_*.rs`, migration 1290). Log retention gap is #17 in COMPLIANCE-GAP |
| **IT Act 2000 + SPDI Rules 2011** (SPDI stays in force until DPDP fully applies); **CERT-In Directions 2022** | Reasonable security practices; report cyber incidents to CERT-In within 6 h; keep ICT logs 180 days in India; sync clocks to NTP from NIC/NPL | Incident timer, log store in India, time sync | **Partial.** CERT-In clock exists in `breach.rs`. Log retention gap as above |
| **Aadhaar Act 2016 + Puttaswamy (2018)** | Aadhaar cannot be compulsory for treatment. Store only masked Aadhaar or a reference (UIDAI vault rules); authenticate only through permitted channels (ABHA via Aadhaar OTP under ABDM) | Masking, no forced field | **Exists.** Aadhaar masked/hash storage cited in `docs/compliance/certification-readiness.md` (`boundary_filter.rs`) |
| **Consumer Protection Act 2019** (medical negligence; *IMA v. V.P. Shantha* 1995 brought medical services under consumer law) | Informed consent, complete records, fee transparency, grievance handling. The record is the defence | Consent capture, tamper-evident record, audit trail | **Partial.** Consent module (`pages/consent/`); English-only consent print (COMPLIANCE-GAP §28) |
| **BNSS 2023** (in force 1 Jul 2024; replaces CrPC), **BNS 2023**, **BSA 2023** (electronic evidence certificate, s.63) | MLC registration and **police intimation**; **s.397 BNSS**: free first aid or treatment for victims of listed sexual offences and acid attack, plus immediate police information (successor to CrPC s.357C); preserving evidence and chain of custody; POCSO s.19 mandatory reporting | MLC register, intimation timer, free-treatment billing override, evidence log | **Partial.** MLC + police-intimation permissions and screens (`crates/medbrains-emergency/src/lib.rs:406,689`). Automatic dispatch was gap #11. No s.397 zero-bill rule found |
| **Mental Healthcare Act 2017** | Advance directives, nominated representative; admission categories (independent, supported) with timelines; restraint and seclusion registers; ECT only with anaesthesia and restrictions; reporting to the Mental Health Review Board; confidentiality | Admission-type state machine, restraint timer, MHRB notices | **Partial.** Structured MHCA records and a restriction flag (migrations 1198, 1199). Enforcement on reads is gap #16 |
| **THOA 1994 + Rules 2014** | Brain-stem death certification by a board (Form 10) and its declaration; authorisation committee approval for living donors; NOTTO/SOTTO reporting; required request to families of potential donors in ICUs **[unverified wording]** | Forms, committee workflow, registry reporting | **Missing** |
| **NDPS Act 1985** | Essential Narcotic Drugs register, double lock, balance reconciliation, annual returns | Register enforced at dispense | **Exists** (register). Dispense blocking without a register entry: verify |
| **Drugs & Cosmetics Act 1940 / Rules 1945** | Schedule H/H1 warnings; **H1 register** (prescriber, patient, drug, quantity) kept for 3 years **[unverified]**; Schedule X duplicate prescription retained 2 years **[unverified]**; pharmacist supervision; no NSQ or expired sale; recall compliance | Schedule flags, H1 register, block X without a duplicate record, FEFO, recall | **Partial.** Schedule fields in `pharmacy_catalog`; recall screen is gap #21 |
| **PCPNDT Act 1994** | Form F for every scan, **kept for 2 years or until legal proceedings end**; monthly report to the Appropriate Authority by the 5th (per guidance; not needed where Form F is filed online); register machines; signage | Form F gate, monthly export | **Exists** (gate). Monthly AA report: not found |
| **MTP Act (2021 amendment)** | Opinion of one RMP up to 20 weeks, two RMPs for 20-24 weeks (special categories), medical board beyond; confidentiality (identity disclosed only to a person authorised by law); statutory forms (opinion, admission register, monthly report) | Gestational-age rules, opinion forms, register | **Missing** |
| **Registration of Births and Deaths Act 1969 (amended 2023)** | Hospital reports every birth and death to the registrar **within 21 days**; digital registration via CRS; MCCD (Form 4/4A) for every death | CRS event worklist, MCCD print | **Exists.** `crates/medbrains-mrd/src/crs.rs` (migration 1315) with list, form and record routes. MCCD Form 4 refs in `crates/medbrains-ipd`, `crates/medbrains-mrd/src/crs.rs` |
| **Epidemic Diseases Act 1897 (2020 amendment); IDSP/IHIP; state notifiable lists; Nikshay (TB)** | Notify listed diseases (S/P/L forms weekly on IHIP; immediate notice for outbreaks); TB notification is mandatory for private providers (2012 order) | Automatic detection, worklist, IHIP/Nikshay export | **Exists.** `crates/medbrains-platform/src/notifiable.rs` (migration 1230), IHIP reporting unit (1275), `crates/medbrains-platform/src/nikshay.rs` (1260) |
| **Labour codes** (Wages, IR, Social Security and OSH Codes, 2020; brought into force Nov 2025 **[unverified date]**); Payment of Gratuity; Maternity Benefit; POSH Act 2013 | Wage registers, statutory contributions, working hours and overtime (nurses' shifts), an Internal Committee under POSH with an annual report | Payroll, rostering, POSH case register | **Partial.** Payroll statutory heads exist. No POSH register found |
| **New Drugs and Clinical Trials Rules 2019 + ICMR National Ethical Guidelines (2017)** | EC approval before enrolment; CTRI registration; informed consent with audio-video recording for vulnerable participants in specified cases; **SAE reported within 24 h** by the investigator, with an analysed report within 14 days **[unverified]**; compensation for trial injury | Trial registry, consent AV, SAE clock | **Partial.** AE/SAE log and IRB submissions in `crates/medbrains-ancillary/src/clinical_trials.rs:547,843`; `pages/clinical-trials/` |
| **ABDM** (NHA policy, Health Data Management Policy) | ABHA creation and linking with consent; care-context linking; FHIR (NRCeS) records; HFR/HPR registration; consent artefacts | M1-M3 flows | **Partial.** Consent artefacts (migrations 1111-1114). Detail in COMPLIANCE-GAP §5 |
| **CGHS / ECHS / PM-JAY empanelment terms** | Package rates, pre-authorisation within set hours, no extra charge to the beneficiary, mandatory display, TMS/NHCX claims, beneficiary feedback, grievance, PM-JAY anti-fraud triggers | Package pricing, preauth timer, no-balance-billing guard, claim packets | **Partial.** PM-JAY and NHCX wire in `crates/medbrains-core/src/nhcx_wire.rs`; NHCX handler registered at `main.rs:956`. No "no balance billing" guard verified |
| **GST on healthcare** | Healthcare services by a clinical establishment are exempt. Some items are taxable: non-ICU room rent above ₹5,000/day without ITC (2022 change), pharmacy sales to OPD patients, canteen, cosmetic procedures | Per-line taxability rules | **Partial.** GST fields and e-invoice; room-rent rule not verified |

---

## 3. Accreditation

### NABH (hospital standard, 6th edition, effective 1 Jan 2025)
- **Structure.** The 10-chapter approach is kept. There are **639 objective elements, 105 of them "Core"** (NABH 6th edition PDF). Applicants who paid fees by 31 Dec 2024 could choose either edition; applications after that date use the 6th. The chapter set follows the 5th edition: AAC (access, assessment, continuity), COP (care of patients), MOM (medication management), PRE (patient rights and education), HIC (infection control), PSQ (patient safety and quality), ROM (responsibilities of management), FMS (facility management and safety), HRM, IMS (information management). Element levels (Core / Commitment / Achievement / Excellence) carry over from the 5th edition; exact 6th-edition naming is **[unverified]**.
- **Entry level vs full.** Entry-level certification (a reduced set of elements, valid for a shorter period) is a stepping stone for smaller hospitals and is used by some payers, such as PM-JAY incentives. Full accreditation runs a multi-year cycle. Exact current validity terms are **[unverified]**: the 5th-edition era used 4-year full accreditation with surveillance, and 2-year entry level.
- **Cycle.** Self-assessment and online application, then document review. An optional **pre-assessment** follows, then the **final assessment** (assessors on site, typically 2 to 4 days by bed count). The hospital closes non-conformities within a deadline (NC closure report), the accreditation committee decides, and **surveillance** visits follow mid-cycle. **Renewal** is applied for before expiry. NABH can also make unannounced visits after complaints or sentinel events.
- **What assessors check.**
  - *Tracer walks*: they follow a patient from registration to discharge and a drug from purchase to administration.
  - *Record sampling*: initial assessment within the defined time, care plan, consent, high-risk medication double-check, discharge summary content.
  - *Staff interviews*: code drills, hand hygiene, fire evacuation.
  - *Committee minutes and the quality-indicator trend*.
  - *Licences on file*: they cross-check Section 1, and an expired fire NOC or BMW authorisation is a common major finding.
- **Documentation.** Expected: an apex quality manual; departmental SOPs (document-controlled, with version, approval and review date); policies required by specific objective elements; committee terms of reference and minutes (quality, infection control, pharmacy and therapeutics, medical records, ethics, safety, mortality); training records with competency assessment; credentialing and privileging files; incident and RCA records.
- **Quality indicators.** Hospitals track a defined indicator set monthly, roughly 30+ in earlier editions, and analyse and act on it. Examples: time for initial assessment; medication errors; needle-stick injuries; HAI rates (CAUTI, CLABSI, VAP, SSI); return to ICU within 48 h; unplanned return to OT; transfusion reactions; patient falls; pressure ulcers; mortality; waiting time; discharge time; patient satisfaction. Data goes to NABH with the surveillance and renewal cycle. The exact 6th-edition list is **[unverified]**.
- **MedBrains today.** **Partial.**
  - Accreditation tab: `pages/quality/accreditation-tab.tsx`.
  - Mock surveys: `pages/regulatory/mock-surveys-tab.tsx`.
  - Checklists with scoring: `crates/medbrains-regulatory/src/checklist_score.rs`.
  - Committees, documents, audits and indicators: `pages/quality/*`.
  - Indicators are entered by hand. `auto_calculated` exists in `crates/medbrains-quality/src/lib.rs:68`, but no compute job was found. The ACMSRC checklist scores 37.6% Met (COMPLIANCE-GAP §1).

### NABL (labs; ISO 15189:2022)
- Accreditation runs on a cycle with annual surveillance **[validity term unverified]**.
- It demands: IQC (Levey-Jennings, Westgard rules); EQAS/PT participation for every accredited test; measurement uncertainty; method verification; calibration traceability; competency; document control; complaint and NC/CAPA handling; management review.
- **MedBrains today: Partial.** NABL documents tab (`pages/regulatory/nabl-documents-tab.tsx`). Calibration lock exists in `crates/medbrains-bme/src/calibration_lock.rs` (gap #8 looks addressed; recheck that results are blocked).

### JCI (briefly)
- JCI uses a 3-year cycle with unannounced elements, the International Patient Safety Goals, tracer methodology, and an "Accreditation Participation Requirements" chapter.
- Relevant where the hospital targets medical tourism. Other countries' equivalents: CBAHI (KSA, mandatory), DoH/JAWDA (Abu Dhabi), Joint Commission (US deemed status), ACHS (Australia), CQC ratings (UK, regulatory rather than voluntary).
- Product implication: **one standards/elements register keyed by framework**. This already exists as `compliance_requirements(framework, requirement_code)` in `0360_regulatory.sql:296`. Seed it per framework.

---

## 4. Audits and inspections

### Internal (run by the hospital)

| Audit | Frequency (typical) | Who | Evidence demanded | Typical findings | Consequence | MedBrains today |
|---|---|---|---|---|---|---|
| Clinical audit (topic-based, e.g. sepsis bundle, antibiotic prophylaxis timing) | Quarterly / yearly per topic | Clinical audit committee | Audit design, sample, criteria, re-audit loop | Not closing the loop | NABH PSQ NC | **Partial.** Generic `quality` audits (`crates/medbrains-quality/src/lib.rs:1590-1716`) |
| Medical record audit (completeness, legibility, timing) | Monthly sample, often 5-10% of discharges **[unverified norm]** | MRD committee | Checklist scores, deficiency follow-up | Unsigned notes, missing consent, late discharge summary | NABH AAC/IMS NC; weak medico-legal defence | **Partial.** Case-sheet completeness `crates/medbrains-mrd/src/lib.rs:1476`. No sampled audit workflow |
| Prescription audit (legibility, generic names, dose, high-alert, antibiotic) | Monthly | Pharmacy & therapeutics committee | Sample, error categories | Brand-only prescriptions, incomplete orders | MOM NC | **Exists.** `crates/medbrains-pharmacy/src/lib.rs:6306 prescription_audit` (scope to verify) |
| Infection control audits (environment, OT, CSSD, BMW segregation, device bundles) | Weekly to monthly | ICN / HICC | Checklists, cultures, HAI rates | Bundle non-compliance | HIC NC | **Exists.** `pages/infection-control/{surveillance,biowaste,sharps-safety}-tab.tsx` |
| Hand hygiene (WHO 5 moments observation) | Monthly | ICN | Opportunities vs actions, by role | Low physician compliance | HIC NC | **Exists.** `pages/infection-control/hygiene-tab.tsx` |
| Antimicrobial stewardship (DDD/DOT, restricted drug approvals, culture-guided de-escalation) | Monthly / quarterly | AMS team | Consumption data, AWaRe mix | Reserve drugs without approval | HIC/MOM NC; ICMR AMSP expectations | **Partial.** `stewardship-tab.tsx`. Enforcement at prescription is gap #2. DDD feed is gap #23 |
| Mortality & morbidity review / death audit | Every death reviewed; monthly meeting | Mortality committee | Death summary, classification (expected or unexpected), action items | No action tracking | PSQ NC | **Partial.** `mortality_review` in `crates/medbrains-quality/src/lib.rs`. No per-death mandatory worklist |
| Incident / sentinel event RCA | Per event; RCA within a set time **[unverified]** | Quality / patient safety | Report, RCA, CAPA | Under-reporting, no CAPA | PSQ NC | **Exists.** `pages/quality/incidents-tab.tsx`. Anonymity bug is gap #10 |
| Fire drill / mock code drills (blue, red, pink, yellow) | Fire drills often quarterly per area / shift; code drills periodic **[unverified]** | Safety officer | Drill log, timings, debrief | Drills not covering night shift | FMS NC; fire NOC renewal risk | **Exists.** `fire-drills-section.tsx`, `compliance_drills` (1290) |
| Internal quality audit (all departments vs standard) | Twice a year **[unverified]** | Internal auditors | NC register, closure | Repeat NCs | Pre-assessment failure | **Partial.** Checklists + mock surveys |
| Financial / statutory audit | Annual (Companies Act / trust law); internal audit quarterly | CA firm | Books, fixed assets | Revenue leakage, unbilled services | Qualified opinion | **Partial.** Billing audit log (`billing_audit_log`, hash-chain is gap #17) |
| Inventory / stock audit (pharmacy, stores, NDPS physical vs book) | Monthly cycle counts; NDPS daily balance; annual physical verification | Stores, pharmacy, finance | Count sheets, variance write-off approvals | Expired stock, NDPS variance | Drug licence action; NDPS offence | **Partial.** NDPS balance exists. Cycle-count workflow not confirmed (`crates/medbrains-materials/src/ops.rs` [not verified]) |
| Equipment / calibration audit | Per PM schedule | BME | Calibration certificates, PM logs | Overdue calibration | FMS NC; invalid results | **Exists.** BME + calibration lock |
| Access review (who can see what) | Quarterly | IT / DPO | Review sign-off | Orphan accounts | DPDP safeguard failure | **Partial.** `docs/compliance/ACCESS-REVIEW.md` |

### External (done to the hospital)

| Inspection | Frequency | Who | Evidence demanded | Typical findings | Consequence | MedBrains today |
|---|---|---|---|---|---|---|
| Drug inspector (retail, blood centre, NDPS) | Unannounced; risk-based | State drugs control (blood: joint with CDSCO) | Licence, pharmacist present, H1 register, purchase bills, NDPS register, cold chain, expiry segregation | No pharmacist on duty, H1 gaps, expired stock not segregated | Suspension or cancellation; prosecution | **Partial.** Registers exist. No "inspector pack" export |
| PCPNDT Appropriate Authority | Periodic and surprise | District AA / inspection team | Form F (2 yrs), registration, machine list, signage, monthly reports | Incomplete Form F | Machine sealing; registration suspended; prosecution | **Exists** (Form F). AA report export missing |
| SPCB (BMW, consents) | Periodic; on complaint | SPCB | Authorisation, BMW register, CBWTF manifests, Form IV annual report (**by 30 June**, for Jan-Dec), training | No daily register, wrong colour coding | Closure direction; environmental compensation | **Partial.** No Form IV generator found |
| Fire department | At NOC renewal; random | Fire services | Systems tested, drill logs, exits | Expired extinguishers | NOC refused; sealing | **Partial** |
| AERB | Inspection; regulatory | AERB | Licence, QA, TLD records, RSO | Lapsed QA, no TLD | Equipment decommission order | **Exists** |
| NABH surveillance / renewal | Mid-cycle + renewal; unannounced possible | NABH assessors | Section 3 | NC closure lapses | Suspension or withdrawal of accreditation | **Partial** |
| NABL surveillance | Yearly | NABL assessors | IQC/EQAS, uncertainty | EQAS outliers without CAPA | Scope reduction | **Partial** |
| Insurance / TPA claim audits | Per claim and retrospective | TPAs, insurers | Case papers, bills, preauth match, investigation reports | Unjustified LOS, upcoding, missing documents | Claim denied or clawed back; de-empanelment | **Partial.** `pages/billing-tpa-pipeline.tsx`, `pages/insurance/` |
| PM-JAY audits (medical audit, beneficiary verification, field audit, anti-fraud analytics) | Ongoing; triggered | SHA / NHA, ISA | Beneficiary photos and ID at admission and discharge, clinical notes, package-wise documents | Ghost beneficiaries, unnecessary procedures, extra charges | Penalties, suspension, de-empanelment, FIR | **Partial** |
| CGHS / ECHS inspection | Periodic | CGHS / ECHS | Rate compliance, cashless admission | Refusing cashless | De-empanelment | **Missing** (no empanelment register) |
| Income-tax / GST audit | Annual returns; assessment on notice | IT department, GST officers | Books, invoices, TDS | ITC on exempt supplies | Demand plus penalty | **Partial** |
| Labour inspections (ESI, EPF, S&E, Factories where applicable) | On complaint; random | Labour department, ESIC, EPFO | Registers, challans | Contract staff not covered | Damages, prosecution | **Partial** |
| FSSAI | Periodic | Food safety officer | Licence, hygiene | Pest control lapses | Improvement notice; suspension | **Partial** |
| Clinical establishment authority | At registration / renewal; on complaint | District authority | Minimum standards, rate display | No rate display | Penalty; cancellation | **Missing** (no rate-display artefact) |
| CDSCO / EC inspection for trials | Risk-based | CDSCO | Trial master file, consent AV, SAE timelines | Late SAE | Trial suspension | **Partial** |

---

## 5. Compliance calendar

"Typical" timings; several of them are state-specific. **[unverified]** applies wherever Sections 1-4 say so.

| Cadence | Obligations |
|---|---|
| **Daily** | NDPS balance and double-lock check. BMW segregation and handover to the CBWTF (manifest), BMW daily register. Fridge and cold-chain temperature logs (pharmacy, blood, vaccines). Crash-cart check. Hand-hygiene spot observations. Notifiable-disease worklist review. MLC police intimations sent. CRS events from births and deaths (each due within 21 days). Blood-bank stock and expiry. Incident triage. CERT-In clock (6 h) when an incident occurs. |
| **Weekly** | IHIP S/P/L reporting. Infection-control rounds. Pharmacy expiry sweep (FEFO, near-expiry). Equipment PM due list. Quality-indicator data entry for weekly KPIs. |
| **Monthly** | PCPNDT monthly report to the Appropriate Authority (by the 5th, per guidance). Quality indicators compiled and committee review. Prescription audit. Medical-record audit sample. Hand hygiene and AMS reports (DDD/DOT). Mortality & morbidity meeting. Stock cycle counts. EPF/ESI deposits and returns (ECR around the 15th **[unverified]**). GST returns (GSTR-1 / GSTR-3B monthly or QRMP). TDS deposit. Fire extinguisher visual checks. MTP monthly report (if approved). PM-JAY claims reconciliation. |
| **Quarterly** | Committee meetings (HICC, P&T, quality, safety, MRD). Fire drills per area/shift **[unverified]**. Access review. Internal audit cycle. TDS returns. Mock code drills. AERB personnel TLD dosimetry period (quarterly badge cycle common **[unverified]**). |
| **Half-yearly** | Internal quality audit (NABH). DG set and electrical checks **[unverified]**. |
| **Yearly** | BMW **Form IV annual report by 30 June** (for the prior calendar year). Statutory financial audit and IT return. GST annual return (GSTR-9/9C where applicable). NDPS annual return **[unverified]**. POSH annual report. Lift licence renewal **[unverified]**. Licence expiry review for all Section 1 rows. Staff registration renewals. AERB QA tests (annual for most diagnostic units **[unverified]**). Calibration certificates. Policy and SOP review (document control). Management review (NABH/NABL). DPDP security and log-retention review (1-year log keep). Disaster/DR drill. |
| **Multi-year** | PCPNDT registration renewal (5 y). Drug licence retention fee (each 5 y). Blood centre licence **[term unverified]**. AERB licences (per certificate). Fire NOC (per state). CE registration. NABH / NABL / JCI renewal (per cycle). FSSAI (1-5 y as chosen). |
| **Event-driven** | Breach: DPB without delay, detailed report in 72 h, notice to principals. SAE: 24 h. Sentinel event: RCA. Death: MCCD, CRS, mortality review. Notifiable disease: immediate or weekly. MLC: intimation. Equipment change: AERB/PCPNDT intimation. Change of premises or ownership: licence amendments. |

**MedBrains today.** The calendar engine exists: `compliance_calendar` (`0360_regulatory.sql:115`) with `reminder_days {30,7,1}`, `recurrence`, and `source_table/source_id`. It has list, create, update and overdue routes (`crates/medbrains-regulatory/src/lib.rs:1406-1540`) and `pages/regulatory/calendar-tab.tsx`. What is missing:
1. A **seeded country-pack calendar**: the rows above, generated per tenant at setup ("setup lives in git" rule).
2. **Automatic linking** from licence expiry, AERB QA and calibration due into calendar rows.
3. Reminder **dispatch** was not verified.

---

## 6. What software can do

Classes:
- **E**, *enforce in workflow*: the system refuses or forces the step.
- **P**, *produce evidence automatically*: a register, report or form is generated from the work already done.
- **R**, *remind only*: the act happens outside the system, a person does it, and software can only track due dates and store proof.

**H** marks filings that must stay human-signed or human-submitted by law or practice. Software may prepare them; a named person signs or submits.

| Obligation | Class | Human-signed? | MedBrains today |
|---|---|---|---|
| Licence validity (all of Section 1) | R (+E: block a module when its licence has expired, e.g. no USG booking on an expired PCPNDT registration, no Schedule X sale on a lapsed 20-F) | H: applications and renewals | Partial: register without expiry writes (`crates/medbrains-setup/src/lib.rs:362` sets no `valid_from/valid_until`; no UPDATE path found; `regulatory_bodies` has no seed in migrations) |
| PCPNDT Form F | E + P | H: doctor's and patient's declarations (Form F requires signatures) | Exists (E). P monthly report missing |
| NDPS register | E + P | H: annual return; witness signature | Exists |
| Schedule H1 / X records | E + P | H: prescriber signature on the Schedule X duplicate | Partial |
| DDI / allergy / AWaRe at prescription | E | No | Partial (gaps #1-#2) |
| MTP opinions and register | E + P | H: RMP opinion forms | Missing |
| MLC + police intimation | E + P | H: MLC report signed by the MO | Partial |
| BNSS s.397 free treatment | E (zero-bill rule on an MLC flag of the listed offence type) | No | Missing |
| Births / deaths to CRS | P + R (portal submission) | H: MCCD signed by the attending doctor | Exists |
| Notifiable diseases / IHIP / Nikshay | E (detection) + P | Submission is by the authorised person **[portal practice]** | Exists |
| BMW daily register + Form IV | P | H: annual report signed by the occupier | Partial (Form IV missing) |
| Fire NOC, drills | R + P (drill log) | H | Partial |
| AERB licence, QA, TLD | R + P (dose ledger) + E (block an unlicensed unit) | H: eLORA filings by the RSO / licensee | Exists (R+P). E not verified |
| Equipment calibration | E (lock) + P | No | Exists |
| Consent (procedure, DPDP) | E + P | H: patient/guardian signature (e-sign permitted for some; procedure consent often wet or e-signed) | Partial |
| DPDP rights / breach | E (timers) + P | H: Board notice by the DPO / fiduciary | Partial |
| CERT-In 6 h | R + P | H | Partial |
| Quality indicators | P (auto-compute from transactions) | H: NABH submission | Partial (manual) |
| Clinical / record / prescription audits | P (sampling + scoring) | Committee sign-off | Partial |
| Mortality review | E (worklist per death) + P | Committee | Partial |
| Hand hygiene / AMS | P | No | Exists / Partial |
| Committee minutes | P (templates, action tracking) | H: chair approval | Partial |
| SOP document control | E (versioning, approval, review date) | H: approver | Partial (`pages/quality/documents-tab.tsx`) |
| Staff registrations / credentialing | E (block privileges on a lapsed registration) + R | H: privileging committee | Exists (tracking). E not verified |
| PM-JAY / TPA claims | E (preauth before procedure, no balance billing) + P (claim packet) | H: treating doctor certification | Partial |
| GST, TDS, EPF, ESI returns | P (exports) | H: filing on government portals with DSC/EVC | Partial |
| Financial / statutory audit | P (ledgers, logs) | H: auditor's report | Partial |
| Clinical trial SAE | E (24 h timer) + P | H: investigator report | Partial |
| THOA brain-stem death | E (board composition, two tests) + P | H: board members | Missing |

**Legally manual or human-signed.** Licence applications and renewals. MCCD. PCPNDT declarations. MTP opinions. MLC reports. Consent signatures. Statutory returns (GST, IT, EPF/ESI, NDPS, BMW Form IV, POSH). The DPB breach notice. SAE reports. NABH submissions. Auditor reports. CRS and IHIP submissions by the authorised person. Software prepares, validates, timestamps and archives these. It must never auto-submit them as a person, and its AI layer must not draft clinical or legal attestations without per-item acceptance (this matches the project's "AI UI is strict" rule).

---

## Top 10 compliance gaps for MedBrains (ranked by legal / accreditation risk)

1. **The licence register cannot express expiry, so nothing can enforce it.** `facility_regulatory_compliance` has no licence type, issuing authority, document or retention-fee date. The setup and onboarding writers never set `valid_from/valid_until` (`crates/medbrains-setup/src/lib.rs:362`, `crates/medbrains-onboarding/src/lib.rs:1295`). No update path or regulatory-body seed was found, so `pages/regulatory/license-dashboard-tab.tsx` shows nothing useful. Fix: typed licences plus a country-pack seed, calendar links, and module gates (PCPNDT, Schedule X, blood, AERB). An expired drug, PCPNDT or blood licence means operating illegally.
2. **No MTP module.** Opinion forms, gestational-age rules, the register, monthly reports and the confidentiality regime are all absent. Criminal exposure under the MTP Act / BNS.
3. **Pharmacy: Schedule H1/X enforcement at sale and a pharmacist-on-duty check.** *Corrected on review (2026-12-01):* COMPLIANCE-GAP #1-#2 are fixed in code. `review_prescription` now runs `rx_safety::check_rx_lines_in_tx` (allergy incl. cross-reactive class, DDI, AWaRe Reserve without stewardship approval, non-formulary) and `rx_safety::enforce` blocks approval without an override reason (`crates/medbrains-pharmacy/src/lib.rs` ~6770-6827, `crates/medbrains-pharmacy/src/rx_safety.rs`). What remains is the sale-time schedule enforcement and pharmacist-on-duty check.
4. **Blood centre: witnessed discard register.** *Corrected on review (2026-12-01):* COMPLIANCE-GAP #3 is fixed — `crates/medbrains-server/tests/blood_bank_safety_test.rs` proves release only on five non-reactive TTI markers, donor deferral and the whole-blood interval. Remaining: the witnessed discard/disposal register (see registers atlas).
5. **BNSS / MLC duties are not complete.** Police intimation is not dispatched automatically (gap #11). There is no s.397 free-treatment rule and no POCSO reporting workflow. Criminal liability attaches to the hospital and its doctors.
6. **DPDP before May 2027.** Pieces exist (consent ledger, breach clocks, privacy requests, processors). Still needed: multilingual Rule 3 notice at registration, a rights desk that respects medical-record retention law, 1-year log retention and immutable audit (gap #17), and residency of the US-region client and the LLM path (gap #18). Penalties run up to ₹250 cr per breach category under the Act's schedule; cite the schedule before quoting a figure.
7. **No THOA workflow** (brain-stem death board, Form 10, authorisation committee, NOTTO reporting) for transplant or retrieval centres, and **no MHCA enforcement on reads** (gap #16).
8. **NABH quality indicators are entered by hand and audits are generic.** There is no auto-computed indicator set, no per-death mortality worklist, no sampled MRD/clinical audit loop, and no committee-minutes action tracker. These are the commonest NABH PSQ/AAC non-conformities, and the ACMSRC checklist sits at 37.6% Met.
9. **Statutory return generators are missing.** PCPNDT monthly AA report, BMW Form IV (30 June), NDPS annual return, EPF ECR / ESI challan, and a drug-inspector pack. Each is a common inspection finding, and every one can be produced from data MedBrains already holds.
10. **Payer empanelment controls.** PM-JAY / CGHS / ECHS need preauth-before-procedure gating, a no-balance-billing guard, beneficiary photo capture at admission and discharge, and an empanelment register. ABDM HFR registration also needs to finish (gap #24). The risk is de-empanelment, PM-JAY penalties and fraud FIRs. The NHCX handler is now registered (`main.rs:956`), so that part has moved.

Also worth a ticket: plant licences (lift, DG, electrical inspectorate, SPCB Water/Air consent), POSH register, s.397 billing rule, and clinical-establishment rate display.

---

## Sources

Official sources first; secondary sources are marked.
- NABH Hospital Accreditation Standard, 6th Edition (effective 1 Jan 2025): https://portal.nabh.co/images/Standards/NABH%20Hospital%20Accreditation%20Standard%206th%20Edition%20January%202025.pdf
- NABH 6th-edition implementation notice: https://portal.nabh.co/Announcement/Notification%20%E2%80%93%20Implementation%20Plan%20of%206th%20Edition%20Standards.pdf
- DPDP Rules 2025, PIB explainer: https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf (phase dates from secondary sources: https://www.india-briefing.com/news/dpdp-rules-2025-india-data-protection-law-compliance-40769.html)
- DPDP Act 2023, India Code: https://www.indiacode.nic.in (search "Digital Personal Data Protection Act")
- MeitY DPDP page: https://www.meity.gov.in/data-protection-framework
- CERT-In Directions, 28 Apr 2022: https://www.cert-in.org.in
- PCPNDT Rules notification (registration validity 5 years, Form F): https://www.indiacode.nic.in/bitstream/123456789/13676/1/pcnpndtnotification.pdf
- MoHFW, PCPNDT revised timelines (Rules 6 and 8): https://mohfw.gov.in/sites/default/files/A2_Revised%20timelines%20under%20Rule%206%20and%20Rule%208%20of%20PCPNDT%20Rules%201996_1.pdf
- TN CEA, PCPNDT record maintenance FAQ: https://tncea.dmrhs.tn.gov.in/pdf/faq/maintainanceandpresrevationofrecords.pdf
- Clinical Establishments Act portal: https://clinicalestablishments.mohfw.gov.in
- BMW Rules 2016 (CPCB): https://cpcb.nic.in/bio-medical/ ; Form IV annual report by 30 June (state board): https://ospcboard.odisha.gov.in/wp-content/uploads/2017/03/Annual-Report-Format-BMW.pdf ; TNPCB rules text: https://tnpcb.gov.in/PDF/Waste_Mngt/Biomedical/BMWRules16318.pdf
- D&C Rules retail/wholesale licences and retention: Delhi Drugs Control https://drugs.delhi.gov.in/drugs/procedures-obtaining-licences ; https://drugs.delhi.gov.in/sites/default/files/2026-03/forms_and_fees_sale_licences.pdf ; Meghalaya retention certificate https://www.meghealth.gov.in/forms/Retention_Certificate_for_Retail_Licence.pdf
- CDSCO (blood centres, NDCT Rules 2019, PvPI): https://cdsco.gov.in
- AERB eLORA guidelines (diagnostic radiology): https://aerb.gov.in/images/PDF/DiagnosticRadiology/e-LORA-Diagnostic-Radiology-Guidelines.pdf ; renewal window: https://aerb.gov.in/images/PDF/eLORA_Guidelines_for_Scanning_Facilities.pdf
- BNSS s.397 (successor to CrPC s.357C), MHA release: https://pib.gov.in/PressReleasePage.aspx?PRID=2039055 ; text via India Code https://www.indiacode.nic.in
- Registration of Births and Deaths (Amendment) Act 2023 / CRS: https://crsorgi.gov.in
- IDSP / IHIP: https://ihip.mohfw.gov.in ; Nikshay: https://nikshay.in
- ABDM (HFR, HPR, consent): https://abdm.gov.in ; https://facility.abdm.gov.in
- PM-JAY: https://pmjay.gov.in ; NHCX: https://nhcx.abdm.gov.in
- ICMR National Ethical Guidelines 2017: https://ethics.ncdirindia.org
- FSSAI FoSCoS: https://foscos.fssai.gov.in
- Mental Healthcare Act 2017, MTP (Amendment) Act 2021, THOA 1994, NDPS Act 1985, D&C Act 1940, Consumer Protection Act 2019, Aadhaar Act 2016, IT Act 2000: https://www.indiacode.nic.in

*Unverified items need a check against the official gazette or state portal before they enter product copy or a country-pack seed.*
