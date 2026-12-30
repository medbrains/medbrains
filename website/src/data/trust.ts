/** Public verifiable security, compliance, research privacy, and Seva data for `/trust`. */

export interface TrustProofItem { label: string; title: string; body: string; href: string; cta: string; }
export interface ComplianceRow { framework: string; shippedControls: string; auditStatus: string; }
export interface TrustFaqItem { q: string; a: string; }

/** Public live proof links anyone can inspect without an NDA. */
export const TRUST_PROOFS: TrustProofItem[] = [
  {
    label: "Live test telemetry", title: "Automated CI test report", cta: "Open tests.medbrains.in",
    href: "https://tests.medbrains.in",
    body: "Inspect live unit, integration, contract, and end-to-end test runs published from our CI pipeline.",
  },
  {
    label: "Static analysis", title: "SonarCloud quality gate", cta: "View SonarCloud gate",
    href: "https://sonarcloud.io/summary/new_code?id=medbrains_medbrains",
    body: "Continuous code quality, security hotspots, duplication checks, and new-code coverage across every pull request.",
  },
  {
    label: "Supply-chain posture", title: "OpenSSF Scorecard", cta: "View Scorecard",
    href: "https://scorecard.dev/viewer/?uri=github.com/medbrains/medbrains",
    body: "Independent automated checks on branch protection, pinned actions, signed releases, and dependency hygiene.",
  },
  {
    label: "Source & disclosure", title: "AGPL-3.0 code & SECURITY.md", cta: "Read SECURITY.md",
    href: "https://github.com/medbrains/medbrains/blob/main/SECURITY.md",
    body: "Inspect every clinical safety rule, permission check, and SQL policy directly. Critical security fixes target 72 hours.",
  },
];

/** Exact Sigstore cosign and CycloneDX SBOM verification commands from SECURITY-RELEASE-PROCESS.md. */
export const SUPPLY_CHAIN_SNIPPET = `ID='^https://github.com/medbrains/medbrains/.github/workflows/release.yml@refs/tags/v'
ISSUER=https://token.actions.githubusercontent.com
cosign verify ghcr.io/medbrains/medbrains:X.Y.Z \\
  --certificate-identity-regexp "$ID" --certificate-oidc-issuer "$ISSUER"
cosign verify-attestation --type cyclonedx ghcr.io/medbrains/medbrains:X.Y.Z \\
  --certificate-identity-regexp "$ID" --certificate-oidc-issuer "$ISSUER" \\
  | jq -r '.payload | @base64d | fromjson | .predicate' > medbrains-image.cdx.json
cosign verify-blob SHA256SUMS --bundle SHA256SUMS.sigstore.json \\
  --certificate-identity-regexp "$ID" --certificate-oidc-issuer "$ISSUER" && sha256sum -c SHA256SUMS`;

/** Honest separation between shipped technical controls and formal external audits. */
export const COMPLIANCE_MATRIX: ComplianceRow[] = [
  {
    framework: "CERT-In Safe-to-Host VAPT",
    shippedControls: "Security headers, strict CSP, subresource integrity (SRI), PostgreSQL Row-Level Security (881 tables), and 180-day log archive built in code.",
    auditStatus: "Formal CERT-In empanelled VAPT audit scheduled ahead of ABDM production certification.",
  },
  {
    framework: "ISO/IEC 27001:2022 & SOC 2 Type II",
    shippedControls: "Automated CI security gates, service-layer RBAC, fail-closed authorization, immutable audit trails, and cosign-signed releases.",
    auditStatus: "Not yet externally certified. Continuous GRC audit and formal certification are on the enterprise roadmap.",
  },
  {
    framework: "DPDP Act 2023 (May 2027 rules)",
    shippedControls: "Patient consent flows, fail-closed ai_redact PII scrubbing, fail-closed Sentry error-report scrubbing, India-region data residency, and documented breach runbook.",
    auditStatus: "Technical controls shipped; Data Fiduciary governance and notices are configured with each hospital.",
  },
  {
    framework: "ABDM M1-M3, NHCX & NABH",
    shippedControls: "ABHA registration and health-record links, NHCX cashless claim workflows, and NABH quality and safety registers built in code.",
    auditStatus: "Built for these networks; formal NHA certification is in progress (not yet NHA-certified).",
  },
  {
    framework: "HIPAA & 21 CFR Part 11",
    shippedControls: "Hash-chained audit log, FOR UPDATE clinical signing integrity, step-up MFA, and scoped role-based access control.",
    auditStatus: "Business Associate Agreement (BAA) and validation pack prepared for enterprise and clinical-trial partners.",
  },
];

