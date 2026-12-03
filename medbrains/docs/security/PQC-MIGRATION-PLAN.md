# Post-quantum migration plan, phase 1: inventory and plan

Jira MB-246, refs #6289. Written 2026-12-03 against `main` at v3.35.7. Read-only research: this file
changes no code. Decision: `docs/decisions/2026-12-03-post-quantum-plan.md`.

**Threat.** A large quantum computer breaks X25519, ECDH, ECDSA, Ed25519 and RSA. It does not
meaningfully break AES-256, SHA-256/384 or Argon2id. Two attacks matter:

- **Harvest now, decrypt later (HNDL):** traffic or files recorded today are opened later. This
  needs the confidentiality fix now.
- **Forgery later:** once Ed25519 falls, anyone can forge a signature under an old public key.
  Signatures that must stay checkable for decades (medico-legal records, the update root of trust)
  need a post-quantum signature added while the classical key is still trustworthy.

Lifetimes in the table are judgement, not legal advice. Medico-legal and death or birth records
are kept indefinitely; ordinary clinical records for years; access tokens for minutes.

## 1. Cryptographic bill of materials (CBOM)

Versions are from `Cargo.lock`, gradle lockfiles and the workflows at the commit above. "PQ" says
whether a post-quantum (hybrid) algorithm is in use today.

