# Why health laws exist: the stories behind them

*Research note for MedBrains, 1 December 2026. Each law below is told as a story: what set it off, who pushed it and why, the moral case, who fought it and what they won, what changed in practice, and the lesson for a hospital system. Facts come from law texts, judgments, inquiry reports and regulators first, then reputable reporting. Anything I could not confirm is marked **[unverified]**. Where sources disagree, both figures are given.*

---

## Part 1: India

### 1. Digital Personal Data Protection Act 2023 and the DPDP Rules 2025

**Trigger.** India had no general privacy law, only the thin Section 43A of the IT Act and the 2011 SPDI Rules. The turning point was a court case about Aadhaar, not a breach. While the Aadhaar challenges were being heard in 2015, the government argued that Indians had no fundamental right to privacy. A nine-judge bench answered that argument in *Justice K.S. Puttaswamy v Union of India* (24 August 2017). It held unanimously that privacy, including informational privacy, is a fundamental right under Article 21, and urged the state to pass a data protection law.

**Who pushed it and why.** In July 2017, a week before the judgment, the government set up a committee under Justice B.N. Srikrishna. Its July 2018 report and draft bill were modelled loosely on the GDPR: a strong regulator, "sensitive personal data" (health included) with extra protection, and data localisation. The Personal Data Protection Bill 2019 that followed widened the government's power to exempt its own agencies. Srikrishna was widely reported as warning that the change could turn India into an "Orwellian state". A Joint Parliamentary Committee spent two years on the bill and proposed 81 amendments. The government withdrew it in August 2022 and brought in a much shorter text, which became the DPDP Act in August 2023. Political drivers: the Puttaswamy mandate, trade pressure (GDPR adequacy, cross-border data flows), the ambitions of India's digital public infrastructure, and Big Tech's lobbying against localisation.

**Moral argument.** Personal data is an extension of the person. Consent should be meaningful, and people need a remedy when their data is misused.

**Who resisted, and what they won.**
- *The government kept its own exemptions.* Under Section 17 the Centre can exempt any state agency on grounds such as sovereignty or public order. Critics, including a Delhi High Court PIL against Sections 17–21, 23, 29 and 44, argue this places the state outside the law.
- *Industry won.* The final Act dropped hard localisation, using a negative list for transfers instead. It dropped "sensitive personal data", so health data gets no special category. It dropped the right to compensation for individuals.
- *Transparency lost.* Section 44(3) amends RTI Act Section 8(1)(j) to exempt personal information outright. The Srikrishna draft had allowed refusal only where disclosure caused specific harm. More than 120 opposition MPs called for repeal in March 2025, and civil-society groups such as SFLC.in campaigned against it.
- *The regulator is weaker.* The Data Protection Board is appointed by the Centre, with four members, and operates fully digitally.

**What changed in practice.** The DPDP Rules were notified on 13 November 2025; some sources say 14 November. The Board took effect immediately. Most obligations phase in over 12–18 months, with the end date in May 2027. The SPDI Rules apply in the meantime. Penalties can reach ₹250 crore per breach. Health data is ordinary personal data under the Act, but the Rules add verifiable parental consent for children, with a carve-out for healthcare. They also require breach notification and security safeguards, and create registered "consent managers". The verdict on enforcement must wait until 2027.

**Lesson for MedBrains.** Do not wait for the law to say "health is special". Build health-grade protection (purpose-bound consent, logged access, breach workflow) as the default. A weak Indian floor does not excuse a product meant for other countries too.

### 2. Aadhaar and *Puttaswamy II* (2018)

**Trigger.** Aadhaar started in 2009 as a voluntary ID with no statutory basis. By 2016–17 it had become a practical requirement for rations, pensions, bank accounts, phones and school admissions. There were reports of welfare denied because fingerprints failed to authenticate. The Aadhaar Act 2016 was passed as a "Money Bill", which bypassed the Rajya Sabha.

