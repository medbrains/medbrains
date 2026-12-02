# Roles Atlas: who works in an Indian hospital, and what MedBrains does for each of them

Research date: 2026-12-01. Scope: Indian hospitals, small private ones (30 to 100 beds) first, then large and teaching hospitals. Brief notes where other countries differ. Facts from regulations are cited at the end. Field observations that come from common practice rather than a document are marked **[unverified]**.

## How to read this

Each role has:

- **Licence:** education and registration.
- **Shift:** a typical day or shift.
- **Decides:** the decisions the role makes.
- **Records:** what it writes down and where.
- **Reports to / hands off to:** its reporting line and hand-offs.
- **Tools today:** the tools it uses now.
- **Pain:** its biggest pains and time wasters.
- **Eureka:** a feature that would win the user over in their first five minutes.
- **Tech:** how comfortable the role is with technology.
- **MedBrains:** whether the product serves the role. **Exists** means a built-in role plus a screen for the main job. **Partial** means a role or screen exists but the main job is not covered end to end. **Missing** means neither was found.

Repository evidence:

- **Roles:** `medbrains/crates/medbrains-core/src/access/roles.rs` (`BUILT_IN_ROLES`, 38 entries).
- **Permissions:** `medbrains/crates/medbrains-core/src/permissions.rs`.
- **Web pages:** `medbrains/apps/web/src/pages/`.
- **Native staff app:** `medbrains/apps/ios/MedBrainsStaff/Features/`, mirrored in `medbrains/apps/android/app-staff/.../staff/`.

One fact matters for every phone-first role. `StaffModules.swift` registers pharmacy, lab, blood bank, billing, BME, facilities, housekeeping and HR as **phase-5 placeholders** (`module(..., phase: 5)` renders `PlaceholderModuleHome`). Only doctor, nurse, reception, scan-and-share, deliveries, security, UHI, camp and notes have real native screens.

Existing docs that overlap this atlas:

- **`medbrains/docs/sops/01..29-*.md`:** actor-perspective SOPs per module, each with an actor matrix.
- **`medbrains/docs/research-hospital-software-bottlenecks-2026-10.md`:** user complaints about hospital software.
- **`medbrains/docs/research-crowd-flow-2026-10.md`:** queues and crowding.
- **`medbrains/docs/modules/MEDICAL-COLLEGE-SCOPE.md`:** teaching-hospital roles.

This atlas adds the people view across modules, which those docs leave out.

### Staffing context

Regulatory staffing norms are sparse and they disagree with each other:

- **Clinical Establishments Act minimum standard (Level 1):** about one general nurse per 5 beds and one trained nurse per 2 ICU, OT or HDU beds. MBBS doctors provide round-the-clock cover.
- **Indian Nursing Council norms, as cited:** 1:1 for ventilated ICU patients and 1:2 for other ICU beds. General-ward ratios vary by source, from 1:3 to 1:6.
- **Practice:** reported ratios run far worse. One tertiary centre reported 1:15 on wards.

So in practice a 50-bed private hospital runs on roughly 20 to 30 nurses, 4 to 8 duty doctors and 60 to 120 support and allied staff, with most consultants visiting rather than employed **[unverified]**. Support staff therefore outnumber clinicians, which drives the top-10 ranking at the end.

---

## 1. Governance and management

### Owner / Managing Director
- **Licence:** often a doctor (MBBS/MD) who founded the hospital. Otherwise a business owner. No licence is specific to the role, but the owner is the "occupier" or licence holder under the Clinical Establishments Act, the Bio-Medical Waste (BMW) rules and fire rules.
- **Shift:** reviews yesterday's collections, occupancy and pending insurance claims, often over WhatsApp from the accountant. Handles doctor relations and referral sources, and is the last word on discounts and escalations.
- **Decides:** prices and packages, doctor payouts, capital spending, hiring, which insurers and TPAs to empanel.
- **Records:** almost nothing directly. Consumes Excel MIS sheets and bank statements.
- **Reports to / hands off to:** board or partners / medical superintendent, administrator.
- **Tools today:** WhatsApp, Excel, the billing module of whatever HMS they run.
- **Pain:** numbers arrive late and disagree with each other. The owner cannot see revenue leaking through unbilled consumables, unclaimed TPA dues or discounts.
- **Eureka:** one phone screen: "Today: ₹X billed, ₹Y collected, Z beds empty, ₹W stuck with insurers, 3 discharges blocked". Each number taps through to its source.
- **Tech:** high on a phone, low patience for desktop forms.
- **MedBrains:** **Partial.** The owner maps to `hospital_admin`, a bypass role. Web screens are `command-center.tsx`, `analytics.tsx`, `health-pulse.tsx` and `reports.tsx`. No native owner screen was found in `StaffModules.swift`.