| # | Where (file:line) | Library + version | Algorithm | Purpose | Data lifetime | Controlled by | PQ today |
|---|---|---|---|---|---|---|---|
| C1 | `crates/medbrains-proxy/src/front/tls.rs:38`, `crates/medbrains-proxy/Cargo.toml:32` | rustls 0.23.46 + aws-lc-rs 1.18.2, `prefer-post-quantum` | TLS 1.3/1.2; X25519MLKEM768 first, then X25519, P-256, P-384 | HTTPS front of the OS and the standalone Pingora proxy | decades (PHI in transit) | us | **yes** (MB-113) |
| C2 | `crates/medbrains-proxy` (Pingora 0.9.1 `pingora-rustls`) | pingora-rustls pins `ring` 0.17.14 | (ring has no ML-KEM) | Pingora's own TLS helpers; we install aws-lc-rs as process default first | as C1 | us / upstream | yes via our provider; regression risk |
| C3 | `Cargo.toml:271` reqwest 0.13.5 `rustls`; `aws-smithy-http-client` 1.5.1 | rustls 0.23.46 + aws-lc-rs | X25519MLKEM768 offered first, falls back | All outbound HTTPS: ABDM, NHCX, payment providers, S3, SES, AI, mail | decades (PHI) | us (client), far side decides | yes where the far side supports it |
| C4 | `Cargo.toml:213` sqlx `tls-rustls` -> `tls-rustls-ring` (`vendor/sqlx-0.8.6/Cargo.toml:465`) | rustls + **ring** | X25519 / P-256 | App to PostgreSQL when the database is on another host | decades | us | **no** |
| C5 | `crates/medbrains-edge` iroh 1.4.2 / noq-proto 1.4.0 | rustls + **ring** (QUIC) | X25519, Ed25519 node keys | Device-to-edge and device-to-device sync (optional `iroh` feature) | decades (PHI) | us | **no** |
| C6 | `apps/edge/src/main.rs:131` | tokio-tungstenite 0.24 `accept_async` on raw TCP | **none** | Edge sync server on `0.0.0.0:7811` (doc comment says WSS) | decades | us | **no TLS at all** |
| C7 | `deploy/onprem/Caddyfile`, `deploy/standalone/move-host.sh:24`, `infra/terraform/envs/medbrains-in/main.tf:4` | Caddy (version not pinned) | Go crypto/tls; X25519MLKEM768 default from Caddy 2.10 | Windows / no-DNS LAN fronts; old-name redirect on the company host | decades | us | yes if Caddy >= 2.10 and no `curves` set |
| C8 | `infra/terraform/modules/website/main.tf:204` | CloudFront, `TLSv1.2_2021` | X25519MLKEM768 offered to TLS 1.3 viewers | Public website (no PHI) | short | AWS | yes (AWS default) |
| C9 | `apps/ios/Packages/*/Package.swift` (iOS 17 floor); `SPKIPinning.swift:9` | URLSession | X25519MLKEM768 automatic on iOS 26+ only | Native iOS apps to the server | decades | Apple / us (min OS) | iOS 26+ only |
| C10 | `apps/android/gradle/libs.versions.toml:14` OkHttp 5.5.1, minSdk 28 | platform Conscrypt / BoringSSL | X25519MLKEM768 default from Conscrypt 2.7 | Native Android apps | decades | Google / device | depends on device |
| C11 | `crates/medbrains-signing/src/signing.rs:13,85`; table `signed_records` (`0110_core.sql:945`), `doctor_signature_credentials.algorithm` default `'Ed25519'` (`0080_clinical.sql:1307`) | ed25519-dalek 3.0.0, sha2 | Ed25519 over SHA-256 of canonical JSON | Signed clinical records (prescriptions, MLC, death and birth certificates, discharge, consent, 17 more types per `1418_sign_every_record.sql`); verify QR via `signature_verify_links` (`1406`) | **decades / indefinite** | us | **no; `signed_records` has no algorithm column** |
| C12 | `crates/medbrains-documents/src/signature_own.rs:58-62`; `crates/medbrains-crypto/src/aead.rs` | aes-gcm 0.11, hkdf 0.13 (HKDF-SHA256), envelope `MBE1` | AES-256-GCM | Seals each signer's Ed25519 private key and local secrets/QR tokens | as long as the key | us | n/a (symmetric, already PQ-safe) |
| C13 | `crates/medbrains-os-update/src/manifest.rs:9,156` | ed25519-dalek 3.0.0 | Ed25519, `<key id> <sig>` lines, threshold of distinct keys, max 4 sigs, 16 KiB | OS update bundle signatures (A/B updates) | **years: the root of trust on every box** | us | **no** |
| C14 | `.github/workflows/release.yml:613,773` | cosign (keyless, Fulcio + Rekor), `attest-build-provenance` | ECDSA P-256 | Container image, `SHA256SUMS.sigstore.json`, provenance | years | Sigstore / GitHub | no (upstream) |
| C15 | `.github/workflows/release.yml:504` (`OS_SB_KEY`, `OS_PCR_KEY`) | mkosi / systemd-measure / sbsign | RSA (UEFI Secure Boot requires RSA-2048) | Secure Boot signature, signed PCR policy | years | firmware / us | no (firmware constraint) |
| C16 | `apps/desktop/src-tauri/tauri.conf.json:68` | Tauri updater (minisign) | Ed25519 | Desktop app update signatures | years | us | no (no PQ in minisign) |
| C17 | `release.yml:227` apksigner; Apple distribution signing | platform | RSA / ECDSA | Mobile app signing | years | Google / Apple | no (platform) |
| C18 | `crates/medbrains-core/src/jwt_signer/local_ed25519.rs:10`; `server-core/src/middleware/auth.rs:224,249`; `step_up.rs:125`; `routes/portal.rs:85` | jsonwebtoken 10.4.0 (aws-lc-rs), ed25519-dalek | EdDSA (Ed25519) JWT, behind the `JwtSigner` trait (`alg()`, `kid`) | Session, step-up and portal tokens | minutes to hours | us | no (low risk) |
| C19 | `crates/medbrains-offline-core/src/jwt_verify.rs:95`; `crates/medbrains-device-pairing/src/binding_token.rs:14` | ed25519-dalek | Ed25519 | Offline grants on devices; device binding tokens | days to months | us | no |
| C20 | `apps/ios/.../BindingRedeem.swift:80`; `apps/android/kit/.../BindingApi.kt:126` | Secure Enclave / Android Keystore | ECDSA P-256 (hardware key) | Device binding proof | device life | Apple / Google hardware | no (hardware) |
| C21 | `crates/medbrains-crypto/src/fidelius.rs` | openssl 0.10.82 (vendored) | ECDH on Curve25519 (Weierstrass form) + HKDF-SHA256 + AES-256-GCM | ABDM health-information exchange payloads | decades (PHI) | **NHA (ABDM spec)** | no; cannot change |
| C22 | `crates/medbrains-crypto/src/abha.rs:4` | openssl | RSA-OAEP with SHA-1 | ABHA V3 field encryption (Aadhaar, mobile, OTP) | years | **NHA** | no; cannot change |
| C23 | `crates/medbrains-crypto/src/jwe.rs`, `jws.rs` | josekit 0.8.7, openssl | RSA-OAEP-256 + A256GCM; RS256/RS512 | NHCX claim messages; ABDM/HCX gateway tokens | years (claims) | **NHA / HCX** | no; cannot change |
| C24 | `crates/medbrains-crypto/src/beckn.rs:28` | ed25519-dalek, blake2b | Ed25519 | UHI request signatures | per request | **NHA (UHI)** | no; cannot change |
| C25 | `crates/medbrains-sso-login/src/lib.rs:751` | jsonwebtoken | RS256 / ES256 | Verifying hospital SSO IdP tokens | minutes | hospital IdP | no (external) |
| C26 | `deploy/standalone/medbrains-pg-backup:144`, `medbrains-tenant-export:142`, `backup-key.sh` | age v1.3.2 (pinned) | **mlkem768x25519** hybrid; classic `age1` still accepted with a warning | Database backups and tenant exports leaving the machine | **decades** | us | **yes** for new installs |
| C27 | `os/mkosi.extra/etc/crypttab`, `os/.../repart/tpm/30-data.conf` | LUKS2 + TPM2 (systemd) | AES-XTS; TPM seal; recovery key | Data partition at rest | decades | us | yes for data (symmetric); TPM seal is local only |
| C28 | `deploy/cloud-image/bake.sh:87`; `deploy/standalone/attach-provision-db.sh:78` | OpenSSH (distro); AWS SSM | mlkem768x25519-sha256 default from OpenSSH 10.0; SSM unknown | Admin access to cloud hosts | short | us / AWS | SSH yes on Debian 13; SSM unknown |
| C29 | `deploy/standalone/install-spicedb.sh:83,132` | SpiceDB gRPC, preshared key | plaintext on loopback | Authorisation engine | n/a (no network) | us | n/a |
| C30 | Argon2id (`crates/medbrains-auth`, 9 crates); TOTP `totp-rs` 5.7.2 (HMAC-SHA1); webhook HMAC (`hmac` 0.13); audit chain SHA-256; `getrandom` 0.3/0.4 | RustCrypto | hashes, MACs, KDFs, OS RNG | Passwords, MFA, webhooks, tamper-evident audit | various | us | **not quantum-relevant** (Grover only halves strength) |
| C31 | `apps/web/src/lib/error-tracking-scrub.ts:78`, `grn-scan-logic.ts:201` | WebCrypto | SHA-256 digest | Scrub hashing, file fingerprints | n/a | browser | not relevant |

