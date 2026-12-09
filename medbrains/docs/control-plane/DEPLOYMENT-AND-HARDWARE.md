# Deployment and Hardware

Every hospital runs the exact same MedBrains Rust codebase across all **5 deployment paths**. You can start on Shared Cloud as a small clinic, move to AWS Marketplace or on-prem hardware as you grow, or run completely air-gapped from Day 1.

For software subscription pricing and offline `.mblease v2` licensing, see [Pricing and Licensing](./PRICING-AND-LICENSING.md).

---

## Deployment Paths at a Glance

| Path | Best For | Internet Dependency | Hardware Needed | Billing Channel |
| :--- | :--- | :--- | :--- | :--- |
| **1. Shared Rust Cloud** | Clinics, polyclinics, standalone pharmacies & labs | Required (optional Edge Box for LAN continuity) | None | Direct MedBrains invoice |
| **2. AWS Marketplace** | Hospitals & chains with AWS accounts or EDP commitments | Cloud VPC (optional Ward Edge failover) | Optional Edge/Handhelds | Unified AWS bill / Private Offer |
| **3. MedBrains OS** | Self-hosted hospitals, government & air-gapped networks | **Zero (100% offline capable)** | Customer servers or MedBrains Hardware | Direct invoice + `.mblease v2` |
| **4. Turnkey Hardware Appliances** | Plug-and-play hospital IT with zero Linux admin work | **Zero for LAN operations** | Shipped pre-loaded by MedBrains | One-time hardware + software lease |
| **5. Encrypted Cloud PACS** | Multi-site imaging archive & zero-VPN clinician viewing | Required for cloud sync (pairs with On-Prem PACS) | Optional On-Prem PACS cache | INR 2,500/TB/mo (USD 30/TB/mo) |

---

## Path 1: Shared Multi-Tenant Rust Cloud

Shared Cloud powers the **Clinics & Diagnostics** track (starting at INR 499/mo · USD 9/mo).

### Why It Is Fast and Fairly Priced
- **Native Rust backend:** Compiled Rust services use a fraction of the RAM and CPU of JVM or Node.js stacks, keeping page loads fast and hosting overhead low.
- **PostgreSQL 17 Row-Level Security (RLS):** Every tenant-scoped clinical table carries a `tenant_id` enforced at the database engine level via PostgreSQL 17 RLS policies inside every transaction. One clinic can never query or leak another clinic's rows.
- **Zero maintenance:** Security patches, database backups, and TLS certificate renewals run automatically without local IT staff.

---

## Path 2: AWS Marketplace

Built for mid-sized hospitals, tertiary campuses, and multi-campus chains standardizing on AWS.

- **Delivery formats:**
  - **Hardened AMI:** Single-node or active-standby EC2 deployment for 50–500 bed hospitals.
  - **EKS Helm Chart:** Multi-AZ Kubernetes deployment with auto-scaling stateless pods and RDS/Aurora PostgreSQL for 500–10,000 bed chains.
- **Unified AWS billing & EDP drawdown:** Software subscriptions appear directly on your existing AWS monthly invoice and draw down your **AWS Enterprise Discount Program (EDP)** commitment.
- **Private Offers:** For multi-campus chains, multi-year terms, or custom procurement paperwork, our Enterprise team issues an AWS Marketplace Private Offer in **under 2 hours**.

---

## Path 3: MedBrains OS (Self-Hosted & Air-Gapped)

MedBrains OS is a hardened, bare-metal Linux distribution delivered as a signed **ISO** (physical servers) or **OVA** (VMware / Proxmox / KVM).

### Built for Clinical Reliability and Security
- **A/B signed atomic updates:** Updates install into an inactive root partition and verify cryptographic signatures before reboot. If a boot fails, the server rolls back automatically to the previous known-good partition.
- **Zero-reboot OT/ER guardrails:** Clinical maintenance windows prevent surprise reboots while Operation Theatres or Emergency rooms are active.
- **Air-gapped operation:** Runs on a single hospital server or an on-prem Kubernetes cluster with zero outbound internet calls. Licensing is verified locally via TPM 2.0-bound `.mblease v2` files.
- **Encryption at rest:** Full-disk LUKS2 encryption sealed to the server's TPM 2.0 chip.

---

## Path 4: Turnkey MedBrains Hardware Appliances

For hospitals that want plug-and-play on-prem hardware without sourcing servers or configuring Linux, MedBrains ships pre-hardened appliances running MedBrains OS.

