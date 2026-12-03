---
date: 2026-12-03
title: A saved record with no e-signature prints lines for a hand signature, a date and a seal
status: decided
area: print
---

## What

Owner decision (2026-12-03): "take a printout and the doctor can sign manually if there's no
signature". When a saved document has no MedBrains signature, the web print's signature area
shows a hand-signature block instead of "Not signed. Draft: not for legal or clinical use."
The block has a line for "Doctor's signature", a line for "Date & time", and a "Seal" box. It
stays together on its page.

- It has no QR and no note. Per the owner's refinements, it also has no blank Name or Reg. no.
  line; the doctor's name prints in the document's header where it is known.
- A document signed in MedBrains is unchanged: "Signed in MedBrains by Dr …, Reg. no. …", the
  time and the verify QR.
- It applies to the shared React `PrintSignatureBlock` (the prescription preview) and to
  `signatureSection` (the generic sheet and the framed layouts).
- The lab report keeps its own "Not signed" wording: an unreleased report is not a form to sign.
- Unsaved content still never prints; print-after-save is unchanged.

## Why

Hospital 2 goes live before every doctor has set up an e-signature. A print that says "Draft:
not for legal or clinical use" cannot be handed to a patient, and a blank space reads as signed.
Ruled lines make the paper a signed record once the doctor signs and stamps it.

## Rejected

- A per-hospital "Allow hand-signed prints" setting: not trivial (a setting plus a read in every
  print path), and the owner asked for it only if trivial. Default on for every hospital.
- A "Signed by hand, not digitally verified" note, and Name / Reg. no. lines: removed at the
  owner's request.