Not found: WebAuthn server code, server-side backup sealing in the OS image (not built yet).

## 2. What the outside world supports (checked 2026-12-03)

V = read on the primary page; J = judgement or a secondary source.

| Fact | Source | |
|---|---|---|
| FIPS 203 (ML-KEM), 204 (ML-DSA), 205 (SLH-DSA) final 2024-08-13; SP 800-208 (LMS/XMSS) final 2020 | https://csrc.nist.gov/pubs/fips/203/final, https://csrc.nist.gov/pubs/sp/800/208/final | V |
| NIST IR 8547 final 2026-10-27: RSA, ECDSA, EdDSA, ECDH deprecated after 2030, disallowed after 2035 | https://nvlpubs.nist.gov/nistpubs/ir/2026/NIST.IR.8547.pdf | V |
| CNSA 2.0: ML-KEM-1024, ML-DSA-87, LMS/XMSS for firmware; software/firmware signing exclusive by 2030, web/cloud by 2033 | https://media.defense.gov/2022/Sep/07/2003071836/-1/-1/0/CSI_CNSA_2.0_FAQ_.PDF (blocked to our fetcher; dates from secondary sources) | J |
| X25519MLKEM768 is RFC 10024 (codepoint 0x11EC); composite ML-DSA is RFC 10073; ML-DSA in JOSE/COSE is RFC 9964; HPKE-PQ still a draft | https://datatracker.ietf.org/doc/draft-ietf-tls-ecdhe-mlkem/, https://datatracker.ietf.org/doc/draft-ietf-lamps-pq-composite-sigs/, https://datatracker.ietf.org/doc/draft-ietf-cose-dilithium/ | V |
| rustls: `prefer-post-quantum` default since 0.23.27; aws-lc-rs provider has X25519MLKEM768; **ring provider has none** | https://docs.rs/crate/rustls/latest/features, https://docs.rs/rustls/latest/rustls/crypto/ring/kx_group/index.html | V |
| Pingora backends: OpenSSL, BoringSSL (PQ always on in `boring` 5), rustls (experimental, **pins ring**) | https://github.com/cloudflare/pingora, https://raw.githubusercontent.com/cloudflare/pingora/main/pingora-rustls/Cargo.toml | V |
| Browsers: Chrome 131+, Firefox 132+, Safari 26+ offer X25519MLKEM768 | https://developers.cloudflare.com/ssl/post-quantum-cryptography/pqc-support/, https://firefox-admin-docs.mozilla.org/reference/policies/postquantumkeyagreementenabled/ | V (Chrome J) |
| Apple OS 26: TLS advertises X25519MLKEM768 automatically; CryptoKit `MLDSA65`, `XWingMLKEM768X25519` from 26.0 | https://support.apple.com/en-us/122756, https://developer.apple.com/documentation/cryptokit/mldsa65 | V |
| Android: Conscrypt 2.7 uses X25519MLKEM768 by default; Android 17 Keystore adds ML-DSA; OkHttp inherits the platform | https://github.com/google/conscrypt/releases, https://blog.google/security/security-for-the-quantum-era-implementing-post-quantum-cryptography-in-android/ | V (which Android ships it: J) |
| age 1.3 added `age1pq1` hybrid; 1.4 makes PQ the default; rage 0.13 supports it | https://github.com/FiloSottile/age/releases, https://github.com/str4d/rage/releases | V |
| RustCrypto `ml-dsa` 0.1.2 / `ml-kem` 0.3.4: "never been independently audited"; libcrux ML-DSA/ML-KEM formally verified but pre-0.1 | https://github.com/RustCrypto/KEMs/tree/master/ml-kem, https://github.com/cryspen/libcrux | V |
| aws-lc-rs 1.19: ML-KEM stable; FIPS cert #4816; ML-DSA API stability not confirmed | https://docs.rs/aws-lc-rs/latest/aws_lc_rs/ | V / J |
| Caddy 2.10 offers x25519mlkem768 by default (Go 1.24 default) | https://github.com/caddyserver/caddy/releases/tag/v2.10.0, https://go.dev/doc/go1.24 | V |
| CloudFront offers hybrid PQ to TLS 1.3 viewers under every policy; ALB needs a `-PQ-` policy (CLI/Terraform default is not PQ) | https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/secure-connections-supported-viewer-protocols-ciphers.html, https://docs.aws.amazon.com/elasticloadbalancing/latest/application/describe-ssl-policies.html | V |
| S3, KMS, ACM, Secrets Manager endpoints: hybrid PQ. SES and SSM: no PQ statement found | https://aws.amazon.com/security/post-quantum-cryptography/ | V (SES/SSM: J) |
| OpenSSH 10.0 defaults to mlkem768x25519-sha256 | https://www.openssh.org/releasenotes.html | V |
| PostgreSQL `ssl_groups` defaults to `X25519:prime256v1`, no PQ, must be set | https://www.postgresql.org/docs/current/runtime-config-connection.html | V |
| Sigstore/cosign: ML-DSA in the spec, not shipped stable; TUF and minisign: no PQ | https://blog.sigstore.dev/post-quantum-2025/ | J |
| ABDM Fidelius: ECDH on Curve25519 (uncompressed Weierstrass point), HKDF, AES-256-GCM | https://kiranma72.github.io/abdm-docs/3-milestone2/encryption-decryption/implementation-guidelines (mirror, not nha.gov.in) | J |