**Who pushed it and why.** Two governments backed it to cut welfare "leakage". Petitioners included retired Justice Puttaswamy, academics, and activists for the right to food.

**Moral argument.** On one side, inclusion: a poor person gets an identity and direct benefit transfer. On the other, dignity: a citizen should not need biometric authentication to eat, and a single identifier allows profiling.

**Who resisted, and what they won.** The September 2018 judgment, by a 4:1 majority, upheld Aadhaar for subsidies and welfare under Section 7. It struck down Section 57, which had let private companies demand Aadhaar. It also read down the national-security disclosure provision and the retention of authentication logs. Justice Chandrachud dissented, holding that the Money Bill route was unconstitutional. The state kept the welfare uses. Private companies lost mandatory eKYC, although a 2019 amendment brought back "voluntary" offline use.

**What changed in practice.** Aadhaar remains everywhere in public schemes, ABHA creation included. The judgment established a proportionality test (legitimate aim, necessity, least restrictive means, safeguards) that now applies to every state data project.

**Lesson for MedBrains.** Never make Aadhaar, or any national ID, a precondition for care. Offer alternative identifiers, mask or tokenise ID numbers, and store only what the scheme being claimed actually needs.

### 3. PCPNDT Act (sex selection)

**Trigger.** From the late 1970s, amniocentesis and later portable ultrasound let families learn the sex of a fetus and abort girls. Clinics advertised "pay ₹500 now, save ₹50,000 later" (the dowry). Census figures for the child sex ratio fell from 945 girls per 1,000 boys in 1991 to 927 in 2001 and about 918–919 in 2011.

**Who pushed it and why.** Women's groups in Maharashtra campaigned first, and Maharashtra passed its own law in 1988. The national PNDT Act followed in 1994 and came into force in 1996. It was barely enforced. In *CEHAT v Union of India*, filed in 2000, the Supreme Court found in May 2001 that neither the Centre nor the states had implemented the Act. It issued continuing directions. The Act was amended in 2003 to cover pre-conception sex selection and ultrasound, and renamed PCPNDT.

**Moral argument.** Sex selection is gender discrimination before birth. The law was framed as regulating a technology, not restricting abortion, so as to keep MTP rights intact.

**Who resisted, and what they won.** Radiologists' associations protested heavily. They argued that clerical errors in the mandatory Form F were being prosecuted as if they were sex determination, and some called strikes. They won some changes to inspection procedures in several states. **[unverified: national rule changes specifically attributed to these strikes]**

**What changed in practice.** Every ultrasound must now be registered, logged on Form F, and records kept for two years. Some states require "silent observer" trackers on machines. Convictions are rare compared with the scale of the practice. The sex ratio at birth has improved somewhat in recent national surveys, but researchers dispute how much of that is due to the law.

**Lesson for MedBrains.** Treat Form F and the ultrasound register as mandatory, complete-before-report workflow, not a report generated afterwards. Never display or export fetal sex in obstetric ultrasound outputs, and make the audit trail tamper-evident.

### 4. NDPS Act 1985 and the 2014 amendment (pain patients)

**Trigger.** India passed the NDPS Act in 1985 partly to meet its obligations under the UN drug conventions and partly in response to US pressure on trafficking. It is a strongly punitive law, with long minimum sentences and, later, the death penalty for repeat offences. Every state wrote its own licensing rules for morphine. Pharmacists and hospitals responded by not stocking it at all. Medical morphine use is reported to have fallen by about 97% after 1985 **[unverified: figure comes from advocacy and secondary sources]**. Human Rights Watch documented cancer patients dying in severe pain. A Pallium India and HRW survey found that most first-time patients at four regional cancer centres travelled more than 100 km for pain relief.

**Who pushed it and why.** Palliative-care physicians, notably Dr M.R. Rajagopal of Pallium India, worked with HRW and spent a decade on court petitions and lobbying. The NDPS (Amendment) Act 2014 created a category of "essential narcotic drugs" under a single central rule-making power, so one licence works across states.