/** Consented federated clinical research and privacy guarantees. */
export const RESEARCH_GUARANTEES = [
  { title: "We never sell raw patient data", body: "MedBrains earns revenue from hospital support subscriptions and managed hosting. Patient records are never sold, licensed, or brokered." },
  { title: "Off by default", body: "Every hospital starts with clinical research participation completely disabled. Nothing leaves the hospital unless explicitly enabled." },
  { title: "Board, IEC, and DPDP approval required", body: "Participation requires written Hospital Board approval, Institutional Ethics Committee (IEC) clearance, and valid DPDP patient consent." },
  { title: "Fail-closed de-identification & federated queries", body: "Text redaction fails closed if scrubbing cannot complete, .mbz imaging containers support zero-recompression detached metadata replacement while preserving the Merkle root (and per-chunk AES-256-GCM AEAD when encryption is enabled), and federated queries run locally so raw PHI stays inside the hospital." },
];

/** MedBrains Seva eligibility-verified charity support programme summary. */
export const SEVA_PROGRAM = {
  eyebrow: "MedBrains Seva",
  title: "Commercial hospitals fund free managed hosting and support for verified charities",
  body: "Paid enterprise plans fund core engineering and SLA support. Verified eligible 12A/80G charitable hospitals, old-age homes, hospices, and orphanages receive managed hosting and support free of charge after eligibility verification.",
  ctaLabel: "Apply for Seva verification",
  ctaHref: "?from=seva#demo",
  secondaryLabel: "See Seva eligibility documents",
  secondaryHref: "/pricing",
};

/** Frequently asked enterprise trust and compliance questions (also emitted as FAQPage JSON-LD). */
export const TRUST_FAQ: TrustFaqItem[] = [
  { q: "What does Red Hat for Hospitals mean for our IT and audit teams?", a: "All core clinical code is open source under GNU AGPL-3.0 on GitHub so your team and external auditors can inspect every safety rule, permission check, and SQL query directly. Paid hospital plans provide signed updates, managed hosting, backups, and enterprise support SLAs with zero vendor lock-in." },
  { q: "Is MedBrains already ISO 27001, SOC 2, or NHA ABDM certified?", a: "Not yet. We separate shipped technical controls from external audits on this page: security headers, RLS, audit logs, ABDM M1-M3 flows, and signed releases are in code today, while CERT-In empanelled VAPT, NHA ABDM certification, and ISO 27001 / SOC 2 Type II external audits are scheduled on our certification roadmap." },
  { q: "How can we verify that a MedBrains release was built from public source?", a: "Every GitHub release ships Sigstore cosign signatures for the container image and SHA256SUMS manifest, plus a signed CycloneDX SBOM attestation on ghcr.io/medbrains/medbrains. You can verify both offline or in CI using cosign verify and cosign verify-attestation." },
  { q: "Does MedBrains ever sell patient data or train models on raw PHI?", a: "No. MedBrains never sells raw patient data. Research participation is off by default, requires explicit Hospital Board and Institutional Ethics Committee (IEC) approval plus DPDP consent, applies fail-closed de-identification, and runs federated queries so raw PHI never leaves the hospital." },
  { q: "Who qualifies for free managed hosting and support under MedBrains Seva?", a: "Verified eligible 12A/80G charitable hospitals, old-age homes, hospices, and orphanages qualify for managed hosting and support free of charge once eligibility documents are verified by our team." },
];