## 3. Plan

Order: HNDL risk times data lifetime. Every slice is one PR of at most 400 lines.

### P1. Every TLS endpoint we run offers and prefers X25519MLKEM768 (confidentiality, now)

Owner rule (2026-12-03): every TLS endpoint we run, reverse proxies included, offers the hybrid
and prefers it; classical stays only as the fallback.

| Endpoint | Today | Change | Verify | Effort |
|---|---|---|---|---|
| **Pingora front + standalone proxy (C1, C2)** | hybrid first, unit-tested in `src/front/tls_tests.rs` | **Slice 1.1 (first):** a live probe in `os/tests/` and the standalone smoke test that dials the running front with `openssl s_client -tls1_3 -groups X25519MLKEM768` and fails unless it connects; and `scripts/check_pq_tls.py` (`make check-pq-tls`, in `check-all`) that fails if any of our crates calls `rustls::crypto::ring::`, builds a `ServerConfig`/`ClientConfig` without the aws-lc-rs provider, or drops `prefer-post-quantum` | probe output shows the hybrid group; the check has a self-test | S |
| Caddy leftovers (C7) | Windows/LAN Caddyfile, the company host's old-name redirect, `move-host.sh` | Slice 1.2: state "Caddy 2.10 or later" in the Caddyfile and README, refuse older in `move-host.sh` (`caddy version`), forbid a `curves` line; move the company host's redirect into `medbrains-proxy` and retire that Caddy | same probe against each host | S |
| Third-party proxy in attach mode (`ATTACH_REUSE_TLS`) | whatever the hospital runs | Slice 1.2: `attach-preflight.sh` probes the existing front and warns if it does not negotiate the hybrid | probe | S |
| PostgreSQL client (C4) | ring | Slice 1.3: sqlx feature `tls-rustls-aws-lc-rs` (one line, vendored sqlx has it); where we run PostgreSQL 18+ with TLS, set `ssl_groups = 'X25519MLKEM768:X25519:prime256v1'` | a test that connects with `sslmode=require` and logs the group | S |
| Edge sync (C6) | **plaintext WebSocket on all interfaces** | Slice 1.4: TLS on the edge listener with rustls + aws-lc-rs, or bind loopback behind the front; this is a confidentiality bug today, not only a PQ gap | probe; a test that a plain `ws://` dial is refused | M |
| iroh QUIC (C5) | ring | Slice 1.5: ask upstream for a provider choice, or pin a fork with aws-lc-rs; until then keep the feature off in production builds | QUIC handshake test asserting the group | M, upstream |
| Outbound clients (C3) | hybrid offered | Slice 1.6: a test that builds the shared reqwest client and asserts the hybrid is first; log the negotiated group per host once a day so we can see which partners (ABDM, payment providers, SES) are still classical | log line | S |
| iOS (C9) | hybrid on iOS 26+ | none in code; owner decision on raising the floor. Add a launch log of OS version share | `nscurl --tls-diagnostics` on macOS 26 | S |
| Android (C10) | device-dependent | Slice 1.7: install Conscrypt 2.7+ as the first security provider in `kit`, so devices from minSdk 28 get the hybrid | instrumented test against a test server that accepts only the hybrid | M |
| Website (C8) | AWS offers hybrid | nothing to change (`TLSv1.2_2021` allows TLS 1.3, where the hybrid is offered); for any future ALB, Terraform must name a `-PQ-` policy, checked by `check-pq-tls` | `openssl s_client` | S |
| SSH / SSM (C28) | SSH hybrid on Debian 13; SSM unknown | `bake.sh` writes `KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512,curve25519-sha256` and the seal check asserts it; SSM: prefer SSH over a PQ path until AWS states SSM support | `ssh -vv` shows the kex | S |

