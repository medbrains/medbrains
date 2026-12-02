# The stories behind health laws, part 2

Part 1 (India and the United States) is [law-stories.md](law-stories.md).

## Part 3: United Kingdom

### 14. Caldicott principles (1997, 2013, 2020)

**Trigger.** In the 1990s the NHS was building networked systems, and the BMA and others worried that patient-identifiable data was flowing without control. The Chief Medical Officer commissioned Dame Fiona Caldicott to review how such data moved around the NHS.

**Who pushed it and why.** The 1997 report set six principles (justify the purpose, use identifiable data only when necessary, use the minimum, access on a need-to-know basis, everyone understands their duties, comply with the law). It also created the "Caldicott Guardian" role in every NHS body.

**Moral argument.** Confidentiality underpins the doctor–patient relationship. Every flow must be justified.

**Who resisted, and what they won.** Over time the opposite failure emerged: staff refused to share even for direct care, and serious case reviews blamed poor sharing for harm. In 2013 the "To share or not to share" review added a **7th principle**: the duty to share information can be as important as the duty to protect confidentiality. An 8th, on informing patients' expectations, followed in 2020. Clinicians and safeguarding professionals won.

**What changed in practice.** Caldicott Guardians are embedded across health and social care. The National Data Guardian became statutory in 2018.

**Lesson for MedBrains.** Privacy and sharing are both safety duties. Make direct-care sharing easy and logged ("break-glass" with reasons), and keep secondary use strict. A system that blocks a clinician from seeing a safeguarding history fails patients too.

### 15. Mid Staffordshire → Francis Report → duty of candour

**Trigger.** Between 2005 and 2009, at Stafford Hospital, patients were left in soiled sheets, without water or pain relief, while the trust chased foundation-trust status and financial targets. Mortality analysis suggested hundreds of excess deaths. Figures of 400–1,200 were widely cited, but the statistic is disputed. Families campaigned for an inquiry, led by Julie Bailey's "Cure the NHS" group.

**Who pushed it and why.** The Healthcare Commission investigated (2009). Robert Francis QC chaired an independent inquiry (2010) and then a full public inquiry, which reported on 6 February 2013 with 290 recommendations. Its core finding was a culture that put the business ahead of patients, and regulators who missed the warning signs.

**Moral argument.** When care harms a patient, the patient is owed the truth, an apology and an explanation, without having to fight for them.

**Who resisted, and what they won.** The government declined to impose a statutory candour duty on *individuals*, which Francis had recommended, partly on the advice of the Berwick review. It also rejected criminal liability for staff who were not open. So the statutory duty binds *organisations*. Regulation 20 of the 2014 regulations applied to NHS bodies from November 2014 and to all providers from April 2015. Individuals have a professional duty through GMC and NMC guidance.

**What changed in practice.** "Notifiable safety incidents" now require an apology and a written follow-up. The CQC's enforcement has been light, with few prosecutions and modest fines. Later maternity scandals at Morecambe Bay, Shrewsbury and Telford, and East Kent showed cover-up cultures persisting. That has renewed calls for a duty on individuals; the "Hillsborough law" proposal applies to public officials **[unverified: its current legislative status]**.

**Lesson for MedBrains.** Build the candour workflow into incident reporting: harm grading, a "notify patient" timer, a record of the apology and the written follow-up, and escalation if it is missed. Never let incident data be editable in a way that hides what happened.

### 16. care.data (2013–2016) → national data opt-out → GPDPR pause (2021)

**Trigger.** The Health and Social Care Act 2012 let the HSCIC extract GP records centrally for planning and research. NHS England planned care.data for spring 2014.

**Who pushed it and why.** NHS England and the government, to support research, planning and the life-sciences industry. The public was told through a junk-mail-style leaflet sent to households in January 2014, and many people never saw it. At the same time, reports showed that hospital episode data had been released to actuaries and commercial firms.

**Moral argument.** On one side, data saves lives through research. On the other, data given to your GP in confidence should not be extracted without your knowledge and passed to companies.

**Who resisted, and what they won.** GPs (as data controllers, worried about trust), the BMA and RCGP, medConfidential, and patients. Ministers paused care.data on 18 February 2014. HSCIC did not honour about 700,000 "type 2" opt-outs until 2016. The 2016 National Data Guardian review set out a new consent and opt-out model, and NHS England closed care.data on 6 July 2016. The national data opt-out launched in 2018. In 2017 the ICO also found that the Royal Free hospital had unlawfully shared 1.6 million records with Google DeepMind.

