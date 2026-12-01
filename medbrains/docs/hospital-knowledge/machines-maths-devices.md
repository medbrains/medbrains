# Machines, innovations, mathematics, devices and components: a field guide for MedBrains

Prepared 2026-12-01. Scope: the machines a hospital runs, how they came to exist, what went wrong with
some of them, the mathematics a hospital system must get exactly right, the peripherals at every desk,
and the hardware for the MedBrains appliance box. Every section ends by mapping the topic to the
MedBrains code base (Exists / Partial / Missing, with file evidence). Paths are relative to
`medbrains/` unless they start with `/`.

Conventions: **[unverified]** marks a claim I could not confirm against a primary or reputable
source. Prices are only given where a source was found; Indian price bands for capital equipment are
quoted as broad, indicative ranges and are marked [unverified] because public, reliable price lists
do not exist (tenders vary by an order of magnitude with configuration and service terms).

---

## 0. What MedBrains already has (orientation)

The code base is much further along on device work than its skeleton-era notes suggest. The relevant
pieces:

| Area | Where | What it does |
|---|---|---|
| Device bridge agent | `crates/medbrains-bridge/src/` (`astm.rs`, `hl7_listener.rs`, `printer.rs`, `card_terminal.rs`, `buffer.rs`, `transport/`) | A daemon on a hospital PC: ASTM E1381/E1394 over TCP, an HL7 v2 listener, raw-socket/USB printing, card-machine ECR, store-and-forward buffer, tunnel transport |
| Analyser results | `crates/medbrains-lab/src/analyser.rs`, `analyser_review.rs`, `crates/medbrains-devices/src/analyzer_orders.rs` | Results matched to orders by sample barcode only; anything ambiguous is held for a technologist |
| Monitor vitals | `crates/medbrains-devices/src/vitals.rs` | HL7 ORU from bedside monitors, observation codes matched by IEEE 11073-10101 MDC or LOINC; one normal reading per 15 min kept plus every abnormal one; drafts for nurse confirmation |
| PACS | `crates/medbrains-radiology/src/pacs.rs`, `pacs_study.rs`, `unmatched.rs`, `viewer.rs`, `crates/medbrains-server/src/services/pacs_sync.rs` | Orders onto the modality worklist under an accession number; Orthanc change feed brings studies back; unmatched studies queued for manual match |
| Radiation dose | `crates/medbrains-radiology/src/dose*.rs`, `drl.rs`, `effective_dose.rs`, `radiation_safety.rs`, `pregnancy_check.rs`, `form_f.rs` | Dose capture, DRL comparison, effective dose, PCPNDT Form F |
| Lab QC and ranges | `crates/medbrains-lab/src/westgard.rs`, `reference_range.rs`, `units.rs`, `critical_rule.rs`, delta check in `crates/medbrains-lab/src/lib.rs` (~line 1693) | Full Westgard multirule; three-valued reference-range verdict; unit handling; delta checks |
| Clinical scores | `crates/medbrains-clinical-scores/src/` | NEWS2, PEWS, MEOWS (table-driven in `ews/`), SOFA, qSOFA/sepsis, GCS, CURB-65, Wells DVT/PE, CHA2DS2-VASc, HAS-BLED, MELD, Child-Pugh, CIWA-Ar, CAM-ICU, CPOT, Aldrete, anion gap, osmolar gap, Holliday-Segar paediatric fluids, lung-protective ventilation, WHO/IAP growth |
| Nursing risk | `crates/medbrains-ipd/src/nursing_safety.rs`, `crates/medbrains-clinical-core/src/fall_risk.rs` | Braden, Morse |
| Dose safety | `crates/medbrains-core/src/dose_safety.rs` | Daily-dose vs catalogue maximum, silent unless units match |
| Biomedical engineering | `crates/medbrains-bme/src/` (`calibration_lock.rs`) | Equipment register, calibration lock |
| CSSD, blood bank, dialysis | `crates/medbrains-cssd`, `crates/medbrains-blood-bank`, dialysis in specialty crates | Workflow records (no machine interfaces found) |
| Printing | `crates/medbrains-print/src/thermal.rs` (ZPL + ESC/POS), `crates/medbrains-bridge/src/printer.rs` | Wristbands, labels, receipts, port 9100 or `/dev/usb/lp0` |
| Payments | `crates/medbrains-payment-gateway/src/` (`upi_qr.rs`, `terminals.rs`, `pos/`), `crates/medbrains-bridge/src/card_terminal.rs` | Dynamic UPI QR, card machine ECR, terminal register |
| Check digits | `crates/medbrains-core/src/ai_redact/checks.rs` (Verhoeff for Aadhaar, Luhn for cards), `crates/medbrains-terminology/src/sctid.rs` (Verhoeff for SNOMED IDs) | Used to detect identifiers before AI redaction |
| Audit chain | `crates/medbrains-db/src/audit.rs`, `crates/medbrains-edge/src/merkle.rs` | Hash-chained audit, Merkle on the edge |
| OS image | `os/` (mkosi, systemd-repart, TPM-sealed data partition, `os/README.md`) and `RFCs/RFC-HOSPITAL-OS.md` §8o (hardware safety), §8p (accelerators and kit tiers) | Debian-based appliance, arm64 and x86-64, TPM2 sealing |

