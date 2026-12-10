//! Centralized permission constants.
//!
//! Single source of truth for all permission codes, mirroring
//! the frontend `P` object in `packages/types/src/permissions.ts`.
//!
//! The flat list of every code, for questions such as "every code in module
//! `opd`", is `crate::access::catalogue::all_codes`, read from this file.

pub mod dashboard {
    pub const VIEW: &str = "dashboard.view";
}

/// The hospital's own marks: its emblem, name banner and display name.
///
/// Held by every staff role, because the app header and the patient card show
/// them to everyone. It reads only those three branding keys, never the rest
/// of the branding settings, which stay with `admin.settings.branding.manage`.
pub mod branding {
    /// See the hospital's emblem and name.
    /// See the hospital's emblem, name banner and display name in the app header.
    pub const VIEW: &str = "branding.view";
}

/// Sticky notes: a person's own notes, shared to department boards or colleagues.
///
/// Notes are for the ward's logistics — rotas, reminders, a broken monitor —
/// never for patient information, which belongs in the chart where it is
/// audited and consented.
pub mod notes {
    /// Keep notes and share them.
    /// Write your own notes and share them to department boards or with colleagues.
    pub const USE: &str = "notes.use";
    /// Take notes off a department board.
    /// Remove a note from the board of a department you belong to, whoever wrote it.
    pub const MODERATE: &str = "notes.moderate";
}

/// Workflow automation.
///
/// `ACTIVATE` is separate from `MANAGE` on purpose: building a workflow is
/// harmless, and arming one is the moment it gains the authority to act on its
/// own. Whoever activates it lends it their permissions, so that is the step
/// worth gating separately.
pub mod automation {
    pub const VIEW: &str = "automation.view";
    pub const MANAGE: &str = "automation.manage";
    pub const ACTIVATE: &str = "automation.activate";
    pub const RUN: &str = "automation.run";
}

pub mod patients {
    pub const LIST: &str = "patients.list";
    /// Find any patient at the desk.
    ///
    /// A desk lookup, not a browse. It searches every patient in the tenant by
    /// UHID, phone or name and returns identity only — name, UHID, phone, date
    /// of birth, sex — never a chart, never a diagnosis. `patients.list` is
    /// relationship-scoped, so a receptionist could not find a patient a
    /// colleague had registered and the returning patient was registered a
    /// second time, which is how a hospital ends up with two records and half
    /// a history in each. Widening `list` would have handed a tenant-wide
    /// browse to everyone already holding it; this is the narrower grant, and
    /// the lookup is audited like every other read under `/api/patients`.
    pub const FIND: &str = "patients.find";
    pub const VIEW: &str = "patients.view";
    pub const CREATE: &str = "patients.create";
    pub const UPDATE: &str = "patients.update";
    pub const DELETE: &str = "patients.delete";

    pub mod card {
        /// Reprint any patient's cards at the desk.
        ///
        /// A returning patient who lost the card is usually served by a
        /// receptionist who did not register them, and `patients.view` reaches
        /// only patients the caller has a relationship with. This reprints the
        /// identity card and the OPD card for any patient in the hospital:
        /// name, UHID, age, sex, phone and registration date, the same identity
        /// the desk lookup already shows, and on a visit's OPD card its date,
        /// department, doctor and token. Never the address, the email or the
        /// chart.
        pub const REPRINT: &str = "patients.card.reprint";
    }

    pub mod opd_number {
        /// Give an OPD date before today.
        ///
        /// For entering old paper records: the day the OPD number was issued
        /// in the register, before today, never in the future. Only where the
        /// hospital allows backdating. Audited with the old and new date; the
        /// record's own entry time is never changed, and no visit, bill or
        /// token is created for the earlier date.
        pub const BACKDATE: &str = "patients.opd_number.backdate";
    }

    pub mod group_identity {
        /// See a patient's records at other group hospitals.
        ///
        /// Which hospitals in the same group hold a record linked to this
        /// patient — hospital, masked UHID and name, how the link was made —
        /// and the matches waiting for review. Identity only: never a chart.
        /// Clinical records at another hospital are reached only through the
        /// existing consent paths (ABDM, transfers).
        pub const VIEW: &str = "patients.group_identity.view";
        /// Link a patient's records across the group.
        ///
        /// Run the group match for a patient, approve or reject a probable
        /// match from the review queue, and unlink a wrong link, each with a
        /// reason on the record. Records are linked, never merged, and only
        /// in a group whose management declared that it shares records.
        pub const LINK: &str = "patients.group_identity.link";
    }

    pub mod growth {
        /// View a child's growth charts.
        ///
        /// WHO 0-5 year standards and IAP 2015 5-18 year charts, with z-scores
        /// and centiles computed from the weights, lengths and head
        /// circumferences charted at visits, and flags for values beyond
        /// -2/+2 SD or crossing centile lines.
        pub const VIEW: &str = "patients.growth.view";
        /// Record a child's gestation at birth.
        ///
        /// The completed weeks of gestation, which correct a preterm child's
        /// age on the growth charts until two years. A clinical history fact
        /// the charts depend on, so it is kept apart from demographic edits.
        pub const RECORD_GESTATION: &str = "patients.growth.record_gestation";
    }

    pub mod privacy_requests {
        /// See patients' privacy requests.
        ///
        /// The DPDP Act rights register: requests to see, correct or erase
        /// personal data, to name a nominee, and privacy grievances, with
        /// the 90-day answer due date of each.
        pub const LIST: &str = "patients.privacy_requests.list";
        /// Record a patient's privacy request.
        ///
        /// Take down a request the patient makes at the desk, by email or by
        /// phone, so it starts its 90-day clock the day it arrives.
        pub const CREATE: &str = "patients.privacy_requests.create";
        /// Answer a patient's privacy request.
        ///
        /// Close a request as done or refused. A refusal states its reason —
        /// an erasure refused because the law requires the medical record to
        /// be kept, for example.
        pub const DECIDE: &str = "patients.privacy_requests.decide";
    }

    pub mod acquisition {
        /// Correct where a patient came from.
        ///
        /// Set or change the campaign a registered patient is attributed to;
        /// every change is audited.
        pub const UPDATE: &str = "patients.acquisition.update";
    }

    pub mod immunizations {
        /// Record or correct a patient's vaccine doses.
        ///
        /// A dose given here — vaccine, dose number, date, lot number and
        /// route — or one read off the patient's card, recorded as given
        /// elsewhere. A wrong entry is struck off with a reason, never
        /// erased. Each dose is shared with the patient's ABHA as an
        /// immunisation record.
        pub const RECORD: &str = "patients.immunizations.record";
        /// See the immunisation clinic's due list.
        ///
        /// Every child with a dose on record here whose next vaccine is due
        /// or overdue by the hospital's schedule, with the parent's phone,
        /// so the clinic can plan the day and call the ones who missed it.
        pub const DUE_LIST: &str = "patients.immunizations.due_list";
        /// Choose the hospital's immunisation schedule.
        ///
        /// UIP or the IAP schedule, whether JE is given (endemic districts),
        /// and whether parents are sent SMS reminders before a dose is due.
        /// A hospital-wide clinical decision, kept apart from giving doses.
        pub const CONFIGURE: &str = "patients.immunizations.configure";
    }

    pub mod allergies {
        /// Mark a recorded allergy as wrong.
        ///
        /// Retires an allergy as "entered in error" or "refuted" (not
        /// allergic, e.g. after testing) with a recorded reason. The allergy
        /// stops alerting and stays on the chart struck through, with who,
        /// when and why — a clinical record is corrected, never erased. A
        /// wrong penicillin label pushes patients onto broader antibiotics, so
        /// this is a doctor's call.
        pub const VERIFY: &str = "patients.allergies.verify";
    }

    pub mod notes {
        pub const VIEW: &str = "patients.notes.view";
        pub const EDIT: &str = "patients.notes.edit";
    }
}

/// The case sheet: every clinician's dated, signed notes on a visit.
pub mod clinical_notes {
    /// Read a visit's notes.
    /// Signed notes, and drafts as far as the hospital's draft setting allows.
    pub const VIEW: &str = "clinical_notes.view";
    /// Write your own notes.
    /// Start a note or addendum and keep its draft; nurses write nursing
    /// notes, doctors the physician notes.
    pub const WRITE: &str = "clinical_notes.write";
    /// Sign your own notes.
    /// Signing stamps your name and time and locks the note after the
    /// hospital's grace period; revising within it keeps the old version.
    pub const SIGN: &str = "clinical_notes.sign";
    /// Mark a note entered in error.
    /// Your own notes, with a reason; the text stays, struck through.
    pub const MARK_IN_ERROR: &str = "clinical_notes.mark_in_error";
    /// Countersign a resident's note.
    /// Notes signed by the doctors you supervise; return one with a comment
    /// and it goes back to its author to revise.
    pub const COSIGN: &str = "clinical_notes.cosign";
    /// Print a visit's case-sheet notes.
    /// Every signed note with its author, time and signature, as the paper
    /// sheet reads; the print is filed to the visit's medical record.
    pub const PRINT: &str = "clinical_notes.print";
    /// Export a visit's notes as FHIR.
    /// The signed notes as FHIR R4 Compositions, for another hospital, ABDM
    /// or an integration; drafts are never exported.
    pub const EXPORT: &str = "clinical_notes.export";
    /// Settings a clinician's charting screens read.
    pub mod display_settings {
        /// Read the hospital's vitals and ROS lists.
        /// Which vitals the recorder offers and which systems the review of
        /// systems lists, as the hospital set them; nothing else from settings.
        pub const READ: &str = "clinical_notes.display_settings.read";
    }
}

pub mod home_health {
    /// View home care.
    /// Home visits, home medication schedules, escalations, remote vitals,
    /// care packages, hospice, advance directives and bereavement follow-up.
    pub const LIST: &str = "home_health.list";
    /// Run home care.
    /// Schedule and document home visits, record home doses, raise and
    /// close escalations, and keep hospice and advance-directive records.
    pub const MANAGE: &str = "home_health.manage";
}

pub mod opd {
    pub mod queue {
        pub const LIST: &str = "opd.queue.list";
        pub const VIEW: &str = "opd.queue.view";
    }

    pub mod visit {
        pub const CREATE: &str = "opd.visit.create";
        pub const UPDATE: &str = "opd.visit.update";
        /// Move a waiting visit to another department.
        ///
        /// For a patient registered to the wrong department, before any
        /// doctor has called them: the visit, its queue place and its token
        /// move together, and the new department's doctor gains access.
        pub const TRANSFER: &str = "opd.visit.transfer";
    }

    pub mod vitals {
        pub const LIST: &str = "opd.vitals.list";
        pub const CREATE: &str = "opd.vitals.create";
    }

    pub mod diagnoses {
        pub const LIST: &str = "opd.diagnoses.list";
        pub const CREATE: &str = "opd.diagnoses.create";
        pub const UPDATE: &str = "opd.diagnoses.update";
        pub const DELETE: &str = "opd.diagnoses.delete";
    }

    pub mod procedures {
        pub const LIST: &str = "opd.procedures.list";
        pub const CREATE: &str = "opd.procedures.create";
        pub const CANCEL: &str = "opd.procedures.cancel";
    }

    pub mod referrals {
        pub const LIST: &str = "opd.referrals.list";
        pub const CREATE: &str = "opd.referrals.create";
        /// Accept, decline or answer a referral.
        /// Only referrals addressed to the caller, or to their department when
        /// no doctor is named. Accepting puts the patient in the caller's queue.
        pub const RESPOND: &str = "opd.referrals.respond";
        /// Withdraw a referral you sent.
        /// Only while it is still pending, and only the referring doctor.
        pub const CANCEL: &str = "opd.referrals.cancel";
    }

    pub mod certificates {
        pub const LIST: &str = "opd.certificates.list";
        pub const CREATE: &str = "opd.certificates.create";
        pub const PRINT: &str = "opd.certificates.print";
        pub const REPRINT: &str = "opd.certificates.reprint";
        pub const VOID: &str = "opd.certificates.void";
    }

    pub mod reminders {
        pub const LIST: &str = "opd.reminders.list";
        pub const CREATE: &str = "opd.reminders.create";
        pub const UPDATE: &str = "opd.reminders.update";
    }

    pub mod feedback {
        pub const LIST: &str = "opd.feedback.list";
        pub const CREATE: &str = "opd.feedback.create";
    }

    pub mod consents {
        pub const LIST: &str = "opd.consents.list";
        pub const CREATE: &str = "opd.consents.create";
        pub const SIGN: &str = "opd.consents.sign";
        pub const PRINT: &str = "opd.consents.print";
        pub const REPRINT: &str = "opd.consents.reprint";
        pub const REVOKE: &str = "opd.consents.revoke";
    }

    pub const TOKEN_MANAGE: &str = "opd.token.manage";

    /// View OPD reports.
    ///
    /// Counts of visits, registrations and new and repeat patients by day
    /// and by doctor, inside the OPD app. Counts only, no patient details.
    pub const REPORTS_VIEW: &str = "opd.reports.view";

    pub mod appointment {
        pub const LIST: &str = "opd.appointment.list";
        pub const CREATE: &str = "opd.appointment.create";
        pub const UPDATE: &str = "opd.appointment.update";
        pub const CANCEL: &str = "opd.appointment.cancel";
    }

    pub mod schedule {
        pub const LIST: &str = "opd.schedule.list";
        pub const MANAGE: &str = "opd.schedule.manage";
    }

    pub mod dictation {
        /// Dictate a consultation note.
        ///
        /// Record or upload the doctor's own voice on an OPD visit they can
        /// see. It is transcribed on the hospital's machine and drafted into
        /// the consultation note for the doctor to accept, edit or reject
        /// section by section; nothing is filed until they save, and
        /// medicines still go through the prescription safety checks.
        pub const USE: &str = "opd.dictation.use";
    }
}

pub mod lab {
    pub mod orders {
        pub const LIST: &str = "lab.orders.list";
        pub const VIEW: &str = "lab.orders.view";
        pub const CREATE: &str = "lab.orders.create";
        /// Register a walk-in lab order.
        ///
        /// For a patient who comes to the laboratory without a doctor's
        /// order in this hospital — self-referred, or carrying an outside
        /// prescription. Opens the lab visit, records who referred them
        /// (a hospital doctor, an outside doctor, or self) and raises the
        /// bill, in one step at the lab counter.
        pub const DIRECT: &str = "lab.orders.direct";
        /// Cancel any lab order, not only your own.
        ///
        /// A doctor cancels the tests they ordered. Cancelling somebody
        /// else's order is the laboratory's call — a duplicate, a rejected
        /// sample, a test the lab cannot run — so it is held by the lab desk,
        /// not by every doctor who can see the patient.
        pub const CANCEL_ANY: &str = "lab.orders.cancel_any";
    }

    /// The test catalogue: which tests exist, and what they mean.
    ///
    /// Separate from ordering. Five handlers -- create/update catalogue entry
    /// and create/update/delete panel -- were gated on `lab.orders.create`,
    /// so anyone who could order a test could also rename one, change its
    /// reference range or critical values, or delete a panel outright. Every
    /// doctor and lab technician held that.
    ///
    /// Editing this catalogue changes what a result *means*: the reference
    /// range a clinician reads an abnormal flag against, the LOINC code the
    /// result is exchanged under, the critical thresholds that raise an alert,
    /// and the turnaround the laboratory is measured on. It is master data,
    /// not clinical work.
    pub mod catalog {
        /// Edit the laboratory test catalogue and panels.
        ///
        /// Covers reference ranges, critical values, LOINC codes and
        /// turnaround times. Master data, held by the laboratory manager
        /// rather than by everyone who can order a test.
        pub const MANAGE: &str = "lab.catalog.manage";
    }

    pub mod results {
        pub const CREATE: &str = "lab.results.create";
        pub const UPDATE: &str = "lab.results.update";
        pub const AMEND: &str = "lab.results.amend";
        /// Release lab results to the treating team.
        ///
        /// Verification is the clinical signature on a result, not another
        /// edit of it, and it was gated on `lab.results.update` — the same
        /// code that types the value in. One account could therefore enter a
        /// result and release it, which NABL and ISO 15189 both write rules
        /// against.
        ///
        /// Splitting the code does not by itself split the duty: this system
        /// has a single lab role, and a night shift with one technologist
        /// still has to be able to report, so `lab_technician` holds this too
        /// and the hard four-eyes rule stays where the harm is — a critical
        /// value may not be released by the person who entered it. What the
        /// separate code buys is the ability to grant release to a supervisor
        /// role without also granting result entry, which could not be
        /// expressed at all before.
        pub const VERIFY: &str = "lab.results.verify";
        /// Resolve analyser results held for review.
        ///
        /// Results an analyser sends that cannot be matched to exactly one
        /// order -- no barcode, a barcode on two orders, a different patient,
        /// a value conflicting with one recorded -- are held rather than
        /// guessed. This lets a technologist read them, attach them to the
        /// right order, or dismiss them with a reason.
        pub const ANALYSER_REVIEW: &str = "lab.results.analyser_review";
        /// Record the critical-value phone call.
        ///
        /// NABL and NABH ask for the lab-to-clinician call to be documented:
        /// who called, who took the call, when, how many attempts, and that
        /// the value was read back. A technologist makes the call, so this is
        /// separate from acknowledging, which the clinician does.
        pub const CRITICAL_CALL: &str = "lab.results.critical_call";
    }

    pub mod qc {
        pub const LIST: &str = "lab.qc.list";
        pub const CREATE: &str = "lab.qc.create";
        pub const MANAGE: &str = "lab.qc.manage";
    }

    pub mod phlebotomy {
        pub const LIST: &str = "lab.phlebotomy.list";
        pub const MANAGE: &str = "lab.phlebotomy.manage";
    }

    pub mod outsourced {
        pub const LIST: &str = "lab.outsourced.list";
        pub const MANAGE: &str = "lab.outsourced.manage";
    }

    pub mod reports {
        pub const VIEW: &str = "lab.reports.view";
    }

    pub mod samples {
        pub const LIST: &str = "lab.samples.list";
        pub const MANAGE: &str = "lab.samples.manage";
        /// Collect a sample for a lab order.
        ///
        /// Drawing blood is the phlebotomist's or the ward nurse's job, and it
        /// was gated on `lab.results.create` — so the only way to let a nurse
        /// record a draw was to let her type results in too. This is the
        /// draw alone: positive patient identification and the tube's barcode,
        /// nothing that touches a result.
        pub const COLLECT: &str = "lab.samples.collect";
    }

    pub mod report_delivery {
        /// Configure how lab reports reach patients.
        ///
        /// Turns SMS, WhatsApp and email delivery on or off and sets the
        /// default channel for the whole hospital. It was gated on
        /// `lab.orders.list`, so anyone who could see the order list could
        /// start sending patients' reports over a new channel.
        pub const MANAGE: &str = "lab.report_delivery.manage";
    }

    pub mod dispatch {
        pub const LIST: &str = "lab.dispatch.list";
        pub const MANAGE: &str = "lab.dispatch.manage";
    }

    pub mod specialized {
        pub const LIST: &str = "lab.specialized.list";
        pub const CREATE: &str = "lab.specialized.create";
    }

    pub mod b2b {
        pub const LIST: &str = "lab.b2b.list";
        pub const MANAGE: &str = "lab.b2b.manage";
    }
}

pub mod pharmacy {
    pub mod catalog {
        /// Look up drugs by name in the formulary.
        ///
        /// Read-only names, generics and schedules — enough to record what
        /// a patient is allergic to at registration without the pharmacy's
        /// prescription or dispensing access.
        pub const LOOKUP: &str = "pharmacy.catalog.lookup";
        /// Merge duplicate drugs in the catalogue.
        ///
        /// See likely duplicate drugs and merge one into another: batches,
        /// orders, prescriptions and every other reference move to the drug
        /// that stays. Drugs that differ in schedule or NDPS control are
        /// never merged.
        pub const MERGE: &str = "pharmacy.catalog.merge";
    }

    pub mod prescriptions {
        pub const LIST: &str = "pharmacy.prescriptions.list";
        pub const VIEW: &str = "pharmacy.prescriptions.view";
    }

    pub mod dispensing {
        pub const CREATE: &str = "pharmacy.dispensing.create";
        pub const PARTIAL: &str = "pharmacy.dispensing.partial";
        pub const CANCEL: &str = "pharmacy.dispensing.cancel";
        pub const VOID: &str = "pharmacy.dispensing.void";
        /// Hand over an unpaid bill's medicines on a reason.
        ///
        /// Credit patients, scheme beneficiaries and staff are served before
        /// they pay. The reason is written with the dispense, against the
        /// patient, for the cashier and the auditor to see. Without this grant
        /// an open bill means payment first.
        pub const UNPAID_OVERRIDE: &str = "pharmacy.dispensing.unpaid_override";
    }

    pub mod stock {
        pub const MANAGE: &str = "pharmacy.stock.manage";
    }

    pub mod deliveries {
        /// View home deliveries.
        ///
        /// The deliveries list and each delivery's address, status and
        /// payment. A runner sees the ones assigned to them.
        pub const VIEW: &str = "pharmacy.deliveries.view";
        /// Arrange home deliveries.
        ///
        /// Send an order out for delivery: address, runner or courier,
        /// payment, dispatch — and record a failed attempt.
        pub const ARRANGE: &str = "pharmacy.deliveries.arrange";
        /// Complete deliveries at the door.
        ///
        /// Hand the medicines over against the patient's one-time code and
        /// record cash collected on delivery.
        pub const COMPLETE: &str = "pharmacy.deliveries.complete";
    }

    /// The patient storefront: medicines patients order online from this
    /// hospital's own pharmacy.
    pub mod storefront {
        /// Verify online orders' prescriptions.
        ///
        /// Read the prescription a patient uploaded beside the order lines,
        /// then approve it, approve some lines, or reject it with a reason.
        /// Approval sends the order to fulfilment.
        pub const VERIFY: &str = "pharmacy.storefront.verify";
        /// Run the online storefront.
        ///
        /// Choose which catalogue items patients may order online and set
        /// the online discount off MRP.
        pub const MANAGE: &str = "pharmacy.storefront.manage";
        /// Propose substitutes on online orders.
        ///
        /// Offer a same-salt, same-strength substitute for a line the
        /// pharmacy can't fill; the prescribing doctor and the patient must
        /// both agree before it goes out.
        pub const SUBSTITUTE: &str = "pharmacy.storefront.substitute";
        /// Take back online orders and issue refunds.
        ///
        /// Acknowledge and receive returns of online orders, which the law
        /// sends back to stock or to quarantine, and issue the refunds owed.
        pub const RETURNS: &str = "pharmacy.storefront.returns";
    }

    /// Returned medicines held apart until they are destroyed on record.
    pub mod quarantine {
        /// Destroy quarantined returns.
        ///
        /// See returned packs that may not go back on the shelf and destroy
        /// them on a destruction certificate: through the biomedical waste
        /// facility, or for controlled drugs before a witness in the NDPS
        /// register.
        pub const MANAGE: &str = "pharmacy.quarantine.manage";
    }

