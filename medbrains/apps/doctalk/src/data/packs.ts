/**
 * Country packs (synced with medbrains-core/src/country_packs/mod.rs) and
 * Allopathy + AYUSH specialty packs for DocTalk clinics.
 */

export type CountryCode = "IN" | "LK" | "AE" | "SA" | "SG" | "GB";

export type SpecialtySystem =
  | "allopathy"
  | "ayurveda"
  | "siddha"
  | "homeopathy"
  | "unani"
  | "dental"
  | "pediatrics"
  | "obgyn";

export interface CountryPack {
  code: CountryCode;
  name: string;
  currency: string;
  symbol: string;
  taxLabel: string;
  defaultTax: string;
  healthId: string;
  regulator: string;
  privacyLaw: string;
  defaultFee: string;
  payModes: string;
}

export interface CatalogMed {
  name: string;
  sig: string;
  price: number;
}

export interface CatalogLab {
  name: string;
  tat: string;
  price: number;
}

export interface SpecialtyPack {
  key: SpecialtySystem;
  title: string;
  assessmentLabel: string;
  assessmentPlaceholder: string;
  meds: CatalogMed[];
  labs: CatalogLab[];
}

export const COUNTRY_PACKS: Record<CountryCode, CountryPack> = {
  IN: {
    code: "IN",
    name: "India",
    currency: "INR",
    symbol: "₹", // world-ok: India country pack definition
    taxLabel: "GST",
    defaultTax: "0",
    healthId: "ABHA (14-digit)",
    regulator: "NMC / NABH / AYUSH / CDSCO",
    privacyLaw: "DPDP Act 2023 · Telemedicine Guidelines 2020",
    defaultFee: "500",
    payModes: "UPI · Cash · Card",
  },
  LK: {
    code: "LK",
    name: "Sri Lanka",
    currency: "LKR",
    symbol: "Rs ",
    taxLabel: "VAT",
    defaultTax: "0",
    healthId: "PHN (Personal Health Number)",
    regulator: "MOH / SLMC / NMRA",
    privacyLaw: "PDPA No. 9 of 2022",
    defaultFee: "2500",
    payModes: "LankaQR · Cash · Card",
  },
  AE: {
    code: "AE",
    name: "United Arab Emirates",
    currency: "AED",
    symbol: "AED ",
    taxLabel: "VAT",
    defaultTax: "5",
    healthId: "Emirates ID",
    regulator: "DHA (NABIDH) / DoH (Malaffi)",
    privacyLaw: "UAE Federal PDPL 2021",
    defaultFee: "200",
    payModes: "Card · Apple Pay · Cash",
  },
  SA: {
    code: "SA",
    name: "Saudi Arabia",
    currency: "SAR",
    symbol: "SAR ",
    taxLabel: "VAT",
    defaultTax: "15",
    healthId: "National ID / Iqama",
    regulator: "MOH / SFDA / NPHIES",
    privacyLaw: "KSA PDPL",
    defaultFee: "180",
    payModes: "Mada · Card · Cash",
  },
  SG: {
    code: "SG",
    name: "Singapore",
    currency: "SGD",
    symbol: "S$",
    taxLabel: "GST",
    defaultTax: "9",
    healthId: "NRIC / FIN (NEHR)",
    regulator: "MOH / HSA",
    privacyLaw: "Singapore PDPA",
    defaultFee: "65",
    payModes: "PayNow · Card · Cash",
  },
  GB: {
    code: "GB",
    name: "United Kingdom",
    currency: "GBP",
    symbol: "£",
    taxLabel: "VAT",
    defaultTax: "0",
    healthId: "NHS Number",
    regulator: "GMC / CQC / MHRA",
    privacyLaw: "UK GDPR / DPA 2018",
    defaultFee: "70",
    payModes: "Card · Faster Payments",
  },
};

