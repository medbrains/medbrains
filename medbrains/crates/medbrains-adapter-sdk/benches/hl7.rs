//! HL7 v2 results as the bridge receives them from an analyser: MLLP
//! unframing, parsing, and the ORU mapping that turns OBX into lab results.
//! Every result a lab machine sends goes through this path.

use std::fmt::Write as _;

use divan::{Bencher, black_box};
use medbrains_adapter_sdk::hl7;

/// Runs every benchmark in this file.
fn main() {
    divan::main();
}

/// A Sysmex-style CBC, as in the unit tests: five OBX, two NTE.
const CBC: &str = "MSH|^~\\&|XN-1000|HAEM|MEDBRAINS|LAB|20261026101500||ORU^R01|CTRL-77|P|2.5.1\r\
PID|1||UHID-0042^^^MB^MR~AADHAAR-XX^^^UIDAI^NI||Kumar^Rajesh||19800101|M\r\
OBR|1|6f1c0d2a-1111-4c3e-9d6f-0a1b2c3d4e5f|SB240001^XN-1000^L|CBC^Complete blood count|||20261026100000\r\
OBX|1|NM|WBC^White blood cells^99XN||12.4|10*3/uL|4.0-11.0|H|||F\r\
NTE|1||Smear reviewed\r\
NTE|2||Left shift noted\r\
OBX|2|NM|RBC^Red blood cells^99XN||4.82|10*6/uL|4.50-5.90|N|||F\r\
OBX|3|NM|HGB^Haemoglobin^99XN||6.1|g/dL|13.0-17.0|LL|||F\r\
OBX|4|NM|PLT^Platelets^99XN||250|10*3/uL|150-450||||F\r\
OBX|5|NM|HCT^Haematocrit^99XN||44.1|%|40-52|N|||C\r";

/// A result message with `obx` results spread over orders of ten, with a
/// note and an escaped value now and then, as a chemistry or batch run sends.
fn panel(obx: usize) -> String {
    let mut msg = String::from(
        "MSH|^~\\&|COBAS|CHEM|MEDBRAINS|LAB|20261026101500||ORU^R01|CTRL-78|P|2.5.1\r\
         PID|1||UHID-0042^^^MB^MR~AADHAAR-XX^^^UIDAI^NI||Kumar^Rajesh||19800101|M\r",
    );
    for i in 0..obx {
        if i % 10 == 0 {
            let _ = write!(
                msg,
                "OBR|{}|ORD-{i:05}|SB24{i:04}^COBAS^L|CHEM^Chemistry panel|||20261026100000\r",
                i / 10 + 1
            );
        }
        let _ = write!(
            msg,
            "OBX|{}|NM|T{i:03}^Analyte {i} \\T\\ ratio^99RC||{}.{}|mmol/L|3.5-5.1|N|||F|||20261026101000\r",
            i + 1,
            i % 7 + 3,
            i % 10
        );
        if i % 4 == 0 {
            msg.push_str("NTE|1||Haemolysed sample\\.br\\repeat advised\r");
        }
    }
    msg
}

/// Parsing alone: delimiters, segments and fields of a CBC.
#[divan::bench]
fn parse_cbc() -> Option<hl7::Message> {
    hl7::parse(black_box(CBC))
}

/// Parsing plus the ORU mapping that turns each OBX into a lab result.
#[divan::bench]
fn cbc_to_results() -> usize {
    hl7::parse(black_box(CBC)).map_or(0, |m| hl7::oru::observation_groups(&m).len())
}

/// The listener's full path for one frame: unwrap, parse, map.
#[divan::bench(args = [10, 50, 200])]
fn mllp_frame_to_results(bencher: Bencher<'_, '_>, obx: usize) {
    let frame = hl7::mllp_wrap(&panel(obx));
    bencher.bench_local(|| {
        hl7::mllp_unwrap(black_box(&frame))
            .and_then(|text| hl7::parse(&text))
            .map_or(0, |m| hl7::oru::observation_groups(&m).len())
    });
}

/// Decoding HL7 escape sequences in one field.
#[divan::bench]
fn unescape_field(bencher: Bencher<'_, '_>) {
    let msg = hl7::parse(CBC).unwrap_or_else(|| hl7::Message {
        delimiters: hl7::Delimiters::default(),
        segments: Vec::new(),
    });
    let field =
        "Free T4 \\T\\ TSH\\.br\\Result \\F\\ confirmed\\X0D0A\\on rerun \\S\\ dilution 1\\R\\2";
    bencher.bench_local(|| msg.unescape(black_box(field)));
}