    /// NPPA ceiling prices.
    pub mod nppa {
        /// Keep NPPA ceiling prices.
        ///
        /// Record or import the NPPA ceiling price of scheduled formulations;
        /// no sale, online or at the counter, goes above it.
        pub const MANAGE: &str = "pharmacy.nppa.manage";
    }

    pub mod h1_register {
        /// View the Schedule H1 register.
        ///
        /// Every H1 supply — prescriber, patient and address, drug, batch,
        /// expiry, quantity and bill — as Rule 65 requires it be kept and
        /// shown to an inspector.
        pub const VIEW: &str = "pharmacy.h1_register.view";
    }

    pub mod ndps {
        pub const LIST: &str = "pharmacy.ndps.list";
        pub const MANAGE: &str = "pharmacy.ndps.manage";
        /// Dispense a controlled drug with no witness.
        ///
        /// The NDPS dual lock may be bypassed only on a recorded reason, and
        /// only by someone the hospital names for it: the medication-safety
        /// override every pharmacist holds no longer covers it. Granted to no
        /// built-in role. Never covers Schedule X, which always needs a witness.
        pub const WITNESS_OVERRIDE: &str = "pharmacy.ndps.witness_override";
    }

    pub mod stores {
        pub const LIST: &str = "pharmacy.stores.list";
        pub const MANAGE: &str = "pharmacy.stores.manage";

        /// The four stages of a store indent, separately.
        ///
        /// `MANAGE` alone used to gate create, approve, issue AND receive, so
        /// whoever could raise a stock movement could approve it and receive it
        /// on their own. Every stage still accepts `MANAGE`, so no existing
        /// deployment loses access — but a hospital that wants the stages held
        /// by different people can now say so, which it could not before.
        pub mod indents {
            pub const CREATE: &str = "pharmacy.stores.indents.create";
            pub const APPROVE: &str = "pharmacy.stores.indents.approve";
            pub const ISSUE: &str = "pharmacy.stores.indents.issue";
            pub const RECEIVE: &str = "pharmacy.stores.indents.receive";
        }
    }

    /// Pick → pack → verify → dispatch, for pharmacies that hand medicine over
    /// away from the billing counter.
    ///
    /// Separate verbs even where one person holds all of them today: a
    /// four-eyes rule cannot be added later to a permission that never
    /// distinguished the acts it was gating.
    pub mod fulfilment {
        pub const PICK: &str = "pharmacy.fulfilment.pick";
        pub const PACK: &str = "pharmacy.fulfilment.pack";
        pub const VERIFY: &str = "pharmacy.fulfilment.verify";
        pub const DISPATCH: &str = "pharmacy.fulfilment.dispatch";
        pub const RELEASE: &str = "pharmacy.fulfilment.release";
    }

    pub mod analytics {
        pub const VIEW: &str = "pharmacy.analytics.view";
    }

    pub mod returns {
        pub const LIST: &str = "pharmacy.returns.list";
        pub const REQUEST: &str = "pharmacy.returns.request";
        pub const APPROVE: &str = "pharmacy.returns.approve";
        pub const RESTOCK: &str = "pharmacy.returns.restock";
        pub const DESTROY: &str = "pharmacy.returns.destroy";
        pub const REJECT: &str = "pharmacy.returns.reject";
        pub const MANAGE: &str = "pharmacy.returns.manage";
        /// Take a counter return after the return window.
        ///
        /// A sale older than the hospital's return window (15 days unless set)
        /// is locked for return and refund. This takes it back anyway, with a
        /// reason recorded against the credit note.
        pub const OVERRIDE_WINDOW: &str = "pharmacy.returns.override_window";
        /// Take back a controlled or Schedule X drug.
        ///
        /// NDPS and Schedule X medicines are not returnable at the counter.
        /// The pharmacist-in-charge may accept one with a recorded reason.
        pub const CONTROLLED: &str = "pharmacy.returns.controlled";
    }

    pub mod day_close {
        /// See a counter's business day and Z-report.
        ///
        /// Totals by tender, counted against expected cash, for any counter
        /// day, open or closed.
        pub const VIEW: &str = "pharmacy.day_close.view";
        /// Close a counter's business day.
        ///
        /// Count the cash, explain any variance and lock the day: no sale,
        /// return or void is dated to it afterwards. Only a cashier who worked
        /// that counter that day.
        pub const CLOSE: &str = "pharmacy.day_close.close";
        /// Reopen a closed counter day.
        ///
        /// Unlocks a closed day for correction, with a reason that is audited.
        /// Also closes a counter day the closer did not work.
        pub const REOPEN: &str = "pharmacy.day_close.reopen";
    }

    pub mod formulary {
        /// Dispense a non-formulary medicine.
        ///
        /// Lets a pharmacist approve or dispense a medicine that is not on the
        /// hospital formulary, with a recorded reason that is audited.
        pub const APPROVE: &str = "pharmacy.formulary.approve";
    }

    pub mod stewardship {
        /// Dispense a Reserve antibiotic before approval.
        ///
        /// Lets a pharmacist approve or dispense an AWaRe Reserve antibiotic
        /// whose stewardship request is not yet approved — e.g. a first dose in
        /// sepsis — with a recorded reason that is audited.
        pub const APPROVE: &str = "pharmacy.stewardship.approve";
    }

    pub mod validation {
        pub const BYPASS: &str = "pharmacy.validation.bypass";
    }

    pub mod rx_queue {
        pub const LIST: &str = "pharmacy.rx_queue.list";
        pub const REVIEW: &str = "pharmacy.rx_queue.review";
    }

    pub mod pos {
        pub const CREATE: &str = "pharmacy.pos.create";
        pub const VIEW: &str = "pharmacy.pos.view";
        pub const CANCEL: &str = "pharmacy.pos.cancel";
        pub const RETURN: &str = "pharmacy.pos.return";
        /// Approve a counter discount above the limit.
        ///
        /// A counter sale discounted beyond the hospital's configured limit
        /// needs a reason and an approver who holds this. The approval is
        /// recorded against the sale.
        pub const DISCOUNT_APPROVE: &str = "pharmacy.pos.discount_approve";
    }

    pub mod patients {
        /// Find a patient at the pharmacy counter.
        ///
        /// Name, UHID or phone to a patient's name, age and sex — enough to
        /// link a counter sale to the right person and nothing more of the
        /// record.
        pub const SEARCH: &str = "pharmacy.patients.search";
    }

    pub mod bills {
        /// Print a pharmacy GST bill.
        ///
        /// The tax invoice for a counter sale posted to a registered patient,
        /// without access to the rest of billing.
        pub const PRINT: &str = "pharmacy.bills.print";
    }

    pub mod pricing {
        pub const MANAGE: &str = "pharmacy.pricing.manage";
    }

    pub mod safety {
        pub const VIEW: &str = "pharmacy.safety.view";
        /// Override a medication safety block.
        ///
        /// Lets a pharmacist proceed past a documented drug allergy, a serious
        /// drug-drug interaction or another medication safety block, with a
        /// recorded clinical reason that is audited.
        pub const OVERRIDE: &str = "pharmacy.safety.override";
    }

    /// The hospital's own drug-drug interaction rules.
    pub mod interactions {
        /// Propose changes to drug interaction rules.
        ///
        /// Draft additions, edits and removals of drug-drug interaction rules
        /// as knowledge change sets. A change goes live only after a second
        /// person approves it; this does not open the direct editor.
        pub const MANAGE: &str = "pharmacy.interactions.manage";
    }

    pub mod reconciliation {
        pub const MANAGE: &str = "pharmacy.reconciliation.manage";
    }
}

pub mod billing {
    pub mod invoices {
        pub const LIST: &str = "billing.invoices.list";
        pub const VIEW: &str = "billing.invoices.view";
        pub const CREATE: &str = "billing.invoices.create";
        pub const UPDATE: &str = "billing.invoices.update";
        pub const CANCEL: &str = "billing.invoices.cancel";
    }

    pub mod catalog {
        pub const MANAGE: &str = "billing.catalog.manage";
    }

    pub mod exchange_rates {
        /// Set currency exchange rates.
        ///
        /// A rate decides what a foreign-currency patient is billed in rupees,
        /// so setting one is tariff work, kept apart from reading reports.
        /// Reading the rates only needs `billing.invoices.list`.
        pub const MANAGE: &str = "billing.exchange_rates.manage";
    }

    pub mod payments {
        pub const CREATE: &str = "billing.payments.create";
        pub const VOID: &str = "billing.payments.void";
        /// Reconcile online payments.
        /// See money a gateway took that could not be posted to a bill — a
        /// captured amount other than the one asked for, more than the bill
        /// owed, a method with no payment mode, a refund that failed — and
        /// mark each resolved once finance has put it right.
        pub const RECONCILE: &str = "billing.payments.reconcile";
        /// Configure online payment providers.
        /// Choose the hospital's online payment provider (Razorpay, Cashfree,
        /// PhonePe, PayU), a fallback for when it is down, a different one
        /// for a counter, set its keys and test that it answers. Keys are
        /// write-only: no screen ever shows a stored secret.
        pub const CONFIGURE: &str = "billing.payments.configure";
    }

    /// The billing screen's own payment settings: the hospital's UPI ID and
    /// its payment-link terms. Provider keys are not part of it.
    pub mod payment_settings {
        /// View billing payment settings.
        /// See the hospital's UPI ID and its payment-link terms (part
        /// payments, least part, days a link stays open, reminders).
        pub const VIEW: &str = "billing.payment_settings.view";
        /// Change billing payment settings.
        /// Change the hospital's UPI ID and its payment-link terms.
        pub const MANAGE: &str = "billing.payment_settings.manage";
        /// Told of payment settings changes.
        /// Receive a notification, and an email where one is on file, each
        /// time the UPI ID or the payment-link terms change: what changed,
        /// who changed it and when. Hospital administrators are always told.
        pub const NOTIFIED: &str = "billing.payment_settings.notified";
    }

    /// When the insurance desk is warned that a pre-auth is nearly used up.
    pub mod preauth_alerts {
        /// Set the pre-auth alert threshold.
        /// Choose the share of a pre-auth's approved amount, 1 to 100%, at
        /// which the insurance desk is warned that an inpatient's running
        /// bill is nearing it (80% until set). Hospital-wide.
        pub const CONFIGURE: &str = "billing.preauth_alerts.configure";
    }

    /// Taking a patient's money at a department desk (#4885).
    ///
    /// Each desk collects its own department's dues; collecting another
    /// department's needs `CROSS`. The server checks every bill a collection
    /// touches and refuses the whole request if one is out of reach.
    pub mod collect {
        /// Collect registration fees.
        /// Take the registration fee at the front desk.
        pub const REGISTRATION: &str = "billing.collect.registration";
        /// Collect OPD consultation charges.
        /// Take consultation and visit charges at the OPD desk.
        pub const OPD: &str = "billing.collect.opd";
        /// Collect lab charges.
        /// Take the patient's lab charges at the lab desk or sample counter.
        pub const LAB: &str = "billing.collect.lab";
        /// Collect radiology charges.
        /// Take the patient's imaging charges at the radiology desk.
        pub const RADIOLOGY: &str = "billing.collect.radiology";
        /// Collect emergency charges.
        /// Take the patient's emergency department charges.
        pub const EMERGENCY: &str = "billing.collect.emergency";
        /// Collect IPD deposits and balances.
        /// Take deposits and bill balances for admitted patients.
        pub const IPD: &str = "billing.collect.ipd";
        /// Collect pharmacy bills.
        /// Take payment for the patient's pharmacy bills (dispensing dues).
        pub const PHARMACY: &str = "billing.collect.pharmacy";
        /// Collect any department's dues.
        /// Collect every department's dues at this desk — the central
        /// cashier's grant. Without it a desk collects only its own lanes.
        pub const CROSS: &str = "billing.collect.cross";
    }

    /// The customer display at a billing or pharmacy counter (#4883).
    pub mod counter_display {
        /// Show payments on the customer display.
        /// Mirror the collection in progress on the screen paired to your
        /// counter: the patient's first name and initial, department totals,
        /// the UPI QR and the result. Also shows whether that screen is
        /// connected.
        pub const PUBLISH: &str = "billing.counter_display.publish";
    }

    pub mod bill_groups {
        /// Bill a patient's charges together or separately.
        /// Group a patient's department bills into one statement, or split
        /// them back; items never move between bills.
        pub const MANAGE: &str = "billing.bill_groups.manage";
    }

    pub mod lanes {
        /// Configure billing entities and lanes.
        /// Set up the hospital's legal billing entities (GSTIN, receipt
        /// series) and, per department lane, which entity bills it, whether
        /// it bills separately, and when registration and consultation fees
        /// are charged.
        pub const MANAGE: &str = "billing.lanes.manage";
    }

    pub mod refunds {
        /// Raise refunds on bills.
        /// Refund money already paid on a bill, from the refunds screen.
        pub const CREATE: &str = "billing.refunds.create";
    }

    pub mod terminals {
        /// Manage card machines at counters.
        ///
        /// Register the card machines (POS terminals) at billing and
        /// pharmacy counters, bind each to its counter, test that it answers,
        /// and retire one that is replaced. In test hospitals, also act as
        /// the person at a simulated machine.
        pub const MANAGE: &str = "billing.terminals.manage";
        /// Drive counter card machines from a bridge.
        ///
        /// Lets a site bridge take card sales queued for the machines wired
        /// to its counter PCs, run them on the machine and report each
        /// approved, declined or timed out — which posts the money to the
        /// bill. Grant it to the bridge's API key, not to people.
        pub const DRIVE: &str = "billing.terminals.drive";
    }

    pub mod receipts {
        pub const PRINT: &str = "billing.receipts.print";
        pub const REPRINT: &str = "billing.receipts.reprint";
    }

    pub mod advances {
        pub const LIST: &str = "billing.advances.list";
        pub const CREATE: &str = "billing.advances.create";
        pub const ADJUST: &str = "billing.advances.adjust";
        pub const REFUND: &str = "billing.advances.refund";
    }

    pub mod payer_split {
        /// Split a bill between insurer and patient.
        ///
        /// Assign each bill line to the insurer, scheme or corporate, or to
        /// the patient, overriding the automatic non-payables list; and
        /// write the insurer's share onto the claim as the amount claimed.
        pub const MANAGE: &str = "billing.payer_split.manage";
    }

    pub mod corporate {
        pub const LIST: &str = "billing.corporate.list";
        pub const CREATE: &str = "billing.corporate.create";
        pub const UPDATE: &str = "billing.corporate.update";
        pub const ENROLL: &str = "billing.corporate.enroll";
        pub const UNENROLL: &str = "billing.corporate.unenroll";
    }

    pub mod reports {
        pub const VIEW: &str = "billing.reports.view";
    }

    pub mod day_close {
        pub const CREATE: &str = "billing.day_close.create";
        pub const VERIFY: &str = "billing.day_close.verify";
    }

    pub mod write_off {
        pub const CREATE: &str = "billing.write_off.create";
        pub const APPROVE: &str = "billing.write_off.approve";
    }

    /// Automatic charges a clinical action could not post.
    pub mod charge_attention {
        /// See charges needing attention.
        ///
        /// Open the billing desk's queue of automatic charges — a diet order,
        /// an OT completion, an ER registration — that could not be posted,
        /// with why, so nothing done for a patient goes unbilled unseen.
        pub const VIEW: &str = "billing.charge_attention.view";
        /// Post or dismiss charges needing attention.
        ///
        /// Post a queued charge onto the patient's bill, or dismiss it with a
        /// reason when it should not be billed. Who and when is recorded.
        pub const RESOLVE: &str = "billing.charge_attention.resolve";
    }

    /// Revenue leakage: services done for a patient that were never billed.
    pub mod leakage {
        /// See done-but-unbilled orders.
        ///
        /// See lab tests, imaging and procedures that were completed for a
        /// patient but have no charge on any bill, with the tariff amount and
        /// how many days each has waited.
        pub const VIEW: &str = "billing.leakage.view";
        /// Post, dismiss or rescan unbilled orders.
        ///
        /// Post an unbilled order's charge onto the patient's bill, dismiss
        /// it with a reason (package-included, free by policy, duplicate), or
        /// run the unbilled-orders check now. Who and when is recorded.
        pub const RESOLVE: &str = "billing.leakage.resolve";
        /// Name the patient on an unnamed implant.
        ///
        /// Name or change the patient a consignment implant was used on when
        /// the store recorded it on no one. This rewrites the store's
        /// consignment usage record, which the vendor is paid from, so it is
        /// kept apart from posting and dismissing. Every naming is audited.
        pub const NAME_IMPLANT_RECIPIENT: &str = "billing.leakage.name_implant_recipient";
    }

    pub mod claims {
        /// Insurer settlements posted against bills.
        pub mod settlement {
            /// See and record insurer settlements.
            ///
            /// Open the insurance settlements queue and file a settlement the
            /// insurer paid — amount, deductions, TDS and UTR — as a pending
            /// posting for finance to approve.
            pub const RECORD: &str = "billing.claims.settlement.record";
            /// Approve or reject insurer settlements.
            ///
            /// Post a pending insurer settlement onto its bill as a payment,
            /// with its write-off, or reject it with a reason. Never a
            /// settlement the same person recorded.
            pub const APPROVE: &str = "billing.claims.settlement.approve";
            /// Reverse an approved insurer settlement.
            ///
            /// Undo a settlement wrongly posted to a bill: its payment and
            /// write-off are taken back off and the bill owes again.
            pub const REVERSE: &str = "billing.claims.settlement.reverse";
            /// File pending postings for past settlements.
            ///
            /// One-time catch-up: claims already settled before postings
            /// existed get a pending posting each, still to be approved.
            pub const BACKFILL: &str = "billing.claims.settlement.backfill";
        }
    }

    pub mod audit {
        pub const VIEW: &str = "billing.audit.view";
    }

    pub mod credit {
        pub const LIST: &str = "billing.credit.list";
        pub const MANAGE: &str = "billing.credit.manage";
        pub const APPLY: &str = "billing.credit.apply";
    }

    pub mod journal {
        pub const LIST: &str = "billing.journal.list";
        pub const CREATE: &str = "billing.journal.create";
        pub const POST: &str = "billing.journal.post";
    }

    pub mod bank_recon {
        pub const LIST: &str = "billing.bank_recon.list";
        pub const MANAGE: &str = "billing.bank_recon.manage";
    }

    pub mod tds {
        pub const LIST: &str = "billing.tds.list";
        pub const MANAGE: &str = "billing.tds.manage";
    }

    pub mod gst_returns {
        pub const LIST: &str = "billing.gst_returns.list";
        pub const MANAGE: &str = "billing.gst_returns.manage";
    }

    pub mod erp {
        pub const EXPORT: &str = "billing.erp.export";
    }

    pub mod concessions {
        pub const LIST: &str = "billing.concessions.list";
        pub const CREATE: &str = "billing.concessions.create";
        pub const APPROVE: &str = "billing.concessions.approve";
    }
}

/// Doctor payouts: agreements, rate cards, the earnings ledger, statements and payouts.
///
/// Each screen has its own permission so a cashier can settle a day doctor
/// without being able to approve a monthly statement, and the person who
/// prepares a statement is never the one who approves it.
pub mod doctor_payouts {
    pub mod agreements {
        /// Manage doctor payout agreements.
        /// Set how each doctor is engaged and paid: earning basis, discount sharing, TDS section, PAN, bank or UPI.
        pub const MANAGE: &str = "doctor_payouts.agreements.manage";
    }
    pub mod rate_cards {
        /// Manage payout rate cards.
        /// Write the versioned rates: per service, category or package, fixed or percentage, by payer class and role.
        pub const MANAGE: &str = "doctor_payouts.rate_cards.manage";
    }
    pub mod ledger {
        /// View the doctors' earnings ledger.
        /// See every accrual, reversal and adjustment for any doctor.
        pub const VIEW: &str = "doctor_payouts.ledger.view";
    }
    pub mod statements {
        /// Prepare doctor payout statements.
        /// Gather a doctor's earnings for a period into a statement, adjust it with a reason, record disputes.
        pub const PREPARE: &str = "doctor_payouts.statements.prepare";
        /// Approve doctor payout statements.
        /// Approve a statement someone else prepared; TDS is computed on approval.
        pub const APPROVE: &str = "doctor_payouts.statements.approve";
    }
    pub mod payouts {
        /// Pay approved doctor statements.
        /// Run payouts by bank file, RazorpayX or cash, and record the bank reference.
        pub const EXECUTE: &str = "doctor_payouts.payouts.execute";
    }
    pub mod day_settlement {
        /// Settle a day doctor's session.
        /// At session close, pay a visiting or day doctor what the day earned, by cash, UPI or bank.
        pub const EXECUTE: &str = "doctor_payouts.day_settlement.execute";
    }
    pub mod reports {
        /// View doctor payout reports.
        /// Doctor-wise earnings and payouts, the TDS register and the referral compliance report.
        pub const VIEW: &str = "doctor_payouts.reports.view";
    }
    pub mod self_service {
        /// See your own earnings.
        /// Your accruals and statements, line by line, and dispute a statement.
        pub const VIEW: &str = "doctor_payouts.self.view";
    }
    pub mod policy {
        /// Set the hospital's payout policy.
        /// Hospital defaults, TDS settings and the referral switches, which need a recorded acknowledgement.
        pub const MANAGE: &str = "doctor_payouts.policy.manage";
    }
}

pub mod ipd {
    pub mod admissions {
        pub const LIST: &str = "ipd.admissions.list";
        pub const VIEW: &str = "ipd.admissions.view";
        pub const CREATE: &str = "ipd.admissions.create";
        pub const UPDATE: &str = "ipd.admissions.update";
        pub const PRINT: &str = "ipd.admissions.print";
        pub const REPRINT: &str = "ipd.admissions.reprint";
    }

    pub mod attenders {
        pub const MANAGE: &str = "ipd.attenders.manage";
    }

    pub mod wristband {
        pub const PRINT: &str = "ipd.wristband.print";
        pub const REPRINT: &str = "ipd.wristband.reprint";
    }

    pub mod discharge {
        pub const CREATE: &str = "ipd.discharge.create";
        /// Clear a patient from physiotherapy.
        ///
        /// Record that physiotherapy has seen the patient and cleared them
        /// for discharge, at a flow's "Physiotherapy clearance" station.
        pub const PHYSIO_CLEARANCE: &str = "ipd.discharge.physio_clearance";
    }

    pub mod beds {
        pub const MANAGE: &str = "ipd.beds.manage";
    }

    pub mod progress_notes {
        pub const LIST: &str = "ipd.progress_notes.list";
        pub const CREATE: &str = "ipd.progress_notes.create";
    }

    pub mod assessments {
        pub const LIST: &str = "ipd.assessments.list";
        pub const CREATE: &str = "ipd.assessments.create";
    }

    pub mod mar {
        pub const LIST: &str = "ipd.mar.list";
        pub const CREATE: &str = "ipd.mar.create";
        pub const UPDATE: &str = "ipd.mar.update";
    }

    pub mod io_chart {
        pub const LIST: &str = "ipd.io_chart.list";
        pub const CREATE: &str = "ipd.io_chart.create";
    }

