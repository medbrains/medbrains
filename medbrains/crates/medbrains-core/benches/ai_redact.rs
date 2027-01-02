//! The redaction door every AI call goes through (`ai_redact`): a session is
//! built from the patient's record and each text bound for a model is
//! redacted, on the request path, before the call can start.

use chrono::NaiveDate;
use divan::{Bencher, black_box};
use medbrains_core::ai_redact::{
    Kind, KnownIdentifiers, PseudonymMap, Redactor, redact_for_record, sensitive,
};

/// Runs every benchmark in this file.
fn main() {
    // Compile the shared patterns and name lists once, so no benchmark pays
    // for the process's first redaction.
    black_box(redact_for_record(NOTE, today()));
    divan::main();
}

/// A fixed date, so date offsets in the output do not change between runs.
fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 10, 25).unwrap_or_default()
}

/// The patient's own record, as the assistant loads it.
fn kavitha() -> KnownIdentifiers {
    let mut k = KnownIdentifiers::default();
    k.add(Kind::Patient, Some("Kavitha Subramanian"));
    k.add(Kind::Relative, Some("Murugan Subramanian"));
    k.add(Kind::Relative, Some("Selvi Ramasamy"));
    k.add(Kind::Phone, Some("9840012345"));
    k.add(Kind::Uhid, Some("HOSPA-2026-004512"));
    k.add(Kind::Abha, Some("91-4411-2233-5566"));
    k.add(Kind::AbhaAddress, Some("kavitha.s@abdm"));
    k.add(Kind::Address, Some("14, Kamaraj Salai, Mylapore"));
    k.add(Kind::Staff, Some("Priya Venkatesan"));
    k
}

/// A nursing note naming the patient, relatives, staff and identifiers.
const NOTE: &str = "Kavitha c/o chest pain since 2 days. Husband Murugan says she missed metformin. \
    Mother Selvi Ramasamy at bedside, mob 98400 12345. Seen by Dr Arunachalam Pillai. \
    Discussed with Sr. Priya Venkatesan. UHID HOSPA-2026-004512, ABHA 91-4411-2233-5566 \
    (kavitha.s@abdm). Address 14, Kamaraj Salai, Mylapore. K+ 5.9, creatinine 1.8, \
    BP 150/90. Admitted 22/10/2026.";

/// A billing note full of Indian identifier and payment shapes.
const BILLING: &str = concat!(
    "Smt Sunita Devi W/o Ramesh Kumar Yadav. Aadhaar 4991 1866 5246, PAN ABCPY1234K, ",
    "voter id XYZ1234567, passport K1234567, DL MH12 2015 0012345, vehicle MH 12 AB 1234. ",
    // world-ok: a synthetic Indian bill, the input the redactor exists to clean.
    "Paid ₹12,500 via UPI sunita.yadav@okaxis, card 4111 1111 1111 1111, a/c no 123456789012 ",
    "IFSC SBIN0001234. Star Health policy no SH/2026/778899, claim no CLM-99812, TPA member id ",
    // world-ok: the same synthetic bill; a GSTIN is one of the identifiers it redacts.
    "MDI445566. GSTIN 27ABCPY1234K1Z5, invoice no INV-2026-0042. From 10.0.0.12, ",
    "email sunita.devi@gmail.com, pin code 411001, DOB 12-03-1979.",
);

/// A patient record as JSON, as a tool result hands it to the model.
const RECORD: &str = r#"{"first_name":"Lakshmi","last_name":"Narayanan","father_name":"Gopal Iyer",
    "phone":"9123456780","date_of_birth":"1980-11-02","uhid":"UH-77","photo_url":"https://x/p.jpg",
    "allergies":[{"name":"Penicillin","severity":"severe"}],"hb":9.1,
    "diagnoses":[{"icd_code":"E11.9","name":"Type 2 diabetes"},{"icd_code":"I10","name":"Hypertension"}],
    "vitals":[{"at":"2026-10-20T08:00:00Z","bp":"150/90","pulse":88},{"at":"2026-10-21T08:00:00Z","bp":"140/85","pulse":82}],
    "notes":"Lakshmi's father Gopal reports fever"}"#;

/// A question from a clinician about the patient in session.
#[divan::bench]
fn question(bencher: Bencher<'_, '_>) {
    let known = kavitha();
    bencher
        .with_inputs(|| Redactor::new(PseudonymMap::default(), &known, today()))
        .bench_local_values(|mut r| {
            r.redact(black_box("Does Kavitha need dialysis given K+ 5.9?"))
        });
}

/// A nursing note with the patient's record known to the session.
#[divan::bench]
fn nursing_note(bencher: Bencher<'_, '_>) {
    let known = kavitha();
    bencher
        .with_inputs(|| Redactor::new(PseudonymMap::default(), &known, today()))
        .bench_local_values(|mut r| r.redact(black_box(NOTE)));
}

/// Identifier and payment shapes found with no record known.
#[divan::bench]
fn billing_note(bencher: Bencher<'_, '_>) {
    bencher
        .with_inputs(|| {
            Redactor::new(
                PseudonymMap::default(),
                &KnownIdentifiers::default(),
                today(),
            )
        })
        .bench_local_values(|mut r| r.redact(black_box(BILLING)));
}

/// Identity fields of a JSON record, plus free text inside it.
#[divan::bench]
fn json_record(bencher: Bencher<'_, '_>) {
    let known = kavitha();
    bencher
        .with_inputs(|| Redactor::new(PseudonymMap::default(), &known, today()))
        .bench_local_values(|mut r| r.redact(black_box(RECORD)));
}

/// A long context (a discharge summary, a day of notes): `notes` notes in one text.
#[divan::bench(args = [4, 16])]
fn long_context(bencher: Bencher<'_, '_>, notes: usize) {
    let known = kavitha();
    let text = [NOTE; 16][..notes].join("\n");
    bencher
        .with_inputs(|| Redactor::new(PseudonymMap::default(), &known, today()))
        .bench_local_values(|mut r| r.redact(black_box(&text)));
}

/// Building a session from the patient's record, once per conversation turn.
#[divan::bench]
fn new_session() -> Redactor {
    Redactor::new(PseudonymMap::default(), black_box(&kavitha()), today())
}

/// The model's answer, re-hydrated for the user.
#[divan::bench]
fn rehydrate_answer(bencher: Bencher<'_, '_>) {
    let mut r = Redactor::new(PseudonymMap::default(), &kavitha(), today());
    let answer = r
        .redact(NOTE)
        .map(|x| x.for_model().to_owned())
        .unwrap_or_default();
    bencher.bench_local(|| r.rehydrate(black_box(&answer)));
}

/// Restricted clinical classes withheld from a JSON record.
#[divan::bench]
fn withhold_sensitive_json(bencher: Bencher<'_, '_>) {
    let record: serde_json::Value = serde_json::from_str(RECORD).unwrap_or_default();
    bencher
        .with_inputs(|| record.clone())
        .bench_local_values(|mut v| {
            let n = sensitive::withhold_in_json(&mut v);
            (v, n)
        });
}