### Medical Superintendent (MS)
- **Licence:** MBBS, usually with an MD or a Master of Hospital Administration (MHA). Registered with the National Medical Commission (NMC) or a state medical council. In NABH hospitals the MS chairs credentialing.
- **Shift:** morning meeting on census, deaths, incidents and complaints. Signs death certificates, medico-legal case (MLC) intimations and duty rosters. Handles family escalations. Chairs committees such as infection control, pharmacy and therapeutics, mortality and quality.
- **Decides:** clinical privileges for doctors, duty-doctor rosters, whether to transfer a patient, responses to police and courts.
- **Records:** committee minutes, credentialing files, death and MLC registers (countersigned), incident reviews.
- **Reports to / hands off to:** owner or director / heads of department, nursing superintendent.
- **Tools today:** paper files and signatures, WhatsApp groups.
- **Pain:** chasing signatures, assembling NABH evidence by hand, finding a case sheet when a lawyer asks.
- **Eureka:** a "needs my signature" queue on the phone, with each item's context one tap away. Credential expiry alerts listed by doctor.
- **Tech:** medium.
- **MedBrains:** **Exists / Partial.** The `medical_superintendent` role is at roles.rs:2141. Supporting screens: `approvals/`, `quality.tsx` (committees, incidents) and `regulatory/staff-credentials-tab.tsx`. No native screen was found.

### Hospital Administrator / Operations Manager
- **Licence:** MHA, MBA (healthcare) or an experienced non-clinical manager. No licence.
- **Shift:** walks every floor: lifts, AC, oxygen, housekeeping. Clears purchase approvals, attendance, vendor calls, statutory renewals and patient complaints.
- **Decides:** vendor selection, staff deployment, how to settle complaints, maintenance priorities.
- **Records:** licence renewal tracker (often Excel), approvals, complaint register, meeting notes.
- **Reports to / hands off to:** owner, MS / HR, stores, maintenance, front office.
- **Tools today:** Excel, WhatsApp, phone.
- **Pain:** licences lapse silently (fire NOC, BMW authorisation, PCPNDT, AERB, lift, pharmacy). Has no single view of what is broken right now.
- **Eureka:** a licence calendar that turns red 90 days before each expiry. A live "broken things" board built from work orders.
- **Tech:** medium to high.
- **MedBrains:** **Exists.** `hospital_admin` and `facilities_manager` (roles.rs:1168). Screens: `regulatory/license-dashboard-tab.tsx`, `regulatory/calendar-tab.tsx`, `facilities/work-orders-tab.tsx`.

### Quality Manager / NABH Coordinator
- **Licence:** often a nurse or doctor with NABH assessor or internal-auditor training.
- **Shift:** collects monthly quality indicators by hand from ward registers: falls, pressure ulcers, hand hygiene, door-to-doctor time, returns to ICU. Runs audits, chases corrective and preventive actions (CAPA) and prepares for assessment.
- **Decides:** which incidents get a root-cause analysis (RCA), audit schedules, corrective actions.
- **Records:** indicator sheets, incident and near-miss register, audit checklists, the document-control register for SOPs.
- **Reports to / hands off to:** MS / department heads.
- **Tools today:** Excel, paper, folders of photocopies **[unverified]**.
- **Pain:** spends most of the month counting rather than improving, because indicators are compiled manually from registers.
- **Eureka:** the monthly NABH indicator sheet already filled in from live data, each figure linked to its source records.
- **Tech:** medium to high.
- **MedBrains:** **Exists.** `quality_officer` (roles.rs:1397). Screens: `quality/indicators-tab.tsx`, `quality/incidents-tab.tsx`, `quality/accreditation-tab.tsx`, `admin/nabh-indicators.tsx`.