    pub mod nursing_assessment {
        pub const LIST: &str = "ipd.nursing_assessment.list";
        pub const CREATE: &str = "ipd.nursing_assessment.create";
    }

    pub mod care_plans {
        pub const LIST: &str = "ipd.care_plans.list";
        pub const CREATE: &str = "ipd.care_plans.create";
    }

    pub mod handover {
        pub const LIST: &str = "ipd.handover.list";
        pub const CREATE: &str = "ipd.handover.create";
    }

    pub mod discharge_checklist {
        pub const LIST: &str = "ipd.discharge_checklist.list";
        pub const UPDATE: &str = "ipd.discharge_checklist.update";
    }

    pub mod bed_dashboard {
        pub const VIEW: &str = "ipd.bed_dashboard.view";
    }

    pub mod waitlist {
        pub const MANAGE: &str = "ipd.waitlist.manage";
    }

    pub mod wards {
        pub const MANAGE: &str = "ipd.wards.manage";
    }

    pub mod tariffs {
        pub const LIST: &str = "ipd.tariffs.list";
        pub const MANAGE: &str = "ipd.tariffs.manage";
    }

    pub mod discharge_summary {
        pub const CREATE: &str = "ipd.discharge_summary.create";
        pub const FINALIZE: &str = "ipd.discharge_summary.finalize";
    }

    pub mod reports {
        pub const VIEW: &str = "ipd.reports.view";
    }

    pub mod clinical_docs {
        pub const LIST: &str = "ipd.clinical_docs.list";
        pub const CREATE: &str = "ipd.clinical_docs.create";
    }

    pub mod reservations {
        pub const MANAGE: &str = "ipd.reservations.manage";
    }

    pub mod transfers {
        pub const CREATE: &str = "ipd.transfers.create";
    }

    pub mod death_records {
        pub const MANAGE: &str = "ipd.death_records.manage";
    }

    pub mod birth_records {
        pub const MANAGE: &str = "ipd.birth_records.manage";
    }

    pub mod discharge_tat {
        pub const VIEW: &str = "ipd.discharge_tat.view";
        pub const UPDATE: &str = "ipd.discharge_tat.update";
        pub const BILLING_UPDATE: &str = "ipd.discharge_tat.billing.update";
        pub const PHARMACY_UPDATE: &str = "ipd.discharge_tat.pharmacy.update";
        pub const NURSING_UPDATE: &str = "ipd.discharge_tat.nursing.update";
        pub const DOCTOR_UPDATE: &str = "ipd.discharge_tat.doctor.update";
        pub const COMPLETE: &str = "ipd.discharge_tat.complete";
    }
}

pub mod ot {
    pub mod bookings {
        pub const LIST: &str = "ot.bookings.list";
        pub const CREATE: &str = "ot.bookings.create";
        pub const UPDATE: &str = "ot.bookings.update";
    }

    pub mod rooms {
        pub const LIST: &str = "ot.rooms.list";
        pub const MANAGE: &str = "ot.rooms.manage";
    }

    pub mod preop {
        pub const LIST: &str = "ot.preop.list";
        pub const CREATE: &str = "ot.preop.create";
    }

    pub mod safety_checklist {
        pub const LIST: &str = "ot.safety_checklist.list";
        pub const CREATE: &str = "ot.safety_checklist.create";
    }

    pub mod case_records {
        pub const LIST: &str = "ot.case_records.list";
        pub const CREATE: &str = "ot.case_records.create";
    }

    pub mod anesthesia {
        pub const LIST: &str = "ot.anesthesia.list";
        pub const CREATE: &str = "ot.anesthesia.create";
    }

    pub mod postop {
        pub const LIST: &str = "ot.postop.list";
        pub const CREATE: &str = "ot.postop.create";
    }

    pub mod preferences {
        pub const LIST: &str = "ot.preferences.list";
        pub const MANAGE: &str = "ot.preferences.manage";
    }

    pub mod reports {
        pub const VIEW: &str = "ot.reports.view";
    }

    pub mod implants {
        pub const LIST: &str = "ot.implants.list";
    }

    pub mod consumables {
        pub const MANAGE: &str = "ot.consumables.manage";
    }

    pub mod consent {
        /// Certify emergency implied consent for surgery.
        ///
        /// For an emergency booking only, when the patient cannot consent and no
        /// relative can be reached in time. Two different doctors must each
        /// certify, in their own session after re-entering their password, with
        /// a reason. Recorded, audited, and printed on the operation notes.
        pub const EMERGENCY_OVERRIDE: &str = "ot.consent.emergency_override";
    }
}

pub mod radiology {
    pub mod orders {
        pub const LIST: &str = "radiology.orders.list";
        pub const VIEW: &str = "radiology.orders.view";
        pub const CREATE: &str = "radiology.orders.create";
        pub const CANCEL: &str = "radiology.orders.cancel";
        /// Cancel any imaging order, not only your own.
        ///
        /// A doctor cancels the studies they ordered. Cancelling somebody
        /// else's order is the radiology department's call — a duplicate, a
        /// contraindication, a study the modality cannot perform — so it is
        /// held by the radiology desk, not by every doctor on the case.
        pub const CANCEL_ANY: &str = "radiology.orders.cancel_any";
        /// Record the pregnancy check before an exposure.
        ///
        /// For a woman aged 12 to 50 having an X-ray, CT, fluoroscopy,
        /// mammography or nuclear medicine exam: whether she is or may be
        /// pregnant, how that was established, and — if she may be — why
        /// the exam still goes ahead. The exam cannot start without it.
        pub const PREGNANCY_CHECK: &str = "radiology.orders.pregnancy_check";
    }

    pub mod reports {
        pub const CREATE: &str = "radiology.reports.create";
        pub const VERIFY: &str = "radiology.reports.verify";
    }

    pub mod modalities {
        pub const MANAGE: &str = "radiology.modalities.manage";
    }

    /// Studies the PACS received that no imaging order claimed.
    pub mod studies {
        /// Match unmatched PACS studies to their orders.
        ///
        /// A walk-in X-ray, a mistyped accession or a study from another
        /// site reaches the PACS with no order. This sees that queue — which
        /// shows the names and IDs the modality wrote — files a study under
        /// the order a person has confirmed it belongs to, or dismisses it
        /// with a reason. Filing images under the wrong patient is a
        /// patient-safety event, so it is held by the radiology desk.
        pub const RECONCILE: &str = "radiology.studies.reconcile";
        /// Share a patient's images by an expiring link.
        ///
        /// Makes a link that opens one study in the viewer without signing
        /// in — for a referring doctor outside the hospital, a second
        /// opinion, or the patient. It is a disclosure of the record: the
        /// link is scoped to that study, expires, can be revoked, and every
        /// open is audited.
        pub const SHARE: &str = "radiology.studies.share";
    }

    /// AERB radiation safety: equipment licences, QA, staff dosimetry.
    pub mod radiation_safety {
        /// Keep the radiation safety register.
        ///
        /// The Radiological Safety Officer's records: each X-ray, CT,
        /// fluoroscopy or mammography unit's AERB licence, eLORA ID, RSO and
        /// QA due dates, and every staff member's TLD badge readings against
        /// the occupational dose limits. Staff doses are personal health
        /// data, so they are not shown to everyone who reads imaging.
        pub const MANAGE: &str = "radiology.radiation_safety.manage";
    }

    /// Radiation dose given to a patient during an imaging exam.
    pub mod dose {
        /// Record radiation dose on an imaging order.
        ///
        /// CTDIvol and DLP for CT, dose-area product and screening time for
        /// fluoroscopy, exposures and technique for radiographs — entered by
        /// the radiographer who ran the exam, or marked as entered in error.
        /// It feeds the patient's cumulative dose, which every new ionising
        /// order is checked against.
        pub const RECORD: &str = "radiology.dose.record";
    }

    /// The exams each modality performs ("CT Brain Plain", "USG Abdomen").
    pub mod exams {
        /// Edit the radiology exam catalogue.
        ///
        /// Which exams each modality performs, their body part, contrast
        /// and the charge code they are billed under. Master data, held by
        /// the radiology department rather than by everyone who orders.
        pub const MANAGE: &str = "radiology.exams.manage";
    }
}

pub mod icu {
    pub mod flowsheets {
        pub const LIST: &str = "icu.flowsheets.list";
        pub const CREATE: &str = "icu.flowsheets.create";
    }

    pub mod ventilator {
        pub const LIST: &str = "icu.ventilator.list";
        pub const CREATE: &str = "icu.ventilator.create";
    }

    pub mod scores {
        pub const LIST: &str = "icu.scores.list";
        pub const CREATE: &str = "icu.scores.create";
    }

    pub mod devices {
        pub const LIST: &str = "icu.devices.list";
        pub const MANAGE: &str = "icu.devices.manage";
    }

    pub mod nutrition {
        pub const LIST: &str = "icu.nutrition.list";
        pub const CREATE: &str = "icu.nutrition.create";
    }

    pub mod neonatal {
        pub const LIST: &str = "icu.neonatal.list";
        pub const CREATE: &str = "icu.neonatal.create";
    }
}

pub mod ambulance {
    pub mod fleet {
        pub const LIST: &str = "ambulance.fleet.list";
        pub const CREATE: &str = "ambulance.fleet.create";
        pub const UPDATE: &str = "ambulance.fleet.update";
    }
    pub mod drivers {
        pub const LIST: &str = "ambulance.drivers.list";
        pub const MANAGE: &str = "ambulance.drivers.manage";
    }
    pub mod trips {
        pub const LIST: &str = "ambulance.trips.list";
        pub const CREATE: &str = "ambulance.trips.create";
        pub const UPDATE: &str = "ambulance.trips.update";
    }
    pub mod maintenance {
        pub const LIST: &str = "ambulance.maintenance.list";
        pub const MANAGE: &str = "ambulance.maintenance.manage";
    }
}

pub mod communications {
    pub mod messages {
        pub const LIST: &str = "communications.messages.list";
        pub const CREATE: &str = "communications.messages.create";
    }
    pub mod clinical {
        pub const LIST: &str = "communications.clinical.list";
        pub const CREATE: &str = "communications.clinical.create";
        pub const ACKNOWLEDGE: &str = "communications.clinical.acknowledge";
    }
    pub mod alerts {
        pub const LIST: &str = "communications.alerts.list";
        pub const CREATE: &str = "communications.alerts.create";
        pub const MANAGE: &str = "communications.alerts.manage";
    }
    pub mod complaints {
        pub const LIST: &str = "communications.complaints.list";
        pub const CREATE: &str = "communications.complaints.create";
        pub const MANAGE: &str = "communications.complaints.manage";
    }
    pub mod feedback {
        pub const LIST: &str = "communications.feedback.list";
        pub const CREATE: &str = "communications.feedback.create";
    }
    pub mod config {
        pub const MANAGE: &str = "communications.config.manage";
    }
    pub mod dlt {
        pub const LIST: &str = "communications.dlt.list";
        pub const MANAGE: &str = "communications.dlt.manage";
    }
}

pub mod camp {
    pub const LIST: &str = "camp.list";

    pub mod queue {
        /// Call patients through a camp's stations.
        ///
        /// Call, recall and complete tokens at a camp's registration, vitals,
        /// doctor and pharmacy stations; completing one sends the patient to
        /// the next station with the same number.
        pub const MANAGE: &str = "camp.queue.manage";
    }
    pub const CREATE: &str = "camp.create";
    pub const UPDATE: &str = "camp.update";

    pub mod assets {
        pub const MANAGE: &str = "camp.assets.manage";
    }

    pub mod registrations {
        pub const LIST: &str = "camp.registrations.list";
        pub const CREATE: &str = "camp.registrations.create";
        pub const UPDATE: &str = "camp.registrations.update";
    }

    pub mod screenings {
        pub const LIST: &str = "camp.screenings.list";
        pub const MANAGE: &str = "camp.screenings.manage";
    }

    pub mod referrals {
        pub const CREATE: &str = "camp.referrals.create";
        pub const UPDATE: &str = "camp.referrals.update";
        pub const STATUS: &str = "camp.referrals.status";
    }

    pub mod lab {
        pub const LIST: &str = "camp.lab.list";
        pub const MANAGE: &str = "camp.lab.manage";
    }

    pub mod billing {
        pub const LIST: &str = "camp.billing.list";
        pub const CREATE: &str = "camp.billing.create";
    }

    pub mod followups {
        pub const LIST: &str = "camp.followups.list";
        pub const MANAGE: &str = "camp.followups.manage";
        pub const SCHEDULE: &str = "camp.followups.schedule";
        pub const OUTCOME: &str = "camp.followups.outcome";
        pub const CONVERT: &str = "camp.followups.convert";
    }
}

pub mod forms {
    pub mod templates {
        /// See the hospital's forms.
        ///
        /// The list of forms the hospital has built or customised, with each
        /// one's drafts and published versions.
        pub const LIST: &str = "forms.templates.list";
        /// Build and edit form drafts.
        ///
        /// Create a form, change its draft, and retire it. A draft is never
        /// what staff fill in; only a published version is.
        pub const MANAGE: &str = "forms.templates.manage";
        /// Publish a form version.
        ///
        /// Makes the current draft the version staff fill in from now on. A
        /// published version never changes, so every record keeps the exact
        /// questions it was answered against.
        pub const PUBLISH: &str = "forms.templates.publish";
    }

    pub mod definitions {
        /// Load the live version of a form.
        ///
        /// Needed by anyone who fills in a configurable form, such as a
        /// procedure consent. It reveals the questions, never any answers.
        pub const READ: &str = "forms.definitions.read";
    }
}

pub mod consent {
    pub mod templates {
        pub const LIST: &str = "consent.templates.list";
        pub const CREATE: &str = "consent.templates.create";
        pub const UPDATE: &str = "consent.templates.update";
        pub const DELETE: &str = "consent.templates.delete";
    }

    pub mod audit {
        pub const LIST: &str = "consent.audit.list";
    }

    pub const VERIFY: &str = "consent.verify";
    pub const REVOKE: &str = "consent.revoke";

    pub mod signatures {
        pub const LIST: &str = "consent.signatures.list";
        pub const MANAGE: &str = "consent.signatures.manage";
    }
}

/// MedBrains Flow: the live crowd and wait view of the building (#4901).
///
/// A licensed add-on (`module_config` code `flow`). Every count is an
/// aggregate estimate built from queues, check-ins, visitor passes and
/// rosters; no screen in this module names a patient or a member of staff.
pub mod flow {
    /// See the live crowd and wait map.
    /// Open the Flow floor map: estimated people, queue lengths and waits per zone, and the recommendations.
    pub const VIEW: &str = "flow.view";
    /// Set up Flow zones and their limits.
    /// Set each zone's capacity, comfort limit, attendant factor and wait goal, and map departments and counters to zones.
    pub const MANAGE: &str = "flow.manage";

    pub mod history {
        /// Scrub back through today's crowd.
        /// Replay today's minute-by-minute crowd and wait on the floor map.
        pub const VIEW: &str = "flow.history.view";
    }

    pub mod alerts {
        /// Acknowledge crowding alerts.
        /// Receive and acknowledge the alert raised when a zone passes its comfort limit or capacity.
        pub const ACK: &str = "flow.alerts.ack";
    }

    pub mod recommendations {
        /// Accept or snooze crowd recommendations.
        /// Record a decision on a recommendation such as opening another counter. Advisory only: accepting records the decision and changes nothing else.
        pub const ACT: &str = "flow.recommendations.act";
    }
}

pub mod blood_bank {
    pub mod donors {
        pub const LIST: &str = "blood_bank.donors.list";
        pub const CREATE: &str = "blood_bank.donors.create";
        /// Defer or reinstate a blood donor.
        ///
        /// Sets a temporary deferral with an end date, a permanent one, or
        /// lifts it, always with a reason and an audit row. A donor deferred
        /// for a reactive TTI result cannot be reinstated here.
        pub const DEFER: &str = "blood_bank.donors.defer";
    }

    pub mod inventory {
        pub const LIST: &str = "blood_bank.inventory.list";
        pub const MANAGE: &str = "blood_bank.inventory.manage";
    }

    pub mod crossmatch {
        pub const LIST: &str = "blood_bank.crossmatch.list";
        pub const CREATE: &str = "blood_bank.crossmatch.create";
    }

    pub mod transfusion {
        pub const LIST: &str = "blood_bank.transfusion.list";
        pub const CREATE: &str = "blood_bank.transfusion.create";
        /// Release uncrossmatched O-negative in an emergency.
        ///
        /// Issues a red-cell unit with no compatible crossmatch for the patient,
        /// which every other issue is refused. Only an O-negative unit, only with
        /// a written reason, and every use is written to the audit log.
        pub const EMERGENCY_RELEASE: &str = "blood_bank.transfusion.emergency_release";
    }

    pub mod tti {
        /// View donor TTI screening results.
        ///
        /// The per-marker HIV, HBsAg, HCV, syphilis and malaria results of a
        /// donation. A donor's infection status, so not part of inventory read.
        pub const VIEW: &str = "blood_bank.tti.view";
        /// Record donor TTI screening results.
        ///
        /// Enters the per-marker screening result for a donation. A reactive
        /// result quarantines the donation's units and defers the donor, and
        /// cannot later be changed.
        pub const RECORD: &str = "blood_bank.tti.record";
    }
}

/// Wall displays: TVs, door boards and kiosks that show a queue.
///
/// A screen on a wall is not an administrator. `admin.tv_displays.board` and
/// `admin.tv_displays.list` are operator codes — the board's contents and the
/// screen's configuration — and neither was ever granted to a role, so every
/// TV surface in the product was readable only by a bypass account. Fixing
/// that by granting the admin code would have handed each display everything
/// an operator can see on a screen nobody is standing at.
///
/// This is the read-only half, sized for a device.
pub mod display {
    pub mod board {
        /// Read a wall board's live contents on a paired display.
        ///
        /// Only counts when the request carries a paired device: the role that
        /// holds this exists for screens bolted to walls, and a credential
        /// lifted off one should not become a way to read every ward board from
        /// a laptop. Operators keep reaching the same boards through
        /// `admin.tv_displays.board`, which carries no such condition.
        pub const READ: &str = "display.board.read";
    }
}

pub mod bedside {
    pub const VIEW: &str = "bedside.view";
    pub const REQUEST: &str = "bedside.request";

    pub mod videos {
        pub const LIST: &str = "bedside.videos.list";
        pub const MANAGE: &str = "bedside.videos.manage";
    }

    pub mod feedback {
        pub const LIST: &str = "bedside.feedback.list";
        pub const CREATE: &str = "bedside.feedback.create";
    }

    pub mod sessions {
        pub const LIST: &str = "bedside.sessions.list";
        pub const MANAGE: &str = "bedside.sessions.manage";
    }

    pub mod calls {
        /// See every open call in the ward.
        ///
        /// `bedside.view` answers "may I read this admission's bedside data",
        /// which is the question a patient's own tablet asks and the only
        /// question the bedside module could answer. A ward call board asks a
        /// different one — every patient waiting right now, across admissions
        /// the caller may hold no relationship to — and answering it is what
        /// makes a call button worth pressing.
        ///
        /// Separate rather than folded into `bedside.view`, because widening
        /// that would have handed the whole ward to every holder of a
        /// per-admission read, silently and retroactively.
        pub const BOARD: &str = "bedside.calls.board";
    }
}

pub mod diet {
    pub mod orders {
        pub const LIST: &str = "diet.orders.list";
        pub const CREATE: &str = "diet.orders.create";
    }

    pub mod templates {
        pub const LIST: &str = "diet.templates.list";
        pub const MANAGE: &str = "diet.templates.manage";
    }

    pub mod kitchen {
        pub const LIST: &str = "diet.kitchen.list";
        pub const MANAGE: &str = "diet.kitchen.manage";
    }

    pub mod inventory {
        pub const LIST: &str = "diet.inventory.list";
        pub const MANAGE: &str = "diet.inventory.manage";
    }

    pub mod audits {
        pub const LIST: &str = "diet.audits.list";
        pub const CREATE: &str = "diet.audits.create";
    }
}

pub mod cssd {
    pub mod instruments {
        pub const LIST: &str = "cssd.instruments.list";
        pub const MANAGE: &str = "cssd.instruments.manage";
    }

    pub mod sets {
        pub const LIST: &str = "cssd.sets.list";
        pub const MANAGE: &str = "cssd.sets.manage";
    }

    pub mod sterilization {
        pub const LIST: &str = "cssd.sterilization.list";
        pub const CREATE: &str = "cssd.sterilization.create";
        /// Recall a sterilisation load or an issued pack.
        ///
        /// Recalling a load bars every pack of it from issue and flags every
        /// pack already issued from it so it can be fetched back from the ward
        /// or theatre — the response to a failed biological indicator. A single
        /// issued pack can be recalled too. Always with a reason; audited.
        pub const RECALL: &str = "cssd.sterilization.recall";
    }

    pub mod issuance {
        pub const LIST: &str = "cssd.issuance.list";
        pub const CREATE: &str = "cssd.issuance.create";
    }

    pub mod equipment {
        pub const LIST: &str = "cssd.equipment.list";
        pub const MANAGE: &str = "cssd.equipment.manage";
    }
}

pub mod emergency {
    pub mod visits {
        pub const LIST: &str = "emergency.visits.list";
        pub const CREATE: &str = "emergency.visits.create";
        pub const UPDATE: &str = "emergency.visits.update";
    }

    pub mod triage {
        pub const LIST: &str = "emergency.triage.list";
        pub const CREATE: &str = "emergency.triage.create";
    }

    pub mod resuscitation {
        pub const LIST: &str = "emergency.resuscitation.list";
        pub const CREATE: &str = "emergency.resuscitation.create";
    }

    pub mod codes {
        pub const LIST: &str = "emergency.codes.list";
        pub const CREATE: &str = "emergency.codes.create";
        pub const UPDATE: &str = "emergency.codes.update";
    }

    pub mod mlc {
        pub const LIST: &str = "emergency.mlc.list";
        pub const CREATE: &str = "emergency.mlc.create";
        pub const UPDATE: &str = "emergency.mlc.update";
        pub const PRINT: &str = "emergency.mlc.print";
        pub const REPRINT: &str = "emergency.mlc.reprint";
        /// Amend a certified or closed MLC.
        ///
        /// Changes what a medico-legal case records after the opinion is
        /// given, while it is in court, or once it is closed. MLC records are
        /// legal evidence: every amendment needs a written reason and is
        /// written to the audit trail with the old and new values.
        pub const AMEND: &str = "emergency.mlc.amend";
    }

    pub mod mlc_injuries {
        /// View the injuries on an MLC.
        ///
        /// Each injury on a medico-legal case by site, type, size and the
        /// examining doctor's opinion of its nature — what the injury
        /// certificate lists.
        pub const LIST: &str = "emergency.mlc_injuries.list";
        /// Record an injury on an MLC.
        ///
        /// Appends an injury (site picked on the body, type, size, nature).
        /// A legal record: injuries are never edited, a correction is a new
        /// entry, and the examining doctor is recorded.
        pub const CREATE: &str = "emergency.mlc_injuries.create";
    }

