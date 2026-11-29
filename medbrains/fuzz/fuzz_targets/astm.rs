//! ASTM E1381/E1394 as a lab analyser sends it: the link layer takes the
//! bytes in two pieces (a TCP read can split anywhere), and every completed
//! transmission goes through the record parser. Passes when nothing panics
//! and nothing hangs.
#![no_main]
// The bridge files bring their listener and HTTP code, unused here.
#![allow(dead_code, unused_imports)]

// ponytail: the bridge is a binary, so its source is compiled here by path
// rather than linked. Upgrade: move the pure ASTM parser into
// medbrains-adapter-sdk beside HL7 and depend on it like the HL7 target.
#[path = "../../crates/medbrains-bridge/src/astm.rs"]
mod astm;
#[path = "../../crates/medbrains-bridge/src/buffer.rs"]
mod buffer;
#[path = "../../crates/medbrains-bridge/src/config.rs"]
mod config;
#[path = "../../crates/medbrains-bridge/src/ingest.rs"]
mod ingest;

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    let split = data.first().map_or(0, |&b| usize::from(b)).min(data.len());
    let mut session = astm::Session::default();
    let mut events = session.feed(&data[..split]);
    events.extend(session.feed(&data[split..]));
    for event in events {
        if let astm::Event::Message(text) = event {
            let _ = astm::parse_records(&text);
        }
    }
    // Records also arrive already joined, as the tests hand them over.
    let _ = astm::parse_records(&String::from_utf8_lossy(data));
});
