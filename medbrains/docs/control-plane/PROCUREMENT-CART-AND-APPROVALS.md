# Procurement Cart and Approvals

Hospital purchases involve clinical leads, IT architects, and finance approvers. MedBrains Control Plane lets you configure your exact setup, lock in a transparent quote, and collect internal sign-off **before** creating an account or paying anything.

Every deployment starts with a **14-day free trial (INR 0 / USD 0 due today)**.

---

## The 5-Step Guided Setup Flow

Anyone can walk through all 5 steps in guest mode with live napkin-math pricing visible on every screen.

| Step | Screen Name | What You Configure |
| :---: | :--- | :--- |
| **1** | **Facility & Address** | Facility or hospital name, facility type, street/city/state/postal/country, primary contact (name, role, phone, email), optional tax ID, and a separate shipping address if hardware ships to a different site. |
| **2** | **Scale** | Track (**Clinics & Diagnostics** vs **Hospitals & Chains**), campus count (1–250), beds per campus (0–10,000), staff seats, billing cycle (Monthly or Annual `-15%`), and currency (**INR** or **USD**). |
| **3** | **Bricks & Per-Brick Configs** | Select any combination of the 13 bricks (from `registration` alone up to full hospital suite), customize per-brick settings (UHID prefix, FEFO expiry block, room-rent cutoff, etc.), and pick a catalog option per brick (**Verified Starter Catalog**, **Upload Hospital CSV**, or **Set Up Later Inside App**). |
| **4** | **Hosting & Hardware Cart** | Choose your deployment channel (Shared Cloud, AWS Marketplace, MedBrains OS, or Turnkey Hardware), add optional Encrypted Cloud PACS TB or Opt-in Hardened Stalwart Mail, and set quantities for turnkey servers, ward edge boxes, PACS boxes, or handhelds. |
| **5** | **Cart, Approval & Finish Sign-Up** | Review the full itemized cart (monthly recurring, discounts, one-time hardware, and INR 0 / USD 0 due today), optionally send for 1-click CFO / Medical Director sign-off, and create your Control Plane account to launch. |

---

## Guest Cart Carry-Over (Zero Lost Work)

You never have to re-enter your setup after signing up:

1. **Server-persisted guest cart:** Saving Step 5 (or clicking **Save & Share Quote**) stores the full configuration in Control Plane under a unique cart ID (for example, `cart-a1b2c3d4e5f6`).
2. **Shareable quote link:** You can email or message that cart link to your CFO, Medical Director, or IT team so they see the exact itemized pricing, brick settings, and hardware quantities — no login required to review.
3. **Automatic claim at sign-up:** When you create your Control Plane account (Argon2id password hashing + HttpOnly session cookie) or sign in to an existing organization, Control Plane attaches your saved guest cart (`org_id`) automatically. Every facility field, brick config, catalog choice, hardware item, and approval timestamp carries over intact.

---

## 3-Stage Approval Workflow

Hospital procurement moves cleanly through three transparent states without long email chains:

```mermaid
flowchart LR
    S1["1. Admin Cart (draft)"] -->|"Send to CFO / Director"| S2["2. Optional 1-Click CFO / Medical Director Sign-Off"]
    S1 -->|"Skip (Self-Approved)"| Check{"Hardware or 500+ Beds?"}
    S2 -->|"1-Click Approve"| Check
    Check -->|"No (Pure Cloud Trial)"| Done["Approved — Launch Immediately"]
    Check -->|"Yes"| S3["3. MedBrains Dispatch Approval"]
    S3 -->|"Specs & Shipping Verified"| Done
```

### Stage Details

| Stage | Status Code | Who Acts | What Happens |
| :--- | :--- | :--- | :--- |
| **Stage 1: Admin Cart** | `draft` | Clinic Owner, Hospital Admin, or IT Lead | Builds the 5-step configuration, verifies live napkin-math pricing, and saves the cart. |
| **Stage 2: Optional 1-Click Internal Sign-Off** | `pending_internal_approval` | CFO or Medical Director | Optional. Enter an internal approver's email to generate a 1-click approval link. If the buyer already has authority, check **Skip internal approval** to move straight to Stage 3. |
| **Stage 3: MedBrains Dispatch Approval** | `pending_medbrains_review` -> `approved` | Automated (Cloud) or MedBrains Architects (Hardware / 500+ Beds) | **Pure cloud trials (<500 beds, no hardware):** Auto-approved instantly so you can start your 14-day trial immediately.<br>**Hardware orders or 500+ bed deployments:** Reviewed by our Infrastructure & Enterprise team to confirm rack/power specs, shipping logistics, AWS Marketplace Private Offer, or `.mblease v2` TPM 2.0 binding before dispatch. |

---

## AI Setup Helper

Unsure which bricks or servers fit your hospital? Open the **AI Setup Helper** rail inside Control Plane and describe your facility in plain English.

### Example Prompts
- *"Front desk registration only for a small clinic"* -> Selects Shared Cloud, `registration` only, INR 499/mo, 0 hardware.
- *"Polyclinic with OPD, pharmacy, and lab for 8 staff"* -> Selects Clinic Foundation, INR 1,000/mo, WHO INN + LOINC starter catalogs.
- *"120-bed multi-specialty hospital with ER and on-prem failover"* -> Selects Hospital Growth, MedBrains OS, 7 inpatient bricks, and 1 Ward Edge Box.
- *"1,500-bed 3-campus chain on AWS with PACS and OT"* -> Selects Hospital Enterprise, AWS Marketplace EKS, 12 bricks, 2 Core Servers, and 4 Ward Edge Boxes.

### Why Hospital IT Can Trust It
- **Deterministic recommendations:** The AI Setup Helper maps clinical rules directly to the live Control Plane brick catalog and pricing engine — it never invents SKUs, discounts, or hardware specs.
- **1-click apply:** Clicking **Apply Recommendation** fills the 5-step wizard with the suggested track, bricks, catalog advice, and hardware quantities. You can still edit any item before saving your cart.

---

## Human Onboarding and Architecture Team

Need a real engineer or clinical specialist? You can email our team directly or request a live callback from the Control Plane Help rail.

| Contact | Role | Specialty | Email | Response Target |
| :--- | :--- | :--- | :--- | :--- |
| **Priya Nair** | Clinical Onboarding Lead | Clinic Go-Live, Pharmacy/Lab Catalogs & NABH | `onboarding@medbrains.in` | Responds in **< 15 min** |
| **Karthik Rao** | Infrastructure & Hardware Architect | On-Prem Core Servers, MedBrains OS, PACS & Air-Gap | `infra@medbrains.in` | **24x7 Priority Hospital Line** |
| **Ananya Verma** | Enterprise & AWS Marketplace Lead | 1,000–10,000 Bed Chains, AWS EDP & CFO Approvals | `enterprise@medbrains.in` | **Private Offers < 2 hrs** |

---

## Related Guides

- [Control Plane Overview](./README.md)
- [Pricing and Licensing](./PRICING-AND-LICENSING.md)
- [Modules and Catalogs](./MODULES-AND-CATALOGS.md)
- [Deployment and Hardware](./DEPLOYMENT-AND-HARDWARE.md)