Then history repeated. GPDPR (2021) was to extract GP data from 1 July 2021, with only weeks of notice. About 1.3 million people registered GP-level opt-outs in June 2021 alone. The government paused it indefinitely on 19 July 2021. Conditions for restarting include a Trusted Research Environment and a proper public campaign. As of 2023 it remained paused.

**What changed in practice.** England now has a formal opt-out that providers must apply, a move towards trusted research environments ("access, not extraction"), and lasting public distrust. That distrust also shapes the controversy over Palantir and the Federated Data Platform.

**Lesson for MedBrains.** Data projects fail without public trust. Treat secondary use as a separate, visible, opt-out-honouring pipeline. Run analytics inside the hospital or a TRE rather than exporting raw records, and keep an opt-out register applied before every extract.

---

## Part 4: European Union

### 17. GDPR and health data

**Trigger.** The 1995 Data Protection Directive predated the modern internet and was applied inconsistently across member states. Snowden's 2013 revelations built political will for a stronger law.

**Who pushed it and why.** The Commission (proposal 2012) and Parliament rapporteur Jan Philipp Albrecht. The bill drew one of the largest lobbying efforts in EU history, with thousands of amendments tabled. It was adopted in 2016 and has applied since 25 May 2018.

**Moral argument.** Data protection is a fundamental right (EU Charter Article 8). Health data is "special category" under Article 9 because its misuse can lead to discrimination.

**Who resisted, and what they won.** Tech and the research lobby won broad research exemptions (Article 9(2)(j), Article 89). The medical-research community lobbied hard against requiring consent for research and won. Member states kept wide room to set their own health-data conditions (Article 9(4)), which fragmented the health rules again.

**What changed in practice.** Health processing is lawful for care under Article 9(2)(h) without consent, but needs safeguards. There have been health fines, for example Portugal's Barreiro hospital in 2018 over excessive staff access. Finland's Vastaamo psychotherapy breach in 2020, in which patients were extorted individually, showed how much harm leaked health data can cause. The attacker was convicted in 2024.

**Lesson for MedBrains.** Role-based access with "need-to-know" checks and audits of who viewed records are what regulators actually fine on. Psychotherapy and other high-sensitivity notes need an extra protection tier.

### 18. PIP implants → Medical Device Regulation (2017/745)

**Trigger.** The French firm Poly Implant Prothèse used cheap industrial silicone in breast implants for years, hiding it from its notified body, TÜV Rheinland, which announced its audits in advance. The implants ruptured at high rates. French authorities withdrew them in 2010. Hundreds of thousands of women across dozens of countries were affected. Founder Jean-Claude Mas was convicted of fraud in 2013. Hip implants with metal-on-metal bearings added to the scandal.

**Who pushed it and why.** The Commission and Parliament, under public pressure. The 2017 MDR tightened clinical evidence rules, notified-body oversight, unannounced audits, Unique Device Identification and the EUDAMED database, and software classification (Rule 11, which pushes most clinical software into class IIa or higher).

**Moral argument.** A device placed inside a body must be proven safe, and traceable when it is not.

**Who resisted, and what they won.** Industry (MedTech Europe) and some clinicians warned of shortages, especially of niche devices. They won delays. The application date moved to May 2021 because of COVID, and the 2023 amendment extended transition to 2027/2028 because notified bodies could not keep up. The ICIJ "Implant Files" (2018) kept up the pressure from the other direction.

**What changed in practice.** Certification is costlier and slower. Some legacy devices have left the market. Traceability is better.

**Lesson for MedBrains.** Clinical decision-support features (dose calculators, risk scores) can become *medical device software*. Keep them in separate, versioned modules with intended-use statements, so certification is possible, and record UDI and lot numbers for implants.

### 19. EU AI Act (Regulation 2024/1689)

**Trigger.** Generative AI, and documented algorithmic harms (biased risk scores, opaque eligibility decisions). In US care, a widely used commercial algorithm was shown to under-refer Black patients because it used cost as a proxy for need (Obermeyer et al., *Science*, 2019).

