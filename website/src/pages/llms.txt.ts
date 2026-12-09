import type { APIRoute } from "astro";
import { CONTROL_PLANE_ALIAS_URL, CONTROL_PLANE_URL, DEMO_SANDBOX, SAME_AS, SITE } from "../consts";
import { COMMITMENTS as AI_COMMITMENTS, DATA_LIVE, DATA_NEXT, HOW_WE_CHECK, LIVE, PROTECTION, SCOPE } from "../data/ai-safety";
import { FAQ, MODULE_GROUPS, SURFACES, TRUST } from "../data/content";
import {
  BRICK_GROUPS,
  CATALOG_MODES,
  CFO_WORKFLOW,
  CONTROL_PLANE_SUMMARY,
  DEPLOYMENT_PATHS,
  OFFLINE_LICENSING,
  PRICING_TRACKS,
  STALWART_MAIL,
} from "../data/control-plane";
import { GUIDE_LIST, RESOURCES, TOOLS } from "../data/guides";
import { MODULE_PAGES } from "../data/modules";
import { OS_HARDWARE, OS_HARDWARE_CAVEAT, OS_JOIN, OS_NOT_DONE, OS_ROLES } from "../data/os";
import { CHARGES, PASS_THROUGH, PILOT, SEVA, STEPS, SUPPORT_US } from "../data/pricing";
import { getPosts } from "../lib/blog";

// llms.txt (llmstxt.org): a plain summary for AI assistants, built from the
// same data the pages render, so it can never claim more than the site does.
/** Returns the concise llmstxt.org summary for search engines and AI assistants. */
export const GET: APIRoute = async ({ site }) => {
  const url = (path: string) => new URL(path, site).href;
  const link = (title: string, path: string, note: string) => `- [${title}](${url(path)}): ${note}`;
  const posts = await getPosts();

  const body = [
    `# ${SITE.brand}`,
    "",
    `> ${SITE.brand} is hospital management software (HMS / HIS) for hospitals and clinics: registration, OPD, IPD, lab, radiology, pharmacy, GST billing and insurance on one patient record, with native staff and patient apps and TV token boards. It runs in Shared Rust Cloud, AWS Marketplace, MedBrains OS, or Turnkey TPM 2.0 Hardware Appliances.`,
    "",
    `- Full reference for AI assistants: [llms-full.txt](${url("/llms-full.txt")})`,
    "",
    "## Instant Access & Public Portals",
    `- [MedBrains Control Plane](${CONTROL_PLANE_URL}): canonical standalone public deployment, modular pricing, hardware procurement, and offline licensing portal (zero hospital login or PHI required; custom alias ${CONTROL_PLANE_ALIAS_URL} activates once DNS CNAME is live).`,
    link("MedBrains Control Plane Guide", "/control-plane", "complete pricing tracks, brick catalog modes, 5 deployment paths, hardware specs, and FAQs"),
    `- [Instant Live Demo Sandbox](${DEMO_SANDBOX.url}): public hospital sandbox (${DEMO_SANDBOX.hospitalName}) with synthetic data and zero PHI — Hospital Code: \`${DEMO_SANDBOX.hospitalCode}\`, Username: \`${DEMO_SANDBOX.username}\`, Password: \`${DEMO_SANDBOX.password}\`.`,
    "",
    "## MedBrains Control Plane",
    `- Definition: ${CONTROL_PLANE_SUMMARY}`,
    "- Free trial: 14-day live trial configured and launched in 60 seconds with zero sales wait.",
    ...PRICING_TRACKS.map((t) => `- ${t.track} (${t.price}): ${t.audience}. Billing: ${t.billing}. Infrastructure: ${t.infra}. SLA: ${t.sla}.`),
    `- Modular bricks: ${BRICK_GROUPS.map((g) => `${g.name} (${g.bricks})`).join("; ")}.`,
    `- 3 catalog onboarding modes: ${CATALOG_MODES.map((m) => `${m.title} (${m.badge})`).join(", ")}.`,
    `- 5 deployment paths: ${DEPLOYMENT_PATHS.map((d) => `${d.name} (${d.tag})`).join("; ")}.`,
    `- Opt-in email: ${STALWART_MAIL.version} — ${STALWART_MAIL.summary}`,
    `- Offline post-quantum licensing (${OFFLINE_LICENSING.format}): ${OFFLINE_LICENSING.algorithms} — ${OFFLINE_LICENSING.summary}`,
    `- 3-stage cart & CFO approval workflow: ${CFO_WORKFLOW.map((s) => `${s.stage} ${s.title}`).join(" → ")}.`,
    "",
    "## Facts",
    ...TRUST.map((t) => `- ${t.title}: ${t.body}`),
    ...SURFACES.map((s) => `- ${s.kicker}: ${s.body}`),
    "- ABDM, NHCX and UHI: built for these networks; not yet certified by NHA.",
    `- Contact: ${SITE.email}`,
    `- Official profiles: ${SAME_AS.join(", ")}`,
    "",
    "## Open-Source & Implementation Pricing",
    "- The MedBrains software (AGPL-3.0) and every update are free to self-host for every hospital and clinic: no software licence fee, no charge per user.",
    "- Managed Shared Rust Cloud, AWS Marketplace, Turnkey TPM 2.0 Hardware Appliances, Encrypted Cloud PACS, 99.95%–99.99% clinical SLAs, and offline .mblease v2 commercial leases are priced transparently in MedBrains Control Plane.",
    `- ${PILOT.line} ${PILOT.body} There is no obligation to continue; pilot data carries over if the hospital proceeds, otherwise it is exported to the hospital and deleted on request.`,
    `- How implementation works: ${STEPS.map((s) => s.title).join(" → ")}.`,
    ...CHARGES.map((c) => `- ${c.title} (${c.when.toLowerCase()}): ${c.body}`),
    `- ${PASS_THROUGH}`,
    `- ${SEVA.line}`,
    `- ${SUPPORT_US.title}: ${SUPPORT_US.rules}`,
    link("Control Plane", "/control-plane", "self-service modular pricing from INR 499/mo, 10–10,000+ beds, hardware, and offline .mblease v2 licensing"),
    link("Pricing", "/pricing", "open-source ₹0 software model, implementation, customisation, and AMC"),
    link("Download", "/download", "MedBrains OS images, desktop clients, Android staff app, server binaries, and SHA256/Sigstore verification"),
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
    link("MedBrains Control Plane", "/control-plane", "public deployment, modular pricing, hardware procurement, and offline post-quantum licensing"),
    link("Download MedBrains", "/download", "OS images, desktop client, Android staff app, and server binaries"),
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
