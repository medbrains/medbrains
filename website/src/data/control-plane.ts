// Single source of truth for /control-plane, llms.txt, and llms-full.txt.
// Every figure, track, deployment path, and licensing detail lives here so the
// marketing page, JSON-LD schema, and AI-assistant feeds stay identical.

/** Direct answer-first definition used as the hero lead and AEO snippet. */
export const CONTROL_PLANE_SUMMARY =
  "MedBrains Control Plane is the standalone public deployment, modular pricing, hardware procurement, and offline post-quantum licensing portal for MedBrains HIS — zero hospital login or PHI required.";

/** High-signal facts rendered in the summary strip and llms-full.txt. */
export const CONTROL_PLANE_FACTS = [
  { label: "Canonical Portal URL", value: "control.medbrains.in", detail: "Canonical public portal at https://control.medbrains.in/ (also reachable at https://control.medbrains.in/ once DNS CNAME is active)." },
  { label: "Access & Privacy", value: "Zero login, zero PHI", detail: "Public sizing and checkout portal completely isolated from clinical hospital databases." },
  { label: "Free Trial & Live Demo", value: "14-day trial + sandbox", detail: "Self-onboard in 60 seconds, or test the instant public sandbox at https://app.medbrains.in (Hospital Code: DEFAULT · User: admin · Pass: medbrains123)." },
  { label: "Clinic Track", value: "From INR 499/mo", detail: "Patient Registration Only at INR 499/mo or Clinic Foundation at INR 1,000/mo on Shared Rust Cloud." },
  { label: "Hospital & Chain Scale", value: "10–10,000+ beds", detail: "Up to 250 campuses with progressive per-bed pricing and 99.95%–99.99% clinical SLAs." },
  { label: "Offline Licensing", value: ".mblease v2", detail: "Hybrid Ed25519 + FIPS 204 ML-DSA-65 post-quantum signed leases and a 3-stage CFO approval cart." },
];

export interface PricingTrack {
  id: string;
  track: string;
  audience: string;
  price: string;
  billing: string;
  infra: string;
  sla: string;
  highlights: string[];
}

/** Two-track commercial model configured inside MedBrains Control Plane. */
export const PRICING_TRACKS: PricingTrack[] = [
  {
    id: "clinic-registration",
    track: "Track 1 · Patient Registration Only",
    audience: "Single-doctor clinics, diagnostic collection centres, and outreach desks",
    price: "INR 499 / month",
    billing: "Flat monthly per site, no per-user fee",
    infra: "Shared Rust Cloud (PostgreSQL 17+ with tenant RLS)",
    sla: "99.9% managed cloud availability",
    highlights: [
      "UHID patient registration, demographics, and visit history",
      "Appointment scheduling, OPD queue tokens, and receipts",
      "Upgrade to Clinic Foundation or full hospital bricks anytime",
    ],
  },
  {
    id: "clinic-foundation",
    track: "Track 1 · Clinic Foundation",
    audience: "Multi-doctor clinics, polyclinics, and day-care centres",
    price: "INR 1,000 / month",
    billing: "Flat monthly base + optional modular bricks",
    infra: "Shared Rust Cloud (PostgreSQL 17+ with tenant RLS)",
    sla: "99.9% managed cloud availability",
    highlights: [
      "Registration, OPD clinical notes, e-prescriptions, and GST billing",
      "Add Lab, Pharmacy, Radiology, or Patient App bricks per need",
      "Start with a 14-day free trial using Starter Catalog or CSV upload",
    ],
  },
  {
    id: "hospitals-chains",
    track: "Track 2 · Hospitals & Multi-Site Chains",
    audience: "10 to 10,000+ beds across 1 to 250 hospital campuses",
    price: "Progressive per-bed math",
    billing: "Tiered monthly per bed; marginal rate drops as bed count grows",
    infra: "Shared Rust Cloud, AWS Marketplace, MedBrains OS, or Turnkey TPM 2.0 Appliances",
    sla: "99.95% standard clinical SLA up to 99.99% HA / standby SLA",
    highlights: [
      "Full modular brick suite: IPD, ICU, OT, Emergency, LIS, RIS/PACS, Pharmacy, Insurance/TPA",
      "Multi-campus hierarchy up to 250 sites on one unified patient record",
      "Dedicated SLA tiers (99.95%–99.99%), Encrypted Cloud PACS, and offline .mblease v2 support",
    ],
  },
];

