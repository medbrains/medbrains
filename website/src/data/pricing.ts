// Everything /pricing says about money lives here, so a change is one edit in one file.
// Commercial model (updated 2026-12): Pure-product, zero-services per-bed SaaS & Self-Hosted
// Support pricing across clinics and hospitals, with open-source AGPL-3.0 code on GitHub.

export interface PlanTier {
  id: string;
  badge: string;
  title: string;
  price: string;
  cadence: string;
  summary: string;
  sla: string;
  items: string[];
  ctaLabel: string;
  ctaHref: string;
  featured?: boolean;
}

/** Clear per-bed plan ladder: Self-Hosted Support alongside Managed Cloud, Hospital & Chain tiers. */
export const PLAN_TIERS: PlanTier[] = [
  {
    id: "self-hosted",
    badge: "Your Server · Minimal Per-Bed",
    title: "Self-Hosted Hospital",
    price: "₹99",
    cadence: "/ bed / month (min ₹2,500/mo) · annual or monthly",
    summary: "Run MedBrains OS on your own hospital server or private cloud with signed updates, backup checks, commercial dual-licence clarity, and engineering support.",
    sla: "Production Support SLA (updates, monitoring, backup checks & help desk)",
    items: [
      "Every clinical module & safety rule included (unlimited staff logins)",
      "Single Rust binary + PostgreSQL 17 · runs on hospital LAN offline",
      "100% hospital data ownership, FHIR R4 export & signed MedBrains OS updates",
      "Open-source AGPL-3.0 code inspectable on GitHub (zero vendor lock-in)",
    ],
    ctaLabel: "Configure Self-Hosted Plan",
    ctaHref: "https://control.medbrains.in/",
  },
  {
    id: "front-desk",
    badge: "Shared Rust Cloud",
    title: "Front-Desk Only",
    price: "₹499",
    cadence: "/ month ($9 USD) · 14-day evaluation",
    summary: "Start with Patient Registration & UHID only — zero dependencies, up to 3 staff on managed shared Rust cloud.",
    sla: "Standard Clinical SLA (99.5% · AI Helper + Ticket Support)",
    items: [
      "Patient Registration, UHID & walk-in queue",
      "DPDP consent & 80mm thermal / A4 receipts",
      "Zero server setup — live in 60 seconds",
      "Upgrade to OPD, Pharmacy, or Lab anytime",
    ],
    ctaLabel: "Start 14-Day Evaluation",
    ctaHref: "https://control.medbrains.in/",
  },
  {
    id: "clinic-foundation",
    badge: "Clinics & Polyclinics",
    title: "Clinic Foundation",
    price: "₹1,000",
    cadence: "/ month ($19 USD) · up to 10 staff",
    summary: "Complete self-serve outpatient clinic suite on shared Rust cloud for up to 10 staff (extra 5-seat packs +₹300/mo).",
    sla: "Standard Product SLA (99.5% · Self-Serve Docs + Ticket Support)",
    items: [
      "Registration + OPD + Billing + Pharmacy + Lab",
      "WHO INN Pharmacy & LOINC Lab starter catalogs",
      "Same hospital-grade Rust + Postgres 17 RLS engine",
      "Live in 60 seconds — built-in CSV importers included",
    ],
    ctaLabel: "Launch Clinic Foundation",
    ctaHref: "https://control.medbrains.in/",
  },
  {
    id: "clinic-growth-seo",
    badge: "Growth · Patient Acquisition",
    title: "Clinic Growth + Local SEO",
    price: "₹2,499",
    cadence: "/ month ($35 USD) · Polyclinic ₹4,999/mo (25 staff)",
    summary: "Everything in Clinic Foundation plus an automated Google Maps & ChatGPT Local SEO Microsite that pays for itself in 2–4 extra visits/mo.",
    sla: "Standard Product SLA (99.5% · Self-Serve Docs + Ticket Support)",
    items: [
      "Automated Condition × City microsite pages & JSON-LD",
      "NMC-compliant ethical copy guard & live OPD timings",
      "Branch-level Google review routing & booking queue",
      "Escape marketplace lead fees — own your patient funnel",
    ],
    ctaLabel: "Launch Clinic Growth",
    ctaHref: "https://control.medbrains.in/",
  },
  {
    id: "hospital-growth",
    badge: "Most Popular · 10 – 150 Beds",
    title: "Hospital Growth",
    price: "₹8,000",
    cadence: "/ month + ₹220/bed/mo · 15% off annual",
    summary: "Dedicated AWS Mumbai Managed Cloud or MedBrains OS Edge Box hybrid for nursing homes and hospitals (50 beds ≈ ₹19,000/mo all-in).",
    sla: "Priority Product SLA (99.95% · Engineering Escalation & Checked Backups)",
    items: [
      "All clinical modules: IPD, Nursing, Diet, ER, Pharmacy, Lab & Billing",
      "Unlimited staff logins — zero per-doctor or per-nurse seat fees",
      "Offline Ed25519 + ML-DSA-65 .mblease v2 & local LAN continuity",
      "Add Cloud PACS (₹2,500/TB) or Multi-Branch SEO Pack anytime",
    ],
    ctaLabel: "Configure & Price Hospital",
    ctaHref: "https://control.medbrains.in/",
    featured: true,
  },
  {
    id: "hospital-enterprise",
    badge: "150 – 10,000+ Beds & Chains",
    title: "Hospital Enterprise & Chains",
    price: "₹25,000",
    cadence: "/ month + progressive beds (down to ₹75/bed)",
    summary: "Multi-campus hospitals and chains up to 250 sites (1,000 beds ≈ ₹6.30/bed/day) via AWS Marketplace, K8s, or TPM 2.0 Core Servers.",
    sla: "Enterprise Product SLA (Dedicated Solutions Channel & Signed Releases)",
    items: [
      "All bricks: OT, ICU, Blood Bank, Inventory, HR, Care View & Reports",
      "10–20% multi-campus chain discount + 15% annual billing savings",
      "AWS Marketplace (EDP / Private Offer) & 3-stage CFO approvals",
      "Turnkey COTS Edge Nodes, On-Prem PACS & White-Label B2C App",
    ],
    ctaLabel: "Open Enterprise Configurator",
    ctaHref: "https://control.medbrains.in/",
  },
];