Existing docs that overlap this report: `RFCs/RFC-HOSPITAL-OS.md` §8o/§8p, `RFCs/RFC-INTEGRATION-WRAPPER.md`,
`docs/research-pos-payments-2026-10.md`, `docs/DEVICE-CONSTRAINED-RULES.md`,
`docs/research-hospital-software-bottlenecks-2026-10.md`.

**One defect found while mapping — fixed in #6410 (2026-12-01): `GFR` now uses CKD-EPI 2021 and returns null, not 0** (details in §4.1): the `GFR` function exposed to
form and rule authors in `packages/expressions/src/functions.ts` (line ~294) is labelled "CKD-EPI" but
computes the original 1999 MDRD equation (`186 × Cr^-1.154 × Age^-0.203 × 0.742 if female`), and
returns `0` on invalid input.

---

## 1. Hospital machines

Interface vocabulary used below:

- **HL7 v2** - pipe-delimited messages (ADT, ORM/OML orders, ORU results) over MLLP/TCP. The workhorse.
- **ASTM E1381/E1394** (now CLSI **LIS1-A / LIS2-A2**) - low-level framing (ENQ/STX/ETX/checksum/EOT)
  and record layer (H/P/O/R/L) used by most laboratory analysers, often over RS-232 or TCP.
- **DICOM** - images and imaging workflow: Modality Worklist (MWL), C-STORE, MPPS, Structured Reports
  (including Radiation Dose SR), DICOMweb.
- **IHE profiles** - recipes that combine the above: Scheduled Workflow (SWF) for radiology, Laboratory
  Analytical Workflow (LAW, uses HL7 v2.5.1 instead of ASTM), Patient Care Device profiles (PCD-01
  device-to-enterprise observations, ACM alarms, PIV point-of-care infusion verification), Radiation
  Exposure Monitoring (REM).
- **IEEE 11073** - device nomenclature (11073-10101 MDC codes) and, since 2018-2022, the **SDC**
  family (11073-20701/-10207/-20702, and 11073-10700 base requirements) for vendor-neutral
  service-oriented point-of-care device connectivity.
- **POCT1-A2** (CLSI) - point-of-care testing device connectivity (glucometers in wards, blood gas).

Indian regulation: under the **Medical Devices Rules, 2017** (MDR 2017) devices are classed A (low), B
(low-moderate), C (moderate-high) and D (high) by risk, per the First Schedule; Class C and D devices,
including non-notified ones, came under licensing from **1 October 2023**, A and B a year earlier
(CDSCO; notification of 12 April 2023). Class C/D licences are issued centrally by CDSCO. The class
for a specific product is set by CDSCO's published classification lists; the classes below are the
typical assignment and must be checked against those lists **[verify per product]**. Ionising-radiation
equipment additionally needs **AERB** type approval and a licence through the **eLORA** portal under
the Atomic Energy (Radiation Protection) Rules 2004, with a Radiological Safety Officer. Ultrasound is
not AERB-regulated but every machine must be registered under the **PC-PNDT Act**, with Form F per
pregnant patient.