    pub mod mlc_documents {
        pub const SBAR_CREATE: &str = "emergency.mlc_documents.sbar.create";
        pub const AGE_ESTIMATION_CREATE: &str = "emergency.mlc_documents.age_estimation.create";
        pub const POCSO_CREATE: &str = "emergency.mlc_documents.pocso.create";
        pub const COURT_SUMMONS_CREATE: &str = "emergency.mlc_documents.court_summons.create";
    }

    pub mod mlc_police_intimations {
        pub const LIST: &str = "emergency.mlc_police_intimations.list";
        pub const CREATE: &str = "emergency.mlc_police_intimations.create";
        pub const CONFIRM: &str = "emergency.mlc_police_intimations.confirm";
        pub const PRINT: &str = "emergency.mlc_police_intimations.print";
        pub const REPRINT: &str = "emergency.mlc_police_intimations.reprint";
    }

    pub mod mass_casualty {
        pub const LIST: &str = "emergency.mass_casualty.list";
        pub const CREATE: &str = "emergency.mass_casualty.create";
        pub const UPDATE: &str = "emergency.mass_casualty.update";
        pub const CLOSE: &str = "emergency.mass_casualty.close";
    }
}

pub mod infection_control {
    pub mod surveillance {
        pub const LIST: &str = "infection_control.surveillance.list";
        pub const CREATE: &str = "infection_control.surveillance.create";
    }

    pub mod stewardship {
        pub const LIST: &str = "infection_control.stewardship.list";
        pub const CREATE: &str = "infection_control.stewardship.create";
    }

    pub mod biowaste {
        pub const LIST: &str = "infection_control.biowaste.list";
        pub const CREATE: &str = "infection_control.biowaste.create";
    }

    pub mod hygiene {
        pub const LIST: &str = "infection_control.hygiene.list";
        pub const CREATE: &str = "infection_control.hygiene.create";
    }

    pub mod outbreak {
        pub const LIST: &str = "infection_control.outbreak.list";
        pub const CREATE: &str = "infection_control.outbreak.create";
        pub const UPDATE: &str = "infection_control.outbreak.update";
    }
}

pub mod housekeeping {
    pub mod cleaning {
        pub const LIST: &str = "housekeeping.cleaning.list";
        pub const CREATE: &str = "housekeeping.cleaning.create";
        pub const MANAGE: &str = "housekeeping.cleaning.manage";
    }

    pub mod tasks {
        /// Start and complete your own cleaning tasks.
        ///
        /// The housekeeper's right. Starting an unassigned task claims it;
        /// completing needs the task to be assigned to you. Verifying,
        /// rejecting and reassigning stay with `housekeeping.cleaning.manage`,
        /// which before this was the only way to mark any task done.
        pub const PERFORM: &str = "housekeeping.tasks.perform";
    }

    pub mod turnaround {
        pub const LIST: &str = "housekeeping.turnaround.list";
        pub const MANAGE: &str = "housekeeping.turnaround.manage";
    }

    pub mod pest_control {
        pub const LIST: &str = "housekeeping.pest_control.list";
        pub const MANAGE: &str = "housekeeping.pest_control.manage";
    }

    pub mod linen {
        pub const LIST: &str = "housekeeping.linen.list";
        pub const CREATE: &str = "housekeeping.linen.create";
        pub const MANAGE: &str = "housekeeping.linen.manage";
    }

    pub mod laundry {
        pub const LIST: &str = "housekeeping.laundry.list";
        pub const MANAGE: &str = "housekeeping.laundry.manage";
    }
}

pub mod hr {
    pub mod payroll {
        pub mod structures {
            pub const LIST: &str = "hr.payroll.structures.list";
            pub const MANAGE: &str = "hr.payroll.structures.manage";
        }
        pub mod runs {
            pub const LIST: &str = "hr.payroll.runs.list";
            pub const CREATE: &str = "hr.payroll.runs.create";
        }
    }
    pub mod employees {
        pub const LIST: &str = "hr.employees.list";
        pub const CREATE: &str = "hr.employees.create";
        pub const UPDATE: &str = "hr.employees.update";
    }

    pub mod credentials {
        pub const LIST: &str = "hr.credentials.list";
        pub const MANAGE: &str = "hr.credentials.manage";
    }

    pub mod attendance {
        pub const LIST: &str = "hr.attendance.list";
        pub const MANAGE: &str = "hr.attendance.manage";

        pub mod geofence {
            /// Set where staff may clock in from.
            ///
            /// Each facility's location and fence radius, and whether a punch
            /// from outside is flagged for HR or refused. Decides whether a
            /// nurse can start their shift, so it is held apart from marking
            /// attendance.
            pub const MANAGE: &str = "hr.attendance.geofence.manage";
        }
    }

    pub mod leave {
        pub const LIST: &str = "hr.leave.list";
        pub const CREATE: &str = "hr.leave.create";
        pub const APPROVE: &str = "hr.leave.approve";
        /// File and view leave for any employee.
        ///
        /// HR's reach. Without it a caller files leave only for themselves and
        /// sees only their own leave and, as a department head, their
        /// department's. Nobody approves their own leave, with or without it.
        pub const MANAGE: &str = "hr.leave.manage";
    }

    pub mod holiday {
        /// Keep the holiday list and weekly offs.
        ///
        /// Adds, edits and removes the hospital's holidays and sets which
        /// weekdays are weekly offs. Leave days are counted from these, so
        /// changing them changes how much leave every later request takes.
        pub const MANAGE: &str = "hr.holiday.manage";
    }

    pub mod roster {
        pub const LIST: &str = "hr.roster.list";
        pub const MANAGE: &str = "hr.roster.manage";
    }

    pub mod on_call {
        pub const LIST: &str = "hr.on_call.list";
        pub const MANAGE: &str = "hr.on_call.manage";
    }

    pub mod training {
        pub const LIST: &str = "hr.training.list";
        pub const MANAGE: &str = "hr.training.manage";
    }

    pub mod appraisal {
        pub const MANAGE: &str = "hr.appraisal.manage";
    }
}

pub mod indent {
    pub const LIST: &str = "indent.list";
    pub const VIEW: &str = "indent.view";
    pub const CREATE: &str = "indent.create";
    pub const APPROVE: &str = "indent.approve";
    pub const STOCK_MANAGE: &str = "indent.stock.manage";
    pub const ANALYTICS_VIEW: &str = "indent.analytics.view";
    pub const CONSUMABLES_LIST: &str = "indent.consumables.list";
    pub const CONSUMABLES_MANAGE: &str = "indent.consumables.manage";
    pub const IMPLANTS_LIST: &str = "indent.implants.list";
    pub const IMPLANTS_MANAGE: &str = "indent.implants.manage";
    pub const CONDEMNATION_LIST: &str = "indent.condemnation.list";
    pub const CONDEMNATION_MANAGE: &str = "indent.condemnation.manage";
}

pub mod procurement {
    pub mod vendors {
        pub const LIST: &str = "procurement.vendors.list";
        pub const CREATE: &str = "procurement.vendors.create";
        pub const UPDATE: &str = "procurement.vendors.update";
    }

    pub mod purchase_orders {
        pub const LIST: &str = "procurement.po.list";
        pub const CREATE: &str = "procurement.po.create";
        pub const APPROVE: &str = "procurement.po.approve";
    }

    pub mod grn {
        pub const LIST: &str = "procurement.grn.list";
        pub const CREATE: &str = "procurement.grn.create";
        /// Post a GRN to stock.
        ///
        /// Completing a goods receipt is the moment stock moves: batches are
        /// created, store and pharmacy stock rise, and the purchase order is
        /// marked received. A draft GRN moves nothing.
        pub const POST: &str = "procurement.grn.post";
        /// Scan supplier bills into draft GRNs.
        ///
        /// Upload a photographed or PDF distributor bill, review the draft the
        /// reader produced against the image, correct it, and match the
        /// supplier's item names to the catalogue.
        pub const SCAN: &str = "procurement.grn.scan";
        /// Read supplier bills as the parsing worker.
        ///
        /// A machine permission for the on-prem bill reader: claim a queued
        /// scan, fetch its image, and post the extracted draft back. Grant it
        /// to the worker's service account, never to a person.
        pub const SCAN_WORKER: &str = "procurement.grn.scan_worker";
    }

    pub mod rate_contracts {
        pub const LIST: &str = "procurement.rc.list";
        pub const MANAGE: &str = "procurement.rc.manage";
    }

    pub mod stores {
        pub const LIST: &str = "procurement.stores.list";
        pub const MANAGE: &str = "procurement.stores.manage";
    }

    pub mod payments {
        pub const LIST: &str = "procurement.payments.list";
        pub const MANAGE: &str = "procurement.payments.manage";
    }

    pub const PERFORMANCE_VIEW: &str = "procurement.performance.view";
}

pub mod quality {
    pub mod indicators {
        pub const LIST: &str = "quality.indicators.list";
        pub const MANAGE: &str = "quality.indicators.manage";
    }

    pub mod documents {
        pub const LIST: &str = "quality.documents.list";
        pub const MANAGE: &str = "quality.documents.manage";
    }

    pub mod incidents {
        pub const LIST: &str = "quality.incidents.list";
        pub const CREATE: &str = "quality.incidents.create";
        pub const UPDATE: &str = "quality.incidents.update";
    }

    pub mod capa {
        pub const LIST: &str = "quality.capa.list";
        pub const MANAGE: &str = "quality.capa.manage";
    }

    pub mod committees {
        pub const LIST: &str = "quality.committees.list";
        pub const MANAGE: &str = "quality.committees.manage";
    }

    pub mod accreditation {
        pub const LIST: &str = "quality.accreditation.list";
        pub const MANAGE: &str = "quality.accreditation.manage";
    }

    pub mod audits {
        pub const LIST: &str = "quality.audits.list";
        pub const CREATE: &str = "quality.audits.create";
    }

    // ── NABH Phase 2 data captures (migration 0110) ──
    pub mod falls {
        pub const LIST: &str = "quality.falls.list";
        pub const CREATE: &str = "quality.falls.create";
        pub const UPDATE: &str = "quality.falls.update";
    }

    pub mod pressure_ulcer {
        pub const LIST: &str = "quality.pressure_ulcer.list";
        pub const CREATE: &str = "quality.pressure_ulcer.create";
        pub const UPDATE: &str = "quality.pressure_ulcer.update";
    }

    pub mod sentinel_events {
        pub const LIST: &str = "quality.sentinel_events.list";
        pub const CREATE: &str = "quality.sentinel_events.create";
        pub const UPDATE: &str = "quality.sentinel_events.update";
    }

    pub mod transfusion_reactions {
        pub const LIST: &str = "quality.transfusion_reactions.list";
        pub const CREATE: &str = "quality.transfusion_reactions.create";
        pub const UPDATE: &str = "quality.transfusion_reactions.update";
    }

    pub mod code_blue {
        pub const LIST: &str = "quality.code_blue.list";
        pub const CREATE: &str = "quality.code_blue.create";
        pub const UPDATE: &str = "quality.code_blue.update";
    }

    pub mod equipment_downtime {
        pub const LIST: &str = "quality.equipment_downtime.list";
        pub const CREATE: &str = "quality.equipment_downtime.create";
        pub const UPDATE: &str = "quality.equipment_downtime.update";
    }

    pub mod fire_drills {
        pub const LIST: &str = "quality.fire_drills.list";
        pub const CREATE: &str = "quality.fire_drills.create";
        pub const UPDATE: &str = "quality.fire_drills.update";
    }

    pub mod bmw_disposal {
        pub const LIST: &str = "quality.bmw_disposal.list";
        pub const CREATE: &str = "quality.bmw_disposal.create";
        pub const UPDATE: &str = "quality.bmw_disposal.update";
    }
}

/// Marketing — enquiries, acquisition pipeline and campaigns.
///
/// Deliberately separate from `patients.*`. These codes govern the enquiry
/// record, which exists before anybody is a patient and often for somebody who
/// never becomes one. A tele-calling executive needs the enquiry and must not
/// thereby get the chart.
pub mod marketing {
    pub mod contacts {
        /// List enquiry contacts.
        ///
        /// The enquiry record — name, number, what they asked about, which
        /// campaign produced them. Not the clinical record.
        pub const LIST: &str = "marketing.contacts.list";
        /// Open an enquiry contact.
        pub const VIEW: &str = "marketing.contacts.view";
        /// Record a new enquiry.
        pub const CREATE: &str = "marketing.contacts.create";
        /// Edit an enquiry contact.
        pub const UPDATE: &str = "marketing.contacts.update";
        /// Merge duplicate enquiry contacts.
        ///
        /// Merging is destructive to the losing record's identity, so it is
        /// separate from ordinary editing.
        pub const MERGE: &str = "marketing.contacts.merge";
    }

    pub mod pipeline {
        /// View the enquiry pipeline.
        pub const VIEW: &str = "marketing.pipeline.view";
        /// Move an enquiry between stages.
        pub const MOVE: &str = "marketing.pipeline.move";
        /// Assign or reassign an enquiry.
        pub const ASSIGN: &str = "marketing.pipeline.assign";
    }

    pub mod interactions {
        /// Log a call, message or note.
        pub const LOG: &str = "marketing.interactions.log";
        /// Play back a call recording.
        ///
        /// A recording carries whatever the caller said, including symptoms
        /// they were told not to describe. Held apart from reading the
        /// interaction timeline, which carries only the disposition.
        pub const PLAY_RECORDING: &str = "marketing.interactions.play_recording";
    }

    pub mod campaigns {
        /// View campaigns and their attribution.
        pub const VIEW: &str = "marketing.campaigns.view";
        /// Create and edit campaigns.
        pub const MANAGE: &str = "marketing.campaigns.manage";
        /// Pick a campaign when registering.
        ///
        /// The active campaigns' names and codes only — enough for the desk
        /// to record where a new patient heard of the hospital, without
        /// spend or results.
        pub const LOOKUP: &str = "marketing.campaigns.lookup";
    }

    pub mod consent {
        /// View a contact's consent history.
        ///
        /// What they agreed to, on which channel, and when they changed
        /// their mind. Reading it is how the desk knows whether it may ring.
        pub const VIEW: &str = "marketing.consent.view";
        /// Record a consent grant.
        ///
        /// A legal act, not an edit: it asserts a notice was shown and a
        /// person agreed. Separate from editing the enquiry so that whoever
        /// can fix a misspelt name cannot also manufacture a grant.
        pub const CAPTURE: &str = "marketing.consent.capture";
        /// Withdraw consent on a contact's behalf.
        ///
        /// The patient told somebody to stop. Whoever they told must be able
        /// to record it without waiting for a campaign manager.
        pub const WITHDRAW: &str = "marketing.consent.withdraw";
    }

    /// Add or lift a do-not-contact suppression.
    ///
    /// Suppression is keyed on the number rather than the enquiry record, so
    /// it outlives the record and survives the person being created again.
    /// Lifting one is why this is a single permission and not a read: the
    /// people who run campaigns may see that somebody is unreachable, and may
    /// not make them reachable.
    pub const SUPPRESSION_MANAGE: &str = "marketing.suppression.manage";

    pub mod cohorts {
        /// View cohort names and sizes.
        ///
        /// A cohort is a list of people to contact. Marketing sees its name,
        /// its size and when it was built — never why any individual is in it.
        pub const VIEW: &str = "marketing.cohorts.view";
        /// Build a cohort from enquiry criteria.
        ///
        /// Source, campaign, stage, last-contacted — the enquiry record only.
        pub const MANAGE: &str = "marketing.cohorts.manage";
        /// Build a cohort from clinical criteria.
        ///
        /// Recall lists — due for a screen, dormant after a procedure. The
        /// query runs with clinical authority and returns contactable
        /// identities; the diagnosis never crosses into the marketing tables.
        /// A clinical act wearing a marketing name, so it is held by
        /// clinicians and not by the people who run the campaign.
        pub const CLINICAL_DEFINE: &str = "marketing.cohorts.clinical_define";
    }

    pub mod outreach {
        /// Send a campaign to a cohort.
        ///
        /// Calls, SMS and WhatsApp alike. Separate from building the cohort,
        /// because the mistake that reaches thousands of people is the send,
        /// not the query.
        pub const SEND: &str = "marketing.outreach.send";
        /// Approve campaign content before it sends.
        ///
        /// NMC advertising rules and the Drugs and Magic Remedies Act bind
        /// what a hospital may say. Automation scales a wording error to the
        /// whole list, so approval is a second pair of eyes and deliberately
        /// not held by whoever wrote the campaign.
        pub const APPROVE: &str = "marketing.outreach.approve";
        /// Start an approved outreach run.
        ///
        /// Approval says the words are lawful; dispatch is the act of sending
        /// them to four thousand people. Separate, so that whoever signs off
        /// the content is not thereby the person who fires it, and so the
        /// button can be withheld from a run whose DLT template has lapsed.
        pub const DISPATCH: &str = "marketing.outreach.dispatch";
    }

    pub mod messages {
        /// View who an outreach run actually reached.
        ///
        /// Names the individuals in a cohort, which cohort membership itself
        /// never does — `cohorts.view` promises marketing a cohort's name and
        /// size and never who is in it, so a recipient ledger cannot reuse it.
        /// A clinical recall run's recipient list is a patient list.
        pub const VIEW: &str = "marketing.messages.view";
        /// Accept delivery receipts from the messaging provider.
        ///
        /// Held by no built-in role. A machine identity with an API key and an
        /// explicit permission list, for the same reason telephony ingest is:
        /// the caller is a provider's webhook, not a person.
        pub const INGEST_RECEIPT: &str = "marketing.messages.ingest_receipt";
    }

    /// View acquisition funnel reports.
    ///
    /// Conversion by source, specialty and agent. Doctor-level conversion is
    /// deliberately NOT part of this code — see the module RFC.
    pub const REPORTS_VIEW: &str = "marketing.reports.view";

    pub mod messaging {
        /// Accept WhatsApp and SMS events from the provider.
        ///
        /// A sibling of `telephony.ingest` and deliberately a separate code.
        /// The two are usually different vendors — a telephony provider and a
        /// WhatsApp business solution provider — and a key that can write call
        /// history should not thereby be able to write message history. One
        /// code for both would mean a leaked BSP key could forge the record of
        /// what a hospital said to a patient.
        ///
        /// **Held by no built-in role**, for the same reason: this is machine
        /// identity, authenticated with an API key carrying an explicit
        /// permission list.
        pub const INGEST: &str = "marketing.messaging.ingest";
    }

    pub mod telephony {
        /// Accept call events from the phone system.
        ///
        /// A machine endpoint. The switch — FreePBX over AMI, or a provider
        /// webhook — posts what happened to a call, and the module turns it
        /// into an interaction and, if it was missed, a callback task.
        ///
        /// **Held by no built-in role, deliberately.** Nothing a human does in
        /// a browser should reach this: it is authenticated with an API key
        /// carrying an explicit permission list, which is what machine
        /// identity is for. A role holding it would let any of that role's
        /// holders fabricate call history, and call history is what the
        /// missed-call number and every conversion report are computed from.
        pub const INGEST: &str = "marketing.telephony.ingest";
    }

    /// Configure pipeline stages, templates and routing.
    pub const SETTINGS_MANAGE: &str = "marketing.settings.manage";
}

/// Research use of clinical data, as distinct from care use of it.
pub mod research {
    /// Export a de-identified research dataset.
    ///
    /// The triage research endpoints return aggregate performance and a
    /// 5,000-row de-identified extract — age banded, timing truncated to the
    /// ISO week, no name and no UHID. They ran on `opd.queue.view`, which the
    /// front desk holds to call the next patient, so anyone working a queue
    /// could pull the hospital's research corpus. Research use is a different
    /// act from care use even when the rows carry no direct identifier: free
    /// text and rare combinations re-identify.
    pub const TRIAGE_EXPORT: &str = "research.triage_export";

    pub mod dataset {
        /// Request, approve and download research datasets.
        ///
        /// A de-identified extract for an ethics-approved study: pseudonymous
        /// per-export patient keys, banded ages, month-level dates, rare
        /// values and small groups suppressed, restricted classes left out.
        /// Every export names its purpose and IEC approval and needs a second
        /// holder to approve it; the requester cannot approve their own. Held
        /// by no built-in role — grant it to a research or MRD officer.
        pub const EXPORT: &str = "research.dataset.export";
    }
}

pub mod front_office {
    pub mod visitors {
        pub const LIST: &str = "front_office.visitors.list";
        pub const CREATE: &str = "front_office.visitors.create";
        pub const MANAGE: &str = "front_office.visitors.manage";
    }

    pub mod passes {
        pub const LIST: &str = "front_office.passes.list";
        pub const MANAGE: &str = "front_office.passes.manage";
        /// Check a visitor pass at the gate.
        ///
        /// Scan a pass's QR to see whether it is valid now, who it was issued
        /// to and which ward it opens. Read-only: it cannot issue or revoke.
        pub const VERIFY: &str = "front_office.passes.verify";
    }

    pub mod visitor_logs {
        /// Record a visitor entering or leaving.
        ///
        /// The gate guard's right: check a valid pass in and out. Issuing and
        /// revoking passes stay with `front_office.passes.manage`, which until
        /// this was the only way to log a visitor's entry at all.
        pub const RECORD: &str = "front_office.visitor_logs.record";
    }

    pub mod queue {
        pub const LIST: &str = "front_office.queue.list";
        pub const MANAGE: &str = "front_office.queue.manage";

        pub mod config {
            /// See how the hospital's queues are set up.
            ///
            /// Read-only: each queue's numbering, daily limit, status and dates,
            /// and the places a queue can serve. The desk sees why a queue is
            /// paused or full without being able to change it.
            pub const VIEW: &str = "front_office.queue.config.view";
            /// Create, change, pause and close queues.
            ///
            /// Numbering, daily limits, temporary camp queues and their dates.
            /// Changes what every desk and board in that place does, so it is
            /// held by hospital administrators unless granted.
            pub const MANAGE: &str = "front_office.queue.config.manage";
        }
    }

    pub mod enquiry {
        pub const LIST: &str = "front_office.enquiry.list";
        pub const CREATE: &str = "front_office.enquiry.create";
        pub const MANAGE: &str = "front_office.enquiry.manage";
    }
}

pub mod bme {
    pub mod equipment {
        pub const LIST: &str = "bme.equipment.list";
        pub const CREATE: &str = "bme.equipment.create";
        pub const UPDATE: &str = "bme.equipment.update";
    }

    pub mod pm {
        pub const LIST: &str = "bme.pm.list";
        pub const MANAGE: &str = "bme.pm.manage";
    }

    pub mod calibration {
        pub const LIST: &str = "bme.calibration.list";
        pub const MANAGE: &str = "bme.calibration.manage";
    }

    pub mod contracts {
        pub const LIST: &str = "bme.contracts.list";
        pub const MANAGE: &str = "bme.contracts.manage";
    }

    pub mod breakdowns {
        pub const LIST: &str = "bme.breakdowns.list";
        pub const CREATE: &str = "bme.breakdowns.create";
        pub const MANAGE: &str = "bme.breakdowns.manage";
    }