/** Included in every MedBrains hospital plan — never held back behind add-ons. */
export const FREE = [
  { title: "Every clinical module", body: "Registration, OPD, IPD, nursing, lab, radiology, pharmacy, OT, emergency, GST billing and cashless claims. Nothing held back." },
  { title: "Unlimited staff logins", body: "Never pay per doctor, nurse, pharmacist, or front-desk seat. Pricing scales simply with beds." },
  { title: "Apps and screens", body: "Native staff and patient apps, TV token boards and the self-service kiosk." },
  { title: "Local-first AI", body: "Runs locally on your server first (optional India Bedrock), respects every user permission, and turns off with one hospital switch." },
  { title: "Safety rules for everyone", body: "Allergy checks, Schedule H1/X & NDPS rules at the counter, two-ID checks and hash-chained audit trails. Never an upgrade." },
  { title: "Your data, always", body: "Full PostgreSQL & FHIR R4 export whenever you ask. Open-source AGPL-3.0 code keeps vendor lock-in at zero." },
];

/** Predictable per-bed pricing guarantees shown under the /pricing hero. */
export const ZERO = ["Per-user seat tax", "Module paywalls", "Custom agency or AMC lock-in"];

export interface Charge {
  price: string;
  title: string;
  when: string;
  body: string;
  items: string[];
}

