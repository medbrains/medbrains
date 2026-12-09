# Modules and Catalogs

MedBrains is built as **13 modular, permission-gated bricks**. Each brick handles one clear hospital function. You enable only the bricks you need today and switch on new ones later without migrating databases.

**`registration` works 100% standalone.** A small clinic or collection center can run Patient Registration & UHID by itself (INR 499/mo · USD 9/mo on Shared Cloud) and add OPD, Billing, Pharmacy, Lab, or IPD whenever ready.

---

## Complete Brick Directory

| Brick ID | Name | What It Does | Dependencies | Plan Inclusion | Compute Footprint |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `registration` | **Patient Registration & UHID** | Patient onboarding, UHID numbering, consent capture, receipts, and walk-in TV queue. | **None (100% standalone)** | Front-Desk Only, Clinic Foundation, Hospital Growth, Hospital Enterprise | Shared Cloud or 1 Edge Box |
| `opd` | **OPD / Outpatient & Queue** | Appointment slots, doctor queues, SOAP consultation notes, follow-up rules, and prescriptions. | `registration` | Clinic Foundation, Hospital Growth, Hospital Enterprise | Shared Cloud or Single Server |
| `billing` | **Billing, Cash & Insurance** | OPD/IPD invoices, cash/UPI/card/TPA billing, discount approval caps, and doctor payout splits. | `registration` | Clinic Foundation, Hospital Growth, Hospital Enterprise | Shared Cloud or Single Server |
| `pharmacy` | **Pharmacy & FEFO Dispensing** | High-speed POS, First-Expiry-First-Out (FEFO) batch picking, Schedule H1/NDPS register, DDI/LASA safety checks. | `registration` | Clinic Foundation, Hospital Growth, Hospital Enterprise | Shared Cloud or Pharmacy Box |
| `lab` | **Diagnostic Lab (LIS & Analyzers)** | Sample barcodes, HL7/ASTM analyzer bridges, two-step pathologist sign-off, critical value escalation. | `registration` | Clinic Foundation, Hospital Growth, Hospital Enterprise | Shared Cloud or Lab Box |
| `ipd` | **IPD, Wards, Nursing & Diet** | Admissions, bed transfers, nursing MAR, NEWS2/PEWS early warning scores, discharge, and diet orders. | `registration` | Hospital Growth, Hospital Enterprise | Dedicated / On-Prem / K8s |
| `radiology` | **Radiology (RIS) & PACS** | Modality worklists, DICOM routing, OHIF viewer, PCPNDT Form F lock, and expiring share links. | `registration` | Hospital Enterprise (RIS add-on available on other plans) | On-Prem RAID-Z2 or Cloud PACS |
| `ot` | **Operation Theatre & CSSD** | OT scheduling, WHO Surgical Safety Checklist lock, anaesthesia charting, and CSSD sterile tray tracking. | `registration`, `ipd` | Hospital Enterprise | Dedicated / HA Cluster |
| `blood_bank` | **Blood Bank & Transfusion** | Donor registry, component inventory (PRBC/FFP/Platelets), dual cross-match sign-off, reaction logs. | `registration`, `lab` | Hospital Enterprise | Dedicated / HA Cluster |
| `emergency` | **Emergency & Trauma (ER)** | ESI 5-level triage, unknown-patient fast-track UHID, and Medico-Legal Case (MLC) statutory locks. | `registration` | Hospital Growth, Hospital Enterprise | LAN Failover Recommended |
| `inventory` | **Inventory, Stores & BME** | Multi-store indents, purchase orders, consumable stock control, and biomedical equipment calibration locks. | None | Hospital Enterprise | Included in Core Server |
| `hr` | **HR, Rosters & Credentials** | Staff shift rosters, duty allocations, and doctor/nurse license expiry alerts. | None | Hospital Enterprise | Included in Core Server |
| `reports` | **Reports & Command Center** | Daily census, revenue digests, operational dashboards, and NABH quality indicator tracking. | None | Hospital Enterprise | Included in Core Server |

> **Dependency enforcement:** When you select a brick in the Control Plane wizard (for example, `ot`), Control Plane automatically ensures its required base bricks (`registration` and `ipd`) are included so you never deploy a broken configuration.

---

## Per-Brick Configurable Settings

Every brick ships with safe hospital defaults that you can customize in Step 3 of the Control Plane wizard or update anytime inside MedBrains.