**Who pushed it and why.** The Commission (2021), seeking a "Brussels effect" global standard. AI in medical devices that need notified-body assessment is high-risk through Annex I. AI used for emergency triage and for eligibility for healthcare benefits is listed in Annex III.

**Moral argument.** People affected by automated decisions deserve safety, transparency, human oversight and freedom from discrimination.

**Who resisted, and what they won.** Industry, the US government and member states anxious about competitiveness. The 2025–26 "Digital Omnibus on AI", agreed in May 2026 and approved by the Council on 29 June 2026, postponed high-risk obligations. Annex III systems now apply from 2 December 2027 and AI in regulated products from 2 August 2028. MDR/IVDR conformity assessment takes precedence. MedTech Europe had asked for 2029.

**What changed in practice.** Prohibitions and AI literacy duties apply now. The high-risk obligations (risk management, data governance, logging, human oversight, post-market monitoring) are still coming.

**Lesson for MedBrains.** Build the AI seam now: per-output provenance (model, version, inputs), human accept/reject logged per item, bias monitoring, and a kill switch. These are exactly the high-risk obligations, and they are cheap to build early.

### 20. European Health Data Space (Regulation 2025/327)

**Trigger.** COVID showed how fragmented health data was across Europe. The Commission wanted both cross-border care and a single market for secondary use in research and industry.

**Who pushed it and why.** The Commission (proposal 2022) and member states. It was published on 5 March 2025, applies generally from March 2027, and key parts phase in from 2029 to 2035.

**Moral argument.** Citizens get rights over their health records (immediate access, portability, restricting access). Society gets research value from data under governance.

**Who resisted, and what they won.** Doctors' groups (CPME) and privacy advocates, with the Parliament's backing, won an **opt-out right from secondary use**, which member states may implement. They also won restrictions on some sensitive categories. Industry won access through Health Data Access Bodies. EHR vendors now face mandatory interoperability and logging components and self-certification for EHR systems.

**What changed in practice.** Not yet in force. It will impose product requirements on EHR software sold in the EU.

**Lesson for MedBrains.** EHDS is effectively an EHR product standard in waiting. Patient access, a portable European EHR exchange format and access logging should be designed in now, along with a per-patient secondary-use opt-out flag.

---

## Part 5: Others, briefly

### 21. Australia: My Health Record (2018 opt-out backlash)

**Trigger.** The opt-in system ("PCEHR", 2012) had low uptake, so the government switched to opt-out in 2018.

**Resistance.** Privacy advocates, the RACGP and doctors raised concerns about the opt-out window, and the legal possibility of disclosure to police and agencies without a warrant became a national story. The government gave ground. The My Health Records Amendment (Strengthening Privacy) Act 2018 requires a court order for law-enforcement access and permanently deletes records on cancellation. The opt-out window was extended twice, to 31 January 2019.

**Outcome.** 2,517,921 people (9.9% of those eligible) opted out. About 1.4 million of them did so during the extension, as publicity grew. In 2022 the Australian National Audit Office and others raised questions about usage. Record numbers are high, but clinical use is uneven.

**Lesson.** Defaults are powerful, but making a default look like a trick backfires. Make police and other third-party access require a recorded legal order, and make deletion real.

### 22. UAE: Federal Law No. 2 of 2019 (health data localisation)

**Trigger.** Gulf states building national health exchanges (Riayati, NABIDH, Malaffi) and a sovereignty agenda.

**Content and politics.** Article 13 barred storing or processing health data outside the UAE, with fines reported at AED 500,000–700,000. Exceptions came only in Ministerial Resolution 51 of 2021, which created ten case-by-case exceptions. Foreign SaaS and pharmacovigilance providers were the obvious losers until then.

**Lesson.** A hospital system that can only run in one vendor's foreign cloud is unsellable in localising countries. MedBrains' on-premise appliance model fits this trend. Keep residency configurable and provable.

### 23. Singapore

**Trigger.** The 2018 SingHealth cyberattack exposed 1.5 million patients' records, including the Prime Minister's prescriptions. A Committee of Inquiry found failures by staff and in systems. The PDPC fined SingHealth S$250,000 and IHiS S$750,000. The breach delayed plans to make contributions to the National Electronic Health Record compulsory.

**Next step.** The Health Information Bill (introduced November 2025, passed 12 January 2026, intended to take effect from early 2027) requires licensed providers to contribute to the NEHR, and sets cybersecurity duties and breach notification. Patients must be notified and consent before information goes to insurers.