/** High-margin metered product add-ons and turnkey hardware SKUs — zero consulting or agency services. */
export const CHARGES: Charge[] = [
  {
    price: "₹2,500/mo",
    title: "Radiology RIS & Cloud PACS",
    when: "RIS & OHIF Viewer ₹2,500/mo · Cloud PACS ₹2,500/TB/mo",
    body: "Zero-footprint DICOM viewing and encrypted off-site imaging storage, billed strictly by terabyte used.",
    items: [
      "Web OHIF DICOM viewer integrated into patient charts",
      "Per-hospital CMEK encrypted Cloud PACS archive in AWS Mumbai",
      "Zero egress ransom — export DICOM studies anytime",
      "Optional On-Prem 40 TB PACS Box (₹3,40,000 via OEM/VAR)",
    ],
  },
  {
    price: "₹3,500/mo",
    title: "Growth & Comms Add-Ons",
    when: "Multi-Branch Local SEO Pack ₹3,500/mo · Hardened Mail ₹1,500/mo",
    body: "Built-in hospital patient discovery and hardened hospital email — self-configured inside Admin Settings.",
    items: [
      "Multi-branch Condition × City Local SEO & ChatGPT pages",
      "Automated post-visit Google review routing to weaker branches",
      "Hardened Stalwart Mail hosted (₹1,500/mo) or ₹0 self-hosted",
      "SMS, WhatsApp & cloud AI billed at provider pass-through cost",
    ],
  },
  {
    price: "₹55,000",
    title: "Hospital-in-a-Box Edge Hardware",
    when: "Edge Box ₹55,000 CAPEX or ₹2,500/mo HaaS (36-mo) · via OEM/VAR",
    body: "BIS-certified off-the-shelf x86 mini-PCs and 1U servers pre-imaged with MedBrains OS so OPD, pharmacy, and billing keep running when fiber cuts out.",
    items: [
      "Clinic / Ward Edge Box (hw-edge-node): ₹55,000 or ₹2,500/mo HaaS",
      "Lab / Pharmacy Box (hw-lab-box / hw-pharmacy-box): ₹65k–₹70k",
      "Mid-Hospital 1U Redundant Server: ₹1.6L–₹2.5L drop-shipped on PO",
      "Peripheral kit (QR scanners, thermal printers, TV stick) via local VAR",
    ],
  },
];

/** Costs passed through as they are. */
export const PASS_THROUGH = "MedBrains does not sell custom development, manual data entry, or agency AMC contracts. SMS, WhatsApp, and optional cloud AI are passed through at provider cost with zero mark-up. GST at 18% applies to every invoice.";

/** Zero-services, pure-product onboarding policy. */
export const PILOT = {
  line: "Pure software product — zero consulting, zero custom forks, zero services bloat.",
  body: "Start self-serve in 60 seconds on control.medbrains.in with a 14-day evaluation, built-in WHO INN & LOINC starter catalogs, and CSV importers. Want local on-site setup, legacy data migration, or LAN cabling? Hire an independent Certified Regional Partner — they keep 100% of their setup fee while MedBrains stays focused on product speed and reliability.",
};

export const STEPS = [
  { title: "Test the live sandbox", body: "Explore every clinical and billing screen right now at app.medbrains.in with synthetic data." },
  { title: "Pick beds & plan in 60 seconds", body: "Choose Self-Hosted Support or Managed Cloud on control.medbrains.in — transparent monthly or annual (15% off) billing." },
  { title: "Self-serve setup with starter catalogs", body: "Enable only the bricks you need, load starter WHO INN & LOINC masters, and import patients/tariffs via CSV." },
  { title: "Optional local Certified Partner", body: "Prefer hands-on on-site training, legacy MocDoc/Suvarna migration, or hardware cabling? Pick a Certified Regional Partner directly." },
  { title: "Signed automatic releases", body: "Every hospital runs the same tested release with signed updates and open-source AGPL-3.0 code on GitHub." },
];

/** Self-serve plan recommender: three quick answers point straight to the right Control Plane plan. */
export const QUOTE_QUESTIONS = [
  { name: "kind", legend: "What do you run?", options: [["clinic", "A clinic or polyclinic"], ["hospital", "A hospital or nursing home"]], value: "hospital" },
  { name: "acute", legend: "Need IPD, OT, ICU or radiology?", options: [["yes", "Yes"], ["no", "No"]], value: "yes" },
  { name: "scale", legend: "Multi-campus chain or 150+ beds?", options: [["yes", "Yes"], ["no", "No"]], value: "no" },
];

export const QUOTE_ANSWERS: Record<string, { title: string; body: string }> = {
  clinic: { title: "Clinic Foundation (₹1,000/mo) or Growth + SEO (₹2,499/mo)", body: "Launch self-serve in 60 seconds on shared Rust cloud with up to 10 staff, starter catalogs, and optional Local SEO microsite." },
  hospital: { title: "Self-Hosted Support (₹99/bed/mo) or Hospital Growth", body: "Unlimited staff logins, zero seat taxes, and full offline LAN continuity on your own server or AWS Mumbai." },
  acute: { title: "Hospital Growth (₹8,000 + ₹220/bed/mo)", body: "All clinical modules including IPD, nursing, pharmacy, lab, billing, and optional Cloud/On-Prem PACS. 50 beds ≈ ₹19,000/mo." },
  group: { title: "Hospital Enterprise & Chains (₹25,000 + progressive beds)", body: "Multi-campus rollout up to 250 sites with 10–20% chain discounts, AWS Marketplace billing, and TPM 2.0 Core Servers." },
};