export const SPECIALTY_PACKS: Record<SpecialtySystem, SpecialtyPack> = {
  allopathy: {
    key: "allopathy",
    title: "Allopathy — General / Family Medicine",
    assessmentLabel: "Systemic Examination & Clinical Notes",
    assessmentPlaceholder: "RS: Bilateral air entry equal, no creps · CVS: S1 S2 normal",
    meds: [
      { name: "Tab. Paracetamol 650mg (WHO INN)", sig: "1 tab SOS fever q6h × 3d", price: 25 },
      { name: "Tab. Metformin 500mg (WHO INN)", sig: "1 tab BD after meals × 30d", price: 65 },
      { name: "Tab. Amoxicillin 500mg (Penicillin)", sig: "1 cap TDS × 5d", price: 95 },
      { name: "Tab. Cetirizine 10mg", sig: "1 tab HS × 5d", price: 30 },
      { name: "Tab. Methylcobalamin 1500mcg", sig: "1 tab OD × 30d", price: 120 },
    ],
    labs: [
      { name: "CBC with Differential", tat: "4 hrs", price: 350 },
      { name: "CRP (C-Reactive Protein)", tat: "4 hrs", price: 450 },
      { name: "HbA1c + Fasting Glucose", tat: "6 hrs", price: 550 },
      { name: "Fasting Lipid Profile", tat: "6 hrs", price: 650 },
    ],
  },
  ayurveda: {
    key: "ayurveda",
    title: "Ayurveda (AYUSH) — Prakriti, Dosha & Panchakarma",
    assessmentLabel: "Ayurveda Assessment (Prakriti / Vikriti / Agni / Koshtha / Anupana)",
    assessmentPlaceholder: "Prakriti: Vata-Pitta · Agni: Mandagni · Anupana: Warm water",
    meds: [
      {
        name: "Dasamoolarishtam (Ayurveda)",
        sig: "15mL BD with equal warm water after meals × 14d",
        price: 185,
      },
      { name: "Triphala Choornam", sig: "1 tsp HS with warm water × 15d", price: 110 },
      { name: "Ashwagandha Lehyam", sig: "1 tsp BD with warm milk × 30d", price: 240 },
    ],
    labs: [
      { name: "Abhyanga + Swedana (Panchakarma)", tat: "60 mins", price: 1200 },
      { name: "Shirodhara Therapy Session", tat: "45 mins", price: 1500 },
    ],
  },
  siddha: {
    key: "siddha",
    title: "Siddha (AYUSH) — Envagai Thervu, Naadi & Varmam",
    assessmentLabel: "Siddha Envagai Thervu (Naadi / Neerkuri / Pathiyam)",
    assessmentPlaceholder: "Naadi: Vatham-Pitham · Pathiyam: Avoid sour & cold foods",
    meds: [
      {
        name: "Nilavembu Kudineer Chooranam (Siddha)",
        sig: "60mL decoction BD before food × 5d",
        price: 80,
      },
      { name: "Kabasura Kudineer", sig: "60mL decoction BD before food × 5d", price: 90 },
      { name: "Thirikadugu Chooranam", sig: "1g BD with honey after food × 10d", price: 75 },
    ],
    labs: [
      { name: "Varmam Therapy Session (30 min)", tat: "Same day", price: 700 },
      { name: "Thokkanam External Therapy", tat: "Same day", price: 900 },
    ],
  },
  homeopathy: {
    key: "homeopathy",
    title: "Homeopathy (AYUSH) — Constitutional & Repertory",
    assessmentLabel: "Homeopathy Assessment (Constitution / Thermal / Modality)",
    assessmentPlaceholder: "Thermal: Chilly · Thirst: Small sips · Modality: Better warmth",
    meds: [
      { name: "Arsenicum Album 30C (Homeopathy)", sig: "4 globules TDS × 5d", price: 60 },
      { name: "Rhus Toxicodendron 200C", sig: "4 globules BD × 5d", price: 75 },
      { name: "Nux Vomica 30C", sig: "4 globules HS × 7d", price: 60 },
    ],
    labs: [{ name: "Constitutional Case Repertorization", tat: "45 mins", price: 500 }],
  },
  unani: {
    key: "unani",
    title: "Unani (AYUSH) — Mizaj & Ilaj-bil-Tadbeer",
    assessmentLabel: "Unani Assessment (Mizaj / Nabz / Regimenal Advice)",
    assessmentPlaceholder: "Mizaj: Balghami · Nabz: Regular",
    meds: [
      { name: "Khamira Marwareed (Unani)", sig: "5g OD morning with milk × 15d", price: 220 },
      { name: "Joshanda Decoction", sig: "1 sachet BD in hot water × 5d", price: 85 },
    ],
    labs: [{ name: "Ilaj-bil-Tadbeer (Hijama Session)", tat: "Same day", price: 1000 }],
  },
  dental: {
    key: "dental",
    title: "Dental — Odontogram, Scaling & RCT",
    assessmentLabel: "Dental Charting (Tooth # / Percussion / Oral Hygiene)",
    assessmentPlaceholder: "Tooth #36 deep occlusal caries; percussion negative",
    meds: [
      { name: "Chlorhexidine 0.2% Mouthwash", sig: "10mL rinse BD × 7d", price: 110 },
      { name: "Tab. Paracetamol 650mg", sig: "1 tab SOS post-procedure", price: 25 },
    ],
    labs: [
      { name: "Digital RVG / Periapical X-Ray", tat: "10 mins", price: 250 },
      { name: "Ultrasonic Scaling & Polishing", tat: "30 mins", price: 1200 },
    ],
  },
  pediatrics: {
    key: "pediatrics",
    title: "Pediatrics — Weight Dosing & Immunization",
    assessmentLabel: "Pediatrics (Weight kg / Growth Percentile / Immunization)",
    assessmentPlaceholder: "Wt 18.5 kg (50th centile) · Immunizations up to date",
    meds: [
      { name: "Syp. Paracetamol 250mg/5mL", sig: "5mL SOS q6h (15mg/kg/dose)", price: 45 },
      { name: "ORS Sachet (WHO Formula)", sig: "1 sachet in 1L water — sip frequently", price: 22 },
    ],
    labs: [{ name: "Pediatric Immunization Chart Review", tat: "15 mins", price: 300 }],
  },
  obgyn: {
    key: "obgyn",
    title: "OB-GYN — Antenatal (ANC) & Follow-Up",
    assessmentLabel: "OB-GYN (LMP / EDD / Gestational Age / Fetal Heart / BP)",
    assessmentPlaceholder: "G2P1L1 · 24 wks · FHR 144 bpm · Pedal edema nil",
    meds: [
      {
        name: "Tab. Ferrous Ascorbate + Folic Acid",
        sig: "1 tab OD after lunch × 30d",
        price: 160,
      },
      { name: "Tab. Calcium + Vitamin D3", sig: "500mg BD × 30d", price: 140 },
    ],
    labs: [
      { name: "ANC Profile (CBC, TSH, OGTT, Urine R/M)", tat: "6 hrs", price: 1100 },
      { name: "Obstetric Growth Scan (USG)", tat: "30 mins", price: 1500 },
    ],
  },
};