**Lesson.** A mandate to share comes only after security is proven. Hardened audit and tight access for prominent patients ("VIP" records) should be standard.

### 24. Brazil: LGPD (Law 13.709/2018)

**Trigger.** GDPR adequacy and trade, Cambridge Analytica, and a run of breaches. It came into force in 2020, with sanctions from 2021, enforced by the ANPD.

**Health specifics.** Health data is "sensitive". Article 11 bars sharing health data for economic advantage, with care-related exceptions, and bars health insurers from using data for risk selection. In 2020 the Ministry of Health exposed data on millions of COVID patients through leaked credentials **[unverified: exact count reported as ~16 million]**.

**Lesson.** Enforce purpose in the system itself: billing or insurer exports must exclude clinical data not needed for the claim.

### 25. Kenya: Data Protection Act 2019 and Huduma Namba

**Trigger.** The government's NIIMS / Huduma Namba digital ID (2019) collected biometrics, and initially DNA and GPS data, under deadline threats. The Data Protection Act was passed in November 2019 in the middle of that controversy.

**Courts.** In *Nubian Rights Forum* (January 2020) the High Court allowed NIIMS to proceed but struck down DNA and GPS collection and demanded a legal framework. In the Katiba Institute case (14 October 2021) the High Court held the rollout of Huduma cards unlawful because no data protection impact assessment had been done, and held that the Act applied to data already collected. In 2023 the successor "Maisha Namba" scheme was blocked on the same grounds.

**Lesson.** An impact assessment before processing is now a judicially enforced gate in several countries. Ship a DPIA template and register with every module that processes new data categories.

---

## Part 6: Global research ethics, born from abuse

### 26. Nuremberg Code (1947)

**Trigger.** Nazi doctors' experiments on concentration-camp prisoners (freezing, high altitude, infection, sterilisation). At the 1946–47 Doctors' Trial (*US v Brandt*), 16 defendants were convicted and 7 executed.

**Content.** The judges' ten points begin: "voluntary consent of the human subject is absolutely essential". Research must be necessary, avoid unnecessary suffering, and let the subject withdraw.

**Resistance.** Many American researchers saw it as a code "for barbarians", not for them, which is how Tuskegee and other US abuses carried on. Henry Beecher's 1966 NEJM article listed 22 unethical studies published in mainstream journals.

### 27. Declaration of Helsinki (1964 onward)

**Who and why.** The World Medical Association, as the profession's self-regulation, made it softer than Nuremberg in allowing consent by proxy. It has been revised repeatedly. In 2000 it restricted placebo controls after the HIV perinatal-transmission trials in developing countries, where controls got placebo when an effective regimen existed. In 2008 the US FDA stopped requiring Helsinki compliance for foreign trials and moved to ICH-GCP. That was widely read as a reaction to the placebo and post-trial-access clauses. The 2024 revision strengthens community engagement and attention to vulnerability.

### 28. Belmont Report (1979)

Covered in story 13. Its three principles (respect, beneficence, justice) still frame IRB review everywhere.

**Lesson for MedBrains (all three).** Every research ethics rule came from abuse of people with the least power: prisoners, poor Black men, tribal girls, people with mental illness. Research features must make the vulnerable visible (consent capacity, guardianship, payments to participants), not invisible.

---

## Patterns across countries

**1. Laws follow scandals, and the scandal decides the shape of the law.** PIP led to device traceability. Tuskegee led to consent and IRBs. Mid Staffs led to candour. Indore and Bhopal led to trial compensation. Patient dumping led to EMTALA. Each law fixes the last disaster precisely and covers the next one poorly. *Design implication:* MedBrains should ask of each module what its "scandal" would be (hidden harm, silent data extraction, a payment wall in the ED, an untraceable implant) and build the control before the law requires it. Hospitals will pay for "you will never be the next headline".

**2. Privacy often arrives as a side effect.** HIPAA's privacy rule was a by-product of claim standardisation. India's DPDP grew out of an Aadhaar case. Kenya's DPA was passed in the middle of an ID fight. Because privacy is added afterwards, it inherits holes: consent-free billing uses, exemptions for the state. *Design implication:* Do not inherit the law's holes. Purpose-tag every access and export (care, billing, quality, research, legal), so the system can answer "why did this leave?" even where the local law does not ask.

