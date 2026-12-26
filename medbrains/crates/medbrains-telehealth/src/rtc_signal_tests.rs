#![cfg(test)]
//! Unit tests for the `DocTalk` WebRTC signaling hub and frame dispatcher.

use axum::http::StatusCode;
use serde_json::{Value, json};
use tokio::sync::mpsc;

use super::{
    JoinError, MAX_MSG_BYTES, MAX_PEERS_PER_ROOM, MAX_ROOMS, PEER_CHANNEL_CAP, PeerInfo,
    RtcSignalHub, Session, is_valid_room_id,
};

/// Creates a test peer descriptor with the given ID, role, and display name.
fn peer(id: &str, role: &str, name: &str) -> PeerInfo {
    PeerInfo {
        peer_id: id.to_owned(),
        role: role.to_owned(),
        name: name.to_owned(),
    }
}

/// Pops one queued JSON frame from a peer receiver and parses it.
fn recv_json(rx: &mut mpsc::Receiver<String>) -> Option<Value> {
    serde_json::from_str(&rx.try_recv().ok()?).ok()
}

/// Drains all currently queued frames from a peer receiver.
fn drain(rx: &mut mpsc::Receiver<String>) {
    while rx.try_recv().is_ok() {}
}

/// Builds a test [`Session`] for one room and outbound channel.
fn make_session<'a>(
    hub: &'a RtcSignalHub,
    room_id: &'a str,
    out_tx: &'a mpsc::Sender<String>,
) -> Session<'a> {
    Session {
        hub,
        room_id,
        out_tx,
        joined: None,
    }
}

/// Builds a `join` JSON frame string for tests.
fn join_frame(peer_id: &str, role: &str, name: &str) -> String {
    json!({ "type": "join", "peerId": peer_id, "role": role, "name": name }).to_string()
}

/// Extracts the `"code"` field from the next queued error frame.
fn recv_err_code(rx: &mut mpsc::Receiver<String>) -> Option<String> {
    recv_json(rx)?.get("code")?.as_str().map(str::to_owned)
}

/// Returns `(active_rooms, peers_in_room)` for test assertions.
fn counts(hub: &RtcSignalHub, room: &str) -> (usize, usize) {
    let rooms = hub.lock_rooms();
    (
        rooms.len(),
        rooms.get(room).map_or(0, std::collections::HashMap::len),
    )
}

#[test]
fn valid_and_invalid_room_ids() {
    for valid in [
        "consult_2026-ab12",
        "abcdefghijkl",
        &"a".repeat(64),
        "Dr-Patel_Room-09_AZ",
    ] {
        assert!(is_valid_room_id(valid), "expected valid: {valid}");
    }
    for invalid in [
        "",
        "short_12345",
        &"a".repeat(65),
        "room with space!",
        "room/traversal/12",
        "room.dot.invalid1",
        "room_unicode_é123",
    ] {
        assert!(!is_valid_room_id(invalid), "expected invalid: {invalid}");
    }
}

#[test]
fn join_emits_room_state_and_broadcasts_peer_joined() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_0001";
    let (tx1, mut rx1) = mpsc::channel(PEER_CHANNEL_CAP);
    let (tx2, mut rx2) = mpsc::channel(PEER_CHANNEL_CAP);

    assert!(
        hub.join_peer(room, peer("doc-1", "doctor", "Dr. Rao"), tx1)
            .is_ok()
    );
    assert_eq!(
        recv_json(&mut rx1),
        Some(json!({ "type": "room_state", "roomId": room, "peers": [] }))
    );

    assert!(
        hub.join_peer(room, peer("pat-1", "patient", "Asha"), tx2)
            .is_ok()
    );
    assert_eq!(
        recv_json(&mut rx2),
        Some(json!({
            "type": "room_state",
            "roomId": room,
            "peers": [{ "peerId": "doc-1", "role": "doctor", "name": "Dr. Rao" }],
        }))
    );
    assert_eq!(
        recv_json(&mut rx1),
        Some(
            json!({ "type": "peer_joined", "peer": { "peerId": "pat-1", "role": "patient", "name": "Asha" } })
        )
    );
    assert_eq!(counts(&hub, room), (1, 2));
}