**CI so nothing regresses:** `check-pq-tls` (static, every PR) plus the live probe in the OS image
test and the standalone smoke test (release). Probe command, for the runbook:
`openssl s_client -connect HOST:443 -tls1_3 -groups X25519MLKEM768 </dev/null` must connect
(OpenSSL 3.5+); `curl --curves X25519MLKEM768 -sv https://HOST/` the same.

### P2. Backups (confidentiality, decades)

New installs already seal with `age -pq` (decision 2026-11-28). Remaining: Slice 2.1, a release
after which a classic `age1` recipient is refused (not only warned) by `medbrains-pg-backup` and
`medbrains-tenant-export`, with the rotation steps already in the admin guide; Slice 2.2, the OS
appliance backup path, when it is built, uses the same `mlkem768x25519` recipients (rage 0.13 if in
Rust). Old backups stay openable with their old identity. Effort S. Test: a fixture sealed to each
recipient type; the refusal path.

### P3. Long-lived signatures: hybrid Ed25519 + ML-DSA

**Urgent, because these are being made today with classical keys only.**

- **3a. OS update root of trust (C13).** A box trusts only keys already on it. To move a fleet to
  a PQ key, an update signed by today's Ed25519 key must enrol it while Ed25519 is still sound.
  Change: the signature file already holds `<key id> <base64 sig>` lines with a threshold of
  distinct keys, and an ML-DSA-65 signature (3,309 bytes, about 4.4 KB base64) fits the 16 KiB
  limit. Slices: 3a.1 the verifier accepts typed key ids (`ed25519:`, `mldsa65:`) and a per-key
  algorithm, and a policy "at least one of each" (M); 3a.2 `medbrains-os-bundle` signs with both
  (S); 3a.3 the release ships the PQ public key; a later release requires both (S). Keys made
  offline by the owner. Test: KATs from the FIPS 204 vectors; a bundle signed by one half only is
  refused once both are required; an old bundle still installs before the switch.
