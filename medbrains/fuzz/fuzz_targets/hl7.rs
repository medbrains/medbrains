//! HL7 v2 as an analyser or partner sends it: MLLP framing, then the
//! message, then every field read the way the ORU mapper and the ADT ACK
//! reader read it. Passes when nothing panics and nothing hangs.
#![no_main]

use libfuzzer_sys::fuzz_target;
use medbrains_adapter_sdk::hl7;

fuzz_target!(|data: &[u8]| {
    // Bytes off the socket first; then the same bytes as if already unframed.
    let framed = hl7::mllp_unwrap(data);
    let raw = String::from_utf8_lossy(data);
    for text in framed.iter().map(String::as_str).chain([raw.as_ref()]) {
        let Some(msg) = hl7::parse(text) else {
            continue;
        };
        let _ = hl7::oru::observation_groups(&msg);
        for seg in &msg.segments {
            // ponytail: 30 fields covers every segment the mappers read.
            for n in 0..30 {
                for rep in msg.repetitions(seg, n) {
                    let _ = msg.unescape_repetition(rep);
                }
                let _ = msg.component(seg, n, 2);
            }
        }
    }
});