**Moral argument.** Freedom from severe pain is part of the right to health. Controlling drugs must not mean leaving the dying untreated.

**Who resisted, and what they won.** Enforcement agencies and state excise departments were more passive than openly opposed. The same 2014 amendment also brought in tougher provisions for small-quantity offences. In practice, state-level inertia won: implementing rules came in 2015, but awareness stayed low.

**What changed in practice.** Recognised Medical Institutions can now stock morphine under simpler rules. Reviews from 2015–16 found little change on the ground. One briefing estimated that morphine supply still met only about 4% of need.

**Lesson for MedBrains.** Controlled-drug compliance software should *enable* lawful access, not only block it. Make the NDPS register, the dual-sign witness and RMI stock reconciliation fast, so the paperwork is never the reason a ward stops stocking morphine.

### 5. Clinical Establishments (Registration and Regulation) Act 2010

**Trigger.** Most Indian care is private and was largely unregulated: no minimum standards, no published prices, and patients refused emergency care. Health is a state subject, so Parliament legislated under Article 252 at the request of a few states. Other states had to adopt the Act by resolution.

**Who pushed it and why.** The Health Ministry and public-health and patient-rights advocates. The Act requires registration, minimum standards, display of rates, standard treatment guidelines, and stabilisation of emergency patients. Its 2012 Rules add charging within a range set by government.

**Moral argument.** Patients cannot judge quality or price when they are in crisis, so the state should set a floor.

**Who resisted, and what they won.** The Indian Medical Association led the opposition. It argued that small clinics could not afford the infrastructure standards, that rate regulation was unworkable, and that the Act favoured corporate hospitals. Its Haryana branch called it "anti-doctor". IMA Tamil Nadu persuaded its state not to adopt it, and branches in Punjab and Delhi threatened litigation. Many states preferred their own laws or kept older registration Acts that were rarely enforced. The result: only around a dozen states and some UTs adopted it, and sources disagree on the exact list. Price regulation in particular has largely not been implemented.

**What changed in practice.** In adopting states, registration happens on a central portal. Enforcement of standards and rates is weak. Price-transparency fights continue in court. In 2024 the Supreme Court pressed the Centre to notify rates under the Rules.

**Lesson for MedBrains.** Ship rate display, itemised estimates and emergency-stabilisation documentation as per-hospital settings that are switched on by default. Price transparency is coming one way or another, and a hospital whose system makes it easy has less to fear from it.

### 6. New Drugs and Clinical Trials Rules 2019

**Trigger.** After 2005, rules were relaxed to attract global trials, and India's trial numbers rose sharply. Official figures later showed about 2,868 trial deaths between 2005 and 2012, of which 89 were found to be trial-related; some sources give slightly different totals. There were also specific scandals. Trials at Indore's MY Hospital enrolled poor and mentally ill patients. Survivors of the Bhopal gas disaster were reportedly enrolled. HPV vaccine studies run by PATH in Andhra Pradesh and Gujarat in 2009–10 enrolled tribal girls, using hostel wardens to give consent. A parliamentary committee condemned those studies in 2013. The Standing Committee's 59th report in 2012 described CDSCO as captured by industry.

**Who pushed it and why.** Swasthya Adhikar Manch, an Indore NGO, filed a PIL (W.P.(C) 33/2012). In its 2013 orders the Supreme Court halted many approvals, said the state could compensate victims and recover the money from sponsors, and demanded reform. The government added Rule 122DAB (compensation for trial injury or death) in January 2013. It required audio-video recording of consent, later narrowed to vulnerable participants. The 2019 Rules consolidated all of this.

**Moral argument.** Poor Indians must not become cheap test subjects for global pharma. Consent must be real, and harm must be compensated whether or not anyone was at fault.