- **3b. Signed clinical records (C11).** `signed_records` has no algorithm column, so a verifier
  cannot tell what a row is. Slices: 3b.1 migration adding `sig_suite text NOT NULL DEFAULT
  'ed25519-sha256-v1'` and `pq_signature bytea` (S); 3b.2 a signer's credential gains an ML-DSA-65
  key sealed the same way (C12) and new signatures are composite per RFC 10073, both halves
  verified on the verify page (M); 3b.3 the verify page and print say which suite signed (S, UI);
  3b.4 a background job countersigns existing medico-legal rows with a hospital ML-DSA key and an
  audit-chain anchor, so they stay provable after Ed25519 falls (M). Old rows verify exactly as
  today. Test: KATs, a tampered row fails either half, a pre-migration row verifies.
- **3c. Desktop updater (C16) and release artefacts (C14, C15, C17):** we cannot change minisign,
  Sigstore, UEFI or app-store signing. Wrap: `SHA256SUMS` also gets our own ML-DSA signature with
  the 3a key (S); track Sigstore ML-DSA; Secure Boot stays RSA until firmware supports more.

**Library:** aws-lc-rs is already in the tree, FIPS-validated as a module, and ships ML-DSA;
RustCrypto `ml-dsa` is unaudited; libcrux is formally verified but pre-0.1. Recommend aws-lc-rs,
with libcrux as the second implementation in KAT tests only. Owner decision below.

