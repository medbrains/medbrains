//! Ultra-lean P2P WebRTC signaling WebSocket relay for `DocTalk` video consults.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;

use axum::extract::Path;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use futures::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tokio::sync::mpsc;

/// Maximum concurrent signaling rooms held in memory.
pub const MAX_ROOMS: usize = 512;
/// Maximum concurrent peers allowed inside one signaling room.
pub const MAX_PEERS_PER_ROOM: usize = 4;
/// Maximum size in bytes of a single inbound signaling frame.
pub const MAX_MSG_BYTES: usize = 65_536;
/// Outbound message queue capacity per peer connection.
pub const PEER_CHANNEL_CAP: usize = 32;
const MAX_PEER_ID_BYTES: usize = 64;
const MAX_NAME_BYTES: usize = 120;

/// Public participant metadata shared with other peers in the room.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerInfo {
    pub peer_id: String,
    pub role: String,
    pub name: String,
}

/// Reasons a peer join request can be rejected.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum JoinError {
    RoomFull,
    CapacityReached,
    DuplicatePeer,
    InvalidPeer,
}

#[derive(Debug)]
struct PeerSlot(u64, PeerInfo, mpsc::Sender<String>);
type Room = HashMap<String, PeerSlot>;

/// Bounded in-memory WebRTC signaling hub shared across WebSocket connections.
#[derive(Debug, Default)]
pub struct RtcSignalHub {
    rooms: Mutex<HashMap<String, Room>>,
    next_conn_id: AtomicU64,
}

#[derive(Debug)]
struct Session<'a> {
    hub: &'a RtcSignalHub,
    room_id: &'a str,
    out_tx: &'a mpsc::Sender<String>,
    joined: Option<(String, u64)>,
}

static SIGNAL_HUB: OnceLock<RtcSignalHub> = OnceLock::new();

