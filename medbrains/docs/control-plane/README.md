# MedBrains Control Plane

MedBrains Control Plane is the public portal where clinics, diagnostic centers, and hospital chains size, price, configure, test, and deploy MedBrains without waiting on a sales cycle.

It handles everything from first discovery to a 14-day free trial (INR 0 / USD 0 due today) to live hospital operations — including cloud clusters, AWS Marketplace offers, self-hosted MedBrains OS, turnkey hardware appliances, and offline post-quantum licenses.

## Why Control Plane Is Separate from Your Hospital HIS

Control Plane runs as a standalone application outside any hospital's clinical system:

- **Zero PHI boundary:** Control Plane stores accounts, organizations, quotes, hardware orders, and signed licenses. Patient records never touch it.
- **No login required to start:** Any hospital IT lead, doctor, or CFO can configure bricks, check napkin-math pricing, size hardware, and verify offline `.mblease v2` files before creating an account.
- **Multi-campus fleet view:** A hospital group can manage 1 clinic or 250 campuses from one organization account.

## Two Clear Tracks

MedBrains separates outpatient clinics from inpatient hospitals so small practices never pay for enterprise overhead, and large hospital chains get predictable volume pricing.

| Feature | Clinics & Diagnostics | Hospitals & Chains |
| :--- | :--- | :--- |
| **Best for** | Solo clinics, polyclinics, standalone pharmacies, diagnostic labs (0 inpatient beds) | Nursing homes, multi-specialty hospitals, tertiary campuses (10 to 10,000 beds/campus, up to 250 campuses) |
| **Starting price** | INR 499/mo (USD 9/mo) for Front-Desk Only; INR 1,000/mo (USD 19/mo) for Clinic Foundation | INR 8,000/mo (USD 99/mo) Growth base or INR 25,000/mo (USD 299/mo) Enterprise base + progressive per-bed bands |
| **Default hosting** | Shared multi-tenant Rust Cloud (PostgreSQL 17 RLS) | Dedicated Cloud, AWS Marketplace (AMI / EKS), MedBrains OS (on-prem / air-gapped), or Turnkey Hardware |
| **14-day free trial** | INR 0 / USD 0 due today; instant auto-approval | INR 0 / USD 0 due today; instant cloud trial or architect-verified hardware dispatch |
| **Offline capability** | Optional Clinic Edge Box for LAN continuity | Ward Edge failover nodes, on-prem Core Servers, and offline `.mblease v2` licensing |
| **Support SLA** | Standard Clinical SLA (99.5%) | Clinical Priority (99.95%, 24x7 hotline <15 min) or Mission-Critical Enterprise (99.99%, Dedicated Architect <5 min) |

## Documentation Map

Use these four guides to plan your rollout, review pricing with finance, or validate security with hospital IT:

| Guide | What It Covers | Best Audience |
| :--- | :--- | :--- |
| [Pricing and Licensing](./PRICING-AND-LICENSING.md) | Napkin-math pricing for clinics and hospitals, progressive bed bands, concrete cost examples (50 to 10,000 beds), metered add-ons, SLA tiers, and offline `.mblease v2` post-quantum licensing. | Founders, CFOs, Procurement |
| [Modules and Catalogs](./MODULES-AND-CATALOGS.md) | All 13 MedBrains bricks, dependencies (`registration` works standalone), compute footprint, per-brick configurable settings, and the 3 catalog setup choices (Starter, CSV, or Set Up Later). | Medical Directors, Department Heads, Clinical Ops |
| [Deployment and Hardware](./DEPLOYMENT-AND-HARDWARE.md) | All 5 deployment paths (Shared Rust Cloud, AWS Marketplace, MedBrains OS, Turnkey Hardware Appliances, Encrypted Cloud PACS) plus Opt-in Hardened Stalwart Mail security controls. | CIOs, Hospital IT, Biomedical & InfoSec Teams |
| [Procurement Cart and Approvals](./PROCUREMENT-CART-AND-APPROVALS.md) | The 5-step guided setup flow, guest cart carry-over into sign-up, 3-stage approval workflow (Admin -> CFO -> MedBrains Dispatch), AI Setup Helper, and Human Onboarding Team contacts. | Hospital Admins, IT Leads, Finance Approvers |

## Typical Path to Go-Live

### For Clinics and Diagnostics (Under 10 Minutes)
1. Pick your bricks in the [5-step guided setup](./PROCUREMENT-CART-AND-APPROVALS.md) — start with `registration` alone or the 5-brick Clinic Foundation.
2. Choose **Verified Starter Catalogs** (WHO INN drugs, LOINC lab tests) or **Set Up Later Inside App**.
3. Create your account to claim your guest cart and launch immediately on Shared Rust Cloud with a 14-day free trial.

### For Hospitals and Multi-Campus Chains
1. Enter your campus count, bed count, bricks, and hosting preference to generate a live napkin-math quote in [Pricing and Licensing](./PRICING-AND-LICENSING.md).
2. Add optional turnkey servers, ward edge nodes, handhelds, or PACS storage from [Deployment and Hardware](./DEPLOYMENT-AND-HARDWARE.md).
3. Send the saved cart link for 1-click CFO / Medical Director sign-off, then coordinate AWS Private Offers, MedBrains OS images, or hardware dispatch with our onboarding architects.