**3. National data projects fail without public trust, and recover only through visible control.** care.data, GPDPR, My Health Record's opt-out surge, ABHA-by-default, and Huduma Namba all failed or stalled because they were done *to* people. Each recovery came through opt-outs, court orders for police access, DPIAs and trusted research environments. *Design implication:* Consent and opt-out registers are core infrastructure, not settings. Show patients who accessed their record. Prefer federated or in-place analytics to central extraction.

**4. Vendor lock-in eventually gets regulated.** The US subsidised EHRs (HITECH), watched the market consolidate, then banned information blocking (Cures), and finally began enforcing it (2025). EHDS turns interoperability into a legal product requirement. *Design implication:* As open source, MedBrains can turn this into a selling point. Export everything in standard formats (FHIR, plus the EHDS format later), publish the API, and never charge to release a hospital's or patient's data.

**5. Enforcement lags law by years, and resistance shifts from passage to implementation.** HIPAA had no civil penalty for eight years after compliance began. PCPNDT went unenforced until the Supreme Court stepped in. The Clinical Establishments Act was not adopted by most states. NDPS reform stalled in states. MDR was delayed twice and the AI Act once. Industry rarely kills a law outright. It wins delays, exemptions and narrower scope. *Design implication:* Build to the law's intent, not the current enforcement level. A hospital that bought the "minimum enforced" product is exposed the day enforcement arrives.

**6. Overcorrection creates the opposite harm.** Caldicott's 7th principle was added because staff stopped sharing. NDPS punitiveness left the dying in pain. Over-cautious consent rules can block research that would help patients. *Design implication:* Every block needs a lawful, logged override (break-glass, emergency access, stock reconciliation) so that compliance never becomes the cause of harm.

**7. The state exempts itself.** DPDP Section 17, Aadhaar's national-security clause, and Australia's original police access all show the government writing exceptions for its own use. *Design implication:* Treat a government or police request like any other access: legal basis recorded, scope limited, patient notified where lawful, audited.

## Where regulation is heading next

**AI in clinical care.** The EU AI Act (high-risk from 2027–28), FDA guidance on AI devices and predetermined change control plans, India's AI governance guidelines and ICMR's ethical guidelines for AI in healthcare all point the same way: provenance, human oversight, logging, bias monitoring, post-market surveillance. *Build:* the single AI seam with per-item accept/reject, model and version stamping, an output log, a kill switch per hospital, and a local-model option for localising countries.

**Secondary use under governance, not consent.** EHDS Health Data Access Bodies, England's trusted research environments, and India's Health Data Management Policy all move towards "access to data in a secure environment" with an opt-out. *Build:* research and analytics as a separate tenant or role with de-identification, an opt-out register enforced before any query, and data-use agreements recorded.

**Patient access and portability as enforceable rights.** US information-blocking enforcement, EHDS access and portability rights, DPDP rights from 2027, and ABDM PHR apps. *Build:* a patient portal with fast, complete record download in standard formats, a "who saw my record" view, and access requests tracked against legal deadlines.

**Localisation and sovereignty.** The UAE, Saudi Arabia, India's negative list, and China all restrict where health data may go, and the trend is towards more restriction. *Build:* on-premise and in-country deployment as the default, provable residency (no silent telemetry abroad), configurable per country.

**Candour, safety and cybersecurity duties.** Singapore's HIB, NIS2 in the EU (hospitals as essential entities), and US HHS cybersecurity goals point to breach timelines measured in hours, and to safety incidents disclosed to patients. *Build:* incident and breach workflows with legal-deadline timers per country pack, and tamper-evident audit logs.

---

## Top lessons for MedBrains (summary)

1. **Trust is the product.** Every failed national data project failed on consent and visibility. Make consent, opt-out and "who accessed my record" core, never set as a hidden default (ABHA, care.data, My Health Record).
2. **Never let money or paperwork block care.** Emergency registration and stabilisation must not depend on payment (EMTALA, CEA). Controlled-drug paperwork must be quick enough that wards keep stocking morphine (NDPS 2014).
3. **Open data out by design.** Standard export, a documented API and no data-release fees. Lock-in gets regulated, and being open source is MedBrains' advantage (Cures Act, EHDS).
4. **Build the scandal-proof controls now:** candour workflow, implant traceability, Form F before the report, tamper-evident audit. Laws arrive after the headline, and enforcement eventually catches up (Francis, PIP, PCPNDT, HIPAA).
5. **The AI seam and the medical-device boundary.** Provenance, human acceptance per output, and separable, versioned clinical decision support, so EU AI Act and MDR obligations can be met without a rewrite.