| Machine | What it does / operator | Data produced | How it connects | MDR class (typical) / other | Indian price band | MedBrains today |
|---|---|---|---|---|---|---|
| **Multiparameter patient monitor** | ECG, SpO2, NIBP, IBP, temperature, EtCO2, RR; nurses, ICU staff | Numerics every 1-5 s, waveforms 125-500 Hz, alarms | HL7 v2 ORU from a central station (Philips IntelliVue, GE CARESCAPE, Mindray BeneVision all export HL7); IHE PCD-01/ACM; SDC on newer devices; many cheap Indian units have **no export** or a proprietary serial protocol | B/C | Rs 40k-3L per bedside, central station extra [unverified] | **Partial** - `crates/medbrains-devices/src/vitals.rs` ingests ORU numerics with MDC/LOINC mapping; no waveforms, no alarms (ACM), no SDC |
| **Ventilator** | Respiratory support; intensivists, respiratory therapists | Mode, set/measured volumes, pressures, FiO2, alarms | HL7 via a gateway (Capsule/Philips/GE), RS-232 proprietary, SDC on recent Dräger units | C | Rs 5-25L ICU-grade [unverified] | **Partial** - ventilation records and lung-protective calc (`crates/medbrains-clinical-scores/src/lung_protective.rs`); no device feed |
| **Infusion pump / syringe pump** | Controlled IV delivery; nurses | Rate, VTBI, volume infused, drug library hits, alarms | Wi-Fi to the vendor server (BD Alaris, B. Braun, Baxter), then HL7/IHE PCD-01, PIV for auto-programming; most Indian ward pumps are **standalone** | C | Rs 30k-1.5L [unverified] | **Missing** - infusion charting exists in `apps/web/src/components/Nurse/InfusionsPanel.tsx`, no pump interface |
| **12-lead ECG** | Resting ECG; technicians, doctors | Waveforms, measurements (QT, QRS), interpretive statements, PDF | DICOM waveform, HL7 aECG (FDA XML), SCP-ECG (EN 1064), vendor PDFs; cheap units print only | B/C | Rs 25k-2L [unverified] | **Missing** as a device feed (PDF upload paths only) |
| **Defibrillator / AED** | Cardiac arrest, cardioversion; code team, public | Event log (shocks, energy, rhythm strips) | Proprietary download (USB/Wi-Fi) to vendor software; rarely HL7 | C (implantable: D) | Rs 1.5-6L [unverified] | **Partial** - code-blue workflow and paging (commit 643e90251); no device log import |
| **Haematology analyser** | CBC, differential; lab technologists | 20-30 numeric parameters, flags, histograms/scattergrams | ASTM over RS-232/TCP (Sysmex, Mindray, Horiba); HL7 on newer models | B (IVD) | Rs 2-25L [unverified] | **Exists** - `crates/medbrains-bridge/src/astm.rs` (Sysmex-class E1381/E1394), barcode matching in `crates/medbrains-lab/src/analyser.rs`; histograms not stored |
| **Biochemistry analyser** | Renal, liver, lipid, glucose; lab | Numeric results, flags, QC | ASTM or HL7; bidirectional host query (analyser asks LIS "what tests for this barcode?") | B | Rs 3-50L [unverified] | **Exists** (same path); host-query mode: check `crates/medbrains-bridge/src/orders.rs` |
| **Immunoassay analyser** | Hormones, tumour markers, serology; lab | Numeric and qualitative ("Reactive") | ASTM/HL7 | B/C (HIV, HBV kits are D) | Rs 10-80L, often reagent-rental [unverified] | **Exists** for transport; qualitative values correctly never auto-validate (`crates/medbrains-lab/src/reference_range.rs`) |
| **Blood gas analyser** | pH, pCO2, pO2, lactate, electrolytes; ICU, ED | Numerics, FiO2 and temperature context | POCT1-A2 to a POC middleware, ASTM/HL7 | B/C | Rs 3-15L [unverified] | **Missing** - no POCT1-A path; ABG hits only in clinical forms |
| **Microbiology (blood culture, ID/AST)** | Positivity detection, organism ID (MALDI-TOF), susceptibility (VITEK, Phoenix); microbiologists | Time-to-positivity, organism codes, MIC values with S/I/R per CLSI/EUCAST breakpoints | ASTM/HL7, often via vendor middleware (bioMérieux Myla, BD EpiCenter); WHONET export | B/C | MALDI-TOF Rs 1-3 crore [unverified] | **Partial** - culture results stored; no AST instrument interface or breakpoint engine found |
| **X-ray / DR / CR** | Radiographs; radiographers | DICOM images, dose (DAP) | DICOM MWL + C-STORE + MPPS; dose via RDSR | C; **AERB** licence | DR Rs 15-60L [unverified] | **Exists** - MWL/accession + Orthanc (`crates/medbrains-radiology/src/pacs.rs`, `pacs_sync.rs`), dose capture |
| **CT** | Cross-sectional imaging | Hundreds-thousands of slices/study, CTDIvol, DLP | DICOM, RDSR, IHE REM | C/D; **AERB** | Rs 1.5-8 crore [unverified] | **Exists** (same), DRL comparison `drl.rs` |
| **MRI** | Soft-tissue imaging | DICOM (large), SAR | DICOM | C; not AERB (non-ionising) | Rs 4-15 crore [unverified] | **Exists** (DICOM path is modality-neutral) |
| **Ultrasound** | Obstetric, abdominal, cardiac, POCUS | DICOM images/cine, measurement SR | DICOM MWL/C-STORE; many portables only USB export | B/C; **PC-PNDT registration**, Form F | Rs 3-60L [unverified] | **Exists** - `crates/medbrains-radiology/src/form_f.rs`; DICOM path |
| **Mammography** | Breast screening; radiographers | DICOM (incl. tomosynthesis), AGD dose | DICOM, IHE Mammography Image profile | C; **AERB** | Rs 50L-2 crore [unverified] | **Exists** as DICOM; no screening recall registry found |
| **Cath lab** | Angiography, PCI; cardiologists | Cine runs, haemodynamics, dose (air kerma, DAP) | DICOM, RDSR; haemodynamic system HL7 | C/D; **AERB** | Rs 3-8 crore [unverified] | **Partial** - `crates/medbrains-specialty-interventional`; dose capture generic |
| **Dialysis machine + RO plant** | Haemodialysis; dialysis technicians | Session parameters (UF, Qb, conductivity), alarms; water quality logs | Proprietary (Fresenius TDMS, Nipro); many standalone; RO plant has none | C | Rs 6-12L per machine [unverified] | **Partial** - dialysis session records; no machine interface |
| **Blood bank equipment** | Component separation (centrifuge, extractor), blood bank refrigerators (2-6 °C), platelet agitators, apheresis; blood bank staff | Temperature logs, component labels (ISBT 128) | Temperature loggers (Modbus/SNMP/Wi-Fi), mostly standalone; ISBT 128 barcodes | B/C; blood banks licensed under **D&C Act Part XII-B** | [unverified] | **Partial** - `crates/medbrains-blood-bank`; ISBT 128 not found; no fridge telemetry |
| **Autoclave / CSSD** | Steam sterilisation; CSSD technicians | Cycle record (time, temperature, pressure), Bowie-Dick, chemical/biological indicator results | Printer tape; newer units USB/Ethernet export, vendor traceability software | B | Rs 2-30L [unverified] | **Partial** - `crates/medbrains-cssd` records cycles and indicators by hand |
| **Oxygen plant (PSA), manifold, medical gas pipeline** | O2 generation, alarms; engineering, BME | Purity (93 ± 3% for PSA per Indian Pharmacopoeia "Oxygen 93%"), pressure, flow | PLC (Modbus/RS-485), area alarm panels with dry contacts | PSA plants regulated under PESO rules for storage; MGPS to ISO 7396-1 | PSA Rs 30L-1.5 crore [unverified] | **Partial** - medical gas records found (10 files); no telemetry |
| **Infant incubator, radiant warmer, phototherapy** | Neonatal thermoregulation; NICU nurses | Skin/air temperature, humidity, alarms | Mostly none; some RS-232 | C | Rs 1-5L [unverified] | **Missing** (no hits) |

