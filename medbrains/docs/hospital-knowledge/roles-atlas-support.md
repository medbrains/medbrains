# Roles atlas, part 2: front office, support, technical and regulatory roles

Part 1, with how to read this and the staffing context, is [roles-atlas.md](roles-atlas.md).

## 5. Front office and patient services

### Receptionist / Registration clerk
- **Licence:** none. Often a graduate or a 12th-pass school leaver.
- **Shift:** registers patients (UHID, ABHA), books and confirms appointments, issues tokens, answers the phone and WhatsApp enquiries, directs patients, and in small hospitals collects money.
- **Records:** registration register, appointment diary, enquiry log.
- **Pain:** duplicate patient records, queues at 9 to 11 am, the same questions all day.
- **Eureka:** a returning patient is found from a phone number in one step. A scan-and-share ABHA QR fills the form.
- **Tech:** medium.
- **MedBrains:** **Exists.** `receptionist` (roles.rs:708) and `front_office_staff` (roles.rs:1895). Screens: `front-office.tsx`, `patients.tsx`, `appointments.tsx`. Native: `Reception/` (register, find, queue board, visitor desk).

### Billing / Cashier
- **Licence:** none. B.Com is common.
- **Shift:** opens the cash drawer, raises OPD bills, takes IPD advances, writes interim and final bills, collects payments, issues refunds, closes the day.
- **Decides:** discounts within limits, escalations.
- **Records:** cash book, receipts, day-close sheet, discount and refund register.
- **Pain:** final IPD bills take hours because charges are missing or late from the wards, pharmacy and OT. Discharge waits on the bill.
- **Eureka:** a running IPD bill that is always current, so discharge billing takes minutes.
- **MedBrains:** **Exists on web.** `billing_clerk` (roles.rs:1024). Screens: `billing.tsx`, `billing-counter.tsx`, `billing-worklist.tsx`. Native billing is a placeholder.

### TPA / Insurance desk
- **Licence:** none. Experience with TPA portals.
- **Shift:** checks eligibility, submits pre-authorisation with documents, chases queries, enhancements and the final claim, follows up deductions and rejections. Also handles PM-JAY and state schemes.
- **Records:** pre-auth tracker (Excel), claim submission log, query and deduction register.
- **Tools today:** **many separate TPA and insurer portals**, scanners, email, Excel.
- **Pain:** re-uploading the same documents to every portal, missed query deadlines, money stuck for months.
- **Eureka:** one claims board showing every patient's stage, the documents already assembled and deadlines turning red. NHCX submission where available.
- **MedBrains:** **Exists.** `insurance_officer` (roles.rs:2184). Screens: `insurance.tsx`, `billing-tpa-pipeline.tsx`, with `insurance.nhcx` permissions.

### Medical Records (MRD) officer
- **Licence:** a diploma or degree in medical records or health information management, or none.
- **Shift:** collects discharged case sheets, checks completeness, codes ICD-10, files them, retrieves them for courts, insurers and audits, and reports births and deaths to the Civil Registration System (CRS).
- **Records:** case-sheet movement register, ICD index, birth and death registers, release-of-information log.
- **Pain:** chasing doctors for incomplete files, physical retrieval, storage space.
- **Eureka:** a deficiency list per doctor that updates itself, and searching any record by diagnosis code.
- **MedBrains:** **Exists.** `mrd_officer` (roles.rs:1568). Screens: `mrd.tsx`, `case-sheet-review.tsx`.

### Patient relations / Guest relations
- **Licence:** none.
- **Shift:** rounds of inpatients, takes feedback, logs complaints, escalates, follows up, and counsels at discharge in larger hospitals.
- **Records:** feedback forms, complaint register with closure dates.
- **Eureka:** a QR feedback code that lands in a complaint queue with service-level timers.
- **MedBrains:** **Partial.** No dedicated role; `communications.complaints.manage` is held by `front_office_staff`. Screen: `communications.tsx`.