/** Progressive hospital sizing bands illustrating how Track 2 scales transparently. */
export const HOSPITAL_TIERS = [
  {
    band: "Nursing Home & Community Hospital",
    beds: "10–50 beds",
    campuses: "1–2 campuses",
    pricingMath: "Entry per-bed band with all core clinical bricks selectable",
    sla: "99.95% Clinical SLA",
    typicalDeploy: "Shared Rust Cloud or single MedBrains OS / TPM 2.0 server + standby",
  },
  {
    band: "Multi-Specialty Hospital",
    beds: "51–300 beds",
    campuses: "1–5 campuses",
    pricingMath: "Mid-volume progressive discount per additional bed",
    sla: "99.95%–99.99% Clinical SLA",
    typicalDeploy: "AWS Marketplace VPC or Turnkey TPM 2.0 HA pair + Encrypted Cloud PACS",
  },
  {
    band: "Tertiary & Teaching Hospital",
    beds: "301–1,500 beds",
    campuses: "1–25 campuses",
    pricingMath: "High-volume progressive curve across acute, ICU, and teaching wards",
    sla: "99.99% Clinical SLA",
    typicalDeploy: "Dedicated AWS Marketplace cluster or on-prem TPM 2.0 appliances + offline .mblease v2",
  },
  {
    band: "Hospital Chain & Health Network",
    beds: "1,501–10,000+ beds",
    campuses: "Up to 250 campuses",
    pricingMath: "Enterprise progressive bed curve with central CFO consolidation",
    sla: "99.99% Multi-Site Clinical SLA",
    typicalDeploy: "Hybrid AWS Marketplace + campus MedBrains OS appliances with CMEK Cloud PACS",
  },
];

/** Permission-gated clinical & operational bricks configured in Control Plane. */
export const BRICK_GROUPS = [
  {
    name: "Front Desk & Outpatient",
    bricks: "Patient Registration (UHID), OPD Consultations, Queue & TV Token Boards, Appointments, Health Camps, Self-Service Kiosk",
  },
  {
    name: "Inpatient & Acute Care",
    bricks: "IPD Admissions & Bed Board, Nursing & MAR, ICU Charts, Emergency Triage, Operating Theatre (OT) & Anaesthesia, Discharge Summaries",
  },
  {
    name: "Diagnostics & Pharmacy",
    bricks: "Laboratory (LIS) & Analyser Links, Radiology (RIS) & DICOM PACS, Pharmacy & Batch/FEFO Inventory, Schedule H/H1/X & NDPS Registers",
  },
  {
    name: "Revenue, Operations & Apps",
    bricks: "GST Billing, Cashless Insurance/TPA & NHCX, Blood Bank, CSSD, Dietary, Biomedical Assets, HR & Roster, Native Staff & Patient Apps",
  },
];

/** The three catalog onboarding modes offered for brick-level setup. */
export const CATALOG_MODES = [
  {
    title: "Starter Catalog",
    badge: "Fastest 14-day trial",
    body: "Start immediately with pre-loaded clinical and billing masters: common diagnoses, standard lab test panels, generic drug lists, and sample tariff groups. Ideal for evaluating workflows on day one.",
  },
  {
    title: "Upload CSV",
    badge: "Bring your masters",
    body: "Upload your hospital's existing drug formulary, lab directory, procedure tariffs, and department roster using validated CSV templates right inside Control Plane before provisioning.",
  },
  {
    title: "Set Up Later",
    badge: "Clean empty workspace",
    body: "Provision an uncluttered instance with empty catalogs so your clinical leads, pharmacy head, or implementation partner can enter custom hospital masters after launch.",
  },
];

