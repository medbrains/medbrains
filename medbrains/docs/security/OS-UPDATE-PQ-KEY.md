# Adding an ML-DSA-65 key to OS update signing

Design only, refs #6289 (post-quantum plan P3a, PR #6552). Nothing here is built, and **no key is
made by this document or by any agent**. The owner generates every key, offline, at the ceremony
in §3. Decision: `docs/decisions/2026-12-03-os-update-pq-key.md` (proposed).

Read with [OS-UPDATES.md](../architecture/OS-UPDATES.md) (how a box checks a bundle today) and
[OS-SIGNING-KEYS.md](../architecture/OS-SIGNING-KEYS.md) (roots, intermediate, revocation, #5510).

## 1. Why now, and the constraint that shapes everything

A box trusts only the keys inside its own image (`/usr/share/medbrains/update-keys`). A new key
therefore reaches a box **inside an update that the box already trusts**, which today means one
signed with Ed25519. That enrolment is only safe while Ed25519 is unbroken: once a quantum computer
can forge Ed25519, it can also forge the update that would have enrolled the post-quantum key. So
the ML-DSA key has to be on every box, and required, before that day. NIST IR 8547 deprecates
Ed25519 after 2030; the owner's records and the update path live longer than that.

## 2. What the box checks (updater change, slice 3a.1)

- **Typed keys.** A key file `pq-root-a.pub` holds `ml-dsa-65 <base64 public key>` (1,952 bytes).
  A file with no prefix stays Ed25519, so every existing key keeps working. Today's updater reads
  the prefixed file, fails to decode it, and skips it: an old box can only refuse more, never less.
- **One verifier.** Each line of `manifest.sig` (`<key id> <base64 signature>`) is checked with the
  algorithm of the key it names, through the aws-lc-rs provider (`medbrains_kernel::signature`,
  PR #6557). The updater must not pull in `medbrains-core`: before 3a.1 the signature module moves
  to a leaf crate the updater can depend on, or the updater calls aws-lc-rs with the same functions.
- **Policy per algorithm.** A new file `policy` beside `threshold`: `ed25519 2` and
  `ml-dsa-65 2`, one line per algorithm, meaning "at least two distinct trusted keys of this
  algorithm signed". The old `threshold` file stays as it is, so an old updater paired with a new
  key directory can never read the policy as "1". An unreadable `policy` refuses every bundle.
- **A bad line refuses.** A signature line from a trusted key that does not verify refuses the
  bundle, in every phase. Today it is skipped; skipping is how a stripped or swapped half would hide.
- **Two independent signatures, not an RFC 10073 composite.** `manifest.sig` already holds one line
  per key and an AND policy, which gives the hybrid property (a forger must break both) without the
  composite's ML-DSA context string, which aws-lc-rs does not expose yet (#6557). Records still get
  the composite (P3b); the update path does not need it.
- **Size.** An ML-DSA-65 signature is 3,309 bytes, 4,412 in base64. Two Ed25519 and two ML-DSA lines
  come to about 9 KB, inside the 16 KiB `MAX_SMALL_FILE` and the 4-line `MAX_SIGNATURES`. Ed25519
  lines go first, so an old updater (which reads the first four lines) sees them.
- **With the #5510 chain.** The intermediate becomes a pair (one Ed25519 key, one ML-DSA-65 key).
  `intermediate.sig`, `revoked.sig` and `anchors/*.sig` each carry two Ed25519 root lines and two
  ML-DSA root lines (four lines, about 9 KB); `manifest.sig` carries one line of each intermediate
  key. Every step of OS-SIGNING-KEYS.md §4 applies the per-algorithm policy.

## 3. The key ceremony (the owner performs it; never an agent)

**Equipment.** The signing laptop of OS-SIGNING-KEYS.md §2 (no network, read-only live system).
Three new encrypted USB sticks. No consumer token does ML-DSA today, so these keys are seeds on
sticks: a **copyable key**, an accepted exception to the "generated on a token" rule, the same as the
boot signing key's fallback. It ends when a token or HSM whose FIPS 140-3 certificate lists ML-DSA
is bought; the keys are then re-made on it and the sticks wiped (that is a rotation, §5).

**Steps**, with two witnesses who sign the ceremony log:

1. Boot the laptop from the live system. Check the `medbrains-os-bundle` binary's SHA-256 against the
   release notes, read aloud.
2. `medbrains-os-bundle keygen --alg ml-dsa-65 pq-root-a` (added in slice 3a.2). It draws the 32-byte
   seed from the OS, signs and verifies a test message, and **refuses to write anything if that
   round trip fails**. It writes the seed sealed with a passphrase (`age -p`: scrypt and
   ChaCha20-Poly1305, symmetric, so not weakened by a quantum computer) and the public key file.
3. Read the public key's SHA-256 fingerprint aloud; both witnesses write it in the log.
4. Repeat for `pq-root-b` and `pq-root-c`, each seed onto its own stick.
5. Copy the three `.pub` files to a fourth stick for the repository. Power off: the live system
   keeps no copy.
6. Custody follows the Ed25519 tokens: `pq-root-a` with the owner, `pq-root-b` in the bank box,
   `pq-root-c` with the second holder. **A passphrase is never kept with its stick**; each is sealed
   and held by a different holder, exactly as the PUKs are.
7. The public keys enter `os/update-keys/` through a pull request the owner reviews against the
   fingerprints in the log. The log (fingerprints, date, witnesses; never seeds or passphrases) is
   committed beside OS-SIGNING-KEYS.md.

**Drill before use.** On a debug image, sign a bundle with both kinds and check: both present
installs; Ed25519 only is refused once the policy requires both; one corrupted ML-DSA line is
refused. Repeat the drill yearly with OS-SIGNING-KEYS.md §5.5.

## 4. Rollout

| Phase | Release | Image carries | Bundle signed by | A box accepts |
|---|---|---|---|---|
| 0 | today | Ed25519 roots | Ed25519 | Ed25519 policy |
| 1 enrol | R | + `pq-root-*.pub`, updater 3a.1, `policy`: `ed25519 2`, `ml-dsa-65 0` | Ed25519 **and** ML-DSA | Ed25519 required; ML-DSA lines checked when present, a bad one refuses |
| 2 require | R+1 or later | `policy`: `ed25519 2`, `ml-dsa-65 2` | both | both required |
| 3 | after Ed25519 is disallowed (2035) or broken | unchanged, or Ed25519 dropped by an owner decision | both or ML-DSA | per the image's policy |

R itself is signed with Ed25519 under the old rules: that signature is what enrols the ML-DSA keys.
From R on, every bundle carries both, so the field shows real ML-DSA verification before it is
required. A box judges the next bundle by **its own** image's policy, so phase 2 takes effect on
each box when it installs R+1.

**When ML-DSA becomes required (phase 2).** All of: the ceremony and the drill are done; at least one
release has shipped with both signatures and boxes report the ML-DSA keys in `signed_by`; and no
later than 2028-12-31, so the fleet is past R+1 well before India's DST roadmap asks enterprises for
PQC-capable signatures (milestone 2, 2030) and NIST deprecates Ed25519 (after 2030). Google set
2029 for its own move. The date is the owner's decision.

**Written limit.** A box that has not installed R+1 still accepts Ed25519 alone. Every box must be
past R+1 before a quantum computer can forge Ed25519; one that is not must be re-imaged.

## 5. Rollback and failure

| What goes wrong | What happens | Recovery |
|---|---|---|
| R has an updater bug | the A/B slot boots back to R−1 (OS-UPDATES.md) | fix in R′, signed by both |
| An ML-DSA seed is lost before phase 2 | nothing: Ed25519 still decides | new key at a ceremony, shipped in the next Ed25519-signed release |
| One ML-DSA seed lost or stolen after phase 2 | one key signs nothing alone (2 of 3) | ceremony for a new key; anchor change signed 2-of-3 of each algorithm |
| Two ML-DSA seeds lost | no bundle can meet the policy | re-image, as for two lost Ed25519 roots; why custody is three sites |
| Two ML-DSA seeds stolen | the thief still needs two Ed25519 tokens | rotate both algorithms (OS-SIGNING-KEYS.md §5.2) |
| ML-DSA itself is broken | Ed25519 still protects (AND policy) | a release, signed under the current policy, changes the PQ half (SLH-DSA is the hash-based fallback) |
| An attacker strips the ML-DSA lines | refused from phase 2; before that the box decides on Ed25519 as today | none needed |
| An attacker ships an image whose `policy` is weaker | it must first be accepted under the current, stronger policy | none needed |

Relaxing a policy is possible only through a bundle signed under the policy being relaxed: the key
holders can do it, a forger cannot.

## 6. Slices

1. **3a.1** updater: typed keys, `policy`, per-algorithm counting, bad line refuses; tests with
   generated test keys (`test-*`, debug images only) and the ML-DSA KATs from #6557.
2. **3a.2** `medbrains-os-bundle keygen --alg ml-dsa-65` and `sign` for both kinds; refuses a key that
   fails its round trip, a seed that is one byte repeated, and a public key whose fingerprint does
   not match the one given on the command line.
3. **Ceremony** (owner), then release R (phase 1).
4. **3a.3** release R+1 sets `ml-dsa-65 2` (phase 2), on the owner's decision.

## Not verified

- Whether `systemd-sysupdate`, mkosi or the bootloader need to see the new key: they do not today,
  because only `medbrains-os-update` reads `update-keys`.
- Which HSM or token models carry a FIPS 140-3 certificate listing ML-DSA, and their price.
- The size of a box's `signed_by` report path; "boxes report" assumes the update report already sent.