**Who resisted, and what they won.** Industry and CROs argued that the compensation rules, which covered even injuries unrelated to the trial in early drafts, would drive trials out of India. Trial numbers did fall sharply in 2013–14. The 2019 Rules rebalanced in their favour: a compensation formula, 30-day approval timelines for drugs developed in India, and waivers of local trials for drugs approved in certain countries.

**What changed in practice.** Ethics committees must be registered. Serious adverse events must be reported within set deadlines. Compensation follows a formula. Activists continue to say the system is underpowered: in 2026 SAM was still asking for the compensation mechanism to be overhauled.

**Lesson for MedBrains.** In research modules, consent must be versioned, recorded and re-confirmable, with a full SAE timeline. Keep research access separate from care access, so that no doctor's clinical access silently becomes a recruitment list.

### 7. Ayushman Bharat Digital Mission (ABDM)

**Trigger.** The 2017 National Health Policy and the 2019 National Digital Health Blueprint aimed at a federated health-data network. COVID-19 and CoWIN gave it scale.

**Who pushed it and why.** The National Health Authority, as part of India's "digital public infrastructure" model (Aadhaar, UPI, DEPA). It launched as a pilot in August 2020 and nationally in September 2021. Records stay with providers, the ABHA number links them, and a consent manager approves each data flow. The design follows DEPA's consent artefact.

**Moral argument.** Patients should own and move their records, and care should be continuous across providers.

**Who resisted, and what they won.** In 2021 ThePrint reported that Health IDs were created for CoWIN users who verified with Aadhaar, without specific consent. Officials quoted anonymously admitted the issue had been discussed internally. The government says consent was taken by vaccinators. Parliament was told that about 13 crore ABHAs were created through CoWIN by November 2024. Critics such as the Internet Freedom Foundation, CIS and Privacy International point out that ABDM runs on a policy (the Health Data Management Policy), not a statute. It started before DPDP existed, and enrolment risks becoming a condition of access to schemes. In this case the critics have won more scrutiny, not any structural change.

**What changed in practice.** Hundreds of millions of ABHAs exist, but the number of linked records and real consent flows is far smaller. Incentive schemes pay facilities per linked record. The consent architecture is sound on paper. How well it works depends on how each app designs its consent screens.

**Lesson for MedBrains.** Never create or link an ABHA as a side effect of registration. Ask separately and explicitly, record the consent artefact, make decline as easy as accept, and register the patient whether or not they agree.

### 8. Mental Healthcare Act 2017

**Trigger.** The 1987 Mental Health Act was custodial. India ratified the UN Convention on the Rights of Persons with Disabilities in 2007 and had to bring its law into line. In 2001 a fire at the Erwadi faith-healing shrine killed 28 people with mental illness who had been chained there, a lasting symbol of abuse.

**Who pushed it and why.** The Health Ministry, a drafting group drawn from user and survivor organisations, psychiatrists and lawyers, with backing from the WHO and the CRPD framework.

**Moral argument.** People with mental illness keep their legal capacity and dignity. Suicidal distress needs care, not prosecution.

**Who resisted, and what they won.** Some psychiatrists objected to advance directives and Review Board oversight as burdensome and dangerous in emergencies. **[unverified: extent of organised opposition from the Indian Psychiatric Society]** Section 115 did not repeal IPC Section 309, which criminalised attempted suicide. Instead it presumes "severe stress", so no one is prosecuted unless the contrary is proved. That was a legal compromise.

**What changed in practice.** The Act provides advance directives, nominated representatives, Mental Health Review Boards, a ban on unmodified ECT, and a duty on the state to care for people who attempt suicide. Many states were slow to set up Review Boards. In 2023 the Bharatiya Nyaya Sanhita dropped the general offence of attempted suicide, but kept a narrower offence of attempting suicide to coerce a public servant.

**Lesson for MedBrains.** Build advance directives, nominated representatives and supported admission as first-class records shown at admission. Code a self-harm presentation as a clinical pathway, never as a medico-legal flag that triggers police reporting by default.