### Nursing Superintendent / Chief Nursing Officer
- **Licence:** BSc or MSc Nursing (GNM in small hospitals). Registered with the state nursing council under the Indian Nursing Council (INC).
- **Shift:** morning rounds of all wards. Builds the nurse roster and fills absences at short notice. Handles nurse grievances, training, nursing audits and the indent sign-off.
- **Decides:** deployment across wards each shift, leave, disciplinary action, nursing policies.
- **Records:** monthly roster and daily deployment register, nursing audit, training records, incident sign-off.
- **Reports to / hands off to:** MS / ward in-charges.
- **Tools today:** paper or Excel roster, WhatsApp group for swaps.
- **Pain:** rosters change daily when staff call in sick. Census and acuity are counted by hand.
- **Eureka:** a staffing board showing each ward's patients, acuity and nurses on duty, flagging the ward that is short now, with drag-to-reassign.
- **Tech:** medium.
- **MedBrains:** **Missing (role); Partial (screen).** No `nursing_superintendent` role exists. The `nurse.roster.manage` permission (permissions.rs:4076) is granted to **no** built-in role; only `nurse.roster.view` is granted, to `nurse`. Screens: `hr/roster-tab.tsx` (under `hr.roster.manage`, held by `facilities_manager`) and `nurse-activities.tsx`.

---

## 2. Clinical

### Visiting / attending consultant
- **Licence:** MBBS plus MD, MS or DNB. NMC or state council registration. Hospital credentialing and privileging (NABH Human Resource Management chapter).
- **Shift:** morning ward rounds in one or more hospitals, then OPD clinic, procedures, and phone calls with duty doctors through the night.
- **Decides:** diagnosis, orders, admission and discharge, surgery.
- **Records:** progress notes, which are often dictated or written by the resident, prescriptions, consent, discharge summary sign-off.
- **Reports to / hands off to:** head of department or MS / resident, duty medical officer (DMO), nurses.
- **Tools today:** paper case sheet, WhatsApp photos of reports and ECGs, sometimes the HMS on a ward PC.
- **Pain:** chasing results, re-entering the same data, being phoned for trivial approvals. Payouts are opaque.
- **Eureka:** a "my patients" list across hospitals with new results highlighted and one-tap orders. Voice-to-note.
- **Tech:** varies widely. Busy and impatient.
- **MedBrains:** **Exists.** `doctor` (roles.rs:30). Screens: `opd.tsx`, `ipd.tsx`, `patient-detail.tsx`, `my-earnings.tsx`, `doctor-payouts/`. Native: `Doctor/IpdRoundsView.swift`, `QueueListView.swift`, `ConsultationView.swift`.

### Resident / Duty Medical Officer (DMO / RMO)
- **Licence:** MBBS with registration. Postgraduate residents in teaching hospitals.
- **Shift:** 12 to 24-hour shifts. Admits from casualty, sees overnight calls, writes notes for consultants, completes discharge summaries, death certificates and MLC paperwork.
- **Decides:** first-line treatment and when to call the consultant.
- **Records:** admission notes, progress notes, discharge summaries, MLC register, death register.
- **Reports to / hands off to:** consultant / next DMO at handover.
- **Tools today:** paper, typing discharge summaries in Word, WhatsApp.
- **Pain:** discharge summaries are typed from scratch. Handover is verbal or on paper scraps.
- **Eureka:** a discharge summary pre-filled from the stay (diagnosis, procedures, medicines, results), ready to edit and sign.
- **Tech:** high.
- **MedBrains:** **Exists** under `doctor`. Screens: `ipd.tsx`, the IPD discharge summary (`ipd.discharge_summary` permissions), `emergency.tsx`. A separate doctor-to-doctor handover screen was **not found**; `ipd.handover` is held by `nurse`.