#[test]
fn relay_supports_targeted_offer_and_answer() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_0002";
    let (tx1, mut rx1) = mpsc::channel(PEER_CHANNEL_CAP);
    let (tx2, mut rx2) = mpsc::channel(PEER_CHANNEL_CAP);
    let (tx3, mut rx3) = mpsc::channel(PEER_CHANNEL_CAP);
    let (mut s1, mut s2, mut s3) = (
        make_session(&hub, room, &tx1),
        make_session(&hub, room, &tx2),
        make_session(&hub, room, &tx3),
    );

    assert!(s1.dispatch(&join_frame("doc-1", "doctor", "Dr. Sen")));
    assert!(s2.dispatch(&join_frame("pat-1", "patient", "Ravi")));
    assert!(s3.dispatch(&join_frame("pat-2", "patient", "Meera")));
    drain(&mut rx1);
    drain(&mut rx2);
    drain(&mut rx3);

    // Targeted offer with spoofed `from` — server must overwrite `from` with sender's peerId.
    let offer = json!({ "type": "offer", "to": "pat-1", "from": "spoofed", "sdp": "v=0 offer" })
        .to_string();
    assert!(s1.dispatch(&offer));
    assert_eq!(
        recv_json(&mut rx2),
        Some(json!({ "type": "offer", "to": "pat-1", "from": "doc-1", "sdp": "v=0 offer" }))
    );
    assert!(recv_json(&mut rx3).is_none() && recv_json(&mut rx1).is_none());

    // Targeted answer back to doctor.
    let answer = json!({ "type": "answer", "to": "doc-1", "sdp": "v=0 answer" }).to_string();
    assert!(s2.dispatch(&answer));
    assert_eq!(
        recv_json(&mut rx1),
        Some(json!({ "type": "answer", "to": "doc-1", "from": "pat-1", "sdp": "v=0 answer" }))
    );
}

#[test]
fn relay_broadcasts_ice_to_other_peers() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_002b";
    let (tx1, mut rx1) = mpsc::channel(PEER_CHANNEL_CAP);
    let (tx2, mut rx2) = mpsc::channel(PEER_CHANNEL_CAP);
    let (tx3, mut rx3) = mpsc::channel(PEER_CHANNEL_CAP);
    let (mut s1, mut s2, mut s3) = (
        make_session(&hub, room, &tx1),
        make_session(&hub, room, &tx2),
        make_session(&hub, room, &tx3),
    );

    assert!(s1.dispatch(&join_frame("doc-1", "doctor", "Dr. Sen")));
    assert!(s2.dispatch(&join_frame("pat-1", "patient", "Ravi")));
    assert!(s3.dispatch(&join_frame("pat-2", "patient", "Meera")));
    drain(&mut rx1);
    drain(&mut rx2);
    drain(&mut rx3);

    let ice = json!({ "type": "ice", "candidate": "candidate:1 1 udp 1 192.0.2.1 54321 typ host" })
        .to_string();
    assert!(s3.dispatch(&ice));
    let expected = Some(
        json!({ "type": "ice", "from": "pat-2", "candidate": "candidate:1 1 udp 1 192.0.2.1 54321 typ host" }),
    );
    assert_eq!(recv_json(&mut rx1), expected);
    assert_eq!(recv_json(&mut rx2), expected);
    assert!(recv_json(&mut rx3).is_none());
}