    pub mod evaluations {
        pub const MANAGE: &str = "bme.evaluations.manage";
    }
}

pub mod assets {
    pub const LIST: &str = "assets.list";
    pub const MANAGE: &str = "assets.manage";
    pub const RESERVE: &str = "assets.reserve";
    pub const ISSUE: &str = "assets.issue";
    pub const RETURN: &str = "assets.return";
}

pub mod mrd {
    pub mod records {
        pub const LIST: &str = "mrd.records.list";
        pub const CREATE: &str = "mrd.records.create";
        pub const MANAGE: &str = "mrd.records.manage";
        /// Open every patient's medical record.
        /// For medical records staff, who file, issue and complete every
        /// chart — not only those of patients in their care. Each record
        /// opened this way is written to the patient's access log.
        pub const VIEW_ALL: &str = "mrd.records.view_all";
    }

    pub mod births {
        pub const LIST: &str = "mrd.births.list";
        pub const CREATE: &str = "mrd.births.create";
    }

    pub mod deaths {
        pub const LIST: &str = "mrd.deaths.list";
        pub const CREATE: &str = "mrd.deaths.create";
    }

    pub mod crs {
        /// See births and deaths due for civil registration.
        /// Every birth and death in the hospital, with the 21-day date by
        /// which the hospital must report it on the CRS portal, and the
        /// registrar's report laid out from what the hospital recorded.
        pub const LIST: &str = "mrd.crs.list";
        /// Record civil registration of births and deaths.
        /// Enters the registration number CRS issued, which closes the
        /// event as reported.
        pub const MANAGE: &str = "mrd.crs.manage";
    }

    pub mod case_sheets {
        pub const VIEW: &str = "mrd.case_sheets.view";
        pub const GENERATE: &str = "mrd.case_sheets.generate";
        pub const PRINT: &str = "mrd.case_sheets.print";
        pub const FILE: &str = "mrd.case_sheets.file";
        pub const REPRINT: &str = "mrd.case_sheets.reprint";
    }

    pub mod storage {
        pub const MANAGE: &str = "mrd.storage.manage";
    }

    pub mod file_request {
        /// See the paper-file requests queue.
        /// Every open request for a patient's physical file — who it is for,
        /// where it is shelved, where it must go and how long is left — plus
        /// the night-before pull list, the back-scanning order and the
        /// delivery times.
        pub const VIEW: &str = "mrd.file_request.view";
        /// Pick up and deliver requested paper files.
        /// The runner's scans: the file barcode at the shelf ("picked") and
        /// at the clinic ("delivered"), each written as a record movement;
        /// marking a file not found; and building the pull list on demand.
        pub const FULFIL: &str = "mrd.file_request.fulfil";
        /// Be told when a requested file is late or missing.
        /// Receives the escalation when a file request passes its due time
        /// or a runner cannot find the file.
        pub const SUPERVISE: &str = "mrd.file_request.supervise";
        /// See whether a visit's paper file has arrived.
        /// The consultation's file chip (requested, on the way, arrived),
        /// for visits the caller can open. Nothing clinical: the summary
        /// beside it needs `opd.diagnoses.list` and `patients.view`.
        pub const STATUS: &str = "mrd.file_request.status";
        /// Ask for a visit's paper file by hand.
        /// The remedy when a visit reads "File: not requested" (the
        /// automatic request failed or the file was shelved after the visit
        /// was created): writes the request the visit would have written,
        /// for a visit the caller can open.
        pub const CREATE: &str = "mrd.file_request.create";
    }

    pub mod verify_links {
        /// Show a signed record's public check link.
        /// Gives the link an outsider (an insurer, a court, another
        /// hospital) opens from the QR on the paper, minting a new one when
        /// the last was withdrawn. The page it opens names the document type,
        /// the signer and whether it is unchanged, never the patient.
        pub const ISSUE: &str = "mrd.verify_links.issue";
        /// Withdraw a signed record's public check link.
        /// The QR on every copy already printed then answers that the
        /// hospital withdrew it, and on which date. The signature itself is
        /// untouched.
        pub const REVOKE: &str = "mrd.verify_links.revoke";
    }
}

pub mod facilities {
    pub mod gas {
        pub const LIST: &str = "facilities.gas.list";
        pub const MANAGE: &str = "facilities.gas.manage";
    }

    pub mod fire {
        pub const LIST: &str = "facilities.fire.list";
        pub const MANAGE: &str = "facilities.fire.manage";
    }

    pub mod water {
        pub const LIST: &str = "facilities.water.list";
        pub const MANAGE: &str = "facilities.water.manage";
    }

    pub mod energy {
        pub const LIST: &str = "facilities.energy.list";
        pub const MANAGE: &str = "facilities.energy.manage";
    }

    pub mod work_orders {
        pub const LIST: &str = "facilities.work_orders.list";
        pub const CREATE: &str = "facilities.work_orders.create";
        pub const MANAGE: &str = "facilities.work_orders.manage";
        /// Work on and complete work orders assigned to you.
        ///
        /// The technician's right: move your own work order to in progress,
        /// on hold or completed and record findings, actions and costs.
        /// Assigning, reassigning, choosing a vendor and cancelling stay with
        /// `facilities.work_orders.manage`.
        pub const PERFORM: &str = "facilities.work_orders.perform";
    }

    pub mod compliance {
        pub const LIST: &str = "facilities.compliance.list";
        pub const MANAGE: &str = "facilities.compliance.manage";
    }

    pub mod stats {
        pub const VIEW: &str = "facilities.stats.view";
    }
}

pub mod security {
    pub mod access {
        pub const LIST: &str = "security.access.list";
        pub const MANAGE: &str = "security.access.manage";
    }

    pub mod cctv {
        pub const LIST: &str = "security.cctv.list";
        pub const MANAGE: &str = "security.cctv.manage";
    }

    pub mod incidents {
        pub const LIST: &str = "security.incidents.list";
        pub const CREATE: &str = "security.incidents.create";
        pub const UPDATE: &str = "security.incidents.update";
    }

    pub mod breach {
        /// Assess breaches and record regulatory notices.
        ///
        /// Marks an incident as CERT-In reportable or as a DPDP personal-data
        /// breach, sets when it was noticed (which starts the 6-hour CERT-In
        /// and 72-hour Board clocks), and records the CERT-In report, the
        /// Board intimation and detailed report, and the notice to affected
        /// Data Principals. The incident response plan gives these to the
        /// DPO / incident commander, so no built-in role holds it.
        pub const MANAGE: &str = "security.breach.manage";
    }

    pub mod patient_safety {
        pub const LIST: &str = "security.patient_safety.list";
        pub const MANAGE: &str = "security.patient_safety.manage";
        /// Verify a mother–baby ID band match.
        ///
        /// Scanning both bands before a baby is handed to its mother, taken
        /// out of the nursery or discharged. A mismatch is refused, raised as
        /// a tag alert and audited. Held by nurses and security, who do the
        /// handover, without the right to create or retire tags.
        pub const VERIFY_MATCH: &str = "security.patient_safety.verify_match";
        /// Report an infant or wander tag event.
        ///
        /// A tag leaving its zone, a cut or tampered band. An infant tag
        /// leaving its zone or tampered with raises Code Pink at once. Used
        /// by the tag reader's machine identity and by staff who find a cut
        /// band.
        pub const REPORT_EVENT: &str = "security.patient_safety.report_event";
    }

    pub mod debriefs {
        pub const LIST: &str = "security.debriefs.list";
        pub const CREATE: &str = "security.debriefs.create";
    }

    pub mod intel {
        /// View security intelligence findings.
        ///
        /// Security → Intelligence: the posture checklist, vulnerable
        /// packages, honeytoken alarms and each continuous check's last and
        /// next run (RFC-OSINT §5). Read-only.
        pub const VIEW: &str = "security.intel.view";
        /// Assign, close and escalate security findings.
        ///
        /// Takes ownership of a finding, changes its status (in progress,
        /// resolved, risk accepted) and opens an incident from it in the
        /// breach register (opening also needs security.incidents.create).
        pub const MANAGE: &str = "security.intel.manage";
    }

    /// MedBrains staff reaching this hospital's data. Under DPDP the hospital
    /// is the Data Fiduciary and MedBrains its Data Processor, so every
    /// support or engineering session needs the hospital's own, scoped,
    /// time-limited grant (`docs/compliance/vendor-access.md`). No grant, no
    /// access — whatever role the MedBrains account holds.
    pub mod vendor_access {
        /// See MedBrains access grants and their actions.
        ///
        /// Security → MedBrains access: every grant this hospital gave
        /// MedBrains support or engineering staff, active and past, and every
        /// request made under each one.
        pub const VIEW: &str = "security.vendor_access.view";
        /// Give MedBrains staff time-limited access.
        ///
        /// Names the MedBrains person, the reason, the modules (or
        /// configuration only) and an expiry of at most 72 hours. Patient data
        /// stays masked unless a second person approves unmasked access.
        pub const GRANT: &str = "security.vendor_access.grant";
        /// Approve unmasked MedBrains access.
        ///
        /// The second approval an unmasked grant needs before it opens. The
        /// approver must be a different person from the one who asked for it.
        pub const APPROVE_UNMASKED: &str = "security.vendor_access.approve_unmasked";
        /// End MedBrains access at once.
        ///
        /// Revokes a grant; the MedBrains person's next request is refused.
        pub const REVOKE: &str = "security.vendor_access.revoke";
    }
}

pub mod integration {
    pub const LIST: &str = "integration.list";
    pub const VIEW: &str = "integration.view";
    pub const CREATE: &str = "integration.create";
    pub const UPDATE: &str = "integration.update";
    pub const DELETE: &str = "integration.delete";
    pub const EXECUTE: &str = "integration.execute";

    /// Which built-in pipelines run for this hospital.
    ///
    /// Deliberately not `integration.update`, which covers editing an
    /// integration's own connection settings. Turning a built-in pipeline off
    /// stops a cross-module automation for the whole tenant — the critical-lab
    /// SMS to the ordering doctor, the blood-bank quarantine on a transfusion
    /// reaction — and it fails silently, because a pipeline that does not run
    /// looks exactly like one with nothing to do. Widening `integration.update`
    /// would have handed that to everyone who can edit a connector's API key.
    pub mod pipelines {
        /// Turn a built-in pipeline on or off for this hospital.
        pub const TOGGLE: &str = "integration.pipelines.toggle";
    }

    pub mod hl7_adt {
        /// See the hospital's HL7 ADT feeds.
        ///
        /// Where the ADT messages go (MLLP host and port), which triggers
        /// each destination takes, and every message sent with whether the
        /// receiver acknowledged it. The messages name patients, so the list
        /// shows triggers and results, not message contents.
        pub const VIEW: &str = "integration.hl7_adt.view";
        /// Add, change or remove an HL7 ADT feed.
        ///
        /// Pointing a feed at a system sends it every admission, transfer,
        /// discharge and demographic change from then on, so it is kept
        /// apart from the general integration permissions.
        pub const MANAGE: &str = "integration.hl7_adt.manage";
    }
}

pub mod specialty {
    pub mod cath_lab {
        pub mod procedures {
            pub const LIST: &str = "specialty.cath_lab.procedures.list";
            pub const CREATE: &str = "specialty.cath_lab.procedures.create";
        }
        pub mod devices {
            pub const LIST: &str = "specialty.cath_lab.devices.list";
            pub const MANAGE: &str = "specialty.cath_lab.devices.manage";
        }
        pub mod monitoring {
            pub const LIST: &str = "specialty.cath_lab.monitoring.list";
            pub const CREATE: &str = "specialty.cath_lab.monitoring.create";
        }
        pub mod stemi {
            pub const LIST: &str = "specialty.cath_lab.stemi.list";
            pub const MANAGE: &str = "specialty.cath_lab.stemi.manage";
        }
    }

    pub mod endoscopy {
        pub mod procedures {
            pub const LIST: &str = "specialty.endoscopy.procedures.list";
            pub const CREATE: &str = "specialty.endoscopy.procedures.create";
        }
        pub mod scopes {
            pub const LIST: &str = "specialty.endoscopy.scopes.list";
            pub const MANAGE: &str = "specialty.endoscopy.scopes.manage";
        }
        pub mod reprocessing {
            pub const LIST: &str = "specialty.endoscopy.reprocessing.list";
            pub const MANAGE: &str = "specialty.endoscopy.reprocessing.manage";
        }
    }

    pub mod psychiatry {
        pub mod patients {
            pub const LIST: &str = "specialty.psychiatry.patients.list";
            pub const CREATE: &str = "specialty.psychiatry.patients.create";
            pub const UPDATE: &str = "specialty.psychiatry.patients.update";
        }
        pub mod assessments {
            pub const LIST: &str = "specialty.psychiatry.assessments.list";
            pub const CREATE: &str = "specialty.psychiatry.assessments.create";
        }
        pub mod ect {
            pub const LIST: &str = "specialty.psychiatry.ect.list";
            pub const CREATE: &str = "specialty.psychiatry.ect.create";
        }
        pub mod restraint {
            pub const LIST: &str = "specialty.psychiatry.restraint.list";
            pub const MANAGE: &str = "specialty.psychiatry.restraint.manage";
        }
        pub mod mhrb {
            pub const MANAGE: &str = "specialty.psychiatry.mhrb.manage";
        }
        pub mod admissions {
            /// View Mental Healthcare Act admissions.
            ///
            /// The legal episodes — independent (s.86), minor (s.87),
            /// supported (s.89, s.90), emergency (s.94) — with their
            /// examinations, time limits and Board reporting.
            pub const LIST: &str = "specialty.psychiatry.admissions.list";
            /// Admit under a Mental Healthcare Act section.
            ///
            /// The server checks what the section requires — age, the
            /// applicant, the two examinations within seven days, the
            /// nominated representative — before the admission exists.
            pub const CREATE: &str = "specialty.psychiatry.admissions.create";
            /// Discharge or end a Mental Healthcare Act admission.
            pub const UPDATE: &str = "specialty.psychiatry.admissions.update";
        }
        pub mod legal {
            /// Record representatives and advance directives.
            ///
            /// Nominated representatives (MHCA s.14) and advance directives
            /// (s.5): who speaks for the patient, and how the patient asked
            /// to be treated — or not treated.
            pub const MANAGE: &str = "specialty.psychiatry.legal.manage";
        }
        pub mod directives {
            /// Apply to the Board against an advance directive.
            ///
            /// MHCA s.11: the only lawful way not to follow a valid
            /// directive is an application to the Mental Health Review
            /// Board on one of the five statutory grounds.
            pub const CHALLENGE: &str = "specialty.psychiatry.directives.challenge";
        }
        pub mod safety {
            /// Complete a suicide-risk review.
            ///
            /// A PHQ-9 with any answer above zero on item 9 opens a review
            /// that stays pending until a clinician records the outcome.
            pub const REVIEW: &str = "specialty.psychiatry.safety.review";
        }
        pub mod abdm_consent {
            /// Record consent to share mental-health records.
            ///
            /// Psychiatric care contexts are withheld from ABDM unless the
            /// hospital allows it and the patient consents to that category.
            pub const MANAGE: &str = "specialty.psychiatry.abdm_consent.manage";
        }
        pub mod restricted {
            /// Open restricted mental-health records.
            ///
            /// A psychiatric record marked restricted is visible to its
            /// treating psychiatrist, to someone in an active break-glass
            /// session for that patient that names psychiatry, and to holders
            /// of this permission. The same rule withholds mental-health
            /// diagnoses from the patient timeline, diagnosis lists, prints
            /// and the assistant. Mental Healthcare Act 2017 s.23 — grant it
            /// to named roles only, never to every doctor.
            pub const VIEW: &str = "specialty.psychiatry.restricted.view";
        }
    }

    /// Long-term and post-acute care — nursing-home residents, skilled
    /// nursing facility stays, home-care referrals and the family channel.
    ///
    /// The whole module ran on `ipd.nursing_assessment` before this, so
    /// recording one ward observation carried the right to read a resident's
    /// family messages and open a skilled-nursing admission, while an LTC
    /// coordinator could not be granted either without IPD nursing rights.
    pub mod ltc {
        pub mod mds {
            /// View MDS assessments.
            ///
            /// The Minimum Data Set — the standardised functional, cognitive
            /// and clinical assessment of a long-term care resident.
            pub const LIST: &str = "specialty.ltc.mds.list";
            /// Start an MDS assessment.
            pub const CREATE: &str = "specialty.ltc.mds.create";
            /// Complete an MDS assessment.
            ///
            /// Signs the assessment off; it drives the resident's care plan
            /// and reimbursement category, so completing is not editing.
            pub const COMPLETE: &str = "specialty.ltc.mds.complete";
        }
        pub mod medications {
            /// View long-term medications.
            pub const LIST: &str = "specialty.ltc.medications.list";
            /// Add a long-term medication.
            pub const CREATE: &str = "specialty.ltc.medications.create";
            /// Refill or amend a long-term medication.
            pub const UPDATE: &str = "specialty.ltc.medications.update";
        }
        pub mod rehab {
            /// View rehabilitation progress.
            pub const LIST: &str = "specialty.ltc.rehab.list";
            /// Record rehabilitation progress.
            pub const CREATE: &str = "specialty.ltc.rehab.create";
        }
        pub mod family {
            /// View family messages.
            ///
            /// Correspondence between a resident's relatives and the care
            /// team — read by families, so treated as resident-identifying.
            pub const LIST: &str = "specialty.ltc.family.list";
            /// Post a family message.
            pub const CREATE: &str = "specialty.ltc.family.create";
            /// Edit or withdraw a family message.
            pub const UPDATE: &str = "specialty.ltc.family.update";
        }
        pub mod readmission {
            /// View readmission risk assessments.
            pub const LIST: &str = "specialty.ltc.readmission.list";
            /// Assess readmission risk.
            pub const CREATE: &str = "specialty.ltc.readmission.create";
        }
        pub mod home_care {
            /// View home-care referrals.
            pub const LIST: &str = "specialty.ltc.home_care.list";
            /// Refer a resident to home care.
            pub const CREATE: &str = "specialty.ltc.home_care.create";
            /// Update a home-care referral.
            pub const UPDATE: &str = "specialty.ltc.home_care.update";
        }
        pub mod snf {
            /// View skilled nursing facility admissions.
            pub const LIST: &str = "specialty.ltc.snf.list";
            /// Admit a resident to a skilled nursing facility.
            pub const CREATE: &str = "specialty.ltc.snf.create";
            /// Update a skilled nursing facility admission.
            pub const UPDATE: &str = "specialty.ltc.snf.update";
        }
    }

    /// Clinical trials — a hospital research department's studies.
    ///
    /// These codes were checked as bare string literals with no definition
    /// anywhere, so no role could hold them and `require_permission` refused
    /// every non-bypass caller. The whole module worked for `super_admin` and
    /// `hospital_admin` only, and no administrator could grant it, because it
    /// never appeared in the catalogue the admin UI renders.
    pub mod clinical_trials {
        /// View trials and their participants.
        pub const LIST: &str = "specialty.clinical_trials.list";
        /// Register trials, consents, visits and adverse events.
        pub const CREATE: &str = "specialty.clinical_trials.create";
        /// Break a randomisation blind.
        ///
        /// Unblinding is a controlled act: it ends the masking for that
        /// participant and must be justified and auditable. It was gated on
        /// `create` — the same code as scheduling a visit.
        pub const UNBLIND: &str = "specialty.clinical_trials.unblind";
        /// Screen the patient population for trial candidates.
        ///
        /// Screening is not listing. It searches every patient in the tenant by
        /// diagnosis code and returns their names, so running it against a
        /// trial's ICD codes produces a named list of the people who carry that
        /// diagnosis — the disclosure is the diagnosis, not the trial. It was
        /// gated on `list`, which every trial user holds.
        pub const SCREEN: &str = "specialty.clinical_trials.screen";
        /// Send a trial's data to its sponsor.
        ///
        /// The export leaves the hospital, so it is not listing. It was gated
        /// on `list`, and returned every participant's name. It is now
        /// pseudonymised (subject keys and trial numbers, never names or
        /// identifiers) and each export is audited with its subject count.
        /// Held by no built-in role: grant it to the trial coordinator.
        pub const EXPORT: &str = "specialty.clinical_trials.export";
    }

    /// Health packages — priced bundles sold at the front desk.
    pub mod health_packages {
        /// View health packages.
        pub const LIST: &str = "specialty.health_packages.list";
        /// Create and price health packages.
        pub const MANAGE: &str = "specialty.health_packages.manage";
    }

    pub mod pmr {
        pub mod plans {
            pub const LIST: &str = "specialty.pmr.plans.list";
            pub const CREATE: &str = "specialty.pmr.plans.create";
        }
        pub mod sessions {
            pub const LIST: &str = "specialty.pmr.sessions.list";
            pub const CREATE: &str = "specialty.pmr.sessions.create";
        }
        pub mod audiology {
            pub const LIST: &str = "specialty.pmr.audiology.list";
            pub const CREATE: &str = "specialty.pmr.audiology.create";
        }
        pub mod psychometric {
            pub const LIST: &str = "specialty.pmr.psychometric.list";
            pub const MANAGE: &str = "specialty.pmr.psychometric.manage";
        }
    }

    pub mod palliative {
        pub mod dnr {
            pub const LIST: &str = "specialty.palliative.dnr.list";
            pub const MANAGE: &str = "specialty.palliative.dnr.manage";
        }
        pub mod pain {
            pub const LIST: &str = "specialty.palliative.pain.list";
            pub const CREATE: &str = "specialty.palliative.pain.create";
        }
        pub mod mortuary {
            pub const LIST: &str = "specialty.palliative.mortuary.list";
            pub const MANAGE: &str = "specialty.palliative.mortuary.manage";
        }
        pub mod nucmed {
            pub const LIST: &str = "specialty.palliative.nucmed.list";
            pub const CREATE: &str = "specialty.palliative.nucmed.create";
            pub const MANAGE: &str = "specialty.palliative.nucmed.manage";
        }
    }

    pub mod maternity {
        pub mod registrations {
            pub const LIST: &str = "specialty.maternity.registrations.list";
            pub const CREATE: &str = "specialty.maternity.registrations.create";
        }
        pub mod anc {
            pub const LIST: &str = "specialty.maternity.anc.list";
            pub const CREATE: &str = "specialty.maternity.anc.create";
        }
        pub mod labor {
            pub const LIST: &str = "specialty.maternity.labor.list";
            pub const CREATE: &str = "specialty.maternity.labor.create";
        }
        pub mod newborn {
            pub const LIST: &str = "specialty.maternity.newborn.list";
            pub const CREATE: &str = "specialty.maternity.newborn.create";
        }
        /// Postnatal records are the mother's recovery, not the baby's care.
        /// They were reached through the newborn permission, which quietly
        /// granted every clinician recording infant observations the right to
        /// write the mother's postnatal chart.
        pub mod postnatal {
            /// View postnatal records.
            ///
            /// The mother's recovery after delivery — fundal height, lochia,
            /// perineal healing, breastfeeding and mood observations.
            pub const LIST: &str = "specialty.maternity.postnatal.list";
            /// Record a postnatal visit.
            ///
            /// Adds an observation to the mother's postnatal chart.
            pub const CREATE: &str = "specialty.maternity.postnatal.create";
        }
    }