### Ambulance driver and EMT
- **Licence:** a driving licence with a transport endorsement. EMTs hold an emergency medical technician certificate.
- **Shift:** vehicle checks (fuel, oxygen cylinder, kit), trips, a logbook of kilometres and patients.
- **Records:** trip logbook, vehicle checklist, oxygen log.
- **Tech:** low to medium. Uses the phone while on the move.
- **Eureka:** a trip opened from a phone call, with navigation, and the hospital receiving the ETA and vitals.
- **MedBrains:** **Partial.** `ambulance_driver` (roles.rs:1744); web `ambulance.tsx`. **No native ambulance module** exists in `StaffModules.swift`; drivers land on UHI requests per its comment.

---

## 6. Support and non-technical staff

These roles have the most people and the least software. Many hold 8th to 12th standard schooling and are often contract or outsourced staff. Many read their local language better than English, and some prefer pictures or voice **[unverified]**. Design implications:

- Phone first.
- Icons with local-language labels.
- Voice prompts.
- Targets of at least 44px.
- One task per screen.
- No typing beyond a number.
- Works with gloves and a shared phone.
- Forgiving of a dropped network.

MedBrains ships locales `en`, `hi`, `ta` and `ar` (`apps/web/public/locales/`).

### General Duty Assistant (GDA) / Ward boy / Ayah / Patient care assistant
- **Licence:** none legally. A Healthcare Sector Skill Council qualification exists (HSS/Q5101, level 3).
- **Shift:** moves patients to radiology, OT and other wards, carries samples and medicines, bed-baths and feeding, changes linen, moves bodies, runs errands for nurses.
- **Records:** almost nothing. Sometimes a sample dispatch book or a transfer slip.
- **Reports to:** ward in-charge or housekeeping supervisor.
- **Tools today:** shouting, the phone, a nurse's handwritten slip.
- **Pain:** called by everyone at once. Nobody knows where they are, which delays scans and discharges.
- **Eureka:** a phone that rings with one job ("Bed 12 to X-ray, wheelchair"), a big Done button and the next job.
- **Tech:** low.
- **MedBrains:** **Missing.** No GDA, porter or attendant role exists in `BUILT_IN_ROLES`. `command_center.transport.*` (permissions.rs:3844) is granted to **no** built-in role, and `command-center/transport-tab.tsx` is a manager view. No native transport module exists.

### Housekeeping staff and supervisor
- **Licence:** none. The supervisor is often a hotel-management graduate.
- **Shift:** area cleaning schedules, discharge bed cleaning (bed turnaround), toilets, spill response, pest control, checklists signed on the wall.
- **Records:** cleaning checklist on the door, turnaround log, chemical dilution register.
- **Pain:** the bed is clean but nobody tells admissions. Supervisors walk around checking.
- **Eureka:** "Bed 12 to clean" pops up the moment discharge is done. Done plus a photo frees the bed on the board.
- **Tech:** low.
- **MedBrains:** **Partial.** `housekeeping_staff` (roles.rs:1145). Web screens: `housekeeping.tsx`, `room-bed-tab.tsx`, `schedules-tab.tsx`. **Native housekeeping is a placeholder** (`StaffModules.swift`, phase 5), and this workforce does not sit at desks.

### BMW handler
- **Licence:** training required under the BMW Rules 2016, plus Hepatitis B and tetanus immunisation.
- **Shift:** collects colour-coded bags from each area, weighs them, stores them, hands them to the common treatment facility (CBWTF) with a manifest.
- **Records:** daily BMW register by category and colour (published monthly on the website), handover manifests. The annual Form IV is due 30 June.
- **Eureka:** weigh a bag, tap its colour, and the daily register and Form IV fill themselves.
- **MedBrains:** **Partial.** Screens: `housekeeping/bmw-tab.tsx`, `infection-control/biowaste-tab.tsx`. `quality.bmw_disposal.create` is granted to **no** built-in role. There is no handler role and no native screen.

### Laundry / Linen staff
- **Records:** linen issue and return register, condemnation register, the count sent to the outsourced laundry.
- **Pain:** linen counts that never balance.
- **MedBrains:** **Partial.** `housekeeping/linen-tab.tsx`, with `housekeeping.laundry.list` held by `housekeeping_staff`. There is no laundry-manage role.