Sources: CDSCO MDR 2017 and classification pages; HL7, DICOM (NEMA PS3), CLSI LIS1/LIS2/POCT1, IHE
Technical Frameworks, IEEE 11073 SDC; AERB eLORA; PC-PNDT Act.

**What matters for software:** the majority of Indian installed base is either ASTM labs, DICOM
imaging, or standalone bedside equipment. Bedside devices are where both risk and closed protocols
concentrate. Vendor gateways (Philips Capsule, GE, Bernoulli) charge per bed; that is a cost the
open-protocol route (HL7 export from the central station; SDC on new purchases) avoids.

---

## 2. Innovation stories

Short, each with who paid, who resisted and what changed.

- **X-rays (1895).** Wilhelm Röntgen observed the rays on 8 November 1895 and published within weeks;
  he declined to patent. Within a year hospitals had X-ray rooms. The cost came later: early operators
  suffered radiation burns and cancers, which is the origin of radiation-protection law (and of AERB's
  job in India). Röntgen received the first Nobel Prize in Physics (1901).
- **Blood banking.** Karl Landsteiner described ABO groups in 1901 (Nobel 1930). Citrate
  anticoagulation (Hustin, Agote, Lewisohn, 1914-15) made storage possible; Bernard Fantus opened the
  first hospital "blood bank" at Cook County, Chicago, in 1937. War funded scale-up. India's National
  Blood Policy (2002) and NACO now govern it.
