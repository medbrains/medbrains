---
date: 2026-12-02
title: A signed print names its signer, registration number and time, not the stored display text
status: decided
area: print
---
## What

Failure that could recur: every signed PDF from the server renderer printed the stored
`signed_records.display_block` under the signature, which the sign route writes as
"Digitally signed by user <user id> on <hash> • Verify ref: <credential id>". A prescription or
discharge summary carried a UUID where the doctor's name belongs and no registration number. The
web generic print sheet (`printDocument`) printed a document's `signatures` list as a raw field
table: the same UUID text, the signature image's data URL as text, the legal class.

Fix: the server base layout (`medbrains-print/src/engine.rs`) and the web generic sheet build the
block from the structured fields every print payload already carries: the signer's image if they
set one, "Digitally signed by <name>, Reg. no. <registration>", the date and time, the verify ref
and the QR. An empty list prints "Not signed". Same words as `PrintSignatureBlock.signedInWords`
and the lab report. No migration, query or permission change.

## Why

A print is read by a pharmacist, an insurer or a court; the signer must be identifiable by name
and council registration (IMC Regulations 2002 reg. 1.4.2, D&C Rules 65, NABH record
authentication). An id only the database understands identifies nobody.

## Rejected

- Rewriting `display_block` at sign time: fixes new signatures only; every existing signed record
  would keep printing the UUID. Left for a later slice (or dropping the column).
- Adding qualification and council name in this PR: needs a query change, `.sqlx` regeneration and
  an owner decision on the registration source (doctor profile vs HR credentials). Next slice.
- Changing "Digitally signed" wording: "digital signature" has an IT Act meaning (CA-issued DSC);
  whether to say "Signed in MedBrains by" instead is put to the owner, not decided here.