### Surgeon / Anaesthetist / other specialists
- **Licence:** MS or MCh for surgeons. MD or DNB in anaesthesia for anaesthetists. Specialists by degree.
- **Shift:** the surgeon does a pre-op check, the WHO surgical safety checklist, the operation and the operation note. The anaesthetist does a pre-anaesthesia check (PAC) in clinic or on the ward, writes the intra-op anaesthesia chart, then recovery and pain.
- **Decides:** fitness for surgery and anaesthesia type (anaesthetist), procedure (surgeon).
- **Records:** PAC form, anaesthesia record, OT register, implant register, consent.
- **Tools today:** paper charts. Vitals copied by hand from the monitor every 5 to 15 minutes **[unverified]**.
- **Pain:** hand-charting vitals, OT slots double-booked, implant stickers lost.
- **Eureka (anaesthetist):** vitals streamed from the monitor into the anaesthesia chart.
- **MedBrains:** **Partial.** Covered by `doctor` and `ot_staff` (roles.rs:2230). Screen: `ot.tsx`, with `ot.anesthesia.*` held by `doctor` and `ot_staff`. No distinct anaesthetist role exists. Monitor-to-chart capture was not verified.

Pathologists and radiologists are covered under section 4.

---

## 3. Nursing

### Staff nurse (ward)
- **Licence:** GNM diploma or BSc Nursing (ANM in some small hospitals). Registered with the state nursing council.
- **Shift (8 or 12 hours):** bedside handover, then medicine rounds, vitals every 4 to 6 hours, intake/output, dressings, sending samples, receiving pharmacy supplies, doctor-round orders, admissions and discharges.
- **Decides:** when to escalate to the DMO, which observations are due, prioritising tasks.
- **Records:** temperature-pulse-respiration (TPR) chart, medication administration record (MAR) or drug chart, intake/output chart, nursing notes, handover book, ward census, narcotic register entries, fall and pressure-ulcer risk scores.
- **Reports to / hands off to:** ward in-charge / next shift nurse.
- **Tools today:** paper charts, a ward register, a phone for calling the pharmacy and lab.
- **Pain:** writing the same vitals in three places. Documentation takes 20 to 50% of a shift in international estimates. In an Indian primary-care time-motion study, paper users spent a median 39 minutes against 15 for app users.
- **Eureka:** a "due now" list per patient. Tapping a dose scans and records it, and a vitals entry fills every chart at once.
- **Tech:** medium. Young nurses are phone-fluent. Many are Malayalam or other non-Hindi speakers working away from home **[unverified]**.
- **MedBrains:** **Exists.** `nurse` (roles.rs:424). Screens: `ipd.tsx`, `care-view.tsx`, `nurse-activities.tsx`, `ward-stock.tsx`. Native: `Nurse/MarScheduleView.swift`, `AdministerDoseView.swift`, `ShiftHandoverView.swift`, `EarlyWarningViews.swift`.

### Ward in-charge / Sister in-charge
- **Licence:** senior GNM or BSc nurse.
- **Shift:** takes the census, allocates patients to nurses, checks charts, raises ward indents for consumables and linen, checks crash-cart and expiry, talks to families.
- **Records:** census register, indent book, crash-cart checklist, equipment register, duty allocation.
- **Pain:** indents get lost, stock runs out at night, census is phoned in to the office.
- **Eureka:** the ward census sent automatically, and an indent auto-suggested from usage.
- **MedBrains:** **Partial.** No separate role; the `nurse` role is used. Screens: `indent.tsx`, `ward-stock.tsx`, `ipd.tsx` bed board. Nurse roster management is not granted to any nurse role (see Nursing Superintendent).

### ICU nurse
- **Licence:** as staff nurse, usually with a critical-care certificate.
- **Shift:** hourly flowsheet of vitals, ventilator settings, infusions and drains, early-warning scores, line care.
- **Records:** a big ICU flowsheet, ventilator chart, central-line and catheter bundles.
- **Pain:** transcribing monitor numbers every hour.
- **Eureka:** a flowsheet that pulls readings from the monitors.
- **MedBrains:** **Partial.** `icu.tsx` with `icu.flowsheets` and `icu.ventilator` permissions. Device integration lives in `admin/devices.tsx`; whether bedside monitors feed the flowsheet is unverified.

