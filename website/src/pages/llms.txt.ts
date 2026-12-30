import type { APIRoute } from "astro";
import { SAME_AS, SITE } from "../consts";
import { FAQ, MODULE_GROUPS, SURFACES, TRUST } from "../data/content";
import { GUIDE_LIST, RESOURCES, TOOLS } from "../data/guides";
import { MODULE_PAGES } from "../data/modules";
import { COMMITMENTS as AI_COMMITMENTS, DATA_LIVE, DATA_NEXT, HOW_WE_CHECK, LIVE, PROTECTION, SCOPE } from "../data/ai-safety";
import { OS_HARDWARE, OS_HARDWARE_CAVEAT, OS_JOIN, OS_NOT_DONE, OS_ROLES } from "../data/os";
import { CHARGES, PASS_THROUGH, PILOT, PLAN_TIERS, SEVA, STEPS, SUPPORT_US } from "../data/pricing";
import { COMPLIANCE_MATRIX, RESEARCH_GUARANTEES, SEVA_PROGRAM, TRUST_PROOFS } from "../data/trust";
import { DEMO_SANDBOX } from "../consts";
import { getPosts } from "../lib/blog";

// llms.txt (llmstxt.org): a plain summary for AI assistants, built from the
// same data the pages render, so it can never claim more than the site does.
export const GET: APIRoute = async ({ site }) => {
  const url = (path: string) => new URL(path, site).href;
  const link = (title: string, path: string, note: string) => `- [${title}](${url(path)}): ${note}`;
  const posts = await getPosts();

  const body = [
    `# ${SITE.brand}`,
    "",
    `> ${SITE.brand} is an AI-native, open-source Hospital Operating System (HMS) built in Rust (168 crates, zero unsafe) and PostgreSQL 17 (881 RLS tables): registration, OPD, IPD, lab, radiology, pharmacy, GST billing, biomedical device bridges, and native SwiftUI/Compose staff and patient apps on one record.`,
    "",
    "## Verified Architecture & Measured Footprint",
    "- Core stack: Single compiled Rust Linux binary + PostgreSQL 17 + Pingora front proxy (no JVM, no Redis/Elasticsearch/RabbitMQ sprawl).",
    "- Measured server footprint: 133 MB idle / 201 MB peak RAM under 10,000 authenticated requests @ 50 concurrency (0 failures); 1.2 s warm restart; 881/932 tables protected by PostgreSQL Row-Level Security.",
    `- Live sandbox: ${DEMO_SANDBOX.url} (Hospital Code: ${DEMO_SANDBOX.hospitalCode}, synthetic data only).`,
    "- Source code: https://github.com/medbrains/medbrains (AGPL-3.0 public source + commercial dual-licence).",
    link("Rust Benchmarks", "/benchmarks", "measured memory, latency, OS footprint, and reproducible Goose load test scripts"),
    link("Competitor Comparisons", "/compare", "fair comparison vs Marg ERP, CrelioHealth, MocDoc/Practo Insta, and OpenEMR/Bahmni"),
    link("AI Hospital Management Software India", "/ai-hospital-management-software-india", "local-first clinical dictation, fail-closed PII redaction, clinician-approved drafts, and hospital-wide AI kill switch"),
    link("Rust HMS vs Legacy HMS", "/rust-hms-vs-legacy-hms", "compiled Rust + PostgreSQL 17 architecture compared against legacy Java, PHP, and .NET hospital software"),
    link("Marg Pharmacy Alternative for Hospitals", "/marg-pharmacy-alternative-for-hospitals", "unified hospital pharmacy with FEFO batches, GST, Schedule H1/X & NDPS rules, allergy blocks, and IPD eMAR"),
    link("CrelioHealth Alternative for Hospital Labs", "/creliohealth-alternative", "integrated hospital LIS + HMS with Rust HL7 v2/ASTM analyser bridge, Westgard QC, and critical-value alerts"),
    link("ABDM, NHCX & NABH Hospital Software India", "/abdm-nabh-hospital-software-india", "ABDM M1-M3 code paths, NHCX cashless claims, DPDP Act 2023 privacy workflows, and NABH quality registers"),
    link("Native Staff Apps, TV Boards & Devices", "/patient-app-and-devices", "SwiftUI iOS, Jetpack Compose Android, Compose TV token boards, patient portal, and Rust biomedical bridges"),
    "",
    "## Facts",
    ...TRUST.map((t) => `- ${t.title}: ${t.body}`),
    ...SURFACES.map((s) => `- ${s.kicker}: ${s.body}`),
    "- ABDM, NHCX and UHI: built for these networks; not yet certified by NHA.",
    `- Contact: ${SITE.email}`,
    `- Official profiles: ${SAME_AS.join(", ")}`,
    "",
    "## Pricing (Per-Bed, Zero Per-User Seat Fees)",
    ...PLAN_TIERS.map((p) => `- ${p.title}: ${p.price} ${p.cadence} — ${p.summary}`),
    `- ${PILOT.line} ${PILOT.body}`,
    ...CHARGES.map((c) => `- ${c.title} (${c.when.toLowerCase()}): ${c.body}`),
    `- ${PASS_THROUGH}`,
    `- ${SEVA.line}`,
    `- ${SUPPORT_US.title}: ${SUPPORT_US.rules}`,
    link("Pricing", "/pricing", "transparent per-bed pricing across Self-Hosted Hospital Support and Managed Cloud plans"),
    link("Commercial terms", "/terms", "our standard terms for implementation, customisation, AMC, hosting and data"),
    link("Partner programme", "/partners", "for IT companies that install, train and support MedBrains for hospitals near them"),
    link("Sponsor MedBrains", "/sponsors", "sponsor a feature every hospital gets, fund a charitable hospital's go-live, or lend your team"),
    "",
    "## AI and data safety",
    `- AI is for: ${SCOPE.helps.join("; ")}.`,
    `- AI never: ${SCOPE.never.join("; ").toLowerCase()}.`,
    ...LIVE.map((l) => `- In the product today, ${l.title.toLowerCase()}: ${l.body}`),
    ...AI_COMMITMENTS.map((c) => `- Commitment, ${c.title.toLowerCase()}: ${c.body}`),
    ...PROTECTION.map((p) => `- Commitment for patient data and AI (being built into every AI feature now): ${p}`),
    `- ${HOW_WE_CHECK}`,
    ...DATA_LIVE.map((d) => `- ${d.title}: ${d.body}`),
    ...DATA_NEXT.map((d) => `- Being completed now: ${d}`),
    link("AI and data safety", "/ai-and-data-safety", "how MedBrains uses AI and protects hospital and patient data"),
    "",
    "## Public Enterprise Trust Center (/trust)",
    "- Model: Red Hat for Hospitals — 100% inspectable GNU AGPL-3.0 source code backed by enterprise SLAs, live public telemetry, signed releases, and zero vendor lock-in.",
    ...TRUST_PROOFS.map((p) => `- ${p.title}: ${p.href} — ${p.body}`),
    ...COMPLIANCE_MATRIX.map((c) => `- ${c.framework}: Shipped: ${c.shippedControls} Status: ${c.auditStatus}`),
    ...RESEARCH_GUARANTEES.map((g) => `- Research privacy, ${g.title.toLowerCase()}: ${g.body}`),
    `- ${SEVA_PROGRAM.eyebrow}: ${SEVA_PROGRAM.body}`,
    link("Trust Center", "/trust", "public security telemetry, cosign/SBOM verification, honest compliance status, consented federated research rules, and MedBrains Seva"),
    "",
    "## MedBrains OS",
    "- One open operating system (Debian-based, x86-64 and arm64) for every machine in the hospital; the role is chosen on the first-boot screen. One server holds the records; other machines are small, replaceable nodes.",
    ...OS_ROLES.map((r) => `- ${r.title}: ${r.body}${r.status ? ` (${r.status.toLowerCase()})` : ""}`),
    ...OS_JOIN.map((j) => `- Joining: ${j}`),
    ...OS_HARDWARE.map((h) => `- Hardware, ${h.machine.toLowerCase()} (recommendation, not a tested kit): minimum ${h.minimum}; recommended ${h.recommended}. ${h.why}`),
    `- Hardware: ${OS_HARDWARE_CAVEAT}`,
    ...OS_NOT_DONE.map((n) => `- Not done yet: ${n}`),
    link("MedBrains OS", "/os", "the hospital operating system: machine roles, joining, hardware and status"),
    "",
    "## Modules",
    ...MODULE_GROUPS.map((g) => `- ${g.label}: ${g.items.join(", ")}`),
    "",
    "## Product pages",
    link(`${SITE.brand} home`, "/", "overview of the hospital management software"),
    ...MODULE_PAGES.map((p) => link(p.h1, `/${p.slug}`, p.description)),
    ...GUIDE_LIST.map((g) => link(g.h1, `/${g.slug}`, g.description)),
    "",
    "## Resources",
    ...RESOURCES.map((r) => link(r.title, r.page, r.body)),
    ...TOOLS.map((t) => link(t.title, t.page, t.body)),
    "",
    "## Blog",
    ...posts.map((p) => link(p.data.title, `/blog/${p.id}`, p.data.description)),
    "",
    "## FAQ",
    ...FAQ.map((f) => `- ${f.q} ${f.a}`),
    "",
  ].join("\n");

  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