---

## Sources

*Primary sources first, then analysis and journalism. URLs were accessed or confirmed through search on 1 December 2026, unless marked as from background knowledge.*

**India**
- *K.S. Puttaswamy v Union of India* (2017), privacy judgment: https://indiankanoon.org/doc/91938676/
- *K.S. Puttaswamy v Union of India* (2018), Aadhaar judgment: https://indiankanoon.org/doc/127517806/
- Srikrishna Committee report (2018): https://www.meity.gov.in/writereaddata/files/Data_Protection_Committee_Report.pdf
- PIB, DPDP Rules 2025 note: https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf
- Bar & Bench on DPDP Rules: https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025
- Legal500 on the DPDP timeline: https://www.legal500.com/intelligence/india/privacy/dpdp-act-compliance-mandate
- Hogan Lovells on DPDP: https://www.hoganlovells.com/en/publications/indias-digital-personal-data-protection-act-2023-brought-into-force-
- Bar & Bench on Section 44(3) and RTI: https://www.barandbench.com/columns/section-443-of-the-dpdp-act-cloaking-indias-right-to-know-in-secrecy
- LiveLaw on Section 17 and the PIL: https://www.livelaw.in/articles/digital-personal-data-protection-act-state-processing-without-consent-proportionality-537036
- The Wire, fact-check on Section 44(3): https://thewire.in/law/fact-check-ashwini-vaishnaw-section-44-3-dpdpa-rti-act
- *CEHAT v Union of India* (2001): https://api.sci.gov.in/jonew/judis/19363.pdf ; IJME commentary: https://ijme.in/articles/the-supreme-court-judgment-dated-may-4-2001-in-the-pndt-act-1994/?galley=html
- Clinical Establishments Act text: https://www.indiacode.nic.in/handle/123456789/2048 ; MoHFW portal: https://clinicalestablishments.mohfw.gov.in/en/about-us
- Down to Earth on IMA opposition to the CEA: https://www.downtoearth.org.in/coverage/health-act-faces-hurdles-38895
- Tribune, IMA Haryana calls the CEA "anti-doctor": https://www.tribuneindia.com/news/archive/haryana/clinical-establishment-act-anti-doctor-ima-513388
- HRW on the NDPS 2014 amendment: https://www.hrw.org/news/2014/02/21/india-major-breakthrough-pain-patients
- IJME on access to controlled medicines after 2014: https://ijme.in/articles/access-to-controlled-medicines-for-palliative-care-in-india-gains-and-challenges/
- Health Poverty Action briefing on morphine access: https://www.healthpovertyaction.org/wp-content/uploads/2019/12/India-opioid-crisis-briefing.pdf
- *Swasthya Adhikar Manch v Union of India*, review article on trial deaths and Rule 122DAB: https://pmc.ncbi.nlm.nih.gov/articles/PMC5553263
- Lok Sabha answer on trial compensation: https://eparlib.nic.in/bitstream/123456789/652268/1/151399.pdf
- Down to Earth, Supreme Court on trial compensation: https://www.downtoearth.org.in/news/drug-trials-sc-pulls-up-centre-for-not-compensating-victims-who-suffered-severe-adverse-effects-44114
- Counterview, 2026 SAM data on trial deaths: https://www.counterview.net/2026/04/staggering-toll-of-clinical-trials-8205.html
- ThePrint on Health IDs via CoWIN: https://theprint.in/health/used-aadhaar-for-covid-vaccine-modi-govt-created-your-digital-health-id-without-asking-you/742958
- MoHFW press release (Feb 2022): https://pib.gov.in/PressReleasePage.aspx?PRID=1795425
- Lok Sabha answer on ABHA via CoWIN (2024): https://eparlib.sansad.in/bitstream/123456789/2983662/1/AU912_zPFLKv.pdf
- Privacy International on Health IDs: https://privacyinternational.org/examples/4600/health-ids-india-voluntary-or-mandatory
- Mental Healthcare Act 2017 (India Code, from background knowledge): https://www.indiacode.nic.in/handle/123456789/2249