---

## Part 2: United States

### 9. HIPAA (1996)

**Trigger.** Clinton's health-reform plan failed in 1994. The bipartisan Kennedy–Kassebaum bill was a modest fallback. Its purpose was insurance *portability*: people who changed jobs should not lose cover because of a pre-existing condition.

**Who pushed it and why.** Insurers and providers wanted the bill's "Administrative Simplification" title, which standardised electronic claims to cut paperwork costs. Moving claims onto networks raised obvious privacy concerns. So Congress gave itself until 1999 to pass a privacy law, and said that if it failed, HHS would write the rules. Congress did fail. HHS issued the Privacy Rule in December 2000. In 2002 the Bush administration amended it, removing the requirement for patient consent for treatment, payment and operations. Compliance began in April 2003.

**Moral argument.** Electronic efficiency should not cost confidentiality. In practice the Privacy Rule was an afterthought to a billing standard.

**Who resisted, and what they won.** Industry won consent-free use for treatment, payment and operations. It also won a narrow scope: HIPAA covers providers, plans and clearinghouses, not apps, data brokers or employers.

**What changed in practice.** For years enforcement was complaint-driven and aimed at "voluntary compliance". The first resolution agreement came in 2008 (Providence, $100,000). The first civil money penalty came only in 2011: $4.3 million against Cignet Health, mostly for refusing to cooperate with the investigation and for denying patients access to their records. Before HITECH, penalties were capped at $100 per violation and $25,000 a year. Ironically, denial of patient access has become one of OCR's main enforcement themes.

**Lesson for MedBrains.** Privacy added afterwards to a billing system ends up with billing-shaped holes. Treat "the patient gets their own record quickly" as a core feature. The first US privacy penalty was for refusing patients their records.

### 10. EMTALA (1986)

**Trigger.** "Patient dumping": private hospitals transferring uninsured, mostly poor and minority patients to public hospitals, sometimes while they were unstable. A 1986 NEJM study of transfers to Cook County Hospital in Chicago found most were sent for lack of insurance, and some patients died. Media stories about women in labour turned away added to the pressure.

**Who pushed it and why.** Congress, inside the COBRA budget act. The obligation is tied to Medicare participation, so it reaches almost every hospital.

**Moral argument.** No one should die at an emergency department door because they cannot pay.

**Who resisted, and what they won.** Hospitals objected to an *unfunded mandate*: it requires screening and stabilisation but pays nothing. They won exactly that, since no funding came with it. Supporters say this is why the uncompensated burden fell on emergency departments.

**What changed in practice.** Every patient must receive a medical screening exam and stabilisation, and transfers need certification. Civil penalties are enforced by the HHS OIG, and CMS investigates. Enforcement is complaint-based and modest. Since 2022 EMTALA has also been a battleground over emergency abortion care.

**Lesson for MedBrains.** Triage and treatment must never wait on billing. Workflow must not let payment or deposit status block or delay emergency registration. This matches India's Clinical Establishments Act stabilisation duty and court rulings on emergency care.

### 11. HITECH Act (2009)

**Trigger.** The 2008 financial crisis. The stimulus package (ARRA) needed "shovel-ready" spending, and the Bush and Obama administrations had both set goals for electronic records.

**Who pushed it and why.** The Obama administration and ONC under David Blumenthal. Medicare and Medicaid incentive payments (estimated at about $27 billion at the start; later payments were reported to be higher **[unverified: final total]**) went to providers who adopted *certified* EHRs and showed "Meaningful Use". HITECH also strengthened HIPAA: higher penalties, a breach notification rule, and direct liability for business associates.

**Moral argument.** Paper records kill people through lost information and errors, and digitisation saves lives and money.

**Who resisted, and what they won.** Vendors shaped the certification criteria. Providers resisted the later stages of Meaningful Use and won delays and softer requirements. Meaningful Use was folded into MACRA's "Promoting Interoperability" in 2015–18.