export interface DeploymentPath {
  name: string;
  tag: string;
  bestFor: string;
  architecture: string;
  security: string;
  billing: string;
}

/** Five deployment paths selectable in MedBrains Control Plane. */
export const DEPLOYMENT_PATHS: DeploymentPath[] = [
  {
    name: "Shared Rust Cloud",
    tag: "Instant launch",
    bestFor: "Clinics (INR 499/mo & INR 1,000/mo), polyclinics, and fast 14-day trials",
    architecture: "Multi-tenant Rust (Axum/Tokio) + PostgreSQL 17+ managed cluster with zero setup.",
    security: "Strict database row-level security (tenant_id RLS), TLS in transit, checked daily backups.",
    billing: "Direct monthly billing via Control Plane cart.",
  },
  {
    name: "AWS Marketplace",
    tag: "Your own AWS account",
    bestFor: "Hospitals and chains with cloud governance, data residency, or AWS EDP commitments",
    architecture: "Runs inside your hospital's own AWS VPC (such as ap-south-1 Mumbai) with automated updates.",
    security: "Single-tenant VPC isolation, IAM least-privilege roles, KMS encryption, and CloudTrail audit logs.",
    billing: "Consolidated directly on your existing AWS invoice.",
  },
  {
    name: "MedBrains OS",
    tag: "Self-hosted bare metal / VM",
    bestFor: "Hospitals running their own servers, Proxmox/VMware/Hyper-V clusters, or local IT teams",
    architecture: "Open Debian-based hospital OS (x86-64 and arm64) with first-boot role selection and no Docker overhead.",
    security: "Default-on firewall, audit logging, signed releases, and offline .mblease v2 commercial licensing.",
    billing: "Software is AGPL-3.0 free; optional commercial SLA, support, and offline leases via Control Plane.",
  },
  {
    name: "Turnkey TPM 2.0 Hardware Appliances",
    tag: "Plug-in hospital box",
    bestFor: "Hospitals that want on-premise speed and offline resilience without building server infrastructure",
    architecture: "Pre-imaged primary and standby appliances sized for your bed count, with mirrored NVMe SSDs and UPS guidance.",
    security: "Hardware TPM 2.0 measured boot, full-disk encryption sealed to the chip, and hardware-bound .mblease v2 licenses.",
    billing: "Hardware procurement + commercial SLA quoted and tracked in one Control Plane order.",
  },
  {
    name: "Encrypted Cloud PACS (mTLS + CMEK)",
    tag: "Zero-trust medical imaging",
    bestFor: "Hospitals storing high-volume CT, MRI, ultrasound, and digital X-ray DICOM studies",
    architecture: "Cloud DICOM archive paired with local edge caching so radiologists open studies fast on the LAN.",
    security: "Mutual TLS (mTLS) device authentication plus Customer-Managed Encryption Keys (CMEK) controlled by the hospital.",
    billing: "Add-on storage tier bundled into your Control Plane cart.",
  },
];

/** Turnkey hardware appliance specifications referenced in Control Plane sizing. */
export const APPLIANCE_SPECS = [
  {
    tier: "Clinic Edge Appliance",
    capacity: "Clinics & 10–30 bed nursing homes",
    hardware: "4–8 cores, 8–16 GB ECC/RAM, mirrored NVMe SSDs, discrete TPM 2.0",
    resilience: "Optional warm-standby node + offline .mblease v2 license",
  },
  {
    tier: "Hospital Core Appliance Pair",
    capacity: "31–300 bed multi-specialty hospitals",
    hardware: "8–16 cores, 32–64 GB ECC RAM, mirrored enterprise NVMe, dual PSU, discrete TPM 2.0",
    resilience: "Primary + hot-standby failover for 99.95%–99.99% clinical SLA",
  },
  {
    tier: "Campus & Chain Rack Appliance",
    capacity: "301–10,000+ beds / multi-campus hubs",
    hardware: "32+ cores, 128+ GB ECC RAM, NVMe RAID, 10 GbE networking, discrete TPM 2.0",
    resilience: "Multi-node HA cluster + local DICOM cache for Encrypted Cloud PACS",
  },
];