#[test]
fn ping_returns_pong_and_leave_closes_session() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_0003";
    let (tx, mut rx) = mpsc::channel(PEER_CHANNEL_CAP);
    let mut session = make_session(&hub, room, &tx);
    assert!(session.dispatch(&join_frame("doc-1", "doctor", "Dr. Das")));
    drain(&mut rx);

    assert!(session.dispatch(r#"{"type":"ping"}"#));
    assert_eq!(recv_json(&mut rx), Some(json!({ "type": "pong" })));

    assert!(!session.dispatch(r#"{"type":"leave"}"#));
    if let Some((peer_id, conn_id)) = session.joined.take() {
        assert!(hub.leave_peer(room, &peer_id, conn_id));
    }
    assert_eq!(counts(&hub, room).0, 0);
}

#[test]
fn max_peers_per_room_is_enforced() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_0004";
    let mut receivers = Vec::new();
    for idx in 0..MAX_PEERS_PER_ROOM {
        let (tx, rx) = mpsc::channel(PEER_CHANNEL_CAP);
        assert!(
            hub.join_peer(room, peer(&format!("peer-{idx}"), "patient", "Guest"), tx)
                .is_ok()
        );
        receivers.push(rx);
    }

    let (overflow_tx, _overflow_rx) = mpsc::channel(PEER_CHANNEL_CAP);
    assert_eq!(
        hub.join_peer(room, peer("overflow", "patient", "Extra"), overflow_tx),
        Err(JoinError::RoomFull)
    );

    let (tx, mut rx) = mpsc::channel(PEER_CHANNEL_CAP);
    let mut session = make_session(&hub, room, &tx);
    assert!(!session.dispatch(&join_frame("overflow-2", "patient", "Extra 2")));
    assert_eq!(recv_err_code(&mut rx).as_deref(), Some("room_full"));
    assert_eq!(
        (counts(&hub, room).1, receivers.len()),
        (MAX_PEERS_PER_ROOM, MAX_PEERS_PER_ROOM)
    );
}

#[test]
fn max_rooms_capacity_blocks_new_rooms_only() {
    let hub = RtcSignalHub::default();
    let mut receivers = Vec::with_capacity(MAX_ROOMS);
    for idx in 0..MAX_ROOMS {
        let (tx, rx) = mpsc::channel(PEER_CHANNEL_CAP);
        assert!(
            hub.join_peer(
                &format!("doctalk_cap_{idx:04}"),
                peer("doc-1", "doctor", "Doc"),
                tx
            )
            .is_ok()
        );
        receivers.push(rx);
    }

    assert_eq!(counts(&hub, "doctalk_cap_0000").0, MAX_ROOMS);
    assert_eq!(
        hub.check_room_admission("short"),
        Err(StatusCode::BAD_REQUEST)
    );
    assert_eq!(
        hub.check_room_admission("doctalk_cap_new1"),
        Err(StatusCode::SERVICE_UNAVAILABLE)
    );
    assert_eq!(hub.check_room_admission("doctalk_cap_0000"), Ok(()));

    let (tx_new, _rx_new) = mpsc::channel(PEER_CHANNEL_CAP);
    assert_eq!(
        hub.join_peer("doctalk_cap_new1", peer("doc-1", "doctor", "Doc"), tx_new),
        Err(JoinError::CapacityReached)
    );

    let (tx_ex, _rx_ex) = mpsc::channel(PEER_CHANNEL_CAP);
    assert!(
        hub.join_peer("doctalk_cap_0000", peer("pat-1", "patient", "Pat"), tx_ex)
            .is_ok()
    );
    assert_eq!(receivers.len(), MAX_ROOMS);
}

#[test]
fn disconnect_broadcasts_peer_left_and_evicts_empty_room() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_0005";
    let (tx1, mut rx1) = mpsc::channel(PEER_CHANNEL_CAP);
    let (tx2, mut rx2) = mpsc::channel(PEER_CHANNEL_CAP);

    let res1 = hub.join_peer(room, peer("doc-1", "doctor", "Dr. Nair"), tx1);
    let res2 = hub.join_peer(room, peer("pat-1", "patient", "Kiran"), tx2);
    assert!(res1.is_ok() && res2.is_ok());
    let (Ok(conn1), Ok(conn2)) = (res1, res2) else {
        return;
    };
    drain(&mut rx1);
    drain(&mut rx2);

    // Stale connection ID must not evict the active peer.
    assert!(!hub.leave_peer(room, "pat-1", conn2 + 99));
    assert_eq!(counts(&hub, room).1, 2);

    assert!(hub.leave_peer(room, "pat-1", conn2));
    assert_eq!(
        recv_json(&mut rx1),
        Some(json!({ "type": "peer_left", "peerId": "pat-1" }))
    );
    assert_eq!(counts(&hub, room), (1, 1));

    assert!(hub.leave_peer(room, "doc-1", conn1));
    assert_eq!(counts(&hub, room), (0, 0));
}

#[test]
fn rejects_oversized_frames_and_invalid_roles() {
    let hub = RtcSignalHub::default();
    let room = "doctalk_room_0006";
    let (tx, mut rx) = mpsc::channel(PEER_CHANNEL_CAP);
    let mut session = make_session(&hub, room, &tx);

    assert!(!session.dispatch(&"x".repeat(MAX_MSG_BYTES + 1)));
    assert_eq!(recv_err_code(&mut rx).as_deref(), Some("frame_too_large"));

    let (tx2, mut rx2) = mpsc::channel(PEER_CHANNEL_CAP);
    let mut bad = make_session(&hub, room, &tx2);
    assert!(!bad.dispatch(&join_frame("intruder-1", "admin", "Not Allowed")));
    assert_eq!(recv_err_code(&mut rx2).as_deref(), Some("invalid_peer"));
    assert_eq!(counts(&hub, room).0, 0);
}
