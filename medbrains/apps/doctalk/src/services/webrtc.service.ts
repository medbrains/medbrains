/**
 * Pure WebRTC signaling helpers matching `medbrains-telehealth::rtc_signal`.
 */

export type SignalParticipantRole = "doctor" | "patient";

const ROOM_ID_RE = /^[A-Za-z0-9_-]{12,64}$/;

/** Validates a DocTalk signaling room ID (`12..=64` ASCII alnum, `-`, or `_`). */
export function isValidRoomId(id: string): boolean {
  return ROOM_ID_RE.test(id);
}

/** Converts an HTTP(S) API base URL into its WebSocket signaling URL for `roomId`. */
export function buildSignalWsUrl(serverBase: string, roomId: string): string {
  const clean = (serverBase || "https://api.docta.lk").trim().replace(/\/+$/, "");
  if (typeof window !== "undefined") {
    const host = window.location.hostname.toLowerCase();
    const isDoctaHost = host === "docta.lk" || host === "app.docta.lk" || host === "www.docta.lk";
    if (isDoctaHost && (!clean || clean === "https://api.docta.lk")) {
      return `wss://${window.location.host}/api/public/doctalk/rtc/${encodeURIComponent(roomId)}`;
    }
  }
  const wsBase = clean.replace(/^http/i, "ws");
  return `${wsBase}/api/public/doctalk/rtc/${encodeURIComponent(roomId)}`;
}

/** Generates a collision-free signaling peer ID bounded to 64 ASCII bytes. */
export function createPeerId(role: SignalParticipantRole): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${role}-${crypto.randomUUID()}`;
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${role}-${hex}`;
}

/** Maps server signaling error codes to clear user-facing copy. */
export function mapSignalError(code?: string, fallback?: string): string {
  switch (code) {
    case "room_full":
      return "This video room is already full (maximum 4 participants).";
    case "server_busy":
      return "Video signaling is temporarily at capacity. Please retry in a moment.";
    case "duplicate_peer":
      return "Your session is already connected in this room. Close duplicate tabs and retry.";
    case "invalid_peer":
      return "Could not join the room because participant details were rejected.";
    case "frame_too_large":
      return "Signaling message exceeded size limit.";
    default:
      return fallback?.trim() || "Video signaling encountered an unexpected error.";
  }
}