**United States**
- HHS, Cignet first civil money penalty: https://www.hhs.gov/hipaa/for-professionals/compliance-enforcement/examples/cignet-health/index.html
- CDT on the first HIPAA civil money penalty: https://cdt.org/insights/the-first-hipaa-civil-monetary-penalty/
- CMS, EMTALA (background knowledge): https://www.cms.gov/medicare/regulations-guidance/legislation/emergency-medical-treatment-labor-act
- Schiff et al., "Transfers to a public hospital", NEJM 1986 (background knowledge): https://www.nejm.org/doi/full/10.1056/NEJM198602273140905
- ONC Cures Act final rule, Federal Register 1 May 2020: https://www.govinfo.gov/content/pkg/FR-2020-05-01/html/2020-07419.htm
- Fierce Healthcare on Faulkner's letter: https://www.fiercehealthcare.com/tech/epic-ceo-sends-letter-to-hospital-customers-urging-them-to-speak-out-against-onc
- STAT on Epic's lobbying: https://www.statnews.com/2020/01/27/epic-block-proposed-data-rule/
- Becker's on the 66 signatories: https://beckershospitalreview.com/ehrs/epic-ceo-judy-faulkner-asks-hospitals-to-oppose-hhs-interoperability-rule.html
- HHS information-blocking crackdown (2025): https://www.hhs.gov/press-room/hhs-crackdown-health-data-blocking.html
- OIG enforcement alert (2025): https://www.oig.hhs.gov/documents/special-advisory-bulletins/10930/information-blocking-enforcement-alert-2025.pdf
- DLA Piper analysis: https://www.dlapiper.com/en-us/insights/publications/2025/09/hhs-steps-up-enforcement-on-health-information-blocking
- DOJ, eClinicalWorks settlement (background knowledge): https://www.justice.gov/opa/pr/electronic-health-records-vendor-pay-155-million-settle-false-claims-act-allegations
- CDC, Tuskegee timeline (background knowledge): https://www.cdc.gov/tuskegee/about/timeline.html
- Belmont Report (HHS OHRP): https://www.hhs.gov/ohrp/regulations-and-policy/belmont-report/index.html
- Obermeyer et al., *Science* 2019 (background knowledge): https://www.science.org/doi/10.1126/science.aax2342

**United Kingdom**
- Francis Report, government response: https://www.gov.uk/government/news/francis-report-on-mid-staffs-government-accepts-recommendations
- Health Foundation on the Francis inquiry: https://www.health.org.uk/reports-and-analysis/briefings/about-the-francis-inquiry
- Full Fact on excess-death figures: https://fullfact.org/health/first-do-no-harm-are-hospitals-failing-their-patients/
- Information Governance Review 2013, "To share or not to share" (background knowledge): https://www.gov.uk/government/publications/the-information-governance-review
- NDG review of data security, consent and opt-outs (2016): https://www.gov.uk/government/publications/review-of-data-security-consent-and-opt-outs
- Digital Health, care.data closed: https://digitalhealth.net/2016/07/care-data-dumped-after-caldicott-review
- medConfidential, care.data history: https://medconfidential.org/care-data-2013-2016/
- The Conversation on care.data and type 2 opt-outs: https://theconversation.com/care-data-has-been-scrapped-but-your-health-data-could-still-be-shared-62181
- NDG statement on GPDPR: https://gov.uk/government/news/national-data-guardian-statement-on-the-general-practice-data-for-planning-and-research-gpdpr-programme
- Computer Weekly on GPDPR opt-outs: https://www.computerweekly.com/news/252505760/Over-a-million-opt-out-of-NHS-data-sharing
- Institute for Government case study on GPDPR: https://www.instituteforgovernment.org.uk/sites/default/files/2023-01/data-sharing-gpdpr.pdf

