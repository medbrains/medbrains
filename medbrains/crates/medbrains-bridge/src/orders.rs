//! Orders out to an HL7 analyzer (#227).
//!
//! Every few seconds the bridge asks MedBrains for its analyzer's worklist —
//! samples collected and not yet delivered — sends each as an ORM^O01 over
//! MLLP to the analyzer's address, and reports what the analyzer
//! acknowledged. An unreachable analyzer reports nothing, so the orders are
//! simply offered again next time; a refusal is recorded against the order.

use anyhow::{Context, Result};
use medbrains_adapter_sdk::hl7;
use serde::Deserialize;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tracing::{info, warn};

use crate::config::BridgeConfig;
use crate::ingest::authed;

const IO_TIMEOUT: Duration = Duration::from_secs(10);
/// An ACK is a few hundred bytes.
const MAX_ACK: usize = 16 * 1024;

#[derive(Debug, Deserialize)]
pub(crate) struct Analyzer {
    pub name: String,
    pub host: Option<String>,
    pub port: Option<i32>,
}

// The worklist's dates of birth: `YYYY-MM-DD`, as the server serialises them.
time::serde::format_description!(iso_date, Date, "[year]-[month]-[day]");

#[derive(Debug, Deserialize)]
pub(crate) struct Order {
    pub order_id: String,
    pub sample_barcode: String,
    pub sample_type: Option<String>,
    pub is_stat: bool,
    #[serde(deserialize_with = "time::serde::rfc3339::deserialize")]
    pub collected_at: time::OffsetDateTime,
    pub test_code: String,
    pub test_name: String,
    pub uhid: String,
    pub first_name: String,
    pub last_name: Option<String>,
    #[serde(default, deserialize_with = "iso_date::option::deserialize")]
    pub date_of_birth: Option<time::Date>,
    pub gender: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Worklist {
    analyzer: Analyzer,
    orders: Vec<Order>,
}

/// HL7 escapes for text placed inside a field.
fn esc(value: &str) -> String {
    value
        .replace('\\', "\\E\\")
        .replace('|', "\\F\\")
        .replace('^', "\\S\\")
        .replace('~', "\\R\\")
        .replace('&', "\\T\\")
}

/// The ORM^O01 for one order, under message control id `control_id`.
pub(crate) fn build_orm(order: &Order, analyzer: &str, control_id: &str, now: &str) -> String {
    let sex = match order.gender.as_deref() {
        Some("male") => "M",
        Some("female") => "F",
        Some("other") => "O",
        _ => "U",
    };
    let dob = order
        .date_of_birth
        .map(|d| format!("{:04}{:02}{:02}", d.year(), u8::from(d.month()), d.day()))
        .unwrap_or_default();
    let name = format!(
        "{}^{}",
        esc(order.last_name.as_deref().unwrap_or_default()),
        esc(&order.first_name)
    );
    let (placer, barcode) = (esc(&order.order_id), esc(&order.sample_barcode));
    let mut obr = vec![String::new(); 16];
    obr[0] = "OBR".into();
    obr[1] = "1".into();
    obr[2] = placer.clone();
    obr[3] = barcode.clone();
    obr[4] = format!("{}^{}", esc(&order.test_code), esc(&order.test_name));
    obr[5] = if order.is_stat { "S" } else { "R" }.into();
    obr[7] = hl7::timestamp(order.collected_at);
    obr[15] = esc(order.sample_type.as_deref().unwrap_or_default());
    let analyzer = esc(analyzer);
    format!(
        "MSH|^~\\&|MEDBRAINS|LAB|{analyzer}|{analyzer}|{now}||ORM^O01|{control_id}|P|2.3.1\r\
         PID|1||{uhid}||{name}||{dob}|{sex}\r\
         ORC|NW|{placer}|{barcode}\r\
         {obr}\r",
        uhid = esc(&order.uhid),
        obr = obr.join("|"),
    )
}

/// Whether the analyzer's reply accepts the message, and why not if it doesn't.
fn accepted(reply: &str) -> (bool, Option<String>) {
    let msg = hl7::parse(reply);
    let msa = msg.as_ref().and_then(|m| Some((m, m.first("MSA")?)));
    let code = msa.map(|(m, s)| m.component(s, 1, 1)).unwrap_or_default();
    if matches!(code.as_str(), "AA" | "CA") {
        (true, None)
    } else {
        let why = msa.map(|(m, s)| m.text(s, 3)).filter(|t| !t.is_empty());
        (
            false,
            Some(why.unwrap_or_else(|| format!("analyzer answered {code:?}"))),
        )
    }
}

/// Send one framed message and read the analyzer's framed reply.
async fn exchange(stream: &mut TcpStream, message: &str) -> Result<String> {
    tokio::time::timeout(IO_TIMEOUT, stream.write_all(&hl7::mllp_wrap(message)))
        .await
        .context("send timed out")??;
    let mut reply = Vec::new();
    let mut read = [0u8; 1024];
    while !reply.windows(2).any(|w| w == [0x1C, 0x0D]) {
        let n = tokio::time::timeout(IO_TIMEOUT, stream.read(&mut read))
            .await
            .context("no ACK from analyzer")??;
        anyhow::ensure!(n > 0, "analyzer closed the connection");
        reply.extend_from_slice(&read[..n]);
        anyhow::ensure!(reply.len() <= MAX_ACK, "ACK too long");
    }
    hl7::mllp_unwrap(&reply).context("invalid MLLP reply")
}

/// One poll: fetch, send, report. Returns how many the analyzer accepted.
pub(crate) async fn send_pending(
    client: &reqwest::Client,
    cfg: &BridgeConfig,
    device_id: &str,
) -> Result<usize> {
    let base = format!(
        "{}/api/devices/instances/{device_id}/analyzer-orders",
        cfg.api_base
    );
    let list: Worklist = authed(client.get(&base), cfg)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    if list.orders.is_empty() {
        return Ok(0);
    }
    let (Some(host), Some(port)) = (list.analyzer.host.as_deref(), list.analyzer.port) else {
        warn!(analyzer = %list.analyzer.name, "orders waiting but the analyzer has no host and port in MedBrains");
        return Ok(0);
    };
    let mut stream =
        tokio::time::timeout(IO_TIMEOUT, TcpStream::connect((host, u16::try_from(port)?)))
            .await
            .context("analyzer connect timed out")??;
    let now = hl7::timestamp(time::OffsetDateTime::now_utc());
    let mut sent = Vec::new();
    for order in &list.orders {
        let control_id = uuid::Uuid::new_v4().simple().to_string()[..20].to_owned();
        let message = build_orm(order, &list.analyzer.name, &control_id, &now);
        let (delivered, error) = match exchange(&mut stream, &message).await {
            Ok(reply) => accepted(&reply),
            // The link broke mid-batch: stop, and let the rest come again.
            Err(e) => {
                warn!(error = %e, "analyzer link failed");
                break;
            }
        };
        sent.push(serde_json::json!({
            "order_id": order.order_id, "control_id": control_id,
            "delivered": delivered, "error": error,
        }));
    }
    let accepted_count = sent.iter().filter(|s| s["delivered"] == true).count();
    if !sent.is_empty() {
        authed(client.post(format!("{base}/sent")), cfg)
            .json(&serde_json::json!({ "sent": sent }))
            .send()
            .await?
            .error_for_status()?;
    }
    Ok(accepted_count)
}

/// Forever: send the analyzer its pending orders, then wait `every`.
pub(crate) async fn poll_loop(
    client: &reqwest::Client,
    cfg: &BridgeConfig,
    device_id: &str,
    every: Duration,
) {
    loop {
        match send_pending(client, cfg, device_id).await {
            Ok(0) => {}
            Ok(n) => info!(orders = n, "orders loaded onto the analyzer"),
            Err(e) => warn!(error = %e, "order send failed — will retry"),
        }
        tokio::time::sleep(every).await;
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn order() -> Order {
        Order {
            order_id: "6f1c".into(),
            sample_barcode: "SB240001".into(),
            sample_type: Some("EDTA blood".into()),
            is_stat: true,
            collected_at: time::OffsetDateTime::from_unix_timestamp(1_792_230_000).unwrap(),
            test_code: "CBC".into(),
            test_name: "Complete blood count".into(),
            uhid: "UH-1001".into(),
            first_name: "Lakshmi".into(),
            last_name: Some("Devi|Rao".into()),
            date_of_birth: time::Date::from_calendar_date(1980, time::Month::March, 9).ok(),
            gender: Some("female".into()),
        }
    }

    #[test]
    fn the_orm_carries_patient_sample_and_test_where_analyzers_read_them() {
        let msg = build_orm(&order(), "XN-550", "C1", "20261017101500");
        let m = hl7::parse(&msg).expect("an HL7 message");
        let f = |p: &str| {
            let (seg, n) = p.split_once('.').expect("SEG.n");
            let n: usize = n.parse().expect("field number");
            m.first(seg)
                .map(|s| s.raw(n).to_owned())
                .unwrap_or_default()
        };
        assert_eq!(f("MSH.9"), "ORM^O01");
        assert_eq!(f("MSH.10"), "C1");
        assert_eq!(f("PID.3"), "UH-1001");
        assert_eq!(
            f("PID.5"),
            "Devi\\F\\Rao^Lakshmi",
            "a | in a name cannot split the field"
        );
        let pid = m.first("PID").expect("PID");
        assert_eq!(
            m.component(pid, 5, 1),
            "Devi|Rao",
            "and it reads back as sent"
        );
        assert_eq!(f("PID.7"), "19800309");
        assert_eq!(f("PID.8"), "F");
        assert_eq!(f("OBR.7"), "20261017094000", "collected, in UTC");
        assert_eq!(f("ORC.1"), "NW");
        assert_eq!(
            f("OBR.3"),
            "SB240001",
            "the barcode, where results come back on"
        );
        assert_eq!(f("OBR.4"), "CBC^Complete blood count");
        assert_eq!(f("OBR.5"), "S");
        assert_eq!(f("OBR.15"), "EDTA blood");
    }

    /// The worklist as the server serialises it (chrono: RFC 3339 in `Z`,
    /// fraction only when there is one; dates `YYYY-MM-DD`), plus an offset
    /// and a missing date of birth, still parse and print in UTC.
    #[test]
    fn the_worklist_dates_the_server_sends_parse() {
        let order = |collected: &str, dob: &str| {
            serde_json::from_str::<Order>(&format!(
                r#"{{"order_id":"o","sample_barcode":"b","sample_type":null,"is_stat":false,
                "collected_at":"{collected}","test_code":"CBC","test_name":"CBC","uhid":"U",
                "first_name":"A","last_name":null{dob},"gender":null}}"#
            ))
            .unwrap()
        };
        let o = order(
            "2026-11-20T05:30:00.123456789Z",
            r#","date_of_birth":"1980-03-09""#,
        );
        assert_eq!(hl7::timestamp(o.collected_at), "20261120053000");
        assert_eq!(
            o.date_of_birth,
            time::Date::from_calendar_date(1980, time::Month::March, 9).ok()
        );
        let o = order("2026-12-31T20:00:00Z", r#","date_of_birth":null"#);
        assert_eq!(hl7::timestamp(o.collected_at), "20261231200000");
        assert_eq!(o.date_of_birth, None);
        let o = order("2027-01-01T01:30:00+05:30", "");
        assert_eq!(hl7::timestamp(o.collected_at), "20261231200000");
        assert_eq!(o.date_of_birth, None);
    }

    #[test]
    fn only_aa_or_ca_counts_as_accepted() {
        assert_eq!(accepted("MSH|^~\\&|A|B\rMSA|AA|C1\r"), (true, None));
        assert_eq!(
            accepted("MSH|^~\\&|A|B\rMSA|AE|C1|Unknown test CBC\r"),
            (false, Some("Unknown test CBC".into()))
        );
    }

    #[tokio::test]
    async fn an_order_goes_over_mllp_and_the_ack_comes_back() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let analyzer = tokio::spawn(async move {
            let (mut s, _) = listener.accept().await.unwrap();
            let mut got = Vec::new();
            let mut buf = [0u8; 512];
            while !got.windows(2).any(|w| w == [0x1C, 0x0D]) {
                let n = s.read(&mut buf).await.unwrap();
                got.extend_from_slice(&buf[..n]);
            }
            s.write_all(&hl7::mllp_wrap("MSH|^~\\&|XN|LAB\rMSA|AA|C1\r"))
                .await
                .unwrap();
            hl7::mllp_unwrap(&got).unwrap()
        });
        let mut stream = TcpStream::connect(addr).await.unwrap();
        let reply = exchange(&mut stream, &build_orm(&order(), "XN", "C1", "20261017"))
            .await
            .unwrap();
        assert_eq!(accepted(&reply), (true, None));
        assert!(analyzer.await.unwrap().contains("OBR|1|6f1c|SB240001|CBC"));
    }
}
