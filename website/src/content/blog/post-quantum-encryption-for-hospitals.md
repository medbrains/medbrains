---
title: "Post-quantum encryption for hospital records: what MedBrains has done, and what is left"
description: "Why medical records need protecting against future quantum computers today, what MedBrains already encrypts post-quantum, and what is still classical."
summary: "A patient's record has to stay private for decades, longer than today's encryption is expected to last. MedBrains now uses hybrid post-quantum key exchange on every connection to a hospital server, seals backups with post-quantum keys, and records which algorithm made every signature. Certificates and signatures are still classical, and we say so."
date: 2026-12-06
category: technology
seoTitle: "Post-quantum encryption for hospitals | MedBrains Blog"
featured: false
tags: ["Post-quantum", "Encryption", "Data security", "Hospital IT", "Open source", "Rust"]
sources:
  - title: "NIST. IR 8547, Transition to Post-Quantum Cryptography Standards (final)"
    url: "https://csrc.nist.gov/pubs/ir/8547/final"
  - title: "IETF. RFC 10024, hybrid ML-KEM key exchange for TLS 1.3"
    url: "https://datatracker.ietf.org/doc/rfc10024/"
  - title: "Department of Science and Technology, India. Roadmap to Quantum Resiliency"
    url: "https://www.dst.gov.in/static/uploads/2026/07/dba5f97fa8f4c8db5ef668306548a470.pdf"
  - title: "Cloudflare. Post-quantum is still safe"
    url: "https://blog.cloudflare.com/pq-is-still-safe/"
faq:
  - q: "Can a quantum computer read hospital data today?"
    a: "No. No computer that can break today's encryption exists yet. The risk is that encrypted data copied today could be read years from now, once one does."
  - q: "Does a hospital need to do anything to get post-quantum protection in MedBrains?"
    a: "No. It is on by default in the MedBrains server. Current browsers and phones use it automatically; older devices still connect with classic encryption."
  - q: "Is everything in MedBrains post-quantum now?"
    a: "No. Connections and backups are. Website certificates and digital signatures on records are still classical, because browsers and the signing library are not ready yet. That work is planned and partly built."
cover:
  src: ./images/post-quantum-encryption-for-hospitals.png
  alt: "Miniature clay diorama of a hospital linked by a braided silver and blue crystal lattice cable to a sealed time-capsule vault that refracts violet beams from hovering quantum rings"
---

A patient's medical record has to stay private for a very long time. A diagnosis made today still matters in thirty years, to the patient, their family, and their insurer.

The encryption that protects most of the internet today is not expected to last that long. Once a large enough quantum computer exists, the maths behind it can be broken. Nobody can say exactly when that will happen. But data copied today, still encrypted, could be stored and opened later. Security people call this *harvest now, decrypt later*.

For most data that is a distant worry. For health records, it is a reason to act now.

## The world has started moving

This is no longer a research topic:

- **Standards exist.** NIST finalised its first post-quantum algorithms in 2024. ML-KEM is for exchanging keys; ML-DSA and SLH-DSA are for signatures.
- **Deadlines exist.** NIST's final transition guidance (IR 8547, October 2026) deprecates today's public-key algorithms after 2030 and disallows them after 2035. India's Department of Science and Technology has published its own roadmap, which puts healthcare on a timeline running to the early 2030s.
- **The internet is already switching.** Hybrid post-quantum key exchange for TLS is now an IETF standard (RFC 10024). Cloudflare reports that most human traffic it sees is already protected this way, and current versions of Chrome, Firefox, Safari and iOS use it by default.

## What MedBrains has done

**Every connection to a hospital server uses hybrid post-quantum key exchange.** The MedBrains proxy, which sits in front of every hospital server, prefers *X25519MLKEM768*: classic X25519 and post-quantum ML-KEM-768 together. An attacker would have to break both. We checked this from outside on the live hospital servers this week, with a standard OpenSSL client. A CI check now fails the build if any part of MedBrains falls back to a crypto library without post-quantum support.

**Backups are sealed with post-quantum keys.** Every hospital's nightly database backup is encrypted to a key the hospital keeps offline. New keys are post-quantum (age with ML-KEM). The server can add a sealed backup but cannot read or delete one.

**Every signature says which algorithm made it.** Signed clinical records, such as prescriptions and certificates, now store their signing algorithm, and the public verification page says it in words. The system refuses to accept a signature it cannot identify. That sounds small, but it is what makes it possible to add post-quantum signatures later without breaking every record signed before.

**One plaintext gap was closed.** While listing every place MedBrains uses cryptography, we found that the offline-sync service accepted unencrypted connections on the hospital network. It now listens only on the server itself, behind the post-quantum proxy, and refuses to start on a network address.

## What is still classical, and why

We would rather say this plainly than let "post-quantum" sound like more than it is.

- **Website certificates are classical.** Browsers do not yet accept post-quantum certificates; that is expected around 2027. This does not weaken the encryption of the connection. It only affects how the server proves its identity.
- **Digital signatures on records are still Ed25519.** The groundwork is merged, and ML-DSA works in our crypto library. The combined classical-plus-post-quantum signature we want needs a feature the library does not have yet. Until then, the plan is to require two separate signatures.
- **Login tokens are classical.** They expire within hours, so they are the lowest risk and come last.
- **Some links are outside our control.** National health networks, payment providers and app stores use their own cryptography. We keep compatible with them and move as they do.

## Why this matters for a small hospital

None of this needs a hospital to buy anything or change anything. It is on by default, in the same software, on the same small server. A 50-bed hospital gets the same protection a large one does.

That is the point of building MedBrains as one system with one update path: when the standard changes, every hospital moves together.

MedBrains is open source. The plan, the inventory of every cryptographic use, and the code are public on GitHub.