**What changed in practice.** Hospital EHR adoption rose from a small minority to nearly all. But the subsidy pushed buyers towards large, certified, billing-optimised systems, and the market consolidated around Epic and Cerner (now Oracle Health). Clinician burnout and "click burden" became a recognised problem. Vendors of certified products were caught gaming certification. In 2017 eClinicalWorks paid $155 million to settle False Claims Act allegations that it rigged certification tests.

**Lesson for MedBrains.** Subsidies reward checkbox compliance, and clinicians pay for it in clicks. Design for the clinical workflow first and the compliance report second, and make certification evidence real and testable.

### 12. 21st Century Cures Act: information-blocking rule

**Trigger.** After HITECH, data still did not flow. Vendors and hospitals used fees, contracts and technical barriers to keep records, and patients, locked in. Congress and ONC described this as "information blocking".

**Who pushed it and why.** The bipartisan Cures Act (December 2016) banned information blocking. ONC's 2020 rule defined it, created eight exceptions, required standardised APIs (FHIR) and patient access through third-party apps.

**Moral argument.** Patients' data belongs to their care, not to a vendor's moat.

**Who resisted, and what they won.** In January 2020 Epic's CEO Judy Faulkner emailed large hospital customers asking them to sign a letter opposing the rule. Sixty-six health-system leaders signed. Epic argued that it threatened privacy (consumer apps outside HIPAA), intellectual property, and that the scope went beyond the statute. Patient advocates criticised the campaign publicly. Industry won delays: compliance moved to April 2021, the full data scope to October 2022, and provider "disincentives" came only in 2024. It also won exceptions and a phased scope.

**What changed in practice.** Patient-access APIs now exist. Enforcement was slow. In September 2025 HHS announced a "crackdown": OIG penalties of up to $1 million per violation for developers and networks, and CMS disincentives for providers. By then more than 1,300 complaints had reached ONC's portal. I found no confirmed public penalty against a developer yet **[unverified]**.

**Lesson for MedBrains.** Lock-in eventually gets regulated, and an open-source system should sit on the right side of that. Ship standard export (FHIR bulk and patient access), document the API, never charge to release data, and log and justify every refusal.

### 13. Tuskegee → Belmont Report → Common Rule

**Trigger.** From 1932 to 1972 the US Public Health Service followed about 600 Black men in Macon County, Alabama: about 400 with syphilis and 200 controls. It withheld treatment even after penicillin became standard care in the late 1940s. A PHS employee, Peter Buxtun, raised concerns internally and then went to the press. The AP's Jean Heller broke the story in July 1972.

**Who pushed it and why.** Senate hearings led by Edward Kennedy (1973), and the National Research Act 1974. That Act created the National Commission, which wrote the Belmont Report (1979). The federal Common Rule followed in 1991 and was revised in 2018. A class action brought by survivors settled in 1974. President Clinton apologised in 1997.

**Moral argument.** The Belmont Report sets out three principles: respect for persons (informed consent), beneficence (minimise harm), and justice (do not load research burdens onto the poor and powerless).

**Who resisted, and what they won.** Researchers and institutions accepted IRBs, but the Common Rule covers only federally funded research. Privately funded research falls under FDA rules or nothing. The 2018 revision eased secondary research use ("broad consent", exemptions).

**What changed in practice.** IRBs are universal in academic research. Tuskegee left a lasting legacy of distrust of medicine in Black communities, which researchers have measured in later health behaviour.

**Lesson for MedBrains.** Breaches of trust last for generations. Any research or secondary-use feature needs ethics approval recorded, consent scope enforced in code, and a "justice" check on who carries the risk.

---


Continued in [law-stories-2.md](law-stories-2.md): the UK, the EU, other countries, global research ethics, patterns across countries, where regulation is heading, and the sources for both parts.