### Kitchen / Canteen staff
- **Shift:** cooks to the diet sheet, delivers by ward and bed, collects trays.
- **MedBrains:** **Exists (web).** `canteen_staff` (roles.rs:1626); `diet-kitchen.tsx`. A kitchen display screen would suit this role better than a login.

### Security guard
- **Licence:** a private security agency licence (PSARA). Guards are usually outsourced.
- **Shift:** gate control, visitor passes (attendant passes for inpatients), vehicles, Code Pink (infant abduction) and violence response, rounds of the premises, and the MLC police desk in casualty.
- **Records:** visitor register, vehicle register, incident register, key register.
- **Eureka:** scan the attendant pass and get a green or red result.
- **Tech:** low.
- **MedBrains:** **Exists.** `security_guard` (roles.rs:1667). Screen: `security.tsx`. Native: `Security/` (pass verdict, Code Pink, incidents).

### Mortuary attendant
- **Shift:** receives the body, tags it, stores it in the cold chamber, releases it to the family with documents, coordinates with police for MLC cases.
- **Records:** mortuary register (body in and out, released to whom, police NOC).
- **MedBrains:** **Partial.** `specialty.palliative.mortuary.*` (permissions.rs:2853) is held by `doctor` and `nurse`, and the screen is inside `specialty/palliative.tsx`. There is no attendant role.

### Driver (non-ambulance) and delivery runner
- **MedBrains:** the `delivery_runner` role (roles.rs:2260) plus native `Deliveries/` for medicine home delivery: **Exists**. Hospital car drivers: **not found**.

---

## 7. Technical and infrastructure

### Biomedical engineer / technician
- **Licence:** BE or BTech in biomedical engineering, or a diploma.
- **Shift:** breakdown calls, preventive maintenance and calibration schedules, AMC/CMC vendor follow-up, equipment downtime tracking for NABH.
- **Records:** equipment inventory, history cards, PM and calibration records, breakdown register.
- **Eureka:** a QR sticker on each device opens its history and a "report fault" form.
- **MedBrains:** **Exists on web.** `biomed_engineer` (roles.rs:1696); `bme.tsx`. Native BME is a placeholder.

### Maintenance / Electrician / Plumber / Medical gas (MGPS) technician
- **Licence:** ITI trades, electrical licence, lift-operator rules where applicable.
- **Shift:** generator and UPS checks, oxygen manifold and liquid oxygen readings, water tank, AC, fixing complaints.
- **Records:** generator log, oxygen pressure log, water-testing log, work-order book.
- **Tech:** low to medium.
- **MedBrains:** **Partial.** Screens: `facilities/mgps-tab.tsx`, `water-quality-tab.tsx`, `energy-tab.tsx`, `work-orders-tab.tsx`. `facilities.work_orders.perform` is granted only to `biomed_engineer`, so there is no maintenance-technician role. Native facilities is a placeholder.

### IT administrator
- **Licence:** none. A diploma or BTech.
- **Shift:** printers, network, user accounts and passwords, backups, the HMS vendor, CCTV.
- **Pain:** password resets and printer queues **[unverified]**.
- **MedBrains:** **Exists.** `it_security_officer` (roles.rs:2166) and `hospital_admin`. Screens: `admin/users.tsx`, `admin/devices.tsx`, `admin/machines.tsx`, `security.tsx`.

### Store keeper and purchase officer
- **Licence:** none.
- **Shift:** receives goods against purchase orders (GRN), issues stock against ward indents, reorders, does physical stock checks, applies FEFO (first expiry, first out).
- **Records:** stock ledger, GRN register, indent register, gate pass.
- **MedBrains:** **Exists.** `store_keeper` (roles.rs:2040) and `procurement_officer` (roles.rs:2012). Screens: `store/`, `procurement.tsx`, `indent.tsx`.