- **Polio, the iron lung and the ICU (Copenhagen, 1952).** In the 1952 Copenhagen polio epidemic,
  Blegdam Hospital's mortality for bulbar polio was about 80% with the few iron lungs available. The
  anaesthetist **Bjørn Ibsen** proposed tracheostomy and manual positive-pressure ventilation; some
  1,500 medical students hand-bagged patients in shifts, and mortality fell to roughly 40% (Ibsen's
  own account; Lassen, Lancet 1953). Resistance came from the infectious-disease establishment, who
  had not used anaesthetic techniques on medical patients. The result was the first intensive care
  unit (Ibsen, Copenhagen, 1953) and the modern positive-pressure ventilator industry.
- **Defibrillation.** Claude Beck defibrillated an open chest in 1947; Paul Zoll showed external
  defibrillation in 1956; Kouwenhoven, Jude and Knickerbocker (Johns Hopkins, funded partly by the
  Edison Electric Institute, which wanted to save linemen) published closed-chest CPR in 1960. Bernard
  Lown's DC defibrillator (1962) replaced AC. Public-access AEDs followed in the 1990s.
- **Dialysis.** Willem Kolff built a rotating-drum kidney in occupied Netherlands (1943) from sausage
  casing and an enamel tub; the first patient to survive came in 1945. Belding Scribner's Teflon
  shunt (Seattle, 1960) made chronic dialysis possible, and the Seattle "God committee" that chose
  who got it became a founding case in bioethics. The US funded universal dialysis via Medicare in 1972.
- **Ultrasound.** Ian Donald, Tom Brown (an engineer at Kelvin & Hughes) and John MacVicar adapted an
  industrial flaw detector and published "Investigation of abdominal masses by pulsed ultrasound" in
  The Lancet (1958). Obstetric scanning followed; in India the same technology enabled sex
  selection, hence the PC-PNDT Act (1994).
- **CT (Hounsfield, EMI).** Godfrey Hounsfield at EMI built the first clinical CT scanner; the first
  patient scan was at Atkinson Morley's Hospital, London, in 1971. EMI's research money came in part
  from record sales (often attributed to the Beatles' success; the direct link is debated
  **[unverified]**), with UK Department of Health co-funding. Allan Cormack had published the
  mathematics independently in 1963-64; both shared the 1979 Nobel Prize. EMI later lost the market
  to GE and Siemens.
- **Pulse oximetry (Aoyagi, 1974).** Takuo Aoyagi at Nihon Kohden, trying to remove pulsatile noise
  from a dye-dilution measurement, realised the pulsatile component itself encoded oxygen saturation
  and that a ratio of red and infrared absorbances would cancel tissue effects. Nihon Kohden and
  Minolta built early devices; William New's Nellcor (1983) commercialised it, and anaesthesia
  monitoring standards (Harvard 1986, ASA) made it mandatory. Aoyagi was largely uncredited until late
  in life (Severinghaus wrote his history).
- **MRI.** Raymond Damadian reported (Science, 1971) that tumours had longer relaxation times; Paul
  Lauterbur (Nature, 1973) introduced field gradients to form images; Peter Mansfield developed
  echo-planar and fast methods. The 2003 Nobel went to Lauterbur and Mansfield, omitting Damadian, who
  protested publicly.
- **PACS.** The concept was discussed from 1982 (SPIE conference); the ACR-NEMA standard (1985)
  became DICOM 3.0 in 1993. The Baltimore VA Medical Center went filmless in 1993 and is widely cited
  as the first large filmless hospital. Resistance came from film vendors and radiologists used to
  lightboxes; DICOM's open standard is what made multi-vendor PACS (and Orthanc, which MedBrains uses)
  possible.
- **AI-read imaging and ECG.** In April 2018 the FDA granted De Novo authorisation to IDx-DR, the first
  autonomous AI diagnostic (diabetic retinopathy) that renders a result without a clinician reading
  the image. By end of 2025 FDA's AI-enabled device list held roughly 1,430-1,450 devices, about 76%
  of them radiology (JMIR analysis of the FDA list; AuntMinnie summary). AI-ECG (e.g. Mayo Clinic's
  low-ejection-fraction model) has moved from research to cleared products. India: CDSCO published a
  draft guidance on medical device software on 21 October 2025.

---