**European Union**
- GDPR, Regulation 2016/679 (background knowledge): https://eur-lex.europa.eu/eli/reg/2016/679/oj
- MDR, Regulation 2017/745 (background knowledge): https://eur-lex.europa.eu/eli/reg/2017/745/oj
- AI Act, Regulation 2024/1689 (background knowledge): https://eur-lex.europa.eu/eli/reg/2024/1689/oj
- Taylor Wessing on the Digital Omnibus deal: https://taylorwessing.com/en/insights-and-events/insights/2026/05/the-eu-digital-omnibus-on-ai-what-the-political-deal-means
- Heuking on the Omnibus: https://www.heuking.de/en/news-events/newsletter-articles/detail/ai-omnibus-2026-trilogue-agreement-on-amendments-to-the-ai-act-brings-longer-deadlines-and-less-bureaucracy.html
- Sidley on medtech: https://www.sidley.com/en/insights/newsupdates/2025/12/eu-digital-omnibus-implications-for-medtech-companies
- EHDS, Regulation 2025/327: https://eur-lex.europa.eu/eli/reg/2025/327/oj ; Commission page: https://health.ec.europa.eu/ehealth-digital-health-and-care/european-health-data-space-regulation-ehds_en
- A&O Shearman on EHDS requirements for EHR systems: https://www.aoshearman.com/en/insights/ao-shearman-on-life-sciences/european-health-data-space-regulation-sets-requirements-for-electronic-health-record-systems

**Others**
- Australian Parliament, law-enforcement access to My Health Record: https://www.aph.gov.au/About_Parliament/Parliamentary_Departments/Parliamentary_Library/FlagPost/2018/July/Law_enforcement_access_to_MHR_data
- Senate committee, key issues: https://aph.gov.au/Parliamentary_Business/Committees/Senate/Community_Affairs/MyHealthRecords/Report/c02
- iTnews, 2.5 million opt-outs: https://www.itnews.com.au/news/millions-opt-out-of-my-health-record-519572
- UAE Federal Law No. 2 of 2019: https://elaws.moj.gov.ae/UAE-MOJ_LC-En/00_Health/UAE-LC-En_2019-02-06_00002_Kait.html?val=EL1
- Al Tamimi on Resolution 51/2021 exceptions: https://www.tamimi.com/law-update/january-2022/articles/setting-healthy-boundaries-regulated-exemptions-to-restrictions-on-the-transfer-the-health-data-outside-of-the-uae/
- US trade.gov on UAE health data flows: https://www.trade.gov/market-intelligence/united-arab-emirates-regulations-limit-cross-border-health-data-flows
- Singapore MOH on the Health Information Bill: https://www.moh.gov.sg/newsroom/health-information-bill-to-support-coordinated-care-across-singapore-s-healthcare-ecosystem/
- gov.sg explainer: https://www.gov.sg/explainers/parliament-jan2026/
- Baker McKenzie on the Bill's passage: https://www.bakermckenzie.com/en/insight/publications/2026/01/singapore-health-information-bill-passed-in-parliament
- SingHealth Committee of Inquiry report (background knowledge): https://www.mci.gov.sg/resources/coi-report-singhealth
- Brazil LGPD, Law 13.709/2018 (background knowledge): https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
- Kenya, Katiba Institute Huduma judgment (2021): https://new.kenyalaw.org/akn/ke/judgment/kehc/2021/122/eng@2021-10-14
- Privacy International on DPIAs and ID systems: https://privacyinternational.org/news-analysis/4778/data-protection-impact-assessments-and-id-systems-2021-kenyan-ruling-huduma
- FPF analysis of the Huduma ruling: https://fpf.org/blog/how-the-kenyan-high-court-temporarily-struck-down-the-national-digital-id-card-context-and-analysis/
- Biometric Update on Maisha Namba (2023): https://www.biometricupdate.com/202312/history-repeats-with-kenyan-high-court-blocking-maisha-namba-for-lack-of-dpia

**Global ethics (background knowledge)**
- Nuremberg Code text (US HHS): https://history.nih.gov/display/history/Nuremberg+Code
- WMA Declaration of Helsinki: https://www.wma.net/policies-post/wma-declaration-of-helsinki/
- Beecher, "Ethics and clinical research", NEJM 1966: https://www.nejm.org/doi/full/10.1056/NEJM196606162742405

*Note on verification:* The searches for this note confirmed the dates and figures for DPDP, EHDS, the AI Omnibus, Singapore's HIB, Kenya, the Epic campaign, information-blocking enforcement, Cignet, care.data and GPDPR, My Health Record and the Swasthya Adhikar Manch case. Items listed as "background knowledge" are well-established, but I did not re-fetch them for this note. Claims I could not confirm are marked **[unverified]** in the text.
