---
title: "Why MedBrains hides database IDs behind opaque hash IDs"
description: "Why hospital URLs should never expose raw database IDs, how MedBrains builds tenant-scoped hash IDs and why expiring session handles self-destruct."
summary: "Hospital software routinely puts raw database numbers or UUIDs straight into browser URLs, screenshots and printed links. MedBrains replaces them with two cryptographic layers: stateless, tenant-scoped hash IDs (HKDF-SHA256, 4-round BLAKE2b-512 Feistel and a 128-bit MAC) for durable records, and RAM-only 192-bit random ephemeral handles that become mathematically useless once a session ends."
date: 2026-12-07
category: technology
seoTitle: "Opaque hash IDs and expiring handles in HMS | MedBrains"
featured: true
tags: ["Security", "Privacy", "Cryptography", "Hospital IT", "Rust", "Open source"]
sources:
  - title: "OWASP. API Security Top 10 (API1:2023 Broken Object Level Authorization)"
    url: "https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/"
  - title: "IETF. RFC 5869, HMAC-based Extract-and-Expand Key Derivation Function (HKDF)"
    url: "https://datatracker.ietf.org/doc/html/rfc5869"
  - title: "IETF. RFC 7693, The BLAKE2 Cryptographic Hash and Message Authentication Code (MAC)"
    url: "https://datatracker.ietf.org/doc/html/rfc7693"
  - title: "NIST. SP 800-57 Part 1 Rev. 5, Recommendation for Key Management"
    url: "https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final"
faq:
  - q: "Why aren't random UUIDs enough for hospital URLs?"
    a: "Random UUIDs stop simple counting, but they are still permanent database primary keys. Once a raw UUID lands in browser history, a support screenshot, a proxy log or a shared link, it stays a permanent correlation key for that patient record across every endpoint."
  - q: "If a hospital rotates its hash ID key, do printed prescription QR codes break?"
    a: "No. Every MedBrains hash ID begins with a key version byte backed by a versioned key ring. New IDs are minted under the active key while retired keys remain available to verify older bookmarks and printed QR codes."
  - q: "Can anyone reconstruct a patient ID from an expired temporary handle?"
    a: "No. Ephemeral handles (tmp_...) are pure 192-bit OS random tokens stored only in RAM with a monotonic expiry and bound to one login session. Once the TTL elapses resolution refuses the handle immediately, logout revokes the session map, and nothing is ever written to disk, so the token cannot be reversed from the database or server keys."
cover:
  src: ./images/why-medbrains-hides-database-ids-behind-hash-ids.png
  alt: "Miniature clay diorama of a clinic where a doctor hands a patient a blue wave token while a hidden clockwork prism below unlocks one folder and a frosted window hides the archive from an outside periscope"
---

Open almost any hospital web application and look at the browser address bar. You will usually see one of two things:

```text
/patients/10482
/patients/550e8400-e29b-41d4-a716-446655440000
```

Both look harmless. Neither belongs in a browser URL, a screenshot, a proxy log or a support ticket.

Sequential integers leak hospital volume to anyone who glances at two URLs a day apart, and they invite trivial enumeration when an endpoint forgets an access check. Random UUIDs fix counting, but they are still **permanent database primary keys**: the same raw identifier sits in browser history, reverse-proxy logs, crash reports and printed URLs for years, tying every request back to the exact row in PostgreSQL.

Authorization always stays the primary defence (in MedBrains, every route enforces scoped permissions and row-level security). Even so, a hospital system should never hand out raw database keys when it can hand out **authenticated, scoped, and expiring tokens** instead.

MedBrains solves this in two layers, each built for a different job.

## Layer 1: Stateless, tenant-scoped hash IDs (`pat_...`, `rx_...`, `lab_...`)

For durable records such as patients, encounters, prescriptions, invoices, lab orders and printed verification QR codes, `medbrains-crypto` encodes every internal 128-bit PostgreSQL UUID through `PublicIdCodec` before it leaves the server, without adding extra database columns or lookup tables:

1. **Per-tenant, per-type 256-bit subkeys.** Using **HKDF-SHA256** (RFC 5869), the server derives an independent 256-bit key for every `(key_version, tenant_id, entity_prefix)` tuple. Twelve distinct entity prefixes (`pat`, `enc`, `adm`, `inv`, `rx`, `lab`, `xm`, `doc`, `usr`, `apt`, `ref`, `clm`) each get their own cryptographic domain.
2. **4-round BLAKE2b-512 Feistel encryption.** The 16-byte UUID passes through a 4-round balanced Feistel permutation over BLAKE2b-512 (RFC 7693), producing a 16-byte opaque ciphertext with an exact 1-to-1 bijection.
3. **128-bit keyed MAC checked in constant time.** A 16-byte keyed BLAKE2b-512 MAC authenticates the version byte, tenant ID, entity prefix and ciphertext together.
4. **Compact URL-safe output.** `[version || ciphertext || mac]` is encoded with URL-safe base64 and prefixed by entity type, such as `pat_7kQ9...` or `rx_3mP2...`.

