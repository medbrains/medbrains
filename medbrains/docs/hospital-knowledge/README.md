# Hospital knowledge

How a hospital actually works — its people, its registers, its rules and audits — written down so
every MedBrains change starts from the real job and the real rule. India is the first country
pack; other countries are noted where they differ.

Each file cites official sources first, marks anything unconfirmed **[unverified]**, and maps what
it describes to MedBrains today (exists / partial / missing, with file evidence). This is not legal
advice.

| File | What it covers |
|---|---|
| [registers-atlas.md](registers-atlas.md) | About 55 registers a hospital keeps: legal basis, keeper, trigger, fields, signer, retention, inspector, common findings |
| roles-atlas.md (next PR) | About 50 roles, clinical and non-clinical: a real shift, decisions, records, handovers, pains, the first-five-minutes win |
| regulation-audits.md (next PR) | Licences, the laws behind daily work, NABH, every internal and external audit, a compliance calendar |

Later tracks: the stories behind health laws by country, machines and clinical maths, devices and
components, AI for hospitals, a monthly radar, and how we approach a problem.

## Priority list (2026-12-01)

Combined from the three reports' top-10 gap lists and ranked by legal and patient-safety risk,
then by the four-way test: better, cheaper, safer, easier. Grouped the way MedBrains is built: a
hospital is the core, the bricks it chose, and one country pack.

### India country pack

1. **Licence register that tracks expiry and gates modules.** `facility_regulatory_compliance` has
   no licence type, authority or document, and nothing sets `valid_from`/`valid_until`. An expired
   PC-PNDT, Schedule X, blood-centre or AERB licence blocks nothing.
2. **MTP: Forms I–III, the register and the monthly statement.** Missing entirely.
3. **Statutory returns generated from data we already hold:** PC-PNDT monthly report, BMW Form IV
   (by 30 June) and Form I (24 hours), NDPS Form 3-I and 3J. A person checks and files each one.
4. **Ward narcotics:** shift count and key register once drugs leave the pharmacy's Form 3H.
5. **Vital events:** death certificate Form 4/4A print, and the live/still birth split.
6. **Medico-legal:** automatic police intimation, BNSS s.397 free treatment in billing, a POCSO
   workflow, police told when an MLC patient absconds.
7. **DPDP before the Rules' last phase (about May 2027):** multilingual notice at registration, a
   rights desk that respects medical-record retention, one-year immutable logs, data residency.
8. **Payer empanelment (PM-JAY, CGHS, ECHS):** pre-authorisation before procedures, no extra
   charges to beneficiaries, beneficiary photo at admission and discharge.

### Bricks (every country)

9. **Doctor's OPD flow:** "Finish visit" inside the visit, open visits from earlier days, fewer
   tabs. Why 99 visits stay open at the first hospital (separate UI plan).
10. **Sign-off belongs to the reporting doctor:** `lab.results.verify` is held by `lab_technician`
    and `radiology.reports.verify` by `radiology_tech` (`medbrains-core/src/access/roles.rs`).
11. **Permissions no built-in role holds:** `nurse.roster.manage`,
    `command_center.transport.manage`, `quality.bmw_disposal.create`, so only bypass admins can do
    those jobs.
12. **Roles with no home:** ward boy / patient transport job queue, ward in-charge and nursing
    superintendent, waste and linen handlers, physiotherapist, mortuary attendant.
13. **Quality:** indicators computed, not typed; a mortality review per death; sampled record and
    clinical audits; committee action items tracked.
14. **Safety registers:** PvPI/MvPI/HvPI reports actually submitted, implant lookup by lot with a
    patient card, clinical privileging, mortuary handover and release, restraint, witnessed blood
    discard.
15. **Native staff app:** pharmacy, lab, billing, facilities and housekeeping are placeholders;
    housekeeping's "bed is clean" is what frees a bed.

### Corrected on review

The October gap review (`RFCs/COMPLIANCE-GAP-2026-10.md`) is partly out of date. Re-checked
against the code on 2026-12-01:

- **Pharmacy review runs its safety checks.** `review_prescription` calls `rx_safety` (allergy
  including cross-reactive classes, drug interactions, AWaRe Reserve without stewardship approval,
  non-formulary) and blocks approval without an override reason.
- **Blood release waits for all five infection markers,** with donor deferral and the whole-blood
  interval (`crates/medbrains-server/tests/blood_bank_safety_test.rs`).
- The NHCX claims handler is registered, and the DPDP consent table is written.