### OT nurse (scrub and circulating)
- **Licence:** GNM or BSc nurse, often with OT training.
- **Shift:** sets up the theatre, counts instruments, sponges and needles, runs the surgical safety checklist, records implants, sends specimens, handles CSSD exchange.
- **Records:** OT register, swab and instrument count sheet, implant register, specimen register.
- **Eureka:** count sheets tied to the CSSD set barcode, and implant stickers scanned into the case record.
- **MedBrains:** **Exists.** `ot_staff`; `ot.tsx` with `ot.safety_checklist`, `ot.implants` and `ot.consumables`.

### Infection Control Nurse (ICN)
- **Licence:** BSc or GNM nurse with infection-control training. NABH expects a dedicated ICN; one per about 100 beds is often cited **[unverified]**.
- **Shift:** daily rounds for device-associated infections (catheter, ventilator and central-line infections, surgical-site infections), hand-hygiene audits, BMW segregation checks, needle-stick follow-up, culture review with the lab, staff training.
- **Records:** surveillance sheets, hand-hygiene audit forms, needle-stick register, BMW audit, outbreak log.
- **Pain:** manually linking culture results to device-days. Rates are computed in Excel.
- **Eureka:** device-days counted automatically from nursing records, with positive cultures flagged as possible infections.
- **MedBrains:** **Exists.** `infection_control_officer` (roles.rs:1973). Screens: `infection-control.tsx`, `infection-control/biowaste-tab.tsx`.

---

## 4. Allied health and diagnostics

Allied professions are being brought under the National Commission for Allied and Healthcare Professions (NCAHP) Act 2021, which lists 56 professions. State councils are still being set up, so many technicians today hold only a diploma with no registration.

### Lab technician / Medical lab technologist
- **Licence:** DMLT (diploma) or BSc MLT. NCAHP registration is emerging.
- **Shift:** collects samples (phlebotomy), receives samples from wards, runs analysers, does quality control (QC) every morning, enters results, phones critical values, dispatches reports.
- **Decides:** sample rejection, reruns, QC acceptance.
- **Records:** sample register, QC charts (Levey-Jennings), critical-value call log, outsourced-sample register, reagent stock.
- **Tools today:** analyser printouts, a paper register, often a standalone lab system (LIS). Reports go out on WhatsApp.
- **Pain:** transcribing analyser output, phoning wards for missing labels, patients asking "is my report ready?".
- **Eureka:** analyser results flow in automatically, and the technician only approves.
- **Tech:** medium.
- **MedBrains:** **Partial.** `lab_technician` (roles.rs:823). Web `lab.tsx` covers the job. Native lab is a **placeholder** (`StaffModules.swift`, phase 5), and phlebotomists work on the move.

### Pathologist
- **Licence:** MD Pathology. Under NABL and state rules a lab report must carry a qualified signatory.
- **Shift:** reviews and signs reports, reports histopathology and smears, handles QC failures and the critical-value policy.
- **Pain:** signs a stack of paper reports, often remotely, for several labs.
- **Eureka:** one-tap remote sign-off with abnormal values sorted to the top.
- **MedBrains:** **Partial.** No pathologist role exists. `lab.results.verify` is granted to `lab_technician` (roles.rs:859), with a comment saying a "four-eyes rule on critical values" keeps duties apart. A separate pathologist sign-off role was not found.

### Radiographer / Radiology technician
- **Licence:** diploma or BSc in radiography or medical imaging technology. AERB-licensed equipment. An AERB-approved radiation safety officer (RSO) is required for CT and interventional radiology.
- **Shift:** daily equipment and QA checks, positions patients, acquires images, wears a dosimeter (TLD badge), keeps the X-ray register.
- **Records:** X-ray and CT register, dose records, TLD badge register, film or CD issue log.
- **MedBrains:** **Exists.** `radiology_tech` (roles.rs:1769). Screens: `radiology.tsx` with `radiology.dose` and `radiation_safety`.

### Radiologist
- **Licence:** MD, DNB or DMRD in radiodiagnosis. Registration under the Pre-Conception and Pre-Natal Diagnostic Techniques Act (PCPNDT) as the sonologist for obstetric scans.
- **Shift:** reports studies, does ultrasound, fills Form F for every scan of a pregnant woman.
- **Pain:** Form F is handwritten in duplicate, and a deficient Form F is treated as an offence.
- **Eureka:** Form F completed alongside the scan, with mandatory fields that block saving if left blank.
- **MedBrains:** **Partial.** No radiologist role exists. `radiology.reports.verify` is held by `doctor` and by `radiology_tech` (roles.rs:375, 1790). Form F lives in `regulatory/pcpndt-tab.tsx` and `complete-form-f-drawer.tsx`.