What that prevents before a SQL query even runs:

- **Cross-type confusion:** pasting a patient hash ID (`pat_...`) into an invoice or lab endpoint fails decoding immediately.
- **Cross-hospital replay:** a valid hash ID from Hospital A fails authentication on Hospital B because the subkey and MAC are bound to `tenant_id`.
- **Tampering and guessing:** flipping a single bit fails the constant-time MAC check.
- **Rotation pain:** because every token starts with a version byte, `PublicIdKeyRing` rotates keys with zero downtime while keeping older bookmarks and printed prescription QR codes readable.

And because the subkeys are 256-bit, the key derivation maintains 128-bit post-quantum Grover resistance alongside the rest of MedBrains's post-quantum baseline.

## Layer 2: Non-invertible ephemeral handles (`tmp_pat_...`) that self-destruct

A stateless hash ID is still mathematically reversible by the server that holds the key. That is a feature for a printed lab report QR code, because it needs to decode next month.

It is **not** what you want for live interactive workflows: ward-round patient lookups, temporary search results, one-time clinical signing challenges, or short-lived screen links that get photographed or left in a shared browser tab.

For those workflows, we built `EphemeralHandleStore` inside `medbrains-fastdb` with a deliberately stricter rule: **once a handle expires, it must be impossible to reconstruct what it pointed to.**

- **Pure 192-bit OS randomness.** Every handle (`tmp_<kind>_<32_url_safe_chars>`) is drawn straight from the operating system CSPRNG (`getrandom`). There is zero mathematical relationship between the token and the underlying PostgreSQL UUID.
- **RAM-only storage.** The mapping lives strictly inside a bounded in-memory hash table (`TempStore`) and is never written to PostgreSQL or disk.
- **Triple-bound resolution.** Resolving a handle requires an exact match on `(tenant_id, session_id, expected_kind)` before its monotonic TTL expires. A handle copied from one clinician's session will not resolve in another session.
- **Unusable on expiry, wiped on logout or restart.** Once the monotonic TTL elapses, resolution rejects the handle immediately and removes the entry on next access (with `revoke_session` wiping the entire session map on logout, and bounded eviction reclaiming expired entries under pressure). Because mappings live strictly in RAM and never touch PostgreSQL or disk, an attacker who steals the database backup and every server key cannot reverse a `tmp_pat_...` handle. It is just 192 bits of random noise.

## Choosing the right ID for the job

| Surface | Identifier | Reversible after expiry? | Why |
|---|---|---|---|
| Printed prescription / lab QR, durable bookmarks | **Hash ID** (`pat_`, `rx_`, `lab_`) | Only by the hospital server with its versioned key ring | Needs to verify cleanly across restarts and key rotations without storing a lookup table |
| Live session views, search results, passkey signing challenges | **Ephemeral handle** (`tmp_pat_`, `tmp_sig_`) | **Never** (information-theoretically useless after TTL/logout) | Prevents leaked screenshots, shared tabs and old logs from acting as permanent patient pointers |
| PostgreSQL foreign keys & RLS joins | **Internal UUID** | Internal only, never exposed to browsers | Fast indexed joins and strict database integrity |

## What is built, and what is left

As with all our engineering posts, we state the exact boundary of what is finished today:

- **Merged and tested on `main`:** `PublicIdCodec` and `PublicIdKeyRing` in `medbrains-crypto` (HKDF-SHA256 + 4-round BLAKE2b-512 Feistel + 128-bit constant-time MAC across all 12 entity prefixes), plus `TempStore` and `EphemeralHandleStore` in `medbrains-fastdb` (192-bit CSPRNG RAM-only session-bound handles with monotonic expiry and logout revocation).
- **In progress:** Rolling opaque hash IDs across remaining legacy API routes and wiring `EphemeralHandleStore` into the passkey clinical signing and live patient-search middle layer.

Good hospital privacy is built out of small, quiet invariants that hold even when a screen is photographed or a URL is pasted into the wrong chat. Hiding database IDs and making temporary handles self-destruct is one of them.