| Appliance | Target Capacity | Key Hardware & Clinical Capabilities | Security Controls | Indicative Unit Price |
| :--- | :--- | :--- | :--- | ---: |
| **Clinic / Ward Edge Box** (`hw-edge-node`) | Up to 250 beds or 1 ward wing | Compact fanless LAN hub; 100% LAN continuity if WAN drops; offline CRDT sync; HL7 bridges | TPM 2.0, loopback sync + mTLS proxy, tamper-evident Merkle audit chain | **INR 55,000** (USD 690) |
| **Standalone Pharmacy Appliance** (`hw-pharmacy-box`) | Up to 5,000 bills/day | Dedicated POS + FEFO dispensing server; dual thermal receipt/barcode printer ports | Immutable Schedule H1/NDPS register, offline `.mblease v2`, encrypted backups | **INR 65,000** (USD 790) |
| **Standalone Lab / LIS Appliance** (`hw-lab-box`) | Up to 40 HL7/ASTM analyzers | Direct serial/TCP analyzer connectors; zero cloud dependency for sample & result entry | Isolated analyzer VLAN, signed digital reports, offline `.mblease v2` | **INR 70,000** (USD 850) |
| **MedBrains Core Server** (`hw-enterprise-server`) | 250 – 2,000 beds | Dual Xeon (64–128 cores), 256–512 GB ECC RAM, NVMe RAID-10, dual PSU, 25GbE | TPM 2.0 measured boot, A/B signed MedBrains OS, offline `.mblease v2` | **INR 580,000** (USD 6,900) |
| **Mega-Campus HA Rack Cluster** (`hw-mega-rack`) | 2,000 – 10,000 beds | 3-node high-availability rack cluster, redundant storage fabric, dual 25GbE | Hardware HA failover, TPM 2.0 measured boot, offline `.mblease v2` | **INR 1,850,000** (USD 22,000) |
| **On-Prem PACS Appliance** (`hw-pacs-box`) | 20 – 500 TB RAID-Z2 (40 TB base) | Local high-IOPS DICOM server (Orthanc + OHIF) for instant CT/MRI LAN streaming + optional Cloud PACS cold sync | LUKS2 TPM disk encryption, DICOM TLS, optional CMEK cloud replication | **INR 340,000** (USD 4,100) *(40 TB base)* |
| **MedBrains Clinical Handheld** (`hw-handheld`) | Bedside nursing & phlebotomy | IP65 disinfectant-ready shell, 1D/2D barcode scanner, 8–12 hr hot-swap battery, bedside MAR & vitals | Hardware keystore binding, offline CRDT, zero local PHI persisted at rest | **INR 32,000** (USD 390) |

> **Hybrid resilience:** Many hospitals pair a cloud or core HIS deployment with one **Ward Edge Box** per wing and **Clinical Handhelds** for nurses so bedside care never slows down if the internet link drops.

---

## Path 5: Encrypted Cloud PACS

MedBrains Cloud PACS stores and streams DICOM imaging (X-Ray, USG, CT, MRI) across hospital branches without exposing storage buckets or emailing sensitive scans. It works standalone or paired with an **On-Prem PACS Appliance** for instant local LAN reads plus cloud cold archiving.

### Security Controls
- **Zero-trust ingress:** Modalities and local PACS routers connect exclusively over **TLS 1.3 with mutual TLS (mTLS)** or a dedicated **WireGuard DICOM gateway**.
- **Per-hospital CMEK envelope encryption:** Every hospital's studies are encrypted with its own **Customer-Managed Encryption Key (CMEK)** envelope. Revoking the key renders stored blobs unreadable.
- **Zero public buckets:** Object storage has no public endpoints or unsigned URLs. Every study view, download, or export writes to an immutable audit log.
- **Expiring OHIF share links:** Radiologists, referring doctors, and patients view scans via scoped, time-limited **OHIF browser links** — zero DICOM files or PHI ever travel in email attachments.
- **Tiered lifecycle:** Recent studies stay on hot NVMe for fast streaming; older studies transition automatically to encrypted cold storage for statutory retention.

---

## Opt-In Add-On: Hardened Stalwart Mail

Hospitals can keep their existing email provider (Microsoft 365, Google Workspace, or an on-prem relay) or turn on **Hardened Stalwart Mail** as a strictly opt-in add-on (**INR 1,500/mo · USD 19/mo hosted**, or **INR 0 self-hosted** on MedBrains OS).

### Hardening Baseline
- **Pinned version:** Runs pinned **Stalwart v0.15.5** with deterministic configuration templates.
- **Locked-down management:** The admin API listens strictly on **loopback or private VPN** — never on a public IP.
- **Strict transport & anti-spoofing:** Enforces **TLS 1.3** submission, **DMARC `p=reject`**, **SPF `-all`**, **DKIM** signing, and **MTA-STS**.
- **Zero-PHI notification policy:** MedBrains uses email only to alert staff or patients that a report, bill, or appointment update is ready, with a link to sign in to the encrypted portal. Clinical notes, lab PDFs, and diagnostic images are never placed in email bodies or attachments.

---

## Related Guides

- [Control Plane Overview](./README.md)
- [Pricing and Licensing](./PRICING-AND-LICENSING.md)
- [Modules and Catalogs](./MODULES-AND-CATALOGS.md)
- [Procurement Cart and Approvals](./PROCUREMENT-CART-AND-APPROVALS.md)
