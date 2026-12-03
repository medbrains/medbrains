---
date: 2026-12-03
title: The web prescription prints the saved record with the hospital letterhead and the signature block
status: decided
area: print
---

## What

Hospital 2 go-live gap 2. `RxPrint.tsx` printed the unsaved pad under "Hospital" with no logo, a
hand "Signature & seal" line, and a QR captioned "valid for one dispense", which nothing enforces.
It now prints only the saved medicines from `/print-data/opd-prescription` (Print is disabled until
something is saved) and the visit's date. The letterhead is the shared `PrintLetterhead`: the
Branding emblem (`branding.view`) and the name, address and phone (`/print-data/hospital-branding`,
`dashboard.view`); every built-in role holds both, so no permission changes. The footer is
`PrintSignatureBlock`, now with the verify QR. The pharmacist QR (`/verify/rx/{token}`, a real
check) is captioned "scan to check these medicines against the hospital's record".

## Why

A paper prescription must match the record a pharmacist can check and name its signer (D&C Rules
65, IMC Regulations 1.4.2).

## Rejected

- Watermarking a pad print as draft: it still puts unsaved medicines on paper.
