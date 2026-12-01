# Machines, mathematics, devices and components, part 2

Part 1 (what MedBrains has, hospital machines, innovation stories, documented cases) is [machines-maths-devices.md](machines-maths-devices.md).

## 4. Mathematics that must be exactly right

General testing approach for every item: **known-answer tests (KATs)** taken from the original paper
or an authoritative calculator, plus boundary tests at every threshold (value just below, at, just
above), unit-conversion tests, and a refusal test for missing or out-of-range inputs (return "cannot
compute", never `0`). Every function should state its source and version in its doc comment.

### 4.1 Renal function and dosing

**CKD-EPI 2021 (race-free).** Source: Inker et al., NEJM 2021;385:1737-49; NKF form:
`eGFR = 142 × min(Scr/κ, 1)^α × max(Scr/κ, 1)^-1.200 × 0.9938^Age × 1.012 [if female]`,
κ = 0.7 (F) / 0.9 (M), α = -0.241 (F) / -0.302 (M); Scr in mg/dL, IDMS-traceable; result in
mL/min/1.73 m². The NKF-ASN task force recommends replacing MDRD and CKD-EPI 2009 with it.
- KATs (computed from the formula above): male, 50 y, Scr 1.0 mg/dL -> **91.7**; female, 40 y, Scr
  0.7 -> **112.1**; male, 70 y, Scr 2.0 -> **35.2**. Cross-check against the NKF online calculator.
- Edge cases: adults only (age >= 18; children use bedside Schwartz); not valid in acute kidney
  injury (creatinine not at steady state), extremes of muscle mass, amputees, pregnancy.
- Units pitfall: creatinine in µmol/L must be divided by 88.4 first. Feeding 88 µmol/L as if mg/dL
  yields an absurd near-zero eGFR.
- **MedBrains today: defective.** `packages/expressions/src/functions.ts` `GFR` uses
  `186 × Cr^-1.154 × Age^-0.203 × 0.742` (MDRD 1999, the pre-IDMS constant; IDMS MDRD uses 175),
  labels it CKD-EPI, and returns `0` for invalid input. For the 50-year-old male above it returns 84.1
  instead of 91.7, and a `0` is indistinguishable from "kidney failure" in a rule. Fix: implement
  CKD-EPI 2021 server-side with unit conversion and an explicit "not computable" result.

**Cockcroft-Gault creatinine clearance.** Source: Cockcroft and Gault, Nephron 1976;16:31-41.
`CrCl (mL/min) = (140 - age) × weight(kg) / (72 × Scr mg/dL)`, × 0.85 if female. Still used for
drug dosing (most drug labels' renal bands were derived with it; anticoagulants such as DOACs).
KAT: male, 60 y, 72 kg, Scr 1.0 -> **80 mL/min**. Pitfalls: which weight (actual, ideal, adjusted) must
be a recorded choice; obesity overestimates. **MedBrains: Missing** (no `cockcroft` anywhere).

**Body surface area.** Mosteller, NEJM 1987;317:1098: `BSA (m²) = sqrt(height cm × weight kg / 3600)`.
KAT: 170 cm, 70 kg -> **1.818 m²**. Used for chemotherapy. Pitfall: heights in metres or inches.
**MedBrains: Exists** in `packages/expressions/src/functions.ts` (returns `0` on invalid input; same
fix needed).

**Paediatric dosing.** Modern practice is weight-based (mg/kg per dose), capped at the adult maximum,
from a paediatric formulary (BNF for Children, IAP drug formulary). Rules-of-thumb (Clark, Young) are
obsolete. Pitfalls: pounds vs kilograms (a 2.2× error), mg vs mcg (1000×), the decimal point
(write 0.5 not .5; never 5.0 - ISMP), per-dose vs per-day. **Holliday-Segar maintenance fluid**
(Pediatrics 1957;19:823): 4 mL/kg/h for the first 10 kg, 2 mL/kg/h for the next 10, 1 mL/kg/h
beyond. KAT: 25 kg -> 40 + 20 + 5 = **65 mL/h**. **MedBrains: Exists**
(`crates/medbrains-clinical-scores/src/paediatric_fluid.rs`, with isotonic-fluid reminder);
weight-based mg/kg dose checking is **Partial** (`crates/medbrains-core/src/dose_safety.rs` checks daily
maximum only; the CKB has mg/kg rules in `crates/medbrains-telehealth/src/cds.rs`).

**Infusion rates.** `rate (mL/h) = dose (mcg/kg/min) × weight (kg) × 60 / concentration (mcg/mL)`.
KAT: noradrenaline 0.1 mcg/kg/min, 70 kg, 4 mg in 50 mL (80 mcg/mL) -> **5.25 mL/h**. Gravity drip:
`drops/min = volume (mL) × drop factor (gtt/mL) / time (min)`; KAT: 1000 mL over 8 h at 20 gtt/mL ->
**41.7 gtt/min**. Pitfalls: mcg vs mg in the concentration, per minute vs per hour, macro (20) vs
micro (60) drip sets. **MedBrains: Partial** (infusion charting, no shared calculator crate found).

### 4.2 Early warning and severity scores

| Score | Source | Range / thresholds | KAT idea | MedBrains |
|---|---|---|---|---|
| **NEWS2** | Royal College of Physicians, 2017 | 0-20; 0-4 low, a single parameter of 3 = low-medium, 5-6 medium (urgent review), >= 7 high (emergency). SpO2 Scale 2 for confirmed hypercapnic failure; new confusion scores 3 | RCP worked chart: RR 24 (2), SpO2 95% air (1), SBP 105 (1), HR 115 (2), alert, 38.5 °C (1) -> 7 | **Exists** `crates/medbrains-clinical-scores/src/news2.rs`, table `ews/news2_table.rs`, 15 tests in `ews/tests.rs` |
| **qSOFA** | Seymour et al., JAMA 2016 (Sepsis-3) | RR >= 22, altered mentation, SBP <= 100; >= 2 = high risk | RR 22 + SBP 100 -> 2 (boundary inclusive) | **Exists** `sepsis.rs` |
| **SOFA** | Vincent et al., Intensive Care Med 1996 | 6 organs × 0-4; rise >= 2 = organ dysfunction | Each organ's band edges | **Exists** `sofa.rs` |
| **GCS** | Teasdale & Jennett, Lancet 1974 | E1-4 + V1-5 + M1-6 = 3-15; record components, "T" for intubated (verbal not testable) | E4V5M6 = 15; intubated must not silently become V1 | **Exists** `gcs.rs` |
| **APGAR** | Virginia Apgar, 1953 | 0-10 at 1 and 5 min | five 2s = 10 | **Exists** (birth records; expression `APGAR`) |
| **Wells PE / DVT** | Wells et al., 2000 (PE), 1997/2003 (DVT) | PE two-tier: > 4 likely | Boundary at 4.0 vs 4.5 | **Exists** `wells_pe.rs`, `wells_dvt.rs` |
| **CHA2DS2-VASc** | Lip et al., Chest 2010 | 0-9 | 75-year-old female with hypertension = 2 + 1 + 1 = 4 | **Exists** `cha2ds2_vasc.rs` |
| **MEWS** | Subbe et al., QJM 2001 | 0-14 | Per-band | **Partial** - enum in `crates/medbrains-core/src/ipd.rs`, form in `apps/web/src/forms/ipd.form.ts`, no computed score in the scores crate |
| **Braden** | Bergstrom et al., Nursing Research 1987 | 6-23, lower = higher risk; <= 18 at risk (common cut-off) | All 1s = 6; all max = 23 | **Exists** `crates/medbrains-ipd/src/nursing_safety.rs` |
| **Morse Fall Scale** | Morse, 1989 | 0-125; cut-off is set locally (45 is common) | Each item's weight (history 25, secondary diagnosis 15, aid 0/15/30, IV 20, gait 0/10/20, mental status 0/15) | **Exists** `crates/medbrains-clinical-core/src/fall_risk.rs` |

Testing approach: a table-driven test per band edge, a test that missing inputs give "incomplete"
not a low score (a missing respiratory rate scored as 0 is a false reassurance), and a test that the
score version is recorded with the result.

### 4.3 Laboratory mathematics

- **Reference intervals.** CLSI EP28-A3c: the central 95% of a healthy reference population,
  non-parametric with at least 120 subjects per partition, or transference/verification with 20.
  Intervals depend on age, sex, pregnancy, and the analyser/method. **MedBrains: Exists**
  (`crates/medbrains-lab/src/reference_range.rs`, three-valued verdict).
- **Delta checks.** CLSI EP33 (2016): compare a result to the patient's previous result within a
  time window, by absolute difference, percentage, or rate; a breach suggests a mislabelled sample
  or a real change. **MedBrains: Exists** (`delta_check_percent` in `crates/medbrains-lab/src/lib.rs`).
  Gap: percentage-only; absolute deltas are needed near zero (e.g. troponin, potassium).
- **QC.** Westgard et al., Clin Chem 1981 multirule. **MedBrains: Exists** (`westgard.rs`, all six rules).
- **Unit conversions** (exact factors are the pitfall): glucose mg/dL ÷ 18.0 -> mmol/L; creatinine
  µmol/L ÷ 88.4 -> mg/dL; HbA1c IFCC (mmol/mol) = 10.929 × (NGSP% - 2.15) (IFCC/NGSP master
  equation). **MedBrains: Partial** (`crates/medbrains-lab/src/units.rs`).
- **Calculated values.** Anion gap, osmolar gap (Exists), corrected calcium, LDL (Friedewald vs
  Martin-Hopkins vs Sampson) **[check]**.

### 4.4 Signal processing

- **ECG filtering.** AHA/ACCF/HRS recommendations (Kligfield et al., Circulation 2007): diagnostic
  bandwidth 0.05 Hz (or 0.67 Hz with linear-phase filters) to 150 Hz for adults, 250 Hz for
  children; monitoring mode uses narrower bands (about 0.5-40 Hz) which distort ST segments, so ST
  analysis on monitor-mode traces is unreliable. **Mains notch at 50 Hz in India** (60 Hz filters from
  US code are wrong here). QRS detection: Pan and Tompkins, IEEE Trans Biomed Eng 1985. QTc: Bazett
  (QT/√RR, RR in seconds) overcorrects at high rates; Fridericia (QT/∛RR) is preferred by many drug
  regulators. **MedBrains: Missing** (no waveform handling; not needed until ECG devices are integrated).
- **SpO2 ratio-of-ratios.** `R = (AC_red / DC_red) / (AC_IR / DC_IR)` at roughly 660 nm and 940 nm;
  SpO2 is read from an **empirical calibration curve** built from volunteer desaturation studies (ISO
  80601-2-61). A linear approximation (SpO2 ≈ 110 - 25R) appears in textbooks; it is illustrative
  only and every device has its own curve **[approximation, not a standard]**. Accuracy is specified as
  Arms (typically <= 2-3% over 70-100%). This is the mechanism by which melanin bias enters.
- **Image reconstruction.** Radon transform (Radon 1917). **Filtered back-projection**: filter each
  projection with a ramp filter, then back-project; the band-limited ramp filter of
  **Ramachandran and Lakshminarayanan (PNAS 1971, work done in India)** and the Shepp-Logan filter
  (IEEE TNS 1974, with the Shepp-Logan phantom as the standard test object). **Iterative**: ML-EM
  (Shepp and Vardi, IEEE TMI 1982), OSEM (Hudson and Larkin, IEEE TMI 1994) for PET/SPECT, and
  model-based iterative and deep-learning reconstruction in modern CT, which allow lower dose.
  MedBrains does not reconstruct images (modalities do); KAT relevance is limited to the viewer.

### 4.5 Operations mathematics

- **Little's law** (Little, Operations Research 1961): `L = λW`. KAT: 60 arrivals/h with an average
  0.5 h in clinic -> **30 people** in the building, which sizes waiting areas. Holds for any stable
  system, regardless of distributions.
- **M/M/c (Erlang C).** With arrival rate λ, service rate μ per server, c servers, a = λ/μ,
  ρ = a/c < 1: `P(wait) = [a^c/c! × 1/(1-ρ)] / [Σ_{k=0}^{c-1} a^k/k! + a^c/c! × 1/(1-ρ)]`,
  `Wq = P(wait) / (cμ - λ)`. KATs (computed): λ = 10/h, μ = 6/h (10-minute consult): c = 2 ->
  P(wait) 0.758, Wq **22.7 min**; c = 3 -> P(wait) 0.300, Wq **2.2 min**. The non-linearity (one doctor
  more cuts waits tenfold) is the useful insight for OPD planning. Real OPDs violate Poisson
  assumptions (appointment batches, no-shows, priority), so use it for planning, simulation for
  detail. **MedBrains: Missing** (no queueing maths; queue tokens exist).
- **Bed occupancy.** Bagust, Place and Posnett (BMJ 1999;319:155) modelled that above about 85%
  average occupancy, bed shortages and crises become regular. Occupancy = occupied bed-days / available
  bed-days; ALOS = inpatient days / discharges; turnover interval = (available - occupied bed-days) /
  discharges.
- **Statistical process control for quality indicators.** Shewhart charts; for a rate, p-chart
  limits `p̄ ± 3 × sqrt(p̄(1 - p̄)/n)` with n varying per period; u-charts for infection rates per
  1,000 device-days; funnel plots (Spiegelhalter, Stat Med 2005) for comparing units of different
  size. NABH indicators (falls, HAI, readmissions) are best displayed this way rather than as raw
  month-on-month percentages. **MedBrains: Partial** (Westgard in lab; `crates/medbrains-quality`
  indicators without control limits found **[check]**).
- **Trials and research.** Sample size, confidence intervals, Kaplan-Meier, and for diagnostics
  sensitivity/specificity/PPV with prevalence (Bayes). Relevant to `crates/medbrains-research` and AI
  evaluation (`crates/medbrains-ai-eval`).

### 4.6 Identifiers, check digits and integrity

- **Luhn** (ISO/IEC 7812-1, payment cards). KAT: **79927398713** is valid. MedBrains: Exists
  (`crates/medbrains-core/src/ai_redact/checks.rs`).
- **Verhoeff** (Verhoeff, 1969; dihedral group D5, detects all single-digit errors and adjacent
  transpositions). Aadhaar's 12th digit is a Verhoeff check digit (UIDAI). KAT: check digit for
  "236" is **3**. MedBrains: Exists (`checks.rs`; `crates/medbrains-terminology/src/sctid.rs` for SNOMED
  CT identifiers, which also use Verhoeff).
- **UHID check digit.** Recommendation: add a Verhoeff check digit to MedBrains UHIDs so a mistyped
  UHID at a counter is rejected instead of opening the wrong patient **[MedBrains: not found]**.
- **GS1** barcodes: GTIN mod-10 check digit; GS1 DataMatrix with application identifiers (01) GTIN,
  (17) expiry, (10) batch, (21) serial. India: CDSCO mandated QR codes on active pharmaceutical
  ingredients (2023) and on the top-300 drug brands (Schedule H2, from August 2023). MedBrains:
  **Partial** (GTIN fields in `crates/medbrains-core/src/pharmacy.rs`, `crates/medbrains-pharmacy-fulfilment`;
  no GS1 AI parser found).
- **Hashing and signatures for audit.** SHA-256 (NIST FIPS 180-4) KAT: `SHA-256("abc") =
  ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`. Ed25519 (RFC 8032, test vectors in
  §7.1). Merkle trees as in Certificate Transparency (RFC 6962/9162). Pitfalls: canonical
  serialisation before hashing (JSON key order, timezone), chain forks under concurrent writes, and
  key rotation. MedBrains: **Exists** (`crates/medbrains-db/src/audit.rs`, `crates/medbrains-edge/src/merkle.rs`).

---

## 5. External devices and peripherals

| Peripheral | Connection | Standard / protocol | Linux support | Cost band (India) | MedBrains today |
|---|---|---|---|---|---|
| **Token / receipt printer** (58/80 mm thermal) | USB, Ethernet, Bluetooth, serial | **ESC/POS** (Epson command set, de facto) | Good: raw to `/dev/usb/lp0` or TCP 9100; CUPS optional | Rs 2.5k-12k [unverified] | **Exists** - `crates/medbrains-print/src/thermal.rs`, `crates/medbrains-bridge/src/printer.rs` |
| **Wristband / label printer** (direct thermal / thermal transfer) | USB, Ethernet | **ZPL** (Zebra), EPL; TSPL on TSC clones | Good via raw 9100 | Rs 15k-80k [unverified]; bands are recurring cost | **Exists** - ZPL in `thermal.rs`, `apps/web/src/components/Ipd/WristbandPrintModal.tsx` |
| **Barcode / QR scanner** | USB HID (keyboard wedge), USB-CDC serial, Bluetooth | Symbologies: Code 128, GS1 DataMatrix, QR; GS1 FNC1 handling | Universal as HID; pitfalls: keyboard layout, GS separator (ASCII 29) lost in wedge mode | Rs 1.5k-15k (2D imagers at the top end) [unverified] | **Partial** - scanning in UI flows; no GS1 AI parsing |
| **Fingerprint / iris (Aadhaar)** | USB | UIDAI **Registered Devices** spec 2.0 (RD Service, PID block, signed by device key), STQC certification; **L1** devices required since L0 sunset on **30 June 2025** (UIDAI letters of 27 Sep 2024, 25 Mar 2025) | RD Services are Windows/Android-first; Linux RD support varies by vendor **[unverified per model]** | Rs 2.5k-6k for L1 fingerprint [unverified] | **Missing** for Aadhaar auth (only Aadhaar storage/redaction; mobile biometric unlock is local OS biometrics) |
| **Smart card / RFID** | USB CCID, NFC (ISO 14443/15693) | PC/SC; MIFARE, staff badges | Good (pcsc-lite) | Rs 1.5k-5k [unverified] | **Missing** (no PC/SC found) |
| **Card payment terminal** | USB/serial/LAN ECR link, or cloud API | Bank-specific ECR protocols; Pine Labs, Paytm, Razorpay POS APIs | Depends on vendor SDK | Usually rented from acquirer | **Exists** - `crates/medbrains-bridge/src/card_terminal.rs`, `crates/medbrains-payment-gateway/src/terminals.rs` |
| **UPI QR / soundbox** | Printed or dynamic QR on screen; soundbox is a 4G/IoT speaker announcing receipts | NPCI UPI QR spec (`upi://pay?pa=...&am=...`); dynamic QR via provider APIs | n/a (cloud) | Soundbox rental ~Rs 100-150/month [unverified] | **Exists** - `crates/medbrains-payment-gateway/src/upi_qr.rs` (single-use, amount-fixed, webhook-confirmed); soundbox mentioned in `crates/medbrains-core/src/payment.rs` |
| **Signature pad** | USB HID | Vendor SDKs (Wacom, Topaz); biometric signature formats ISO/IEC 19794-7 | Weak on Linux; touch screen + pen is the practical alternative | Rs 8k-30k [unverified] | **Missing** (no hits) |
| **Webcam** (consent video, patient photo) | USB UVC | UVC; browser `getUserMedia` | Excellent (UVC is in-kernel) | Rs 1.5k-6k | **Partial** - one `getUserMedia` use found; consent video is a regulatory ask for some clinical trials (CDSCO audio-visual consent, 2013) |
| **Kiosk** | Touch PC with printer/scanner | Self-service; WCAG target sizes | Linux kiosk mode fine | Rs 60k-2.5L [unverified] | **Partial** - 45 kiosk-related files; see `docs/DEVICE-SURFACE-DESIGN-RULES.md` |
| **TV queue display** | HDMI from a stick/box, or Android TV app | WebSocket updates | Android TV / Linux | TV + stick Rs 15k-40k [unverified] | **Exists** - `crates/medbrains-tv`, counter displays in `crates/medbrains-device-pairing/src/counter_display.rs` |
| **Home / wearable devices** (BP, glucometer, pulse oximeter, weight) | Bluetooth LE | Bluetooth SIG GATT profiles: Blood Pressure (service 0x1810), Glucose (0x1808), Pulse Oximeter (PLX, 0x1822), Weight Scale (0x181D), Health Thermometer (0x1809); IEEE 11073-20601 / PHD; Continua Design Guidelines (Personal Connected Health Alliance, now under HIMSS **[verify current custodian]**) | BlueZ on Linux works; phones are the usual hub | BP Rs 1.5k-4k, BLE glucometer Rs 1k-3k [unverified] | **Missing** - no GATT/Continua code found; home health exists without device data |
| **UPS** (for the box) | USB HID power device, SNMP card | NUT (Network UPS Tools) | Excellent | Rs 4k-15k line-interactive [unverified] | **Partial** - NUT planned in `RFCs/RFC-HOSPITAL-OS.md` §8o; 5 files mention NUT/UPS state |

Linux note: the cheapest Indian peripherals are tested on Windows only. HID scanners, UVC cameras, ESC/POS
and ZPL over raw TCP, CCID card readers and NUT-supported UPSes are the families that work on Linux
without vendor drivers. Aadhaar biometric RD services and signature pads are the weak spots.

---

## 6. Components for the appliance box

Existing direction: `RFCs/RFC-HOSPITAL-OS.md` §8p kit tiers (Clinic: Raspberry Pi 5 + optional Hailo
HAT; Hospital edge: Snapdragon X / Intel Core Ultra / AMD Ryzen AI mini PC; Imaging & AI: NVIDIA RTX
or Jetson Orin), §8o hardware safety (NVMe not SD, cooling, NUT, watchdog, fsync never off). The table
below extends that with the properties a hospital buyer should check.

| Property | Clinic mini PC (1-10 seats) | NPU box (hospital edge, 20-200 seats) | Large-memory AI box |
|---|---|---|---|
| CPU/SoC | Raspberry Pi 5 (4× Cortex-A76) or an Intel N100/N150-class x86 mini PC | Intel Core Ultra (Lunar Lake / Panther Lake, launched Jan 2026), AMD Ryzen AI 300, Qualcomm Snapdragon X / X2 Elite (X2 announced Sept 2025) | AMD Ryzen AI Max+ 395 "Strix Halo" (up to 128 GB unified), NVIDIA DGX Spark (GB10, 128 GB unified, Arm), Jetson AGX Thor (2025) |
| NPU / accelerator | Pi AI HAT+ (Hailo-8L, 13 TOPS; Hailo-8, 26 TOPS); **AI HAT+ 2** (Hailo-10H, 40 TOPS INT4, 8 GB on-board, launched 15 Jan 2026 at $130, now listed at $200) | 40-50+ TOPS integrated NPUs (Microsoft's Copilot+ bar is 40 TOPS) | GPU-class; DGX Spark rated ~1 PFLOP FP4 |
| RAM | 8-16 GB; ECC: Pi 5's LPDDR4X has on-die ECC only, not end-to-end; N100 boards: no ECC | 16-64 GB, usually soldered LPDDR5X, no ECC | 128 GB unified; ECC generally not offered on these consumer/developer parts **[verify per model]** |
| Storage | NVMe (Pi 5 via PCIe HAT), never SD for data (§8o) | NVMe Gen4, ideally two for a mirror | 2-4 TB NVMe |
| TPM 2.0 | **Pi 5 has none** (add-on SPI TPM modules exist); x86 mini PCs have firmware TPM (fTPM/PTT) | Firmware TPM (Intel PTT, AMD fTPM, Qualcomm) | fTPM on x86; check on Arm boxes |
| Ethernet | Pi: 1× GbE (add USB for second); N100 boxes often 2× 2.5 GbE | 1-2× 2.5 GbE; dual NIC lets device VLAN (analysers, PACS) be separated from staff LAN | 10 GbE on DGX Spark (plus ConnectX-7) |
| Power loss | Pi needs a UPS HAT or external UPS; brown-outs common in India | Line-interactive UPS + NUT clean shutdown | Online UPS recommended |
| Price (reliably sourced) | AI HAT+ 2 $130 launch / $200 list (raspberrypi.com) | [unverified] | DGX Spark $3,999 at launch (Oct 2025), later raised (reports of $4,699 and $6,950) amid 2025-26 memory price rises; 64 GB model $4,999 |

**Cross-cutting concerns:**
- **ECC.** Single-bit memory errors silently corrupt data. For the hospital's system of record, prefer
  a server-class tier with ECC (Intel Xeon E / AMD EPYC 4004 / Ryzen PRO with ECC UDIMM) above the
  clinic tier; for clinic boxes, rely on PostgreSQL checksums (`data_checksums`) plus backups.
  Recommendation for MedBrains: enable `initdb --data-checksums` on every image **[check current os/
  config]**.
- **Thermal and dust (Indian conditions).** Ambient 35-45 °C in summer without air conditioning, dust
  in OPD areas. Prefer fanless or sealed-fan chassis with large heatsinks; place the box away from the
  floor; show throttle state on the health screen (already in §8o). Pi 5 throttles at about 80-85 °C
  without active cooling.
- **Made-in-India availability.** Under PLI schemes laptops/servers are assembled locally
  (e.g. Dixon, VVDN); fully Indian SoCs (C-DAC's SHAKTI/VEGA RISC-V, the latter in DIR-V programme)
  are not yet suitable for a server tier **[unverified for current status]**. Practically: buy
  locally assembled x86 mini PCs or Pi 5 through Indian authorised resellers.
- **Repairability.** Socketed SO-DIMM and M.2 make a box repairable by a local technician; soldered
  LPDDR5X (most NPU laptops/mini PCs, all unified-memory boxes) means a memory fault replaces the
  board. For a hospital, a clinic tier with socketed RAM and NVMe is the safer default.
- **Memory price shock 2025-26.** DRAM prices rose sharply from late 2025; this pushed up the Pi AI
  HAT+ 2 and DGX Spark list prices. Plan tier pricing with headroom.

**MedBrains today:** OS image targets arm64 and x86-64 (`os/README.md`), TPM2-sealed data partition with
an explicit `STORE UNENCRYPTED` escape for TPM-less boxes (`os/mkosi.extra/usr/lib/medbrains/repart/tpm/30-data.conf`,
`os/mkosi.extra/etc/crypttab`), hardware-safety and accelerator policy in `RFCs/RFC-HOSPITAL-OS.md`
§8o/§8p. **Partial**: device-capability probe (HW1) and NUT integration are planned; per-kit published
measurements are not yet in the repo.

---

## 7. Latest developments (2025-2026)

- **Regulation (India).** CDSCO draft guidance on medical device software (21 Oct 2025), which bears on
  any MedBrains feature that suggests a diagnosis (SaMD). Class C/D licensing in force since Oct 2023.
  UIDAI completed the L0 -> L1 fingerprint device migration (L0 sunset 30 June 2025) and has announced
  work on fake-finger detection for L1 devices and L1 iris devices.
- **Regulation (US/EU).** FDA final premarket cybersecurity guidance (June 2025) under section 524B,
  SBOM required for cyber devices. FDA draft pulse oximeter guidance (January 2025) on skin-tone
  diverse testing, not final as of this search. FDA AI-enabled device list passed ~1,430 by end of
  2025, ~76% radiology; 2025 alone added roughly 300 **[counts vary by snapshot]**. The EU AI Act's
  obligations for high-risk AI (which include AI medical devices) phase in from August 2026-2027
  **[verify current dates; a delay was proposed in 2025]**.
- **Interoperability.** IEEE 11073 SDC is appearing in shipping devices (Dräger and others) and in
  open-source stacks (e.g. SDCLib, sdc11073 Python) **[verify vendor list]**; IHE Devices domain
  continues to publish PCD profiles. ABDM continues to expand (MedBrains has `crates/medbrains-abdm`).
- **Hardware.** Raspberry Pi AI HAT+ 2 (Jan 2026, 40 TOPS, runs small LLMs on a Pi 5); NVIDIA DGX
  Spark (Oct 2025) and Jetson AGX Thor (Aug 2025); AMD Strix Halo mini PCs with 128 GB unified memory;
  Intel Panther Lake (Jan 2026); Snapdragon X2 Elite (late 2025). Memory prices rose steeply.
- **Clinical maths.** Race-free eGFR is now the standard (NKF/ASN); several countries have moved
  further toward combined creatinine-cystatin C equations for staging.

---

## 8. Top 10 for MedBrains

Ranked by the combined value of safer, cheaper, easier and better, with what to test.

1. **Fix eGFR (safer, easy).** Replace the mislabelled MDRD `GFR` in
   `packages/expressions/src/functions.ts` with CKD-EPI 2021 computed server-side (in
   `crates/medbrains-clinical-scores`), with mg/dL / µmol/L conversion and an explicit "not
   computable" result instead of `0`. KATs: 91.7 / 112.1 / 35.2 (§4.1). Same "no zero on bad input"
   fix for `BSA` (KAT 1.818).
2. **Add Cockcroft-Gault and a shared infusion-rate calculator (safer).** Drug renal bands and
   vasopressor pumps use these. KATs: 80 mL/min; 5.25 mL/h; 41.7 gtt/min. Record which weight was used.
3. **Day-one peripherals: thermal receipt/token printer, wristband printer, 2D barcode scanner,
   UPS with NUT (cheaper, easier).** All work on Linux without vendor drivers and are already
   supported except NUT. Finish NUT clean shutdown and the health-screen UPS state (§8o).
4. **Lab analysers first among devices (better, already 80% built).** ASTM haematology and
   biochemistry are the highest-volume, most standardised connection in Indian hospitals. Harden
   `crates/medbrains-bridge/src/astm.rs` with recorded transcripts from two or three common Indian
   models (Sysmex, Mindray, Erba/Transasia) as replay tests, and verify host-query (bidirectional) mode.
5. **PACS/modality worklist second (better, built).** Already present; add DICOM RDSR dose import
   tests against a CT sample and AERB-facing dose reports.
6. **Monitor vitals via central-station HL7 third (safer).** Extend `vitals.rs` replay tests per vendor
   (Philips, GE, Mindray); add an explicit stale-feed indicator so a silent monitor never reads as a
   stable patient. Defer waveforms and alarms.
7. **GS1 DataMatrix parsing for drugs (safer).** Parse (01)/(17)/(10)/(21) with the GS separator so
   pharmacy and bedside administration can check product, batch and expiry by scan. KATs: GTIN mod-10
   check digit; sample GS1 strings including FNC1/ASCII 29.
8. **UHID check digit (safer, trivial).** Append a Verhoeff digit to new UHIDs; reuse
   `crates/medbrains-core/src/ai_redact/checks.rs`. KAT: "236" -> 3.
9. **MEWS computed, plus band-edge tests for every score (safer).** MEWS is the only listed score with
   a form but no computation. Add a test per threshold edge and a test that missing inputs give
   "incomplete", for all scores in `crates/medbrains-clinical-scores`. Document pulse-oximetry skin-tone
   limitations next to NEWS2/sepsis alerts.
10. **Box tiers: publish one certified clinic kit (x86 mini PC with socketed RAM, NVMe, fTPM, dual
    NIC) alongside the Pi 5 kit (cheaper, easier to repair).** The Pi lacks a TPM and has one NIC;
    an N100-class x86 box seals data with the TPM path already tested, separates the device VLAN, and
    is repairable locally. Enable PostgreSQL data checksums on every image. Defer Aadhaar biometric
    readers (Linux RD-service support is weak) and infusion-pump integration (vendor gateways, high
    risk) until after items 1-9.

---

## Sources

Standards and regulators
- CDSCO, Medical Devices Rules 2017: https://cdsco.gov.in/opencms/opencms/en/Acts-and-rules/Medical-Devices-Rules/
- CDSCO medical device classification: https://cdsco.gov.in/opencms/opencms/en/Medical-Device-Diagnostics/Medical-Device-Diagnostics/
- Class C/D licensing from 1 Oct 2023 (summary): https://ssrana.in/articles/class-c-and-d-non-notified-medical-devices-to-require-licensing-under-medical-devices-rules-2017-from-october-1-2023/
- CDSCO draft guidance on medical device software (21 Oct 2025): https://cdsco.gov.in/opencms/resources/UploadCDSCOWeb/2018/UploadPublic_NoticesFiles/Draft%20guidance%20document%20on%20Medical%20Device%20Software%2021%2010%202025.pdf
- AERB eLORA: https://elora.aerb.gov.in/
- UIDAI biometric devices: https://uidai.gov.in/biometric-devices
- UIDAI L0 phase-out (27 Sep 2024): https://uidai.gov.in/images/Phase_out_of_existing_L0_Registered_Devices_from_Aadhaar_Authentication_dt_27.09.2024.pdf
- UIDAI L0 extension (25 Mar 2025): https://www.uidai.gov.in/images/L0_FingerPrint_RD_extension_25032025.pdf
- UIDAI Registered Devices 2.0 spec: https://www.uidai.gov.in/images/resource/Aadhaar_Registered_Devices_2_0_Revision-7_of_Jan_2022.pdf
- FDA pulse oximeters page: https://www.fda.gov/medical-devices/products-and-medical-procedures/pulse-oximeters
- FDA draft pulse oximeter guidance (Jan 2025): https://www.fda.gov/regulatory-information/search-fda-guidance-documents/pulse-oximeters-medical-purposes-non-clinical-and-clinical-performance-testing-labeling-and
- Federal Register, final premarket cybersecurity guidance (27 Jun 2025): https://www.govinfo.gov/content/pkg/FR-2025-06-27/html/2025-11669.htm
- FDA Infusion Pump Improvement Initiative: https://www.fda.gov/medical-devices/infusion-pumps/infusion-pump-improvement-initiative
- FDA, Medtronic MiniMed insulin pump cybersecurity (2019): https://www.fda.gov/medical-devices/safety-communications/certain-medtronic-minimed-insulin-pumps-have-potential-cybersecurity-risks-fda-safety-communication
- FDA, Abbott pacemaker firmware update (2017): https://www.fda.gov/medical-devices/safety-communications/firmware-update-address-cybersecurity-vulnerabilities-identified-abbotts-formerly-st-jude-medicals
- FDA report on quality, safety and effectiveness of servicing (2018): https://www.fda.gov/media/113431/download
- FDA AI-enabled medical devices list: https://www.fda.gov/medical-devices/software-medical-device-samd/artificial-intelligence-enabled-medical-devices
- DICOM standard: https://www.dicomstandard.org/current
- HL7 v2: https://www.hl7.org/implement/standards/product_brief.cfm?product_id=185
- IHE technical frameworks: https://profiles.ihe.net/
- CLSI LIS2-A2 / POCT1-A2 / EP28 / EP33: https://clsi.org/
- IEEE 11073 SDC overview: https://standards.ieee.org/ieee/11073-10700/10384/
- Bluetooth SIG assigned numbers (GATT services): https://www.bluetooth.com/specifications/assigned-numbers/
- GS1 General Specifications: https://www.gs1.org/standards/barcodes-epcrfid-id-keys/gs1-general-specifications
- NIST FIPS 180-4: https://csrc.nist.gov/pubs/fips/180-4/upd1/final
- RFC 8032 (Ed25519): https://www.rfc-editor.org/rfc/rfc8032
- RFC 6962 (Certificate Transparency): https://www.rfc-editor.org/rfc/rfc6962

Clinical mathematics
- NKF, CKD-EPI creatinine equation (2021): https://www.kidney.org/professionals/ckd-epi-creatinine-equation-2021
- Inker et al., NEJM 2021: https://www.nejm.org/doi/full/10.1056/NEJMoa2102953
- NKF-ASN task force (Miller et al., Clin Chem 2022): https://academic.oup.com/clinchem/article/68/4/511/6463626
- NIDDK, eGFR and demographics: https://www.niddk.nih.gov/research-funding/research-programs/kidney-clinical-research-epidemiology/laboratory/factors-affecting-egfr-accuracy/demographics
- Cockcroft and Gault, Nephron 1976: https://doi.org/10.1159/000180580
- Mosteller, NEJM 1987: https://doi.org/10.1056/NEJM198710223171717
- Holliday and Segar, Pediatrics 1957: https://pubmed.ncbi.nlm.nih.gov/13431307/
- RCP, NEWS2: https://www.rcp.ac.uk/improving-care/resources/national-early-warning-score-news-2/
- Seymour et al., JAMA 2016 (qSOFA): https://jamanetwork.com/journals/jama/fullarticle/2492875
- Vincent et al., SOFA, Intensive Care Med 1996: https://doi.org/10.1007/BF01709751
- Teasdale and Jennett, Lancet 1974: https://doi.org/10.1016/S0140-6736(74)91639-0
- Lip et al., CHA2DS2-VASc, Chest 2010: https://doi.org/10.1378/chest.09-1584
- Subbe et al., MEWS, QJM 2001: https://doi.org/10.1093/qjmed/94.10.521
- Westgard et al., Clin Chem 1981: https://doi.org/10.1093/clinchem/27.3.493
- Kligfield et al., AHA ECG recommendations, Circulation 2007: https://doi.org/10.1161/CIRCULATIONAHA.106.180200
- Pan and Tompkins, IEEE TBME 1985: https://doi.org/10.1109/TBME.1985.325532
- Ramachandran and Lakshminarayanan, PNAS 1971: https://doi.org/10.1073/pnas.68.9.2236
- Shepp and Logan, IEEE TNS 1974: https://doi.org/10.1109/TNS.1974.6499235
- Shepp and Vardi, IEEE TMI 1982: https://doi.org/10.1109/TMI.1982.4307558
- Hudson and Larkin, OSEM, IEEE TMI 1994: https://doi.org/10.1109/42.363108
- Little, Operations Research 1961: https://doi.org/10.1287/opre.9.3.383
- Bagust, Place and Posnett, BMJ 1999: https://doi.org/10.1136/bmj.319.7203.155
- Spiegelhalter, funnel plots, Stat Med 2005: https://doi.org/10.1002/sim.1970

History and incidents
- Leveson and Turner, "An Investigation of the Therac-25 Accidents", IEEE Computer 1993: http://sunnyday.mit.edu/papers/therac.pdf
- Lassen, Lancet 1953 (Copenhagen polio): https://doi.org/10.1016/S0140-6736(53)90741-1
- Kouwenhoven et al., JAMA 1960: https://doi.org/10.1001/jama.1960.03020280001001
- Donald, MacVicar and Brown, Lancet 1958: https://doi.org/10.1016/S0140-6736(58)91905-6
- Nobel Prize 1979 (Cormack, Hounsfield): https://www.nobelprize.org/prizes/medicine/1979/summary/
- Nobel Prize 2003 (Lauterbur, Mansfield): https://www.nobelprize.org/prizes/medicine/2003/summary/
- Severinghaus, history of pulse oximetry (Aoyagi): https://doi.org/10.1213/01.ane.0000285988.35174.d9
- Sjoding et al., NEJM 2020 (pulse oximetry bias): https://www.nejm.org/doi/full/10.1056/NEJMc2029240
- FDA De Novo IDx-DR (2018): https://www.fda.gov/news-events/press-announcements/fda-permits-marketing-artificial-intelligence-based-device-detect-certain-diabetes-related-eye-problems
- AuntMinnie, radiology share of FDA AI devices: https://www.auntminnie.com/imaging-informatics/artificial-intelligence/article/15830219/radiology-dominates-thirty-years-of-fda-ai-device-approvals
- JMIR 2026 analysis of FDA AI device list: https://www.jmir.org/2026/1/e103040

Hardware
- Raspberry Pi AI HAT+ 2 product page: https://www.raspberrypi.com/products/ai-hat-plus-2/
- Raspberry Pi AI HAT+ 2 launch: https://www.raspberrypi.com/news/introducing-the-raspberry-pi-ai-hat-plus-2-generative-ai-on-raspberry-pi-5/
- The Register, AI HAT+ 2 (Jan 2026): https://www.theregister.com/2026/01/15/pi_5_ai_hat_2/
- Engadget, DGX Spark $3,999 launch: https://engadget.com/ai/nvidia-starts-selling-its-3999-dgx-spark-ai-developer-pc-120034479.html
- ServeTheHome, DGX Spark 64 GB and 128 GB price rises: https://servethehome.com/nvidia-dgx-spark-64gb-launched-and-big-128gb-gb10-price-increases
- Network UPS Tools: https://networkupstools.org/

Note: several history items (Ibsen mortality figures, Baltimore VA, Fantus 1937, Baxter Colleague
numbers, DePuy/PIP figures, DMCA exemption years) were written from established secondary knowledge
and should be checked against the cited primary sources before public use.