### HR officer
- **Shift:** attendance (biometric), leave, payroll inputs, joining files, credential and licence copies, statutory PF and ESI, training records for NABH.
- **MedBrains:** **Exists.** `hr_officer` (roles.rs:2077). Screen: `hr.tsx` (attendance, roster, payroll, training, `aebas-import-drawer.tsx`).

### Accounts
- **Shift:** daily cash reconciliation, bank reconciliation, GST and TDS, vendor payments, doctor payouts, TPA receivables ageing.
- **MedBrains:** **Partial.** There is no accountant role. `billing.journal`, `bank_recon`, `tds` and `gst_returns` permissions exist, and `billing.journal` is held by `billing_clerk`. Screens: `billing/`, `doctor-payouts/`, `pharmacy-finance.tsx`. Many hospitals keep Tally, so a Tally export matters more than a ledger **[unverified]**.

---

## 8. Regulatory-facing holders

| Role | Statutory basis | What they must keep | MedBrains |
|---|---|---|---|
| PCPNDT registered sonologist / centre | PCPNDT Act 1994 and Rules 1996 | Form F per pregnant patient, kept 2 years, copy to the authority. Doctor changes reported within 30 days. | **Exists:** `regulatory/pcpndt-tab.tsx`, `complete-form-f-drawer.tsx`; `regulatory.pcpndt.create` held by `doctor` and `quality_officer`. |
| NDPS / RMI in-charge (pharmacist or doctor) | NDPS Rules as amended 2015 (GSR 359(E)), RMI recognised by the State Drugs Controller | Forms 3D, 3E and 3H per drug, two years, dual-lock storage | **Exists:** `pharmacy.ndps.*`, held by `pharmacist` |
| Radiation Safety Officer | AERB, eLORA. RSO mandatory for CT and interventional radiology. | Dosimeter records, QA, licence | **Partial:** `radiology.radiation_safety` permissions. No RSO role. |
| Fire officer / safety officer | State fire rules, National Building Code, NABH facility safety | Fire NOC, drills, extinguisher checks, evacuation plans | **Partial:** `facilities/fire-safety-tab.tsx`, `fire-drills-section.tsx`. Held by `facilities_manager`. No fire-warden role. |
| BMW nodal officer | BMW Rules 2016 | Daily register, Form IV by 30 June, accident reports in Form I | **Partial:** as under BMW handler |
| Blood centre medical officer | Drugs and Cosmetics Act, Part XII-B | Donor, TTI and issue registers | **Exists (web).** |

---

## 9. Large and teaching hospitals, and other countries

**Large Indian hospitals add these roles:**

- Unit heads and HODs, plus PG residents and interns. PG residents keep logbooks: `pg-logbook.tsx` exists.
- Nursing supervisors per floor.
- Clinical pharmacists and coding specialists.
- Transplant coordinators, social workers and counsellors (HIV, genetic), plus a perfusionist and a cath-lab technician.
- Dialysis technicians, phlebotomy teams and dedicated transport (porter) pools.
- A call centre, a CRM and marketing team (`marketing_executive` exists), and a medical-college faculty layer (`docs/modules/MEDICAL-COLLEGE-SCOPE.md`).

Public hospitals follow IPHS 2022 staffing tables per bed tier, with far more roles held by contract staff.

**Elsewhere:**

- **UK:** role boundaries are formal. Healthcare assistants sit on a care-certificate framework, and porters and ward clerks are distinct, rostered roles. Nurse staffing uses acuity tools rather than fixed ratios.
- **US:** registered nurses, LPNs and CNAs are separately licensed, and a hospital usually has a dedicated health information management (HIM) coder workforce. Insurance prior-authorisation staff are a large group, and some states mandate nurse ratios (California).
- **Gulf states (UAE and Saudi Arabia):** every clinician needs DHA, DOH or SCFHS licensing, and credential tracking is heavier.

In every case the shape of the work is the same, but India leans far more on low-paid generalists (GDAs, ayahs) and on paper registers.

---

## 10. Cross-cutting findings