/** Opt-in hardened email infrastructure offered inside Control Plane. */
export const STALWART_MAIL = {
  version: "Hardened Stalwart Mail v0.15.5",
  summary:
    "An opt-in, memory-safe Rust mail server for hospitals that want sovereign clinical notifications, lab PDF dispatch, and staff mailboxes without relying on consumer webmail.",
  points: [
    "Completely opt-in: keep your existing Google Workspace or Microsoft 365 if you already have hospital email.",
    "Built on Stalwart Mail v0.15.5 in Rust with modern JMAP, IMAP4, and SMTP support.",
    "Pre-hardened with strict TLS, MTA-STS, DANE, SPF, DKIM, and DMARC policies per hospital domain.",
    "Separates automated clinical alerts (lab reports, discharge summaries, OTPs) from staff mailboxes so deliverability stays high.",
  ],
};

/** Offline post-quantum licensing architecture (.mblease v2). */
export const OFFLINE_LICENSING = {
  format: ".mblease v2",
  algorithms: "Hybrid Ed25519 + FIPS 204 ML-DSA-65",
  summary:
    "Hospitals running MedBrains OS or Turnkey TPM 2.0 Appliances on isolated or intermittent networks verify commercial entitlements 100% offline using cryptographically signed .mblease v2 files.",
  pillars: [
    {
      title: "Hybrid Post-Quantum Cryptography",
      body: "Every .mblease v2 file carries dual signatures: classical Ed25519 paired with NIST FIPS 204 ML-DSA-65 (CRYSTALS-Dilithium). Both signatures must verify offline, protecting long-lived hospital appliances against future quantum forgery.",
    },
    {
      title: "Zero Phone-Home Requirement",
      body: "Air-gapped wards, rural hospitals, and military or government facilities never need outbound internet access to validate their license. Verification runs locally against pinned public keys.",
    },
    {
      title: "TPM 2.0 Hardware Binding & Safe Grace",
      body: "On Turnkey Appliances, leases can bind to the machine's TPM 2.0 identity while preserving clinical safety: expired renewals warn administrators well in advance and never lock clinicians out of active patient care.",
    },
  ],
};

/** 3-stage cart and CFO approval workflow in MedBrains Control Plane. */
export const CFO_WORKFLOW = [
  {
    stage: "Stage 1",
    title: "Configure & Build Cart",
    body: "Choose your track (Clinic or Hospital/Chain), beds, campuses, bricks, catalog mode, deployment path, hardware appliances, Cloud PACS, and optional Stalwart Mail. Every price updates live with zero login or PHI.",
  },
  {
    stage: "Stage 2",
    title: "Share for CFO & Board Approval",
    body: "Lock the cart into a shareable, itemized commercial proposal with recurring cloud/SLA fees, one-time hardware line items, GST breakdown, and purchase-order fields ready for CFO, trustee, or procurement review.",
  },
  {
    stage: "Stage 3",
    title: "Approve, Provision & Issue Lease",
    body: "Once approved, spin up a 14-day free trial or live production cluster on Shared Cloud / AWS Marketplace, schedule Turnkey TPM 2.0 hardware dispatch, or download your signed offline .mblease v2 bundle.",
  },
];