    pub mod ophthalmology {
        pub mod exams {
            pub const LIST: &str = "specialty.ophthalmology.exams.list";
            pub const CREATE: &str = "specialty.ophthalmology.exams.create";
            pub const UPDATE: &str = "specialty.ophthalmology.exams.update";
            /// Sign a spectacle prescription.
            ///
            /// Completes the eye exam under the signer's name and registration
            /// number and locks its refraction; only a signed exam prints as a
            /// spectacle prescription without the DRAFT mark. Recording the
            /// workup does not need it.
            pub const SIGN: &str = "specialty.ophthalmology.exams.sign";
        }
    }

    pub mod dental {
        pub mod exams {
            pub const LIST: &str = "specialty.dental.exams.list";
            pub const CREATE: &str = "specialty.dental.exams.create";
            pub const UPDATE: &str = "specialty.dental.exams.update";
        }
        pub mod perio {
            /// See periodontal charts.
            ///
            /// Probing depths at six sites per tooth, recession, bleeding,
            /// mobility and furcation, and how each chart compares with the
            /// patient's earlier ones.
            pub const LIST: &str = "specialty.dental.perio.list";
            /// Record a periodontal chart.
            ///
            /// Adds a full-mouth periodontal chart to a dental exam.
            pub const RECORD: &str = "specialty.dental.perio.record";
        }
        pub mod chart {
            pub const LIST: &str = "specialty.dental.chart.list";
            pub const CREATE: &str = "specialty.dental.chart.create";
            /// Correct or remove a tooth finding.
            ///
            /// A removed finding is kept (soft delete) with who removed it.
            pub const UPDATE: &str = "specialty.dental.chart.update";
        }
        pub mod treatment {
            /// See a dental treatment plan.
            ///
            /// The procedures planned, done and cancelled, tooth by tooth,
            /// with their prices.
            pub const LIST: &str = "specialty.dental.treatment.list";
            /// Plan or cancel dental procedures.
            ///
            /// Adds procedures to a patient's dental plan with their price,
            /// or cancels one that has not been done.
            pub const MANAGE: &str = "specialty.dental.treatment.manage";
            /// Mark a dental procedure done.
            ///
            /// Records who did it and when, and charges it to the visit's bill.
            pub const COMPLETE: &str = "specialty.dental.treatment.complete";
        }
    }

    pub mod other {
        pub mod templates {
            pub const LIST: &str = "specialty.other.templates.list";
            pub const MANAGE: &str = "specialty.other.templates.manage";
        }
        pub mod records {
            pub const LIST: &str = "specialty.other.records.list";
            pub const CREATE: &str = "specialty.other.records.create";
        }
        pub mod oncology {
            pub const LIST: &str = "specialty.other.oncology.list";
            pub const CREATE: &str = "specialty.other.oncology.create";

            pub mod registry {
                /// See the cancer registry worklist.
                ///
                /// Every staged cancer and its NCDIR hospital-based cancer
                /// registry abstract: due, in progress, complete or submitted.
                pub const LIST: &str = "specialty.other.oncology.registry.list";
                /// Complete cancer registry abstracts.
                ///
                /// Codes the HBCR core form for a case — ICD-O-3, extent,
                /// staging system, treatment — as the NCDIR manual sets out.
                pub const ABSTRACT: &str = "specialty.other.oncology.registry.abstract";
                /// Export abstracts and record their submission to NCDIR.
                ///
                /// Builds the HBCR sheet with patients' names, addresses and
                /// identifiers for the registry, and records the NCDIR
                /// registration once submitted. Every sheet is a disclosure.
                pub const EXPORT: &str = "specialty.other.oncology.registry.export";
            }
        }
        pub mod dialysis {
            pub const LIST: &str = "specialty.other.dialysis.list";
            pub const MANAGE: &str = "specialty.other.dialysis.manage";
            /// Set up dialysis machines and dialyzer reuse.
            ///
            /// The unit's machines, the serology each is dedicated to, which
            /// are under maintenance, and how many times a dialyzer may be
            /// reused here. Booking shifts and reprocessing dialyzers need only
            /// the manage permission.
            pub const CONFIGURE: &str = "specialty.other.dialysis.configure";
        }
    }
}

pub mod order_sets {
    pub mod templates {
        pub const LIST: &str = "order_sets.templates.list";
        pub const VIEW: &str = "order_sets.templates.view";
        pub const CREATE: &str = "order_sets.templates.create";
        pub const UPDATE: &str = "order_sets.templates.update";
        pub const APPROVE: &str = "order_sets.templates.approve";
    }

    pub mod activation {
        pub const CREATE: &str = "order_sets.activation.create";
        pub const VIEW: &str = "order_sets.activation.view";
    }

    pub mod analytics {
        pub const VIEW: &str = "order_sets.analytics.view";
    }
}

pub mod insurance {
    pub mod verification {
        pub const LIST: &str = "insurance.verification.list";
        pub const CREATE: &str = "insurance.verification.create";
    }

    pub mod prior_auth {
        pub const LIST: &str = "insurance.prior_auth.list";
        pub const CREATE: &str = "insurance.prior_auth.create";
        pub const UPDATE: &str = "insurance.prior_auth.update";
        pub const SUBMIT: &str = "insurance.prior_auth.submit";
    }

    /// A pre-authorisation nearly used up by the running bill.
    pub mod enhancement {
        /// See pre-auths nearly used up.
        ///
        /// See insured inpatients whose running bill has reached 80% of the
        /// amount the payer approved, or whose approval could not be read,
        /// with the approved amount and the bill so far.
        pub const VIEW: &str = "insurance.enhancement.view";
        /// Request a pre-auth enhancement.
        ///
        /// Ask the payer for more on a pre-auth that is nearly used up: the
        /// extra amount is recorded on the pre-auth, which is marked as an
        /// enhancement for sending, and the alert closes. Who and when is kept.
        pub const REQUEST: &str = "insurance.enhancement.request";
    }

    /// An insured inpatient with no usable pre-auth on the visit.
    pub mod preauth_missing {
        /// Dismiss a "no usable pre-auth" alert.
        ///
        /// Close the alert on an insured inpatient with no usable pre-auth
        /// when none is coming: the family pays cash, the treatment is not
        /// covered, or another reason written down. Who, when and why is kept.
        pub const DISMISS: &str = "insurance.preauth_missing.dismiss";
    }

    /// A room above the policy's room rent limit.
    pub mod room_eligibility {
        /// See rooms above the policy limit.
        ///
        /// See inpatients placed in a room dearer than their policy's
        /// eligible room rent, with the share of room-linked charges the
        /// insurer may cut in proportion.
        pub const VIEW: &str = "insurance.room_eligibility.view";
        /// Record consent for a higher room.
        ///
        /// Record that the patient or a named relative agreed to pay the
        /// proportionate deduction for a room above the policy limit, which
        /// closes the alert.
        pub const RESOLVE: &str = "insurance.room_eligibility.resolve";
        /// Set a policy's room rent limit.
        ///
        /// Record the eligible room rent from the policy schedule or e-card,
        /// in rupees a day or as a percentage of the sum insured, so rooms
        /// can be checked against it at admission and transfer.
        pub const CONFIGURE: &str = "insurance.room_eligibility.configure";
    }

    pub mod appeals {
        pub const LIST: &str = "insurance.appeals.list";
        pub const CREATE: &str = "insurance.appeals.create";
    }

    pub mod rules {
        pub const LIST: &str = "insurance.rules.list";
        pub const MANAGE: &str = "insurance.rules.manage";
    }

    pub mod dashboard {
        pub const VIEW: &str = "insurance.dashboard.view";
    }

    /// NHCX — the National Health Claims Exchange.
    pub mod nhcx {
        /// Send claims to NHCX.
        ///
        /// Submit a claim or pre-authorisation, or check coverage
        /// eligibility, with a payer through NHCX.
        pub const SUBMIT: &str = "insurance.nhcx.submit";
        /// See NHCX exchanges.
        ///
        /// What was sent to NHCX for a claim, whether this hospital is set
        /// up for NHCX, and every response the payers sent back.
        pub const VIEW: &str = "insurance.nhcx.view";
        /// Set up the NHCX connection.
        ///
        /// The NHCX participant code, gateway keys and certificates, and
        /// whether the hospital talks to the sandbox or production.
        pub const CONFIGURE: &str = "insurance.nhcx.configure";
        /// Answer payer queries on NHCX.
        ///
        /// Reply to a payer's request for more information on a
        /// pre-authorisation or claim, with text and supporting documents,
        /// sent back through NHCX.
        pub const RESPOND: &str = "insurance.nhcx.respond";
        /// Cancel or reprocess NHCX claims.
        ///
        /// Ask a payer through NHCX to cancel a claim, or to reprocess one
        /// after its deductions or rejection have been answered.
        pub const CANCEL: &str = "insurance.nhcx.cancel";
        /// See and post NHCX payments.
        ///
        /// The payment notices payers send through NHCX — amount, UTR and
        /// TDS against each claim — and posting an unmatched one to its
        /// claim.
        pub const PAYMENTS: &str = "insurance.nhcx.payments";
    }
}

pub mod regulatory {
    pub mod dashboard {
        pub const VIEW: &str = "regulatory.dashboard.view";
    }

    /// DPDP Act 2023 / DPDP Rules 2025 and CERT-In 2022 directions: the
    /// officers patients and CERT-In contact, the hospital's policy pack, and
    /// the compliance gaps.
    pub mod dpdp {
        /// See the privacy compliance pack and its gaps.
        ///
        /// The DPDP / CERT-In overview: who the Data Protection Officer,
        /// grievance officer and CERT-In point of contact are, the policies
        /// and their versions, breach drills, and what is still missing.
        pub const VIEW: &str = "regulatory.dpdp.view";
        /// Name the DPO, grievance officer and CERT-In contact.
        ///
        /// Set and publish the business contact patients use for privacy
        /// questions and grievances (DPDP Rules 2025 r.9) and the point of
        /// contact CERT-In writes to (Directions 28-04-2022 (iii)).
        pub const OFFICERS: &str = "regulatory.dpdp.officers";
        /// Draft privacy policies from the templates.
        ///
        /// Start a policy from its template, edit the draft and send it for
        /// approval. Drafting never publishes: a second person approves.
        pub const POLICY_DRAFT: &str = "regulatory.dpdp.policy_draft";
        /// Approve and publish privacy policies.
        ///
        /// Approve a draft another person wrote, which publishes it and
        /// retires the version it replaces, or send it back with a reason.
        pub const POLICY_APPROVE: &str = "regulatory.dpdp.policy_approve";
        /// Record breach-response drills.
        ///
        /// Log a tabletop or live drill of the breach response plan, what
        /// it found, and when the next one is due.
        pub const DRILLS: &str = "regulatory.dpdp.drills";
    }

    pub mod checklists {
        pub const LIST: &str = "regulatory.checklists.list";
        pub const CREATE: &str = "regulatory.checklists.create";
        pub const UPDATE: &str = "regulatory.checklists.update";
    }

    pub mod adr {
        pub const LIST: &str = "regulatory.adr.list";
        pub const CREATE: &str = "regulatory.adr.create";
        pub const UPDATE: &str = "regulatory.adr.update";
    }

    pub mod materiovigilance {
        pub const LIST: &str = "regulatory.materiovigilance.list";
        pub const CREATE: &str = "regulatory.materiovigilance.create";
    }

    pub mod pcpndt {
        pub const LIST: &str = "regulatory.pcpndt.list";
        pub const CREATE: &str = "regulatory.pcpndt.create";
    }

    pub mod calendar {
        pub const MANAGE: &str = "regulatory.calendar.manage";
    }

    pub mod submissions {
        /// View regulatory submissions list.
        ///
        /// List regulatory filings and submissions tracked in the compliance
        /// calendar without granting authority to create or edit submissions.
        pub const LIST: &str = "regulatory.submissions.list";
    }
}

pub mod care_view {
    pub const VIEW: &str = "care_view.view";
    pub const MY_TASKS: &str = "care_view.my_tasks";
    pub const HANDOVER: &str = "care_view.handover";
    pub const DISCHARGE_TRACKER: &str = "care_view.discharge_tracker";
    pub const MANAGE_TASKS: &str = "care_view.manage_tasks";

    /// Clinical assessment scores recorded against a patient.
    ///
    /// Separate from `icu.scores.*`, which covers the same table from the
    /// intensive-care side. A recovery nurse scoring an Aldrete or a midwife
    /// scoring a MEOWS is not ICU staff, and granting them an ICU permission
    /// to record a ward assessment would hand them the ICU module as well.
    pub mod scores {
        /// See a patient's recorded assessment scores.
        pub const LIST: &str = "care_view.scores.list";
        /// Record an assessment score against a patient.
        ///
        /// The score is the clinical record, not a calculation: an Aldrete is
        /// the evidence a patient was fit to leave recovery, and NEWS2 only
        /// means anything as a trend.
        pub const RECORD: &str = "care_view.scores.record";
    }
}

pub mod chronic {
    pub mod programs {
        pub const LIST: &str = "chronic.programs.list";
        pub const CREATE: &str = "chronic.programs.create";
    }

    pub mod enrollments {
        pub const LIST: &str = "chronic.enrollments.list";
        pub const CREATE: &str = "chronic.enrollments.create";
        pub const UPDATE: &str = "chronic.enrollments.update";
    }

    pub mod timeline {
        pub const VIEW: &str = "chronic.timeline.view";
        pub const CREATE: &str = "chronic.timeline.create";
    }

    pub mod adherence {
        pub const LIST: &str = "chronic.adherence.list";
        pub const CREATE: &str = "chronic.adherence.create";
    }

    pub mod outcomes {
        pub const VIEW: &str = "chronic.outcomes.view";
        pub const CREATE: &str = "chronic.outcomes.create";
    }
}

/// The clinical knowledge base — drug monographs, protocols, notifiable-disease
/// reference. Seeded clinical content, never patient data.
///
/// These existed only in the TypeScript catalogue, so `useRequirePermission`
/// on `/clinical-kb` matched a code the server had never defined and redirected
/// every non-bypass user away from the page.
pub mod terminology {
    /// Search clinical terminologies (ICD-11, SNOMED).
    ///
    /// Read-only lookup of codes and their display terms, for recording a
    /// provisional diagnosis at registration or a camp desk — not access to
    /// any patient's record.
    pub const SEARCH: &str = "terminology.search";

    /// The locally loaded SNOMED CT release store.
    ///
    /// SNOMED content is shared reference data under the deployment's
    /// affiliate licence, so loading a release is separate from reading one,
    /// and reading one is separate from counting a hospital's records by it.
    pub mod snomed {
        /// Load SNOMED CT releases.
        ///
        /// Upload or import an RF2 release package and watch its progress.
        /// The release replaces terminology every user of the deployment
        /// sees, so no built-in role holds it.
        pub const MANAGE: &str = "terminology.snomed.manage";
        /// Search and browse SNOMED CT concepts.
        ///
        /// Find a concept by any of its terms, see its parents and children,
        /// and run bounded hierarchy queries. Results are capped so the
        /// licensed content cannot be extracted in bulk.
        pub const VIEW: &str = "terminology.snomed.view";
        /// Count records by SNOMED CT hierarchy.
        ///
        /// See how many of the hospital's coded diagnoses fall under a
        /// concept or any of its descendants, and the roll-up by top-level
        /// category.
        pub const ANALYTICS: &str = "terminology.snomed.analytics";
    }

    /// The hospital's diagnosis coding system.
    pub mod coding {
        /// Choose ICD-11, ICD-10 or both for diagnoses.
        ///
        /// Switch the classification doctors code diagnoses in, and load the
        /// hospital's licensed ICD-10 catalogue file. Changes what every
        /// doctor's diagnosis picker offers, so only administrators hold it.
        pub const CONFIGURE: &str = "terminology.coding.configure";
    }
}

pub mod ckb {
    /// Open the clinical knowledge base.
    pub const VIEW: &str = "ckb.view";

    pub mod reports {
        /// List knowledge-base reports.
        pub const LIST: &str = "ckb.reports.list";
        /// Create and edit knowledge-base reports.
        pub const MANAGE: &str = "ckb.reports.manage";
        /// Export statutory report sheets.
        /// Builds the Ni-kshay TB notification and IDSP/IHIP line lists:
        /// patients' names, addresses and phones, prepared for a public
        /// authority. Every sheet made is a disclosure in the audit trail, so
        /// it is held apart from working the list.
        pub const EXPORT: &str = "ckb.reports.export";
    }

    pub mod notifiable_rules {
        /// Set which diseases this hospital notifies.
        /// Adds a disease the hospital's state notifies beyond the national
        /// list, or takes a national one off it, and sets its reporting body,
        /// timeframe and ICD-11 code. Changes what every diagnosis and lab
        /// result in the hospital is checked against, so it is held apart from
        /// working the report list.
        pub const MANAGE: &str = "ckb.notifiable_rules.manage";
    }
}

/// Remote access for staff working off-site.
///
/// Same story as `ckb` — `/remote-access` guarded on `vpn.enroll`, which no
/// Rust constant defined, so the page was unreachable.
pub mod vpn {
    /// Enrol this device for remote access.
    pub const ENROLL: &str = "vpn.enroll";
}

pub mod admin {
    /// Requests for temporary extra permissions, raised from the
    /// access-denied screen or the Access requests page.
    ///
    /// These used to be guarded by `security.access.*` — the physical-security
    /// codes for door zones and access cards — so every security guard could
    /// see and approve anyone's permission requests.
    pub mod access_requests {
        /// See every access request in the hospital.
        ///
        /// Without it you see only your own requests.
        pub const LIST: &str = "admin.access_requests.list";
        /// Approve, reject or revoke access requests.
        ///
        /// Grants temporary permissions to another person; a request for an
        /// elevated permission still needs an administrator. Approvers are
        /// notified of each new request.
        pub const REVIEW: &str = "admin.access_requests.review";
    }

    /// Setting a hospital up from a spreadsheet.
    pub mod workbook {
        /// Set up the hospital from a spreadsheet.
        ///
        /// Download the onboarding workbook — blank or filled with what the
        /// hospital already has — and upload it back to add or update
        /// departments, wards, beds and staff in one checked, all-or-nothing
        /// change. New staff are emailed how to set their password.
        pub const IMPORT: &str = "admin.workbook.import";
    }

    /// Bringing a hospital's past in from the system it used before.
    pub mod history_import {
        /// See imported history batches.
        ///
        /// Read the go-live cut-over and the log of history batches — what each
        /// checked or imported, what it refused and who ran it.
        pub const VIEW: &str = "admin.history_import.view";
        /// Import history from the previous system.
        ///
        /// Set the go-live cut-over, and check and commit batches of past
        /// patients, visits, admissions, lab results, dispenses, bills and
        /// claims, dated when they happened. Only adds records dated before
        /// go-live; never changes existing ones.
        pub const RUN: &str = "admin.history_import.run";
    }

    pub mod users {
        pub const LIST: &str = "admin.users.list";
        pub const VIEW: &str = "admin.users.view";
        pub const CREATE: &str = "admin.users.create";
        pub const UPDATE: &str = "admin.users.update";
        pub const DELETE: &str = "admin.users.delete";
        pub const FORCE_LOGOUT: &str = "admin.users.force_logout";
        /// Link an account to a sign-in person.
        ///
        /// Link or unlink a MedBrains account to a person in the hospital's own
        /// sign-in service, chosen by name and ID. An email address never links
        /// an account there, so existing staff are linked here. Administrators
        /// only; the server also requires a bypass role.
        pub const LINK_IDENTITY: &str = "admin.users.link_identity";
    }

    /// Single sign-on providers.
    pub mod sso {
        /// The identity providers staff sign in through.
        pub mod providers {
            /// Add, change or remove sign-in providers.
            ///
            /// Add, change, switch off or delete an outside identity provider,
            /// and map its directory groups to roles and access groups. Whoever
            /// holds this decides who can sign in and as what. The machine's own
            /// sign-in service is pinned by the OS and cannot be changed here.
            /// Administrators only; the server also requires a bypass role.
            pub const MANAGE: &str = "admin.sso.providers.manage";
        }
    }

    /// Oversight of the approvals platform.
    ///
    /// Without this you see an approval request only if you raised it, are an
    /// approver on it, or it is about you. That is the default because a
    /// request names what somebody asked for — a role, a permission, leave —
    /// and the queue is a directory of who wanted what.
    pub mod approvals {
        /// See every request in the tenant, not just your own.
        pub const OVERSEE: &str = "admin.approvals.oversee";
    }

    /// Machine credentials for the API.
    ///
    /// Separate from `admin.users` on purpose. A key is not a user and issuing
    /// one is not the same decision as creating a person: whoever can mint a
    /// key can mint a credential that outlives their own account, so the grant
    /// is its own thing rather than a side effect of user administration.
    ///
    /// There is no UPDATE. A key's permissions are fixed at creation — being
    /// able to widen one silently is exactly the property the explicit
    /// allowlist exists to prevent. Change the scope by issuing a new key and
    /// revoking the old one, which leaves a trail.
    pub mod api_keys {
        pub const LIST: &str = "admin.api_keys.list";
        pub const CREATE: &str = "admin.api_keys.create";
        pub const REVOKE: &str = "admin.api_keys.revoke";
        /// Reading what a key actually did — a forensic surface, so it is
        /// grantable to an auditor who cannot mint or revoke anything.
        pub const VIEW_USAGE: &str = "admin.api_keys.view_usage";
        /// Read the API description.
        ///
        /// The OpenAPI document: every endpoint, method and the permission
        /// it needs. Grant it to an integration's key so its developers can
        /// generate a client.
        pub const DOCS: &str = "admin.api_keys.docs";
    }

    pub mod webhooks {
        /// See webhook subscriptions and their deliveries.
        ///
        /// Where the hospital's events are sent, which events, and whether
        /// each delivery landed.
        pub const LIST: &str = "admin.webhooks.list";
        /// Create, change and switch off webhooks.
        ///
        /// Decides which outside systems are told about events and where they
        /// are sent, and issues the signing secret.
        pub const MANAGE: &str = "admin.webhooks.manage";
    }

    /// Vendor apps and extensions the hospital lets in (RFC-HOSPITAL-OS C1).
    pub mod connected_apps {
        /// See connected apps and what they may read.
        ///
        /// Each app's manifest and privacy label — the permissions it holds,
        /// the kinds of data it touches and where it sends them — when it was
        /// last used and whether its event deliveries are landing. Shows no
        /// patient data and no secrets.
        pub const VIEW: &str = "admin.connected_apps.view";
        /// Register, approve, revoke and re-key connected apps.
        ///
        /// Lets an outside app act in the hospital with the permissions in
        /// its manifest, or cuts it off at once. Nobody can approve an app
        /// wider than themselves.
        pub const MANAGE: &str = "admin.connected_apps.manage";
    }