| Brick | Configurable Settings |
| :--- | :--- |
| `registration` | UHID prefix (`MB-YYYY-000001`), 80mm thermal or A4 receipt format, ABHA / National ID toggle, walk-in TV queue display |
| `opd` | Appointment slot length (default 15 min), free follow-up window (default 7 days), Voice-to-SOAP AI toggle, daily auto-close cutoff |
| `billing` | Invoice prefix, cashier discount approval cap (default 10%), accepted payment modes (Cash / UPI / Card / TPA), doctor payout split rules |
| `pharmacy` | FEFO enforcement + expiry block window (default 30 days), Schedule H1 / NDPS dual sign-off, DDI & LASA safety alerts, thermal barcode labels |
| `lab` | Code128 sample barcode printing, HL7 / ASTM analyzer bridge toggle, pathologist two-step sign-off, critical value escalation timer (default 15 min) |
| `ipd` | Room-rent daily cutoff (default 12:00 noon), NEWS2 / PEWS early warning thresholds, handheld barcode MAR, diet kitchen order routing |
| `radiology` | Storage mode (On-Prem PACS vs Cloud PACS with mTLS + CMEK), PCPNDT Form F statutory lock, modality AE titles, expiring OHIF share links |
| `ot` | Mandatory WHO Surgical Safety Checklist lock, anaesthesia charting template, 24x7 zero-reboot OT update guardrail |
| `blood_bank` | Dual cross-match verification lock, donor registry rules, mandatory transfusion reaction logging |
| `emergency` | ESI 5-level triage scale, unknown trauma fast-track UHID issuance, MLC statutory lock |
| `inventory` | Multi-store indent approval chain, BME calibration expiry auto-lock |
| `hr` | Department shift roster templates, medical/nursing license expiry alert lead times |
| `reports` | Scheduled daily census & revenue digest recipients, NABH quality indicator set |

---

## The 3 Catalog Setup Options (Zero Go-Live Blockers)

Master data preparation (drug lists, lab tests, tariff sheets) is the #1 reason hospital software rollouts stall. Control Plane removes that blocker by offering **3 clear choices per brick**:

| Option | How It Works | Best When |
| :--- | :--- | :--- |
| **1. Verified Starter Catalog** | Pre-loads a clinically reviewed, standards-based starter catalog directly into your deployment. | You want to start testing or seeing patients today and tweak prices or brand names later. |
| **2. Upload Hospital CSV** | Import your existing spreadsheets (drug master, test rates, room tariffs, or patient index) via validated CSV templates. | You already have clean master tables from an older HIS or pharmacy billing system. |
| **3. Set Up Later Inside App** | Skips catalog setup during onboarding and launches the brick immediately so department leads configure it after login. | Different department heads (Pharmacy, Lab, Finance) will own their own setup post-trial. |

### What Each Core Catalog Includes

| Area | Verified Starter Catalog Contents | CSV Import Support |
| :--- | :--- | :--- |
| **Pharmacy** | **WHO INN** generic formulary, **CDSCO Schedule H / H1 / NDPS** controlled drug flags, and baseline **Drug-Drug Interaction (DDI)** & LASA safety rules. | Bulk drug master CSV (generic, brand, batch, MRP, GST/tax class, reorder level). |
| **Lab (LIS)** | **LOINC**-coded common panels (CBC, LFT, KFT, Lipid Profile, HbA1c, Urine/Blood Culture) with baseline reference ranges and critical thresholds. | Bulk test master CSV (test code, LOINC, sample type, TAT, rate, normal ranges). |
| **Billing** | Standard OPD consultation, procedure, and IPD tariff master paired with regional tax templates. | Hospital tariff master CSV (service code, category, cash rate, insurance/TPA rate). |
| **Radiology (RIS)** | Standard X-Ray, Ultrasound (USG), CT, and MRI procedure catalog with modality mapping. | Procedure & modality rate sheet CSV. |
| **Registration** | Standard UHID numbering format (`MB-YYYY-000001`) plus DPDP patient consent templates. | Historical patient index CSV for instant UHID lookup on Day 1. |
| **IPD** | Standard ward and bed classes (General, Semi-Private, Private, ICU, NICU) with daily room-rent rules. | Custom ward, floor, room, and bed layout CSV. |

> **Additional clinical templates:** `opd` includes standard SOAP and specialty consultation templates; `ot` includes the WHO Surgical Safety Checklist and CSSD tray templates; `blood_bank` includes PRBC / FFP / Platelet component and cross-match protocols; `inventory` includes a baseline hospital consumables master.

---

## Related Guides

- [Control Plane Overview](./README.md)
- [Pricing and Licensing](./PRICING-AND-LICENSING.md)
- [Deployment and Hardware](./DEPLOYMENT-AND-HARDWARE.md)
- [Procurement Cart and Approvals](./PROCUREMENT-CART-AND-APPROVALS.md)