### Pharmacist
- **Licence:** D.Pharm or B.Pharm, registered with the state pharmacy council under the Pharmacy Act. A registered pharmacist must be present for dispensing.
- **Shift:** reads prescriptions, dispenses to OPD and wards, checks drug interactions and substitutions, keeps the Schedule H1 register, keeps the narcotics registers if the hospital is a Recognised Medical Institution (RMI) under the NDPS rules (Forms 3D, 3E, 3H, kept for 2 years), counts stock, picks first-expiry-first-out, returns near-expiry stock.
- **Decides:** substitutions within policy, refusal of incomplete prescriptions.
- **Records:** H1 register, NDPS forms, expiry register, purchase and GRN records, patient returns.
- **Tools today:** pharmacy software (often a separate retail package), paper registers.
- **Pain:** illegible prescriptions, duplicate data entry for the H1 and NDPS registers, end-of-month stock mismatches.
- **Eureka:** the H1 and NDPS registers fill themselves as each dispensing is recorded.
- **Tech:** medium to high.
- **MedBrains:** **Exists on web, Partial on native.** `pharmacist` (roles.rs:897) holds `pharmacy.ndps.manage`. Screens: `pharmacy.tsx`, `pharmacy-finance.tsx`. Native pharmacy is a placeholder; only `Deliveries/` is real.

### Dietitian
- **Licence:** BSc or MSc in nutrition or home science, sometimes a Registered Dietitian.
- **Shift:** screens new admissions for nutrition risk, plans diets, sends the diet list to the kitchen, counsels at discharge.
- **Records:** diet register and diet sheet to the kitchen.
- **Eureka:** the diet list generated from doctor orders and allergies, sent straight to the kitchen screen.
- **MedBrains:** **Exists.** `dietitian` (roles.rs:1641). Screen: `diet-kitchen.tsx`.

### Physiotherapist
- **Licence:** BPT or MPT. State councils exist in some states; NCAHP covers the profession.
- **Shift:** ward referrals such as post-op mobilisation and chest physio, OPD sessions, discharge exercise plans.
- **Records:** session notes, attendance and billing slips.
- **Pain:** sessions are under-billed because slips are lost **[unverified]**.
- **Eureka:** "today's referrals" plus a one-tap session done that also bills the session.
- **MedBrains:** **Partial.** No physiotherapist role exists. A comment at roles.rs:173 notes "a hospital's own physiotherapist role" would be custom. Screens: `specialty/pmr.tsx`, `long-term-care/rehab-panel.tsx`. The physio discharge clearance permission is `ipd.discharge.physio_clearance`.

### Blood bank officer and technician
- **Licence:** the blood centre needs a licence under the Drugs and Cosmetics Act. The Medical Officer has an MD in pathology or transfusion medicine, or an MBBS with training. Technicians hold a DMLT.
- **Shift:** donor screening, bleeding, testing for transfusion-transmitted infections (TTI), component separation, cross-match, issue, transfusion-reaction follow-up.
- **Records:** donor register, TTI register, stock and issue register, cross-match register, reaction reports. These are among the heaviest registers in the hospital.
- **MedBrains:** **Exists on web, placeholder on native.** `blood_bank_tech` (roles.rs:1832); `blood-bank.tsx`. The nurse side is covered by native `TransfusionMonitorView.swift`.

### CSSD technician
- **Licence:** a CSSD certificate or on-the-job training.
- **Shift:** receives used instruments, washes, packs, sterilises with indicators, issues to OT and wards.
- **Records:** sterilisation load log (Bowie-Dick and biological indicator results), set issue and return register.
- **Eureka:** scan the set and see its whole history, with an alert before an expired set is issued.
- **MedBrains:** **Exists.** `cssd_technician` (roles.rs:1807); `cssd.tsx`.

---


Continued in [roles-atlas-support.md](roles-atlas-support.md): front office, support and non-technical staff, technical and infrastructure, regulatory roles, the top-10 list, and the sources for both parts.
