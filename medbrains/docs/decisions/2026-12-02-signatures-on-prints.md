---
date: 2026-12-02
title: Signed prints name the signer, say "Signed in MedBrains by", and print a time with its zone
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
set one, the signer's name and registration number, the time, the verify ref and the QR. An
empty list prints "Not signed. Draft: not for legal or clinical use." No migration, query or
permission change.

Owner decisions (2026-12-02), all five recommendations of the signatures-on-prints plan accepted:

1. **Image signatures stay a convenience; the verify QR is the proof.** A drawn or uploaded image
   prints on the page, and the Ed25519 signature behind the QR is what a reader checks. DSC and
   Aadhaar eSign come later, for statutory documents only.
2. **Wording: "Signed in MedBrains by <name>, Reg. no. <no>"**, replacing "Digitally signed by",
   everywhere the block appears: the server PDF base layout, the lab report, the web generic sheet,
   `PrintSignatureBlock.signedInWords`, and the signature setup screen's preview and note.
   "Not signed. Draft: not for legal or clinical use." stays.
3. **Registration number source of truth: HR credentials** (typed council, validity), falling
   back to the doctor or nurse profile fields; another person's credentials are edited under a new
   permission `staff.credentials.manage`. Later slice, not built here.
4. **Signature uploads stay own-only** (`signatures.own.manage`). No change.
5. **Prints show hospital local time** (the tenant's zone, `tenants.timezone`), with the zone
   named. This change prints UTC and says "UTC" on both the PDF and the web sheet; the hospital's
   zone is the next slice (see Rejected).

## Why

A print is read by a pharmacist, an insurer or a court; the signer must be identifiable by name
and council registration (IMC Regulations 2002 reg. 1.4.2, D&C Rules 65, NABH record
authentication). An id only the database understands identifies nobody.

1. Under the IT Act 2000 (s.3, 3A, Second Schedule) only a CA-issued digital signature or a listed
   electronic signature (Aadhaar eSign) is legally recognised; an image is neither. The QR to the
   public check gives a tamper-evident record today without a CA contract per doctor.
2. "Digitally signed" claims the IT Act's term for a DSC, which MedBrains' own key is not.
   "Signed in MedBrains" says what happened without the overclaim.
3. HR credentials carry the council and the validity date, so an expired registration can be
   caught; profile fields carry neither. A registration number is what makes a signature valid, so
   editing someone else's is its own permission, not a widening of an existing one.
4. Uploading someone else's signature image would be a forgery tool (separation of privilege).
5. A time with no zone is read as local: a 01:30 IST signature printed as 20:00 is a different
   day on a legal document. Naming the zone makes even the UTC interim unambiguous.

## Rejected

- Rewriting `display_block` at sign time: fixes new signatures only; every existing signed record
  would keep printing the UUID.
- Qualification and council name on the block in this change: needs a query change, `.sqlx`
  regeneration and decision 3's credentials work. Next slice.
- (1) Requiring a DSC or eSign for every print now: a CA contract per doctor before any print is
  signed; kept for statutory documents only.
- (2) Keeping "Digitally signed by": overclaims under the IT Act. "Electronically signed by": also
  an IT Act term (s.3A).
- (3) Doctor profile as the source of truth: no council, no validity, nothing for nurses.
- (4) An admin upload of others' images: forgery risk; refused.
- (5) The hospital's zone in this change: the server side needs the tenant zone read on every
  render plus a context walk, a file over the 10-file review limit with the wording change; done
  as the next slice. Browser-local time on the web sheet: depends on the printing PC's clock
  setting, not the hospital's, and named no zone.
