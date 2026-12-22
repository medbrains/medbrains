// Everything /partners and /sponsors say lives here, so a change is one edit in one file.
// Partner programme approved by the founder 2026-11-01: three tracks, two levels.

export const PARTNER_WHY =
  "MedBrains is a pure software product company — we do not run an implementation or hardware-cabling agency. Certified NABH consultants, lab-equipment distributors, and local IT VARs deliver on-site setup, legacy migration, and hardware near the hospital.";

/** What a partner gets. */
export const PARTNER_GETS = [
  { title: "Keep 100% of setup & hardware fees", body: "MedBrains never competes with you on services. Keep 100% of implementation, data migration, training, peripheral, and local AMC revenue." },
  { title: "20% recurring software share", body: "Earn a 20% recurring software revenue share (Years 1–3) on every hospital subscription you close and support at Level 1." },
  { title: "Regional hospital leads", body: "Inbound hospital setup requests from your city go directly to Certified Partners once you complete training." },
  { title: "Direct engineering escalation", body: "Early release notes, L2/L3 Rust engineering backup, and reproducible MedBrains OS hardware images." },
];

/** The three certification tracks. */
export const TRACKS = [
  {
    title: "Implementation",
    who: "Every partner",
    body: "Install and upgrade MedBrains, set up departments, roles and prices, move a hospital's data across, back up and restore, and train staff. No coding.",
  },
  {
    title: "Developer",
    who: "Partners who customise",
    body: "Rust basics, then how MedBrains is built: modules, permissions, safe database queries and tests. You finish by building a small module that passes our checks.",
  },
  {
    title: "Clinical and compliance",
    who: "Partners going live in hospitals",
    body: "Patient safety and NABH basics, ABDM and insurance claims, DPDP privacy duties, and drug rules such as NDPS and Schedule H.",
  },
];

/** The two partner levels. */
export const LEVELS = [
  {
    title: "Certified partner",
    needs: ["Implementation track", "Clinical and compliance track"],
    gets: ["Listed on medbrains.in by region", "Hospital requests from your region", "Use of the Certified Partner badge"],
  },
  {
    title: "Premier partner",
    needs: ["All three tracks", "At least one Rust developer", "Hospitals live on MedBrains"],
    gets: ["Everything in Certified", "Joint bids on large projects", "A say in the roadmap and shared marketing"],
  },
];

/** Rules that protect hospitals and patients. */
export const PARTNER_RULES = [
  "Install official MedBrains releases, or say clearly when a version has been changed.",
  "Do not call a changed version \"MedBrains\" or use our logo outside the partner badge.",
  "Report security problems to us privately first.",
  "Follow the DPDP Act and keep no copies of a hospital's data.",
];

export const PARTNER_STEPS = [
  { title: "Apply", body: "Tell us about your company below." },
  { title: "Get certified", body: "Your team takes the tracks for the level you want." },
  { title: "Go live", body: "We send you hospitals in your region and stay with you on the first one." },
];