    /// The software's own crash reports, from the self-hosted error tracker.
    pub mod error_tracking {
        /// See how often the software is failing.
        ///
        /// New errors in the last day, the share of sessions on the running
        /// release that did not crash, and a link to the error tracker. The
        /// reports are about the software and carry no patient data.
        pub const VIEW: &str = "admin.error_tracking.view";
    }

    /// The kernel: the trusted core every module goes through.
    pub mod kernel {
        /// See whether the kernel is doing its job.
        ///
        /// When the audit chain was last verified and whether it held, whether
        /// the database enforces hospital separation, which authorisation
        /// engine is answering, how settings are resolved, and which modules
        /// already go only through the kernel. Shows no patient data.
        pub const VIEW: &str = "admin.kernel.view";
    }

    /// Sprint A: per-tenant operating mode flip (`normal/degraded/read_only`).
    pub mod system_state {
        pub const VIEW: &str = "admin.system_state.view";
        pub const MANAGE: &str = "admin.system_state.manage";
    }

    /// Sprint A: outbox queue + DLQ admin surface.
    pub mod outbox {
        pub const VIEW: &str = "admin.outbox.view";
        pub const RETRY: &str = "admin.outbox.retry";

        pub mod dlq {
            pub const MANAGE: &str = "admin.outbox.dlq.manage";
        }
    }

    pub mod notifications {
        pub mod simulator {
            /// Open the message simulator (dev and test only).
            ///
            /// Shows, as a phone would, every SMS, WhatsApp message and email
            /// the system would have sent a patient or staff member. It exists
            /// only on deployments running with the simulator on — never in
            /// production — and shows real names and numbers from that database.
            pub const VIEW: &str = "admin.notifications.simulator.view";
        }
    }

    /// Sprint B: per-tenant Patroni vs Aurora topology selector.
    pub mod db_topology {
        pub const VIEW: &str = "admin.db_topology.view";
        pub const MANAGE: &str = "admin.db_topology.manage";
    }

    pub mod roles {
        pub const LIST: &str = "admin.roles.list";
        pub const VIEW: &str = "admin.roles.view";
        pub const CREATE: &str = "admin.roles.create";
        pub const UPDATE: &str = "admin.roles.update";
        pub const DELETE: &str = "admin.roles.delete";
    }

    pub mod sharing {
        pub const MANAGE: &str = "admin.sharing.manage";
    }

    /// Queue/TV display boards. These codes already existed on the frontend
    /// (`P.ADMIN.TV_DISPLAYS.*`) but had no Rust counterpart, so the handlers
    /// enforced nothing — the gate was UI-only.
    pub mod tv_displays {
        pub const LIST: &str = "admin.tv_displays.list";
        pub const CREATE: &str = "admin.tv_displays.create";
        pub const UPDATE: &str = "admin.tv_displays.update";
        pub const DELETE: &str = "admin.tv_displays.delete";
        pub const TOKENS: &str = "admin.tv_displays.tokens";
        pub const BROADCAST: &str = "admin.tv_displays.broadcast";
        /// Read a queue or bed board.
        ///
        /// Distinct from `list`, which is the display *configuration*: this is
        /// the board's live contents — the waiting counts, the ER acuity mix,
        /// the bed availability and the per-department queue analytics that
        /// drive the screens on the wall. Seven board endpoints checked nothing
        /// at all, so any authenticated user in the tenant could read them,
        /// while the display and token handlers beside them had been gated in
        /// an earlier pass. Widening `list` to cover this would have handed the
        /// boards to everyone who may edit a screen's settings.
        pub const BOARD: &str = "admin.tv_displays.board";
    }

    pub mod settings {
        pub mod general {
            pub const MANAGE: &str = "admin.settings.general.manage";
        }

        pub mod facilities {
            pub const LIST: &str = "admin.settings.facilities.list";
            pub const CREATE: &str = "admin.settings.facilities.create";
            pub const UPDATE: &str = "admin.settings.facilities.update";
            pub const DELETE: &str = "admin.settings.facilities.delete";
        }

        pub mod locations {
            pub const LIST: &str = "admin.settings.locations.list";
            pub const CREATE: &str = "admin.settings.locations.create";
            pub const UPDATE: &str = "admin.settings.locations.update";
            pub const DELETE: &str = "admin.settings.locations.delete";
        }

        pub mod departments {
            pub const LIST: &str = "admin.settings.departments.list";
            pub const CREATE: &str = "admin.settings.departments.create";
            pub const UPDATE: &str = "admin.settings.departments.update";
            pub const DELETE: &str = "admin.settings.departments.delete";
        }

        pub mod modules {
            pub const MANAGE: &str = "admin.settings.modules.manage";
        }

        pub mod sequences {
            pub const MANAGE: &str = "admin.settings.sequences.manage";
        }

        pub mod services {
            pub const LIST: &str = "admin.settings.services.list";
            pub const CREATE: &str = "admin.settings.services.create";
            pub const UPDATE: &str = "admin.settings.services.update";
            pub const DELETE: &str = "admin.settings.services.delete";
        }

        pub mod bed_types {
            pub const MANAGE: &str = "admin.settings.bed_types.manage";
        }

        pub mod billing_tax {
            pub const MANAGE: &str = "admin.settings.billing_tax.manage";
        }

        pub mod branding {
            pub const MANAGE: &str = "admin.settings.branding.manage";
        }

        pub mod regulatory {
            pub const MANAGE: &str = "admin.settings.regulatory.manage";
        }

        pub mod dictation {
            /// Configure note dictation services.
            ///
            /// Where speech is transcribed (the hospital's own whisper server
            /// by default) and which local model drafts the note. Turning on
            /// the cloud transcription service sends doctors' recordings off
            /// the premises, so it is a separate, deliberate setting.
            pub const MANAGE: &str = "admin.settings.dictation.manage";
        }

        /// Read tenant configuration.
        ///
        /// Not an administrative act. This is the configuration the application
        /// itself runs on — which vitals a ward captures, whether weights are
        /// metric, which locale to format in — and every clinical screen reads
        /// it on load. Reading was gated on `settings.modules.manage`, which no
        /// role holds, so for every non-bypass user the read failed and the
        /// screen fell back to defaults without saying so. A ward that
        /// configured its vitals set had that configuration ignored, and a
        /// hospital on imperial units was shown metric.
        ///
        /// Sensitive categories are NOT covered by this and still require
        /// `general.manage` — see `SENSITIVE_SETTING_CATEGORIES`.
        pub const READ: &str = "admin.settings.read";

        pub mod clinical_masters {
            pub const LIST: &str = "admin.settings.clinical_masters.list";
            pub const CREATE: &str = "admin.settings.clinical_masters.create";
            pub const UPDATE: &str = "admin.settings.clinical_masters.update";
            pub const DELETE: &str = "admin.settings.clinical_masters.delete";
        }
    }

    // IT Security permissions
    pub const SECURITY: &str = "admin.security.manage";
    pub const CONFIG: &str = "admin.config.manage";
    pub const MIGRATION: &str = "admin.migration.manage";
    pub const COMPLIANCE: &str = "admin.compliance.manage";
    pub const SYSTEM: &str = "admin.system.view";
    pub const BACKUP: &str = "admin.backup.manage";

    // Doctor administration (SPRINT-doctor-activities.md)
    pub mod doctors {
        pub const LIST: &str = "admin.doctors.list";
        pub const VIEW: &str = "admin.doctors.view";
        pub const CREATE: &str = "admin.doctors.create";
        pub const UPDATE: &str = "admin.doctors.update";
        pub const DELETE: &str = "admin.doctors.delete";
    }

    pub mod signature_credentials {
        pub const LIST: &str = "admin.signature_credentials.list";
        pub const REVOKE: &str = "admin.signature_credentials.revoke";
    }

    pub mod coverage {
        pub const LIST: &str = "admin.coverage.list";
        pub const MANAGE: &str = "admin.coverage.manage";
    }

    pub mod doctor_packages {
        pub const LIST: &str = "admin.doctor_packages.list";
        pub const MANAGE: &str = "admin.doctor_packages.manage";
    }
}

/// Doctor self-service activities (SPRINT-doctor-activities.md).
pub mod doctor {
    pub mod profile {
        pub const VIEW_OWN: &str = "doctor.profile.view_own";
        pub const UPDATE_OWN: &str = "doctor.profile.update_own";
    }

    pub mod signature {
        pub const SIGN: &str = "doctor.signature.sign";
        pub const CO_SIGN: &str = "doctor.signature.co_sign";
        pub const VERIFY: &str = "doctor.signature.verify";
    }

    pub mod dashboard {
        pub const VIEW_OWN: &str = "doctor.dashboard.view_own";
    }

    pub mod signoffs {
        pub const VIEW_OWN: &str = "doctor.signoffs.view_own";
        /// Ward/compliance-wide verbal & telephone order countersign register
        /// (NABH audit view) — broader than the prescriber's own queue.
        pub const VERBAL_REGISTER: &str = "doctor.signoffs.verbal_register";
    }
    pub mod refill_requests {
        /// Decide patient refill requests.
        ///
        /// Approve or decline a refill a patient asked for on a prescription
        /// this doctor wrote; approving sends it to the pharmacy.
        pub const DECIDE: &str = "doctor.refill_requests.decide";
    }

    pub mod store_substitutions {
        /// Decide substitutes on online orders.
        ///
        /// Approve, change or decline a substitute the pharmacy proposed for
        /// a medicine this doctor prescribed, or confirm one agreed by phone
        /// within 24 hours.
        pub const DECIDE: &str = "doctor.store_substitutions.decide";
    }
}

/// Patient-side packages (subscribing + consuming).
pub mod patient_packages {
    pub const VIEW: &str = "patient_packages.view";
    pub const SUBSCRIBE: &str = "patient_packages.subscribe";
    pub const CONSUME: &str = "patient_packages.consume";
    pub const REFUND: &str = "patient_packages.refund";
}

pub mod documents {
    pub mod templates {
        pub const LIST: &str = "documents.templates.list";
        pub const CREATE: &str = "documents.templates.create";
        pub const UPDATE: &str = "documents.templates.update";
        pub const DELETE: &str = "documents.templates.delete";
    }

    pub const GENERATE: &str = "documents.generate";
    pub const REPRINT: &str = "documents.reprint";
    pub const VOID: &str = "documents.void";

    pub mod audit {
        pub const LIST: &str = "documents.audit.list";
    }

    pub mod review {
        pub const LIST: &str = "documents.review.list";
        pub const MANAGE: &str = "documents.review.manage";
    }

    pub mod printers {
        pub const LIST: &str = "documents.printers.list";
        pub const MANAGE: &str = "documents.printers.manage";
    }

    pub mod print_jobs {
        /// Deliver print jobs to printers.
        ///
        /// Lets a site bridge take queued print jobs — the document already
        /// rendered for its printer as PDF, ZPL or ESC/POS, which carries
        /// patient details — send them to the printer and report the result.
        /// Grant it to the bridge's API key, not to people.
        pub const DELIVER: &str = "documents.print_jobs.deliver";
    }
}

pub mod occ_health {
    pub mod screenings {
        pub const LIST: &str = "occ_health.screenings.list";
        pub const CREATE: &str = "occ_health.screenings.create";
        pub const UPDATE: &str = "occ_health.screenings.update";
    }

    pub mod drug_screens {
        pub const LIST: &str = "occ_health.drug_screens.list";
        pub const MANAGE: &str = "occ_health.drug_screens.manage";
    }

    pub mod vaccinations {
        pub const LIST: &str = "occ_health.vaccinations.list";
        pub const MANAGE: &str = "occ_health.vaccinations.manage";
    }

    pub mod injuries {
        pub const LIST: &str = "occ_health.injuries.list";
        pub const CREATE: &str = "occ_health.injuries.create";
        pub const MANAGE: &str = "occ_health.injuries.manage";
    }
}

pub mod ur {
    pub mod reviews {
        pub const LIST: &str = "ur.reviews.list";
        pub const CREATE: &str = "ur.reviews.create";
        pub const UPDATE: &str = "ur.reviews.update";
    }

    pub mod communications {
        pub const LIST: &str = "ur.communications.list";
        pub const CREATE: &str = "ur.communications.create";
    }

    pub mod conversions {
        pub const LIST: &str = "ur.conversions.list";
        pub const CREATE: &str = "ur.conversions.create";
    }
}

pub mod case_mgmt {
    pub mod assignments {
        pub const LIST: &str = "case_mgmt.assignments.list";
        pub const CREATE: &str = "case_mgmt.assignments.create";
        pub const UPDATE: &str = "case_mgmt.assignments.update";
    }

    pub mod barriers {
        pub const LIST: &str = "case_mgmt.barriers.list";
        pub const MANAGE: &str = "case_mgmt.barriers.manage";
    }

    pub mod referrals {
        pub const LIST: &str = "case_mgmt.referrals.list";
        pub const MANAGE: &str = "case_mgmt.referrals.manage";
    }

    pub mod analytics {
        pub const VIEW: &str = "case_mgmt.analytics.view";
    }
}

pub mod scheduling {
    pub mod predictions {
        pub const LIST: &str = "scheduling.predictions.list";
        pub const CREATE: &str = "scheduling.predictions.create";
    }

    pub mod waitlist {
        pub const LIST: &str = "scheduling.waitlist.list";
        pub const MANAGE: &str = "scheduling.waitlist.manage";
    }

    pub mod overbooking {
        pub const LIST: &str = "scheduling.overbooking.list";
        pub const MANAGE: &str = "scheduling.overbooking.manage";
    }

    pub mod analytics {
        pub const VIEW: &str = "scheduling.analytics.view";
    }

    pub const AUTO_FILL_MANAGE: &str = "scheduling.auto_fill.manage";
}

pub mod retrospective {
    pub const SETTINGS: &str = "retrospective.settings";
    pub const CREATE: &str = "retrospective.create";
    pub const LIST: &str = "retrospective.list";
    pub const APPROVE: &str = "retrospective.approve";
    pub const AUDIT: &str = "retrospective.audit";
}

pub mod audit {
    /// The register of who processes patient data for the hospital.
    pub mod processors {
        /// See the data processors register.
        ///
        /// Every outside service that handles patient data — hosting, SMS,
        /// payments, AI — with what it receives, where it keeps it, and the
        /// agreement that binds it (DPDP Act s.8(2), s.16).
        pub const LIST: &str = "audit.processors.list";
        /// Add and update data processors.
        ///
        /// Record a processor and its agreement, and retire one the hospital
        /// stops using.
        pub const MANAGE: &str = "audit.processors.manage";
    }
    pub const VIEW: &str = "audit.log.view";
    pub const EXPORT: &str = "audit.log.export";
    pub const ACCESS_VIEW: &str = "audit.access.view";
    pub const START: &str = "audit.break_glass.start";
    pub const REVIEW: &str = "audit.break_glass.review";
}

pub mod analytics {
    pub const VIEW: &str = "analytics.view";
    pub const EXPORT: &str = "analytics.export";

    pub mod management {
        /// View management KPIs and per-doctor performance.
        ///
        /// OPD flow against the usual day, documentation completeness by
        /// doctor, department efficiency. Names clinicians next to their
        /// numbers, so it is granted to management and quality, not with
        /// general analytics access.
        pub const VIEW: &str = "analytics.management.view";
    }

    pub mod paperless {
        /// See the paperless meter.
        ///
        /// The share of clinical documents made in the system, signed
        /// digitally and legally signed, by department and day, and the paper
        /// still in use. Counts only; no patient or clinician is named.
        pub const VIEW: &str = "analytics.paperless.view";
        /// Recount the paperless meter now.
        ///
        /// Rebuilds the meter's daily counts for recent days instead of
        /// waiting for the nightly pass.
        pub const REFRESH: &str = "analytics.paperless.refresh";
    }
}

pub mod command_center {
    pub const VIEW: &str = "command_center.view";

    pub mod alerts {
        pub const MANAGE: &str = "command_center.alerts.manage";
    }

    pub mod transport {
        pub const LIST: &str = "command_center.transport.list";
        pub const MANAGE: &str = "command_center.transport.manage";
    }

    pub mod discharge {
        pub const VIEW: &str = "command_center.discharge.view";
    }
}

pub mod inventory {
    pub const VIEW: &str = "inventory.view";
    pub const DISPOSE: &str = "inventory.dispose";
    pub const APPROVE: &str = "inventory.approve";
}

pub mod devices {
    pub const LIST: &str = "devices.list";
    pub const VIEW: &str = "devices.view";
    pub const CREATE: &str = "devices.create";
    pub const UPDATE: &str = "devices.update";
    pub const DELETE: &str = "devices.delete";
    pub const TEST: &str = "devices.test";
    pub const INGEST: &str = "devices.ingest";

    pub mod messages {
        pub const VIEW: &str = "devices.messages.view";
        pub const RETRY: &str = "devices.messages.retry";
    }

    pub mod orders {
        /// Send lab orders to an analyzer.
        ///
        /// Lets a lab bridge read collected samples — barcode, test, and the
        /// patient's name, birth date and sex — to load them onto its
        /// analyzer's worklist, and record that it did. Grant it to the
        /// bridge's API key, not to people.
        pub const SEND: &str = "devices.orders.send";
    }

    pub mod agents {
        pub const LIST: &str = "devices.agents.list";
        pub const MANAGE: &str = "devices.agents.manage";
    }

    pub mod catalog {
        pub const LIST: &str = "devices.catalog.list";
        pub const MANAGE: &str = "devices.catalog.manage";
    }

    pub mod pairing {
        pub const TOKEN_CREATE: &str = "devices.pairing.token.create";
        pub const PAIRED_LIST: &str = "devices.pairing.paired.list";
        pub const PAIRED_REVOKE: &str = "devices.pairing.paired.revoke";
        /// Read the peer-sync roster.
        ///
        /// Separate from `PAIRED_LIST` on purpose. An edge appliance
        /// polls the roster unattended and holds its credential on
        /// disk for months; giving it the operator's device-listing
        /// right means a leaked appliance token enumerates the whole
        /// estate. This is the one thing an appliance needs.
        pub const ROSTER_READ: &str = "devices.pairing.roster.read";
    }

    /// MedBrains OS machines that join this hospital's main machine.
    pub mod machines {
        /// See machines and their join requests.
        ///
        /// Lists the machines waiting to join, and every joined machine with
        /// its name, type, status and when it was last seen. It does not show
        /// the code a person must read from a machine's own screen.
        pub const VIEW: &str = "devices.machines.view";
        /// Approve or reject a machine that asks to join.
        ///
        /// Lets a machine onto the hospital's network of screens. It is a
        /// separate duty from removing one, and each decision is audited.
        pub const APPROVE: &str = "devices.machines.approve";
        /// Remove a joined machine.
        ///
        /// Ends the machine's access at once, so a lost or retired machine can
        /// be cut off by somebody who cannot admit new ones.
        pub const REMOVE: &str = "devices.machines.remove";
    }

    /// Signed QR codes that bind a staff or patient app to this hospital.
    pub mod binding {
        /// Issue hospital binding QR codes.
        ///
        /// Prints a signed, expiring QR that a staff or patient app scans to
        /// bind itself to this hospital's server, so nobody types a hospital
        /// code or server address.
        pub const ISSUE: &str = "devices.binding.issue";
        /// See hospital binding QR codes.
        ///
        /// Lists the binding codes issued here, how many times each was used
        /// and whether it is still valid.
        pub const LIST: &str = "devices.binding.list";
        /// Revoke hospital binding QR codes.
        ///
        /// Stops a lost or leaked binding code from binding any more devices.
        /// Devices it already bound are revoked from Paired devices.
        pub const REVOKE: &str = "devices.binding.revoke";
    }
}

pub mod qa {
    pub mod test_cases {
        /// Record test results.
        ///
        /// Shows the test-case panel and saves Pass, Fail or Blocked for the
        /// signed-in role's cases in the open test cycle. Given to the
        /// `test_<role>` accounts per user by scripts/create_test_accounts.py,
        /// never to a built-in role: real staff never see the panel.
        pub const RECORD: &str = "qa.test_cases.record";
    }

    pub mod test_cycles {
        /// Run test cycles.
        ///
        /// Open and close a test cycle, and see every role's progress and
        /// every failure across the hospital's testers.
        pub const MANAGE: &str = "qa.test_cycles.manage";
    }
}

pub mod storage {
    pub mod policies {
        pub const LIST: &str = "storage.policies.list";
        pub const MANAGE: &str = "storage.policies.manage";
    }

    pub mod transitions {
        pub const LIST: &str = "storage.transitions.list";
    }

    pub mod usage {
        pub const VIEW: &str = "storage.usage.view";
    }

    pub const RESTORE: &str = "storage.restore";
    pub const SWEEP_TRIGGER: &str = "storage.sweep.trigger";
}

pub mod lms {
    pub mod courses {
        pub const LIST: &str = "lms.courses.list";
        pub const VIEW: &str = "lms.courses.view";
        pub const CREATE: &str = "lms.courses.create";
        pub const UPDATE: &str = "lms.courses.update";
        pub const DELETE: &str = "lms.courses.delete";
    }

    pub mod enrollments {
        pub const LIST: &str = "lms.enrollments.list";
        pub const CREATE: &str = "lms.enrollments.create";
        pub const UPDATE: &str = "lms.enrollments.update";
    }

    pub mod quizzes {
        pub const LIST: &str = "lms.quizzes.list";
        pub const CREATE: &str = "lms.quizzes.create";
        pub const ATTEMPT: &str = "lms.quizzes.attempt";
    }

    pub mod paths {
        pub const LIST: &str = "lms.paths.list";
        pub const CREATE: &str = "lms.paths.create";
        pub const UPDATE: &str = "lms.paths.update";
    }

    pub mod certificates {
        pub const LIST: &str = "lms.certificates.list";
        pub const CREATE: &str = "lms.certificates.create";
    }

    pub mod compliance {
        pub const VIEW: &str = "lms.compliance.view";
    }

    pub mod my_learning {
        pub const VIEW: &str = "lms.my_learning.view";
    }
}

/// Order Basket — atomic cross-module order signing
/// (RFCs/sprints/SPRINT-order-basket.md).
pub mod order_basket {
    pub const SIGN: &str = "clinical.order_basket.sign";
    pub const DRAFT: &str = "clinical.order_basket.draft";
    pub const VIEW_AUDIT: &str = "clinical.order_basket.view_audit";
}

pub mod ai {
    pub mod assistant {
        /// Use the AI assistant.
        ///
        /// Chat, and the caller's own conversation history. The three
        /// handlers behind it checked nothing at all: any signed-in account
        /// could send a prompt about a patient to the model. Held by the
        /// clinical roles the assistant is built for.
        pub const USE: &str = "ai.assistant.use";
        /// Let the assistant write read-only queries.
        ///
        /// For questions no report covers, the assistant may write one
        /// SELECT over the curated `ai_query` views — identifiers hashed,
        /// restricted classes excluded, read-only, time-boxed and audited.
        /// Whole-hospital figures, so held by no built-in role: admins hold
        /// it by bypass, and it can be granted to a custom role.
        pub const QUERY: &str = "ai.assistant.query";
    }
}

