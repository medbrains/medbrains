import { describe, expect, it } from "vitest";
import { buildSignalWsUrl, createPeerId, isValidRoomId, mapSignalError } from "./webrtc.service";

describe("webrtc.service", () => {
  it("validates room IDs to match medbrains-telehealth::rtc_signal bounds", () => {
    expect(isValidRoomId("doctalk-room")).toBe(true);
    expect(isValidRoomId("a".repeat(64))).toBe(true);
    expect(isValidRoomId("abc_DEF-1234")).toBe(true);
    expect(isValidRoomId("too-short")).toBe(false);
    expect(isValidRoomId("a".repeat(65))).toBe(false);
    expect(isValidRoomId("invalid room!")).toBe(false);
  });

  it("converts HTTP(S) signaling bases to WS(S) URLs", () => {
    expect(buildSignalWsUrl("https://api.docta.lk/", "room-12345678")).toBe(
      "wss://api.docta.lk/api/public/doctalk/rtc/room-12345678",
    );
    expect(buildSignalWsUrl("http://127.0.0.1:8080", "room-12345678")).toBe(
      "ws://127.0.0.1:8080/api/public/doctalk/rtc/room-12345678",
    );
  });

  it("creates unique peer IDs within 64 bytes", () => {
    const a = createPeerId("doctor");
    const b = createPeerId("doctor");
    expect(a).not.toBe(b);
    expect(a.startsWith("doctor-")).toBe(true);
    expect(a.length).toBeLessThanOrEqual(64);
  });

  it("maps server signaling error codes cleanly", () => {
    expect(mapSignalError("room_full")).toMatch(/maximum 4/i);
    expect(mapSignalError("server_busy")).toMatch(/capacity/i);
    expect(mapSignalError("duplicate_peer")).toMatch(/already connected/i);
    expect(mapSignalError("unknown_code", "Custom fallback")).toBe("Custom fallback");
  });
});