/// Validates a `DocTalk` signaling room ID (12..=64 ASCII alphanumerics, `-`, `_`).
pub fn is_valid_room_id(id: &str) -> bool {
    (12..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

impl RtcSignalHub {
    /// Acquires the rooms map lock, recovering cleanly if a prior panic poisoned it.
    fn lock_rooms(&self) -> MutexGuard<'_, HashMap<String, Room>> {
        self.rooms.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Validates room ID format and hub capacity before upgrading a WebSocket.
    pub fn check_room_admission(&self, room_id: &str) -> Result<(), StatusCode> {
        if !is_valid_room_id(room_id) {
            return Err(StatusCode::BAD_REQUEST);
        }
        let rooms = self.lock_rooms();
        (rooms.contains_key(room_id) || rooms.len() < MAX_ROOMS)
            .then_some(())
            .ok_or(StatusCode::SERVICE_UNAVAILABLE)
    }

    /// Registers a peer in `room_id`, sends `room_state`, and broadcasts `peer_joined`.
    pub fn join_peer(
        &self,
        room: &str,
        info: PeerInfo,
        tx: mpsc::Sender<String>,
    ) -> Result<u64, JoinError> {
        let valid = !info.peer_id.is_empty()
            && info.peer_id.len() <= MAX_PEER_ID_BYTES
            && matches!(info.role.as_str(), "doctor" | "patient")
            && info.name.len() <= MAX_NAME_BYTES;
        if !valid {
            return Err(JoinError::InvalidPeer);
        }
        let mut rooms = self.lock_rooms();
        if !rooms.contains_key(room) && rooms.len() >= MAX_ROOMS {
            return Err(JoinError::CapacityReached);
        }
        let peers = rooms.entry(room.to_owned()).or_default();
        if peers.contains_key(&info.peer_id) {
            return Err(JoinError::DuplicatePeer);
        }
        if peers.len() >= MAX_PEERS_PER_ROOM {
            return Err(JoinError::RoomFull);
        }
        let existing: Vec<PeerInfo> = peers.values().map(|p| p.1.clone()).collect();
        let conn_id = self.next_conn_id.fetch_add(1, Ordering::Relaxed) + 1;
        let ev = json!({ "type": "peer_joined", "peer": &info }).to_string();
        broadcast_except(peers, &info.peer_id, &ev);
        let state = json!({ "type": "room_state", "roomId": room, "peers": existing }).to_string();
        let _ = tx.try_send(state);
        peers.insert(info.peer_id.clone(), PeerSlot(conn_id, info, tx));
        drop(rooms);
        Ok(conn_id)
    }

    /// Forwards a signaling payload to one peer (`to`) or all other peers in the room.
    pub fn relay(&self, room_id: &str, from: &str, to: Option<&str>, payload: &str) -> usize {
        self.lock_rooms().get(room_id).map_or(0, |room| match to {
            Some(target) if target == from => 0,
            Some(target) => room
                .get(target)
                .map_or(0, |s| usize::from(s.2.try_send(payload.to_owned()).is_ok())),
            None => broadcast_except(room, from, payload),
        })
    }

    /// Removes a peer matching `conn_id`, broadcasts `peer_left`, and evicts empty rooms.
    pub fn leave_peer(&self, room_id: &str, peer_id: &str, conn_id: u64) -> bool {
        let mut rooms = self.lock_rooms();
        let Some(room) = rooms.get_mut(room_id) else {
            return false;
        };
        if room.get(peer_id).is_none_or(|s| s.0 != conn_id) {
            return false;
        }
        room.remove(peer_id);
        if room.is_empty() {
            rooms.remove(room_id);
        } else {
            let ev = json!({ "type": "peer_left", "peerId": peer_id }).to_string();
            broadcast_except(room, peer_id, &ev);
        }
        drop(rooms);
        true
    }
}

/// Queues `payload` on every peer in `room` except `excluded`.
fn broadcast_except(room: &Room, excluded: &str, payload: &str) -> usize {
    room.iter()
        .filter(|(id, _)| id.as_str() != excluded)
        .filter(|(_, slot)| slot.2.try_send(payload.to_owned()).is_ok())
        .count()
}

/// WebSocket endpoint for `DocTalk` P2P WebRTC signaling (`GET /api/public/doctalk/rtc/{room_id}`).
#[tracing::instrument(skip(ws))]
pub async fn ws_handler(ws: WebSocketUpgrade, Path(room_id): Path<String>) -> Response {
    let hub = SIGNAL_HUB.get_or_init(RtcSignalHub::default);
    if let Err(status) = hub.check_room_admission(&room_id) {
        return status.into_response();
    }
    ws.max_message_size(MAX_MSG_BYTES)
        .max_frame_size(MAX_MSG_BYTES)
        .on_upgrade(move |socket| handle_socket(socket, room_id, hub))
}

/// Runs a single signaling WebSocket session and cleans up room state on exit.
async fn handle_socket(socket: WebSocket, room_id: String, hub: &'static RtcSignalHub) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::channel::<String>(PEER_CHANNEL_CAP);
    let mut send_task = tokio::spawn(async move {
        while let Some(frame) = out_rx.recv().await {
            if ws_tx.send(Message::Text(frame.into())).await.is_err() {
                return;
            }
        }
        let _ = ws_tx.send(Message::Close(None)).await;
    });
    let mut session = Session {
        hub,
        room_id: &room_id,
        out_tx: &out_tx,
        joined: None,
    };
    while let Some(Ok(msg)) = ws_rx.next().await {
        match msg {
            Message::Text(text) if !session.dispatch(text.as_str()) => break,
            Message::Close(_) => break,
            _ => {}
        }
    }
    if let Some((peer_id, conn_id)) = session.joined.take() {
        hub.leave_peer(&room_id, &peer_id, conn_id);
    }
    drop(out_tx);
    let _ = tokio::time::timeout(Duration::from_secs(2), &mut send_task).await;
    send_task.abort();
}

impl Session<'_> {
    /// Queues a structured JSON error frame on this session's outbound channel.
    fn send_err(&self, code: &str, message: &str) {
        let msg = json!({ "type": "error", "code": code, "message": message }).to_string();
        let _ = self.out_tx.try_send(msg);
    }

    /// Parses and handles one inbound JSON text frame; returns `false` to close the socket.
    fn dispatch(&mut self, text: &str) -> bool {
        if text.len() > MAX_MSG_BYTES {
            self.send_err("frame_too_large", "Message exceeds size limit");
            return false;
        }
        let Ok(Value::Object(mut obj)) = serde_json::from_str::<Value>(text) else {
            self.send_err("invalid_json", "Expected JSON object");
            return true;
        };
        match obj.get("type").and_then(Value::as_str).unwrap_or("") {
            "ping" => {
                let _ = self.out_tx.try_send(r#"{"type":"pong"}"#.to_owned());
                true
            }
            "join" => self.on_join(&obj),
            "offer" | "answer" | "ice" => self.on_relay(&mut obj),
            "leave" => false,
            _ => {
                self.send_err("invalid_message", "Unsupported message type");
                true
            }
        }
    }

    /// Handles a `join` frame, registering the peer or closing with a rejection error.
    fn on_join(&mut self, obj: &Map<String, Value>) -> bool {
        if self.joined.is_some() {
            self.send_err("already_joined", "Peer already joined");
            return true;
        }
        let peer_id = obj
            .get("peerId")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim();
        let role = obj.get("role").and_then(Value::as_str).unwrap_or("").trim();
        let raw_name = obj.get("name").and_then(Value::as_str).unwrap_or("").trim();
        let name = raw_name[..raw_name.floor_char_boundary(MAX_NAME_BYTES)].to_owned();
        let info = PeerInfo {
            peer_id: peer_id.to_owned(),
            role: role.to_owned(),
            name,
        };
        match self.hub.join_peer(self.room_id, info, self.out_tx.clone()) {
            Ok(conn_id) => {
                self.joined = Some((peer_id.to_owned(), conn_id));
                true
            }
            Err(err) => {
                let (code, msg) = match err {
                    JoinError::RoomFull => ("room_full", "Room full"),
                    JoinError::CapacityReached => ("server_busy", "Server at capacity"),
                    JoinError::DuplicatePeer => ("duplicate_peer", "Peer ID in use"),
                    JoinError::InvalidPeer => ("invalid_peer", "Invalid join payload"),
                };
                self.send_err(code, msg);
                false
            }
        }
    }

    /// Forwards an `offer`, `answer`, or `ice` frame with authoritative `"from"` stamped.
    fn on_relay(&self, obj: &mut Map<String, Value>) -> bool {
        let Some(peer_id) = self.joined.as_ref().map(|(id, _)| id) else {
            self.send_err("not_joined", "Join room first");
            return true;
        };
        let to = obj
            .get("to")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        obj.insert("from".to_owned(), Value::String(peer_id.clone()));
        if let Ok(payload) = serde_json::to_string(obj) {
            self.hub
                .relay(self.room_id, peer_id, to.as_deref(), &payload);
        }
        true
    }
}

#[cfg(test)]
#[path = "rtc_signal_tests.rs"]
mod tests;