/// A signer's own signature, which nobody else may set for them.
pub mod signatures {
    pub mod own {
        /// Set up and replace your own signature.
        ///
        /// Draw or upload the signature image printed on the records you sign,
        /// or choose none, and replace it later. Only for yourself, in your
        /// own session, after re-entering your password. Asked for the first
        /// time you click Sign on a record.
        pub const MANAGE: &str = "signatures.own.manage";
    }
}

pub mod nurse {
    pub mod signature {
        /// Sign own nursing entries.
        ///
        /// Put a digital signature on the medication administrations, vitals,
        /// ICU chart entries, OT checklists, transfusions and triage this
        /// nurse recorded. Needs a nurse profile with a licence number and a
        /// fresh password step-up.
        pub const SIGN: &str = "nurse.signature.sign";
    }
    pub mod profile {
        pub const VIEW: &str = "nurse.profile.view";
        pub const MANAGE: &str = "nurse.profile.manage";
    }
    pub mod shift {
        pub const VIEW: &str = "nurse.shift.view";
        pub const MANAGE: &str = "nurse.shift.manage";
    }
    pub mod roster {
        /// See who is rostered on a ward.
        ///
        /// The ward's on-duty list, per shift and date. Distinct from
        /// `nurse.shift.*`, which covers a nurse's own duty session.
        pub const VIEW: &str = "nurse.roster.view";
        /// Roster nurses onto ward shifts.
        ///
        /// Deciding who staffs a ward. Held by no built-in role: with no
        /// charge-nurse role to give it to, granting it to every nurse
        /// would let any of them restaff the ward. Admins hold it by
        /// bypass, and it can be granted to a custom role.
        pub const MANAGE: &str = "nurse.roster.manage";
    }
    pub mod mar {
        pub const VIEW: &str = "nurse.mar.view";
        pub const ADMINISTER: &str = "nurse.mar.administer";
        pub const HOLD: &str = "nurse.mar.hold";
        pub const REFUSE: &str = "nurse.mar.refuse";
        /// Witness a high-alert dose as the second checker.
        ///
        /// The independent double check before insulin, heparin, potassium
        /// and other high-alert drugs are given (IPSG.3). Checked on the
        /// witness, not the giver. Held by nurses, doctors and pharmacists;
        /// a bypass role holds it only when granted it by name.
        pub const WITNESS: &str = "nurse.mar.witness";
        /// Give a high-alert dose.
        ///
        /// Checked on the giver of insulin, heparin, potassium and other
        /// high-alert drugs (IPSG.3), on top of `nurse.mar.administer` or
        /// `ipd.mar.update`. Held by nurses; a bypass role holds it only when
        /// granted it by name, so an administrator is never the recorded giver.
        pub const ADMINISTER_HIGH_ALERT: &str = "nurse.mar.administer_high_alert";
    }
    pub mod prescriptions {
        pub const DRAFT: &str = "nurse.prescriptions.draft";
    }
    pub mod vitals {
        pub const VIEW: &str = "nurse.vitals.view";
        pub const RECORD: &str = "nurse.vitals.record";
    }
    /// Early-warning scores (NEWS2, PEWS, MEOWS) computed from charted vitals.
    pub mod ews {
        /// See early-warning scores and escalations.
        ///
        /// The score charted with each vitals reading, its trend, when the
        /// next observations are due, and the ward's open escalations.
        pub const VIEW: &str = "nurse.ews.view";
        /// Acknowledge an early-warning escalation.
        ///
        /// Record the response to an urgent or emergency score — who
        /// responded and what was done — which stops it escalating further.
        pub const ACKNOWLEDGE: &str = "nurse.ews.acknowledge";
        /// Set a patient's early-warning scoring plan.
        ///
        /// Prescribe SpO2 Scale 2 for hypercapnic respiratory failure, or
        /// choose the scoring tool. RCP NEWS2 requires a clinical decision
        /// maker to prescribe Scale 2.
        pub const PLAN: &str = "nurse.ews.plan";
        /// Set the hospital's early-warning policy.
        ///
        /// Observation frequency per score band, which bands escalate, and
        /// how long an escalation may wait for acknowledgement.
        pub const POLICY: &str = "nurse.ews.policy";
    }
    pub mod intake_output {
        pub const VIEW: &str = "nurse.intake_output.view";
        pub const RECORD: &str = "nurse.intake_output.record";
    }
    pub mod restraint {
        pub const VIEW: &str = "nurse.restraint.view";
        pub const RECORD: &str = "nurse.restraint.record";
    }
    pub mod transfusion {
        /// See the transfusions running on a bed.
        ///
        /// Distinct from `blood_bank.transfusion.list`, which is the bank's
        /// issue register — who was given which bag out of stock. This is the
        /// bedside record: the two-person identity check, the observation
        /// schedule, and whether the patient reacted.
        pub const VIEW: &str = "nurse.transfusion.view";

        /// Start, observe and complete a transfusion at the bed.
        ///
        /// The bank issues the unit; a nurse hangs it, checks the patient
        /// against the bag with a second nurse, and watches for the first
        /// fifteen minutes. Those are different acts by different people in
        /// different rooms, and `blood_bank.transfusion.create` — held by
        /// blood_bank_tech and by nobody at a bedside — could not express the
        /// second one.
        pub const ADMINISTER: &str = "nurse.transfusion.administer";
    }
    pub mod pain {
        pub const VIEW: &str = "nurse.pain.view";
        pub const RECORD: &str = "nurse.pain.record";
    }
    pub mod wound {
        pub const VIEW: &str = "nurse.wound.view";
        pub const RECORD: &str = "nurse.wound.record";
    }
    pub mod fall_risk {
        pub const VIEW: &str = "nurse.fall_risk.view";
        pub const RECORD: &str = "nurse.fall_risk.record";
    }
    pub mod handoff {
        pub const VIEW: &str = "nurse.handoff.view";
        pub const RECORD: &str = "nurse.handoff.record";
    }
    pub mod handoff_entries {
        // Lightweight T2 append-only log used by the offline-mode
        // handoff hook. Distinct from the SBAR `handoff` resource.
        pub const VIEW: &str = "nurse.handoff_entries.view";
        pub const RECORD: &str = "nurse.handoff_entries.record";
    }
    pub mod shift_notes {
        pub const VIEW: &str = "nurse.shift_notes.view";
        pub const EDIT: &str = "nurse.shift_notes.edit";
    }
    pub mod code_blue {
        pub const VIEW: &str = "nurse.code_blue.view";
        pub const RECORD: &str = "nurse.code_blue.record";
        /// Say you are responding to a code blue.
        ///
        /// The page is one-way until somebody answers it. Held by everyone
        /// the activation reaches, so the team lead can see who is coming.
        /// The first response is also the arrival time NABH measures.
        pub const RESPOND: &str = "nurse.code_blue.respond";
        /// Set who a code blue pages.
        ///
        /// The code team, the duty medical officer and the medical
        /// superintendent, in that order of escalation. Without a roster the
        /// page falls back to the ward's shift team, then to every clinician,
        /// and says so on the code-blue screen.
        pub const MANAGE_TEAM: &str = "nurse.code_blue.manage_team";
    }
    pub mod equipment {
        pub const VIEW: &str = "nurse.equipment.view";
        pub const RECORD: &str = "nurse.equipment.record";
    }
    pub mod dashboard {
        pub const VIEW: &str = "nurse.dashboard.view";
    }
}

pub mod pharmacy_improvements {
    pub mod repeats {
        pub const VIEW: &str = "pharmacy_improvements.repeats.view";
        pub const DISPENSE: &str = "pharmacy_improvements.repeats.dispense";
    }
    pub mod substitution {
        pub const VIEW: &str = "pharmacy_improvements.substitution.view";
        pub const RECORD: &str = "pharmacy_improvements.substitution.record";
    }
    pub mod counseling {
        pub const VIEW: &str = "pharmacy_improvements.counseling.view";
        pub const RECORD: &str = "pharmacy_improvements.counseling.record";
    }
    pub mod coverage {
        pub const VIEW: &str = "pharmacy_improvements.coverage.view";
        pub const CHECK: &str = "pharmacy_improvements.coverage.check";
    }
}

pub mod pharmacy_finance {
    pub mod cash_drawer {
        pub const VIEW: &str = "pharmacy_finance.cash_drawer.view";
        pub const OPEN: &str = "pharmacy_finance.cash_drawer.open";
        pub const CLOSE: &str = "pharmacy_finance.cash_drawer.close";
    }
    pub mod petty_cash {
        pub const VIEW: &str = "pharmacy_finance.petty_cash.view";
        pub const RECORD: &str = "pharmacy_finance.petty_cash.record";
    }
    pub mod free_dispensing {
        pub const VIEW: &str = "pharmacy_finance.free_dispensing.view";
        pub const APPROVE: &str = "pharmacy_finance.free_dispensing.approve";
    }
    pub mod supplier_payments {
        pub const VIEW: &str = "pharmacy_finance.supplier_payments.view";
        pub const MANAGE: &str = "pharmacy_finance.supplier_payments.manage";
    }
    pub mod cashier_audit {
        pub const VIEW: &str = "pharmacy_finance.cashier_audit.view";
    }
    pub mod finance_reports {
        pub const VIEW: &str = "pharmacy_finance.finance_reports.view";
    }
}

/// ABDM — Ayushman Bharat Digital Mission, India's national health-ID and
/// facility-registry integration.
///
/// These four codes lived as `const … : &str` inside the route files, which
/// meant `require_permission` compared against a string no role could ever
/// hold: every non-bypass caller got 403, and no administrator could grant
/// access, because the codes never reached the catalogue the admin UI renders.
/// The frontend guarded on the same literal, so the control was hidden too.
pub mod abdm {
    /// Connecting this hospital to ABDM.
    pub mod settings {
        /// Set up the ABDM connection.
        /// Enter the ABDM client ID and secret and switch between sandbox and production.
        pub const MANAGE: &str = "abdm.settings.manage";
    }
    /// Where ABDM delivers this hospital's callbacks.
    pub mod bridge {
        /// Register the ABDM bridge.
        ///
        /// Point the ABDM gateway at this hospital's callback URL and bind
        /// each campus's HFR facility ID to the bridge as HIP and HIU. Every
        /// consent, record request and Scan & Share from ABDM arrives there.
        pub const REGISTER: &str = "abdm.bridge.register";
    }
    pub mod relay {
        /// Pull and acknowledge ABDM gateway callbacks.
        ///
        /// For the hospital's on-premises server, which collects the ABDM
        /// gateway's callbacks for its own facility and marks each one
        /// received. Callbacks carry patient health data, so only this
        /// hospital's own, never another's.
        pub const PULL: &str = "abdm.relay.pull";
    }
    pub mod abha {
        /// View a patient's ABHA health ID.
        pub const VIEW: &str = "abdm.abha.view";
        /// Create or link a patient's ABHA health ID.
        pub const MANAGE: &str = "abdm.abha.manage";
        /// Delete or deactivate a patient's ABHA at ABDM.
        ///
        /// At the patient's request and with the OTP ABDM sends them, close
        /// their national ABHA for good (delete) or until they reactivate it
        /// (deactivate). The hospital then stops using it on their record.
        pub const DEACTIVATE: &str = "abdm.abha.deactivate";
        /// Record a patient's ABDM opt-out.
        ///
        /// The patient withdraws their ABHA from this hospital: it is
        /// unlinked from their record, the consents they granted the
        /// hospital are deleted and no more records are linked to it.
        pub const UNLINK: &str = "abdm.abha.unlink";
    }
    pub mod hfr {
        /// View this facility's Health Facility Registry entry.
        pub const VIEW: &str = "abdm.hfr.view";
        /// Register or update the facility in the Health Facility Registry.
        ///
        /// A facility-level administrative act, not a clinical one.
        pub const REGISTER: &str = "abdm.hfr.register";
    }
    /// Health records this hospital shares through ABDM as a Health
    /// Information Provider: care contexts, their links to ABHAs, the
    /// consents patients granted and the transfers made under them.
    pub mod records {
        /// View records shared through ABDM.
        ///
        /// Which of a patient's records are linked to their ABHA, why one is
        /// not, the consents received and every transfer made, and the
        /// hospital's monthly DHIS counts.
        pub const VIEW: &str = "abdm.records.view";
        /// Link or retry linking records to ABHA.
        ///
        /// Send a patient's finalised records to ABDM again after a failure,
        /// or link one that was captured before the ABHA was verified.
        pub const MANAGE: &str = "abdm.records.manage";
        /// Text a patient the ABHA app link.
        ///
        /// For a patient with a mobile and no ABHA here, ask ABDM to text
        /// them a link to the ABHA app, so the records this hospital holds
        /// can reach them once they have one. ABDM sends the text; it names
        /// this hospital.
        pub const NOTIFY: &str = "abdm.records.notify";
    }
    /// Records this hospital receives through ABDM as a Health Information
    /// User: consent requests to see a patient's records held by other
    /// facilities, and the copies those facilities send.
    pub mod consent {
        /// Request a patient's records from other hospitals.
        ///
        /// Ask, through ABDM, for the patient's consent to see their records
        /// held elsewhere: purpose, record types, dates and how long the copy
        /// may be kept. The request is made in the requester's name and HPR ID.
        pub const REQUEST: &str = "abdm.consent.request";
        /// View records received from other hospitals.
        ///
        /// The consent requests raised for a patient and the records other
        /// facilities sent under them, until the consent is revoked or expires.
        pub const VIEW: &str = "abdm.consent.view";
    }
    /// ABDM Scan & Share: patients scan a counter's QR with their ABHA app
    /// and share their profile instead of queueing to register.
    pub mod scanshare {
        /// Work the Scan & Share registration queue.
        ///
        /// See the ABHA profiles patients shared at the registration counters
        /// today, with their token numbers; open the matched patient, register
        /// a new one from the profile, or dismiss a share.
        pub const VIEW: &str = "abdm.scanshare.view";
        /// Print the counters' Scan & Share QR codes.
        ///
        /// The QR poster for each registration counter, naming this
        /// hospital's HFR facility ID and the counter.
        pub const MANAGE: &str = "abdm.scanshare.manage";
    }
    pub mod hpr {
        /// Record and verify doctors' HPR IDs.
        ///
        /// The Healthcare Professionals Registry ID each doctor signs FHIR
        /// records under, checked against the national registry, and the
        /// coverage report of active doctors still missing one.
        pub const MANAGE: &str = "abdm.hpr.manage";
    }
    pub mod dashboard {
        /// View the ABDM management dashboard.
        ///
        /// The month's OPD visits with a verified ABHA, KYC, ABHAs created
        /// here, records linked against the DHIS threshold and the estimated
        /// incentive, consents, Scan & Share, HPR and HFR coverage, and the
        /// records that failed to link with their reasons. Counts only, plus
        /// the names on failed links.
        pub const VIEW: &str = "abdm.dashboard.view";
    }
}

/// UHI (Unified Health Interface): patient apps find and book this hospital's
/// teleconsultations, ambulances and blood availability through the NHA
/// gateway, with this hospital as the provider (HSPA).
pub mod uhi {
    /// Set up UHI.
    ///
    /// The subscriber ID and key the hospital is registered under, its
    /// signing key pair, the services it offers and the campus it offers
    /// them from.
    pub const CONFIGURE: &str = "uhi.configure";
    /// Requests that arrived from patient apps through UHI.
    pub mod requests {
        /// View UHI requests.
        ///
        /// Teleconsultations booked, and ambulance and blood requests made,
        /// from patient apps — with the patient's name, phone and ABHA
        /// address as the app sent them.
        pub const VIEW: &str = "uhi.requests.view";
        /// Accept or decline UHI requests.
        ///
        /// Tell the patient's app whether the hospital can send the
        /// ambulance, has the blood or will do the lab tests. Accepting an
        /// ambulance request also needs ambulance trip creation, a blood
        /// request blood inventory management, a lab request walk-in lab
        /// ordering (and sample management for a home collection).
        pub const RESPOND: &str = "uhi.requests.respond";
        /// Check a UHI booking's PIN at the desk.
        ///
        /// Confirm a UHI booking by the PIN the patient's app shows; the PIN
        /// is never shown or stored, and five wrong tries lock the check.
        pub const CHECK_PIN: &str = "uhi.requests.check_pin";
    }
}

/// Knowledge change sets (RFC-KNOWLEDGE-CHANGE-SETS).
///
/// Edits to the clinical knowledge a hospital runs on (drug interactions,
/// critical lab values), drafted, previewed for who they affect, approved by a
/// second person, applied atomically, rolled back, and proven to an auditor.
pub mod knowledge {
    pub mod change_sets {
        /// See knowledge changes and their history.
        ///
        /// Drafts, approvals, applied changes and rollbacks to drug
        /// interactions and critical lab values, with each impact report and
        /// the proof an auditor can re-check.
        pub const LIST: &str = "knowledge.change_sets.list";
        /// Draft and preview knowledge changes.
        ///
        /// Propose edits to drug interactions or critical lab values and see
        /// which prescriptions, orders and results they would affect. Also
        /// needs the area's own manage permission.
        pub const CREATE: &str = "knowledge.change_sets.create";
        /// Approve someone else's knowledge change.
        ///
        /// A second person approves or rejects a previewed change after
        /// seeing the same diff and impact. Nobody approves their own.
        pub const APPROVE: &str = "knowledge.change_sets.approve";
        /// Apply approved knowledge changes.
        ///
        /// Make an approved change live, all items or none. Refused when the
        /// live data changed since preview.
        pub const APPLY: &str = "knowledge.change_sets.apply";
        /// Roll back an applied knowledge change.
        ///
        /// Starts a new change set that reverses an applied one; it is
        /// previewed and approved like any other.
        pub const ROLLBACK: &str = "knowledge.change_sets.rollback";
    }
}

/// SOP flows (RFC-SOP-FLOWS).
///
/// The routes patients and tasks take, such as IPD discharge. Hospital staff
/// flip switches on library flows; the tracks
/// themselves are built in code review, not granted by a permission. Every
/// registered action a flow runs keeps its own permission.
pub mod flows {
    /// See flows, switchboards and the control room.
    ///
    /// Read a flow's route, its switches and locked safety signals, where
    /// patients are on it now, and a patient's discharge ticket.
    pub const VIEW: &str = "flows.view";
    /// Propose switch changes on a flow.
    ///
    /// Flip switches on a flow's switchboard, preview the new route and who
    /// it affects, and propose it as a knowledge change set. Nothing changes
    /// until it is approved and applied.
    pub const SWITCH: &str = "flows.switch";
    /// Approve and apply flow switch changes.
    ///
    /// Approve someone else's proposed switch change and make it live. A
    /// clinical flow needs both the quality officer and the medical
    /// superintendent to approve.
    pub const PUBLISH: &str = "flows.publish";
    /// Build and test draft tracks for a flow.
    ///
    /// Arrange a flow's stations and branches from registered building
    /// blocks, run its safety checks, dry run and what-if replay. Drafts
    /// never affect patients; proposing one is a switch change set that the
    /// quality officer and medical superintendent approve.
    pub const BUILD: &str = "flows.build";
}

/// Health intelligence: what the hospital is seeing against its usual.
pub mod health {
    pub mod intel {
        /// See health intelligence.
        ///
        /// Read the hospital's notifiable-disease counts this week against its
        /// own usual (aggregate only, small counts suppressed), public outbreak
        /// notices for the region, weather and air-quality advisories, and
        /// whether each feed and recompute is still running.
        pub const VIEW: &str = "health.intel.view";
    }
}

/// Control plane: onboarding intake, go-live SOPs, pricing, and PQ leases.
pub mod control_plane {
    /// Control plane studio overview.
    pub mod studio {
        /// View the control plane console.
        ///
        /// Open the hospital onboarding studio, blueprint overview, and lease inspector.
        pub const VIEW: &str = "control_plane.studio.view";
    }
    /// Hospital intake discovery and go-live SOP checklists.
    pub mod intake {
        /// Evaluate hospital intake and SOP checklists.
        ///
        /// Generate deterministic edition/brick setup blueprints and verify or waive
        /// DAG-ordered hospital go-live SOP steps.
        pub const EVALUATE: &str = "control_plane.intake.evaluate";
    }
    /// Commercial 4-axis subscription pricing calculator.
    pub mod pricing {
        /// Calculate hospital subscription quotes.
        ///
        /// Run the 4-axis pricing calculator with currency-agnostic tax policies.
        pub const QUOTE: &str = "control_plane.pricing.quote";
    }
    /// Post-quantum hybrid `.mblease` v2 verification.
    pub mod lease {
        /// Verify post-quantum hospital lease envelopes.
        ///
        /// Validate hybrid Ed25519 + ML-DSA-65 `.mblease` signatures, anti-rollback
        /// watermarks, and read-only archive brick entitlements.
        pub const VERIFY: &str = "control_plane.lease.verify";
    }
}

#[cfg(test)]
mod admission_and_regulatory_role_tests {
    use super::{billing, insurance, ipd, regulatory};
    use crate::access::BUILT_IN_ROLES;

    /// Look up the static permission slice for a built-in role by code.
    fn role_permissions(code: &str) -> &'static [&'static str] {
        BUILT_IN_ROLES
            .iter()
            .find(|r| r.code == code)
            .map_or(&[], |r| r.permissions)
    }

    /// MB-235: read-only audit/compliance roles view submissions via `regulatory.submissions.list`.
    #[test]
    fn regulatory_submissions_list_separates_read_from_calendar_manage() {
        let audit = role_permissions("audit_officer");
        assert!(audit.contains(&regulatory::submissions::LIST));
        assert!(!audit.contains(&regulatory::calendar::MANAGE));
        assert!(role_permissions("quality_officer").contains(&regulatory::submissions::LIST));
        assert!(role_permissions("facilities_manager").contains(&regulatory::submissions::LIST));
    }

    /// MB-36..MB-39: `ward_secretary` and `admission_team` hold scoped IPD rights without clinical writes.
    #[test]
    fn admission_roles_hold_scoped_permissions_without_clinical_writes() {
        let ward = role_permissions("ward_secretary");
        assert!(ward.contains(&ipd::admissions::LIST) && ward.contains(&ipd::beds::MANAGE));
        assert!(
            ward.contains(&ipd::transfers::CREATE)
                && ward.contains(&ipd::discharge_checklist::UPDATE)
        );
        assert!(
            !ward.contains(&ipd::admissions::CREATE) && !ward.contains(&ipd::reservations::MANAGE)
        );
        assert!(!ward.contains(&ipd::discharge::CREATE) && !ward.contains(&ipd::mar::CREATE));
        let adm = role_permissions("admission_team");
        assert!(adm.contains(&ipd::admissions::CREATE) && adm.contains(&ipd::reservations::MANAGE));
        assert!(
            adm.contains(&billing::collect::IPD)
                && adm.contains(&insurance::room_eligibility::RESOLVE)
        );
        assert!(
            !adm.contains(&ipd::discharge::CREATE)
                && !adm.contains(&ipd::discharge_summary::CREATE)
        );
        assert!(!adm.contains(&ipd::mar::CREATE) && !adm.contains(&ipd::wards::MANAGE));
    }
}