/** Charitable, trust and government hospitals: at-cost cloud hosting & software support. */
export const SEVA = {
  line: "Charitable, trust and government hospitals: at-cost hosting and support.",
  documents: [
    "Trust deed, society registration certificate or Section 8 licence",
    "12A and 80G certificates, or the NGO Darpan ID",
    "For government hospitals: a government order or authority letter",
    "The last audited accounts",
  ],
  process: "We verify documents within 7 working days and apply the Seva rate directly in Control Plane.",
  cta: { label: "Apply for Seva rate", href: "?from=seva#demo" },
};

/** Optional support for MedBrains' development. A paid service to a company: never a donation. */
export const SUPPORT_US = {
  title: "Support MedBrains (optional)",
  body: "Hospitals and organisations that value MedBrains can help it grow, in whatever way suits them.",
  ways: [
    "Lend your IT team's time to test new releases before they reach every hospital",
    "Contribute development: build or review a feature with us",
    "Share ideas: join our feature discussions and tell us what your teams need",
    "Introduce MedBrains to another hospital",
    "Sponsor a feature that every hospital then gets, or a voluntary yearly contribution",
    "Fund implementation for a charitable or government hospital",
  ],
  rules: "Entirely optional. It is never required for your hospital plan or updates, and it does not change your support SLA, which comes through your plan or AMC. Any payment is invoiced to MedBrains, a company, with GST as applicable: it is not a donation and is not tax-deductible. We do not accept sponsorship from pharmaceutical companies or advertisers.",
  cta: { label: "Talk to us about supporting MedBrains", subject: "Supporting MedBrains" },
};

/** Promises that hold for everyone. */
export const COMMITMENTS = [
  "Every patient-safety feature is included in every plan — never gated behind an upgrade.",
  "No money from pharmaceutical companies or advertisers reaches the product.",
  "We never sell clinical data.",
  "Your data is yours: a full export whenever you ask.",
];

export const PRICING_FAQ = [
  { q: "How does MedBrains per-bed pricing work?", a: "Plans scale simply with bed count instead of charging per doctor, nurse, or module. Clinics start at ₹499–₹2,499/mo; Self-Hosted Hospital Support starts at ₹99/bed/mo (min ₹2,500/mo); Managed Hospital Growth is ₹8,000/mo + ₹220/bed/mo (50 beds ≈ ₹19,000/mo); Chains start at ₹25,000/mo down to ₹75/bed. Annual billing saves 15%. GST at 18% applies." },
  { q: "Do you sell implementation, customisation, or agency AMC services?", a: "No. MedBrains is a pure software and Hospital OS product company. Every hospital launches self-serve on control.medbrains.in using starter catalogs and CSV importers. If you want local on-site training, legacy migration, or LAN cabling, you can hire an independent Certified Regional Partner — they keep 100% of their setup fee." },
  { q: "Is the source code open source?", a: "Yes. Every core clinical release is public under GNU AGPL-3.0 on GitHub so hospital IT teams and auditors can inspect safety rules, audit logs, and database RLS directly. Paid plans cover managed cloud hosting, signed MedBrains OS updates, checked backups, commercial support, and .mblease v2 offline licensing." },
  { q: "How does MedBrains make money?", a: "From transparent recurring product subscriptions (per-bed plans and metered add-ons like Cloud PACS and Multi-Branch Local SEO). We take zero money from pharmaceutical companies or advertisers and never sell clinical data." },
  { q: "What if we move off Managed Cloud later?", a: "Your data stays yours. We give 30 days' notice and a full PostgreSQL + FHIR R4 export whenever you ask, and you can move to your own hospital server without vendor lock-in." },
  { q: "Can we evaluate MedBrains before paying?", a: "Yes. Test the instant synthetic sandbox at app.medbrains.in today, or launch a 14-day self-serve cloud evaluation on control.medbrains.in in 60 seconds with no credit card lock-in." },
  { q: "What about AI, SMS and WhatsApp costs?", a: "Local on-server AI dictation and drafting run on your own hardware at zero per-token cost. SMS, WhatsApp, and optional India-hosted cloud AI usage are passed through at provider cost with no mark-up." },
  { q: "Do charitable and trust hospitals pay less?", a: "Yes. Under our Seva programme, verified charitable, trust, and government hospitals receive at-cost hosting and software support directly in Control Plane." },
];