/** FAQs rendered on /control-plane, emitted in FAQPage JSON-LD, and synced to llms-full.txt. */
export const CONTROL_PLANE_FAQ = [
  {
    q: "What is MedBrains Control Plane?",
    a: "MedBrains Control Plane (https://control.medbrains.in/) is the standalone public deployment, modular pricing, hardware procurement, and offline post-quantum licensing portal for MedBrains HIS. Hospitals and clinics use it to size beds, pick modules, compare deployment paths, share quotes with their CFO, and launch a 14-day free trial without logging into a hospital instance or entering any patient data (PHI).",
  },
  {
    q: "Do I need a hospital account or patient data to use Control Plane?",
    a: "No. Control Plane is intentionally separated from clinical hospital servers. You can configure pricing, bricks, hardware appliances, and deployment quotes publicly with zero hospital login and zero Protected Health Information (PHI).",
  },
  {
    q: "How does MedBrains Control Plane pricing work for clinics versus hospitals?",
    a: "Control Plane uses two clear tracks. Track 1 serves clinics on Shared Rust Cloud starting at INR 499/month for Patient Registration Only and INR 1,000/month for Clinic Foundation. Track 2 serves hospitals and multi-site chains from 10 to 10,000+ beds across up to 250 campuses using progressive per-bed pricing where the marginal cost per bed drops as scale grows, backed by 99.95% to 99.99% clinical SLAs.",
  },
  {
    q: "How does Control Plane relate to MedBrains being open-source and free?",
    a: "The MedBrains HIS source code and MedBrains OS remain open-source under GNU AGPL-3.0, so any hospital IT team can self-host the software at INR 0 licence cost. Control Plane lets clinics and hospitals buy managed Shared Rust Cloud hosting, AWS Marketplace clusters, turnkey TPM 2.0 hardware appliances, Encrypted Cloud PACS, commercial 99.95%–99.99% SLAs, and offline .mblease v2 commercial support leases transparently.",
  },
  {
    q: "What are the three catalog onboarding modes when configuring bricks?",
    a: "When you select clinical bricks (such as OPD, Lab, Pharmacy, or Billing), Control Plane offers three catalog modes: Starter Catalog (pre-loaded clinical and billing masters for an instant 14-day trial), Upload CSV (import your own formulary, lab tests, and tariffs via validated templates), or Set Up Later (start with clean empty masters and populate them after launch).",
  },
  {
    q: "Which deployment paths can we choose in MedBrains Control Plane?",
    a: "You can deploy through five paths: (1) Shared Rust Cloud for instant clinic and small-hospital launch, (2) AWS Marketplace inside your own AWS VPC with consolidated AWS billing, (3) MedBrains OS on your own bare-metal servers or VMs, (4) Turnkey TPM 2.0 Hardware Appliances shipped pre-imaged for plug-in on-premise operation, and (5) Encrypted Cloud PACS using mTLS and Customer-Managed Encryption Keys (CMEK) for zero-trust DICOM imaging.",
  },
  {
    q: "What is .mblease v2 offline post-quantum licensing?",
    a: ".mblease v2 is MedBrains' offline license file format for air-gapped and on-premise deployments. Every lease is dual-signed with classical Ed25519 and NIST FIPS 204 ML-DSA-65 post-quantum signatures, verified completely offline without phoning home, and optionally bound to a turnkey appliance's TPM 2.0 chip.",
  },
  {
    q: "Is Hardened Stalwart Mail v0.15.5 required?",
    a: "No, it is 100% opt-in. Hospitals that already run Google Workspace or Microsoft 365 can keep their current email provider. Hospitals that want sovereign, Rust-based email and clinical report delivery with pre-configured SPF, DKIM, DMARC, and TLS can toggle Hardened Stalwart Mail v0.15.5 on inside Control Plane.",
  },
  {
    q: "How does the 3-stage cart and CFO approval workflow work?",
    a: "In Stage 1, clinical or IT staff configure beds, bricks, deployment, and hardware in a live cart. In Stage 2, they lock the cart into an itemized proposal with GST and PO metadata to send to the CFO, trustee, or procurement committee. In Stage 3, once approved, MedBrains provisions the cloud environment, ships TPM 2.0 appliances, or issues the signed .mblease v2 offline license.",
  },
  {
    q: "How does Encrypted Cloud PACS protect medical imaging data?",
    a: "Encrypted Cloud PACS combines mutual TLS (mTLS) so only authenticated hospital gateways can connect, with Customer-Managed Encryption Keys (CMEK) so the hospital retains cryptographic control over every DICOM study. Local edge caching keeps CT, MRI, and X-ray viewing fast inside the hospital LAN.",
  },
];