1. **The phone-first workforce is the gap.** The web app covers nearly every desk role. Native screens exist only for doctors, nurses, reception, security, deliveries, camp and UHI. Housekeeping, facilities, BME, lab, pharmacy and billing are phase-5 placeholders, and GDAs, BMW handlers and ambulance crews have no native screen at all.
2. **Supervisor roles are folded into worker roles.** There is no ward in-charge, nursing superintendent, pathologist sign-off, radiologist or RSO role. `nurse.roster.manage`, `command_center.transport.manage` and `quality.bmw_disposal.create` are defined in Rust but granted to no built-in role, so only bypass administrators can use them.
3. **Registers are the real product.** Almost every role's eureka moment is "the register I keep by hand fills itself as a side effect of doing the work": the H1 and NDPS registers, Form F, the BMW register, the census, nursing quality indicators and the CSSD load log.
4. **Language and literacy.** Support roles need icon-first, voice-capable, local-language flows. Locales exist for `hi`, `ta` and `ar`, but there is no evidence of voice or icon-only modes for low-literacy roles; this was **not found**.

---

## 11. Top 10 roles MedBrains does not yet serve well

Ranked by approximate headcount per 100 beds multiplied by daily minutes software could save. Headcounts and minutes are estimates **[unverified]**, ordered for prioritisation, not measured.

| # | Role | Rough headcount per 100 beds | Why it ranks here | Evidence |
|---|---|---|---|---|
| 1 | **GDA / ward boy / patient transport** | 25–40 | Largest group. Today they have no job queue, so scans, discharges and bed moves wait on them. | No role. `command_center.transport.*` granted to no role. No native module. |
| 2 | **Housekeeping staff** | 20–30 | The bed turnaround signal is the key to admissions flow, and they are phone-only workers. | `housekeeping_staff` exists, but native is a placeholder (`StaffModules.swift`). |
| 3 | **Ward in-charge / Nursing superintendent** | 5–10 | Daily roster and redeployment by hand. Census and indents phoned in. | No role. `nurse.roster.manage` granted to no role. |
| 4 | **Lab technician / phlebotomist (on the move)** | 6–12 | Sample collection rounds and critical-value calls happen away from the bench. | Native lab is a placeholder. Pathologist sign-off is merged into the tech role. |
| 5 | **BMW handler and linen/laundry staff** | 4–8 | Daily statutory register and linen counts kept on paper. | No role. `quality.bmw_disposal.create` granted to no role. No native screen. |
| 6 | **Maintenance / electrician / MGPS technician** | 4–8 | Generator, oxygen and water logs run several times a day. Work orders are on paper. | `work_orders.perform` held only by `biomed_engineer`. Native facilities is a placeholder. |
| 7 | **Pharmacist (ward and OPD rounds, stock on the move)** | 4–8 | Stock counts, expiry and ward returns happen on foot. | Native pharmacy is a placeholder. Web is strong. |
| 8 | **Ambulance driver / EMT** | 2–6 | Trip logs and vehicle checks happen on the road. No ETA or vitals go to the emergency department. | Role and web exist. No native module. |
| 9 | **Physiotherapist** | 2–5 | Referrals and session billing are lost on paper. | No role. Only specialty screens (`specialty/pmr.tsx`). |
| 10 | **Mortuary attendant and patient-relations executive** | 2–4 | Small headcount but legally and reputationally sensitive registers and complaints. | Mortuary is inside palliative and held by doctor and nurse. Complaints are held by front office. Neither has a dedicated role. |

Honourable mentions (single holders, so low headcount, but high value per person): the accountant (Tally export, no role), the anaesthetist (monitor-to-chart) and the radiation safety officer.

---

## Sources

**Regulation and standards**

