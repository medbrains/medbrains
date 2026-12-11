// Everything /pricing says about money lives here, so a change is one edit in one file.
// Commercial model (updated 2026-12): Predictable per-bed pricing across Self-Hosted
// Hospital Support & Managed Cloud plans, with open-source AGPL-3.0 code inspectable on GitHub.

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
    summary: "Complete outpatient clinic & polyclinic suite on shared Rust cloud for up to 10 staff (extra 5-seat packs +₹300/mo).",
    sla: "Standard Clinical SLA (99.5% · AI Helper + Ticket Support)",
    items: [
      "Registration + OPD + Billing + Pharmacy + Lab",
      "WHO INN Pharmacy & LOINC Lab starter catalogs",
      "Same hospital-grade Rust + Postgres 17 RLS engine",
      "Set up catalogs now or choose 'Set up later'",
    ],
    ctaLabel: "Launch Clinic Foundation",
    ctaHref: "https://control.medbrains.in/",
  },
  {
    id: "hospital-growth",
    badge: "Most Popular · 10 – 100 Beds",
    title: "Hospital Growth",
    price: "₹8,000",
    cadence: "/ month + ₹220/bed/mo · AWS Mumbai Managed Cloud",
    summary: "Dedicated cloud, MedBrains OS single server, or Edge Box for nursing homes and growing hospitals (50 beds ≈ ₹19,000/mo all-in).",
    sla: "Clinical Priority SLA (99.95% · 24×7 Hotline <15 min)",
    items: [
      "Full Core HIS + IPD, Nursing, Diet & Emergency",
      "Named Clinical Onboarding Lead & NABH readiness",
      "Offline Ed25519 + ML-DSA-65 .mblease v2 support",
      "Add Cloud PACS (₹2,500/TB) or On-Prem PACS anytime",
    ],
    ctaLabel: "Configure & Price Hospital",
    ctaHref: "https://control.medbrains.in/",
    featured: true,
  },
  {
    id: "hospital-enterprise",
    badge: "100 – 10,000+ Beds & Chains",
    title: "Hospital Enterprise & Chains",
    price: "₹25,000",
    cadence: "/ month + progressive beds (down to ₹75/bed)",
    summary: "Multi-campus hospitals and chains up to 250 sites (1,000 beds ≈ ₹6.30/bed/day) via AWS Marketplace, K8s, or TPM 2.0 Core Servers.",
    sla: "Mission-Critical SLA (99.99% · Dedicated Architect <5 min)",
    items: [
      "All bricks: OT, ICU, Blood Bank, Inventory, HR, Reports",
      "10–20% multi-campus chain discount + 15% annual savings",
      "AWS Marketplace (EDP / Private Offer) & 3-stage CFO approvals",
      "Turnkey TPM 2.0 Core Servers, Edge Nodes & White-Label B2C App",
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
export const ZERO = ["Per-user seat tax", "Module unlock fees", "Vendor lock-in"];

export interface Charge {
  title: string;
  when: string;
  body: string;
  items: string[];
}

/** The three things we charge for. */
export const CHARGES: Charge[] = [
  {
    title: "Implementation",
    when: "One time, quoted after a free assessment",
    body: "Our team sets MedBrains up for the way your hospital runs, and stays until it does.",
    items: [
      "Departments, tariffs, forms and masters configured",
      "Patients, tests, drugs and tariffs brought across",
      "Every team trained on its own screens",
      "A named go-live lead and close support after go-live",
    ],
  },
  {
    title: "Customisation",
    when: "Quoted per requirement",
    body: "A report, form, integration or feature only your hospital needs, scoped with you and quoted before any work starts.",
    items: [
      "Your own report formats and print layouts",
      "Links to your machines, labs or existing software",
      "Workflows specific to your specialty",
    ],
  },
  {
    title: "AMC",
    when: "Yearly, quoted per hospital",
    body: "The Annual Maintenance Contract keeps MedBrains running well after go-live.",
    items: [
      "Help desk and support, bug fixes and monitoring",
      "Daily backups, checked",
      "Small configuration changes as you grow",
      "Hosting in AWS Mumbai (ap-south-1) if we run it for you; on your own server, AMC covers support",
    ],
  },
];

/** Costs passed through as they are. */
export const PASS_THROUGH = "SMS, WhatsApp and heavy use of a hosted AI model are passed through at the provider's cost, with no mark-up. GST at 18% is added to every invoice.";

/** From first visit to go-live (founder, 2026-10-25): nobody signs before trying it. */
export const PILOT = {
  line: "A free 1-month pilot, after the assessment and before any contract.",
  body: "We set MedBrains up for your hospital on our hosting, for the departments and modules agreed in writing before it starts. Your teams use it for a month on real work, and then you decide.",
};

export const STEPS = [
  { title: "Free assessment", body: "We see how your hospital runs today: departments, volumes and current software." },
  { title: "A written proposal", body: "Implementation, any customisation and AMC, item by item, and the scope of the pilot." },
  { title: "Free 1-month pilot", body: "MedBrains set up for your hospital, for the departments agreed in writing, for your teams to use and evaluate." },
  { title: "You decide", body: "Carry on, or stop with no obligation. If you stop, your pilot data is exported to you and deleted on request." },
  { title: "Contract", body: "An order form for the implementation, customisation and AMC in your proposal." },
  { title: "Implementation and go-live", body: "A clinic can start in days. A hospital goes live in phases, front desk and OPD first." },
  { title: "Continuous updates", body: "Signed releases and new clinical features keep arriving under your plan, with open-source AGPL-3.0 code on GitHub." },
];

/** "Get a quote": three questions about the hospital; the answer says how go-live would look. */
export const QUOTE_QUESTIONS = [
  { name: "kind", legend: "What do you run?", options: [["clinic", "A clinic or day-care centre"], ["hospital", "A hospital or nursing home"]], value: "hospital" },
  { name: "acute", legend: "Operating theatres, an ICU or radiology?", options: [["yes", "Yes"], ["no", "No"]], value: "yes" },
  { name: "scale", legend: "Several hospitals, a medical college, or your own servers?", options: [["yes", "Yes"], ["no", "No"]], value: "no" },
];

export const QUOTE_ANSWERS: Record<string, { title: string; body: string }> = {
  clinic: { title: "A clinic set-up", body: "Usually live within days: front desk, consultation, prescriptions, billing and pharmacy." },
  hospital: { title: "A hospital go-live", body: "In phases: front desk and OPD first, then admissions, nursing, lab, pharmacy and billing." },
  acute: { title: "A multi-specialty go-live", body: "In phases across every department, OT, ICU and radiology included, with a named lead on site." },
  group: { title: "A planned roll-out", body: "Site by site, on your servers or ours, with one patient record across all of them." },
};

/** Charitable, trust and government hospitals: implementation at cost. */
export const SEVA = {
  line: "Charitable, trust and government hospitals: implementation at cost.",
  documents: [
    "Trust deed, society registration certificate or Section 8 licence",
    "12A and 80G certificates, or the NGO Darpan ID",
    "For government hospitals: a government order or authority letter",
    "The last audited accounts",
  ],
  process: "We review every request ourselves and reply within 7 working days.",
  cta: { label: "Ask us", href: "?from=seva#demo" },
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
  { q: "How does MedBrains per-bed pricing work?", a: "Plans scale cleanly with bed count instead of charging per doctor, nurse, or module. Clinics start at ₹499–₹1,000/mo; Self-Hosted Hospital Support starts at ₹99/bed/mo (min ₹2,500/mo); Managed Hospital Growth Cloud is ₹8,000/mo + ₹220/bed/mo (50 beds ≈ ₹19,000/mo); Chains start at ₹25,000/mo with progressive per-bed tiers down to ₹75/bed. GST at 18% applies." },
  { q: "Is the source code still open source?", a: "Yes. Every core clinical release is public under AGPL-3.0 on GitHub so hospital IT teams and auditors can inspect safety rules, audit logs, and data isolation directly. Paid hospital plans cover managed hosting, signed updates, backups, implementation, SLA support, and optional commercial licensing." },
  { q: "How does MedBrains make money?", a: "From transparent per-bed subscriptions, implementation, customisation, and managed SLA support. We take no money from pharmaceutical companies or advertisers, and we never sell clinical data." },
  { q: "What does implementation include?", a: "Configuring your departments, tariffs, forms and masters, bringing your patients and masters across, training every team on its own screens, and a named go-live lead with close support after go-live." },
  { q: "What does ongoing support / AMC cover?", a: "Help desk and support, bug fixes, monitoring, checked daily backups, signed MedBrains OS updates, and small configuration changes. On Managed Cloud, AWS Mumbai hosting is included; on Self-Hosted, it covers updates and support on your own server." },
  { q: "What if we move off Managed Cloud later?", a: "Your data stays yours. We give 30 days' notice and a full PostgreSQL + FHIR R4 export whenever you ask, and you can move to your own hospital server without vendor lock-in." },
  { q: "Can we evaluate MedBrains before signing an annual contract?", a: "Yes. You can test the instant sandbox at app.medbrains.in today, start a 14-day cloud evaluation in 60 seconds, or run a scoped 1-month hospital pilot for agreed departments before signing." },
  { q: "What about AI, SMS and WhatsApp costs?", a: "Local on-server AI dictation and drafting run on your own hardware at zero per-token cost. SMS, WhatsApp, and optional India-hosted cloud AI usage are passed through at provider cost with no mark-up." },
  { q: "Do charitable and trust hospitals pay less?", a: "Yes. Under our Seva programme, charitable, trust, and government hospitals get implementation and hosting at cost. Send us your registration documents and we reply within 7 working days." },
];