### P4. Short-lived tokens (last)

Session, step-up, portal JWTs (C18), offline grants and binding tokens (C19). Lifetimes of minutes
to months, so forgery needs a quantum computer that exists during that window. The `JwtSigner`
trait already carries `alg()` and `kid`. When jsonwebtoken supports the RFC 9964 ML-DSA `alg`,
add a signer and dual-publish keys. Offline grants on devices move with 3b's library. Device
hardware keys (C20) follow Apple and Google. Effort M, no date before 2028.

### P5. Crypto agility layer

- Every signature, ciphertext and key carries an algorithm id: `sig_suite` on `signed_records`,
  typed key ids in OS manifests, the existing `MBE1` envelope version, JWT `alg`/`kid`.
- One provider: `medbrains-crypto` exposes `SignatureSuite` and `sign`/`verify` for every suite.
  It is technical, so the kernel facade may re-export it (`check-kernel-no-domain` stays green);
  bricks never import `ed25519_dalek` directly. A ratchet check counts direct imports (8 crates
  today) and only lets the number fall. Effort M, two slices.

### P6. What we cannot change, and how we wrap it

| Party | Their crypto | What we do |
|---|---|---|
| ABDM Fidelius (C21), ABHA (C22), UHI (C24) | Curve25519 ECDH, RSA-OAEP-SHA1, Ed25519 | Keep byte-compatible. The outer TLS to NHA gets the hybrid when they offer it (C3 logs it). Ask NHA for their PQ roadmap. Never store their ciphertext as our at-rest protection |
| NHCX (C23) | RSA-OAEP-256, RS256 | Same |
| Payment providers | TLS + HMAC webhooks | HMAC is safe; TLS hybrid when they offer it |
| Hospital IdPs (C25) | RS256/ES256 | short-lived; nothing to do |
| Apple, Google, UEFI, Sigstore | RSA/ECDSA | track upstream; wrap with our own ML-DSA signature where we publish files |

## 4. Top priorities

| # | Item | Effort |
|---|---|---|
| 1 | P1 slice 1.1: live hybrid probe + `check-pq-tls` for the front and every endpoint we run | S |
| 2 | P1 slice 1.4: edge sync listener has no TLS at all | M |
| 3 | P3a: enrol an ML-DSA key in the OS update chain while Ed25519 is sound | M + 2 S |
| 4 | P3b: `sig_suite` on signed records, then hybrid ML-DSA signing | S + M + S + M |
| 5 | P1 slices 1.2, 1.3, 1.7: Caddy floor, sqlx on aws-lc-rs, Conscrypt on Android | S, S, M |

## 5. Owner decisions needed

1. ML-DSA library: aws-lc-rs (recommended) or a formally verified one (libcrux, pre-0.1).
2. Hybrid format: RFC 10073 composite (recommended) or two independent signatures.
3. OS update root: ML-DSA-65 (recommended), ML-DSA-87 (CNSA 2.0 level), SLH-DSA (hash-based,
   large) or LMS (stateful: a reused state breaks it, risky to operate by hand).
4. The release from which a classic backup key is refused.
5. iOS floor stays at 17 (older phones stay classical) or rises to 26.
6. Countersigning existing medico-legal signatures (3b.4): yes or no, and which records.
7. Edge sync: TLS on the listener, or loopback behind the front.

## Not verified

- CNSA 2.0 dates: the NSA PDF refused our fetcher; dates are from secondary sources.
- Which Android release and Play-services version ship Conscrypt 2.7.
- Whether aws-lc-rs ML-DSA is behind its `unstable` feature in 1.18.2 (our locked version).
- AWS SES and SSM post-quantum status (no AWS statement found).
- Kanidm's TLS library, groups and token algorithm on the OS image.
- Whether the edge listener is behind another TLS layer in any deployment.
- ABDM details come from a docs mirror, not an nha.gov.in page.