- Clinical Establishments Act minimum standards (MoHFW): https://clinicalestablishments.mohfw.gov.in/sites/default/files/2022-06/147.pdf and the standards index https://clinicalestablishments.mohfw.gov.in/en/acts
- Indian Public Health Standards 2022, Vol. I, district and sub-district hospitals (third-party host of the MoHFW document): https://ruralindiaonline.org/en/library/resource/indian-public-health-standards-2022-volume-i-sub-district-hospital-and-district-hospital/
- NHSRC Guidelines on Human Resources for Health for NHM (2022): https://nhsrcindia.org/sites/default/files/2022-04/Final%20Guideline%20on%20Human%20Resources%20for%20Health%20for%20NHM.pdf
- NABH Hospital Accreditation Standards, 6th edition (2025), HRM chapter: https://portal.nabh.co/images/Standards/NABH%20Hospital%20Accreditation%20Standard%206th%20Edition%20January%202025.pdf
- NABH 6th edition HRM chapter summary (third party): https://sites.google.com/view/bcmchtraining/accreditation/nabh-6th-edition/09-hrm-chapter

**Professions and staffing ratios**

- National Commission for Allied and Healthcare Professions Act 2021: https://www.indiacode.nic.in/handle/123456789/16824 and https://mohfw.gov.in/sites/default/files/NCAHP%20Act_1.pdf
- Nurse staffing norms review (PMC): https://pmc.ncbi.nlm.nih.gov/articles/PMC7491754
- NMC directive on INC nursing norms: https://medicaldialogues.in/health-news/nmc/nmc-pulls-up-medical-colleges-on-nursing-staff-requirements-directs-strict-adherence-to-indian-nursing-council-norms-103636
- ICU nurse ratios citing INC (university ordinance): https://subharti.org/iqac/pdf/ordinances/governing/Ordinance%20NPCC%20V-115-A%20approved%20by%20AC%20in%20its%20meeting%20held%20on%2029.09.2016..pdf
- GDA qualification pack HSS/Q5101: https://nskfdc.nic.in/writereaddata/files/QP-%20General%20Duty%20Assistant_compressed%20%281%29-1-2%20%281%29.pdf

**Statutory registers**

- PCPNDT Rules 1996: https://dhsr.hp.gov.in/Files/PC-PNDT%20RULES%20-1996_0.pdf
- PCPNDT Form F: https://www.tncea.dmrhs.tn.gov.in/pdf/forms/FORM--F.pdf
- PCPNDT records and Form F as an offence (PMC): https://pmc.ncbi.nlm.nih.gov/articles/PMC3498640
- NDPS RMI amendment GSR 359(E) 2015: https://thehealthmaster.com/wp-content/uploads/2024/11/GSR-No.-359E-dt-05-05-2015-RMI-Recognised-Medical-Institute-Narcotic-Drugs-and-Psychotropic-Substances-Third-Amendment-Rules-2015.pdf
- NDPS forms and registers (NHSRC attachment): https://www.nhsrcindia.org/sites/default/files/2021-07/Attachment%20A%2C%20Schedule%20H1%20register%20and%20NDPS%20Forms.pdf
- BMW Rules 2016 guide (AIIMS): https://aiims.edu/images/pdf/Departments_Centers/BiomedicalWaste/BMW%20Guide%202016%20-%20Final%20copy%20(1).pdf
- BMW occupier duties: https://ospcboard.odisha.gov.in/wp-content/uploads/2017/01/Duties-of-the-occupier.pdf
- BMW Form IV: https://ppcb.punjab.gov.in/media/documents/Form_IV_BMW.pdf
- AERB eLORA diagnostic radiology guidelines: https://aerb.gov.in/images/PDF/DiagnosticRadiology/e-LORA-Diagnostic-Radiology-Guidelines.pdf
- AERB RSO approval guidelines: https://aerb.gov.in/images/PDF/RSO-eLORA-guidelines.pdf

**Time-use studies**

- Nurse time, paper vs app, Indian primary care time-motion study (CDC PCD 2023): https://www.cdc.gov/pcd/issues/2023/22_0232.htm
- Time use of administrative nurses at a tertiary hospital (NMJI): https://nmji.in/utilization-of-time-by-administrative-nurses-in-a-large-tertiary-care-teaching-hospital/

**Internal docs cited**

- `medbrains/docs/sops/*.md`
- `medbrains/docs/research-hospital-software-bottlenecks-2026-10.md`
- `medbrains/docs/research-crowd-flow-2026-10.md`
- `medbrains/docs/modules/MEDICAL-COLLEGE-SCOPE.md`