## 3. Behind the scenes (documented cases)

**Therac-25 (1985-87).** A computer-controlled radiotherapy machine by AECL delivered massive
overdoses in at least six accidents in the US and Canada; several patients died. Leveson and Turner's
investigation (IEEE Computer, 1993) found: a race condition when an operator edited the treatment
mode within about eight seconds, so the beam fired at high current without the target in place; a
one-byte counter overflow that skipped a safety check every 256th pass; hardware interlocks from the
earlier Therac-20 removed in favour of software; cryptic error messages ("MALFUNCTION 54") that
operators learned to override; software reused without re-analysis; and a manufacturer that denied a
fault was possible. Lessons that apply directly to MedBrains: never rely on a single software check
for a lethal action; treat concurrency as a hazard; error messages must say what to do; reused code
must be re-verified in its new context; incident reports must be investigated, not dismissed. The
codebase's three-outcome rules (allow/deny/unknown; normal/abnormal/unjudged in
`crates/medbrains-lab/src/reference_range.rs`) follow the same lesson.

**Infusion pump recalls.** FDA received about 56,000 adverse event reports on infusion pumps between
2005 and 2009, with 87 recalls, and launched its Infusion Pump Improvement Initiative in 2010
(FDA). In 2010 FDA ordered Baxter to recall and destroy about 200,000 Colleague pumps after years of
unresolved defects. In 2015 FDA advised hospitals to stop using Hospira's Symbiq pumps because of a
cybersecurity vulnerability allowing remote access. BD Alaris pumps have had repeated Class I recalls
from 2020 onward. Lesson: drug libraries, dose limits and the interface between pump and record (IHE
PIV) are where errors are prevented or introduced.

**Metal-on-metal hips and PIP implants.** DePuy (J&J) recalled its ASR hip system in 2010 after
registry data, notably the National Joint Registry of England and Wales, showed high revision rates;
the device had reached market via 510(k) equivalence. France's Poly Implant Prothèse used
industrial-grade silicone in breast implants; the 2010 recall affected an estimated 300,000 women
worldwide, and the founder was convicted of fraud. Lessons: registries (UDI-level implant tracking)
detect failures that pre-market review misses; an HMS should record implant UDI/lot per patient so a
recall can be answered with a query.

**Insulin pump and pacemaker security.** In June 2019 FDA warned that certain Medtronic MiniMed
insulin pumps could be accessed wirelessly and their settings changed; the fix was replacement, as
the pumps could not be patched. In August 2017 FDA announced a firmware update for about 465,000
Abbott (St. Jude Medical) pacemakers following disclosed radio-frequency vulnerabilities. These
cases fed FDA's cybersecurity regime: section 524B of the FD&C Act (2023) requires "cyber devices" to
submit an SBOM and a vulnerability plan, and FDA finalised updated premarket cybersecurity guidance
in June 2025.

**Vendor lock-in.** Typical mechanisms: proprietary device protocols reachable only via the vendor's
gateway; per-bed or per-interface licence fees for HL7 export; service contracts that bundle software
keys; reagent-rental lab analysers tied to one LIS integration. **[unverified as a quantified Indian
figure]**: per-interface fees from Indian LIS/HIS vendors are commonly reported in the tens of
thousands to lakhs of rupees per analyser.

**Right to repair.** The US Librarian of Congress granted a DMCA exemption (2021, renewed 2024) for
diagnosis, maintenance and repair of medical devices and systems. FDA's 2018 report on servicing
found the evidence did not show a widespread problem with third-party servicing. COVID ventilator
repair (2020) brought this to public attention when technicians could not get service manuals. India
launched a right-to-repair portal for consumer goods (2022); medical devices are not clearly covered
**[unverified]**.

**Pulse oximeter skin-tone bias.** Sjoding et al. (NEJM, 2020) found occult hypoxaemia (arterial
saturation < 88% with SpO2 92-96%) in 11.7% of paired readings in Black patients vs 3.6% in White
patients. FDA convened an advisory panel in 2022 and issued draft guidance in January 2025 requiring
larger, skin-tone-diverse clinical studies using an objective pigmentation measure; as of my search
it was not finalised. For MedBrains: when SpO2 drives NEWS2 or sepsis alerts, the documentation should
say readings may overestimate saturation in darker skin, and arterial blood gas remains the reference.

---


Continued in [machines-maths-devices-2.md](machines-maths-devices-2.md): the mathematics that must be exactly right, external devices, box components, latest developments, the top 10 and the sources for both parts.
