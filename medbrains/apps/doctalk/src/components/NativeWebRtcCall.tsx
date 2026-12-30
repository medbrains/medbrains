/**
 * Native DocTalk P2P WebRTC Video Call component — zero third-party login walls,
 * zero Jitsi moderator locks, encrypted browser-to-browser media via api.docta.lk signaling.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildSignalWsUrl,
  createPeerId,
  isValidRoomId,
  mapSignalError,
} from "../services/webrtc.service";
import { type CallPhase, NativeWebRtcCallView } from "./NativeWebRtcCallView";

export interface NativeWebRtcCallProps {
  serverBase: string;
  roomId: string;
  participantRole: "doctor" | "patient";
  displayName: string;
  startWithCameraOn: boolean;
  startWithMicOn: boolean;
  onEndCall?: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }],
};

const HEARTBEAT_INTERVAL_MS = 25_000;

interface SignalMessage {
  type?: string;
  code?: string;
  message?: string;
  from?: string;
  peer?: { peerId?: string; name?: string };
  peers?: Array<{ peerId?: string; name?: string }>;
  sdp?: string;
  candidate?: RTCIceCandidateInit;
}

/** 100% native browser WebRTC P2P video call surface for doctor EMR and patient mobile join. */
export function NativeWebRtcCall({
  serverBase,
  roomId,
  participantRole,
  displayName,
  startWithCameraOn,
  startWithMicOn,
  onEndCall,
}: NativeWebRtcCallProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const remotePeerIdRef = useRef<string | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const heartbeatRef = useRef<number | null>(null);
  const peerIdRef = useRef<string>(createPeerId(participantRole));

  const [phase, setPhase] = useState<CallPhase>("connecting");
  const [remoteName, setRemoteName] = useState<string>("");
  const [micOn, setMicOn] = useState(startWithMicOn);
  const [camOn, setCamOn] = useState(startWithCameraOn);
  const [errorMsg, setErrorMsg] = useState<string>("");

  /** Stops all media tracks, timers, RTCPeerConnection, and WebSocket cleanly. */
  const releaseResources = useCallback(() => {
    if (heartbeatRef.current !== null) {
      window.clearInterval(heartbeatRef.current);
      heartbeatRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "leave" }));
        }
        wsRef.current.close();
      } catch {
        // Ignore socket close errors during teardown.
      }
      wsRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (screenStreamRef.current) {
      for (const t of screenStreamRef.current.getTracks()) t.stop();
      screenStreamRef.current = null;
    }
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getTracks()) t.stop();
      localStreamRef.current = null;
    }
    remotePeerIdRef.current = null;
    pendingIceRef.current = [];
  }, []);

  useEffect(() => {
    if (!isValidRoomId(roomId)) {
      setErrorMsg("Invalid video room link. Ask your clinic for a fresh call link.");
      setPhase("error");
      return;
    }

    let active = true;
    let openedOnce = false;

    /** Flushes any ICE candidates that arrived before `setRemoteDescription` completed. */
    async function flushPendingIce(pc: RTCPeerConnection) {
      const queued = pendingIceRef.current;
      pendingIceRef.current = [];
      for (const candidate of queued) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch {
          // Skip stale candidates from a closed negotiation.
        }
      }
    }

    /** Creates or reuses the peer connection and attaches local tracks. */
    function ensurePeerConnection(ws: WebSocket): RTCPeerConnection {
      if (pcRef.current) return pcRef.current;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }
      pc.onicecandidate = (ev) => {
        if (ev.candidate && ws.readyState === WebSocket.OPEN) {
          const payload: Record<string, unknown> = { type: "ice", candidate: ev.candidate };
          if (remotePeerIdRef.current) payload.to = remotePeerIdRef.current;
          ws.send(JSON.stringify(payload));
        }
      };
      pc.ontrack = (ev) => {
        const stream = ev.streams[0];
        if (stream && remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
          setPhase("connected");
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") setPhase("connected");
        if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
          setPhase("waiting");
        }
      };
      pcRef.current = pc;
      return pc;
    }

    /** Handles a single parsed signaling message from `api.docta.lk`. */
    async function handleMessage(ws: WebSocket, msg: SignalMessage) {
      if (msg.type === "pong") return;
      if (msg.type === "error") {
        setErrorMsg(mapSignalError(msg.code, msg.message));
        if (
          msg.code === "room_full" ||
          msg.code === "server_busy" ||
          msg.code === "duplicate_peer" ||
          msg.code === "invalid_peer"
        ) {
          setPhase("error");
          ws.close();
        }
        return;
      }

      if (msg.type === "room_state" && Array.isArray(msg.peers) && msg.peers.length > 0) {
        const target = msg.peers[0];
        remotePeerIdRef.current = target?.peerId ?? null;
        setRemoteName(target?.name || "Participant");
        const pc = ensurePeerConnection(ws);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const payload: Record<string, unknown> = { type: "offer", sdp: offer.sdp };
        if (remotePeerIdRef.current) payload.to = remotePeerIdRef.current;
        ws.send(JSON.stringify(payload));
      } else if (msg.type === "peer_joined") {
        remotePeerIdRef.current = msg.peer?.peerId ?? remotePeerIdRef.current;
        setRemoteName(msg.peer?.name || "Participant");
        ensurePeerConnection(ws);
      } else if (msg.type === "offer" && msg.sdp) {
        if (msg.from) remotePeerIdRef.current = msg.from;
        const pc = ensurePeerConnection(ws);
        await pc.setRemoteDescription({ type: "offer", sdp: msg.sdp });
        await flushPendingIce(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        const payload: Record<string, unknown> = { type: "answer", sdp: answer.sdp };
        if (remotePeerIdRef.current) payload.to = remotePeerIdRef.current;
        ws.send(JSON.stringify(payload));
      } else if (msg.type === "answer" && msg.sdp) {
        if (msg.from) remotePeerIdRef.current = msg.from;
        const pc = ensurePeerConnection(ws);
        await pc.setRemoteDescription({ type: "answer", sdp: msg.sdp });
        await flushPendingIce(pc);
      } else if (msg.type === "ice" && msg.candidate) {
        const pc = ensurePeerConnection(ws);
        if (pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } else {
          pendingIceRef.current.push(msg.candidate);
        }
      } else if (msg.type === "peer_left") {
        if (msg.from && remotePeerIdRef.current && msg.from !== remotePeerIdRef.current) return;
        remotePeerIdRef.current = null;
        pendingIceRef.current = [];
        setRemoteName("");
        setPhase("waiting");
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
        if (pcRef.current) {
          pcRef.current.close();
          pcRef.current = null;
        }
      }
    }

    /** Acquires local camera/mic tracks and opens the signaling WebSocket. */
    async function boot() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        if (!active) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        for (const t of stream.getVideoTracks()) t.enabled = startWithCameraOn;
        for (const t of stream.getAudioTracks()) t.enabled = startWithMicOn;
        localStreamRef.current = stream;
        if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      } catch {
        if (active) {
          setErrorMsg("Camera/microphone access is blocked. Allow permissions in your browser.");
          setPhase("error");
        }
        return;
      }

      const ws = new WebSocket(buildSignalWsUrl(serverBase, roomId));
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        openedOnce = true;
        setPhase("waiting");
        ws.send(
          JSON.stringify({
            type: "join",
            peerId: peerIdRef.current,
            role: participantRole,
            name: displayName,
          }),
        );
        heartbeatRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping" }));
          }
        }, HEARTBEAT_INTERVAL_MS);
      };

      ws.onmessage = async (ev) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(ev.data)) as SignalMessage;
          await handleMessage(ws, msg);
        } catch {
          // Ignore malformed frames.
        }
      };

      ws.onerror = () => {
        if (active && !openedOnce) {
          setPhase("signaling_unavailable");
        }
      };
      ws.onclose = () => {
        if (heartbeatRef.current !== null) {
          window.clearInterval(heartbeatRef.current);
          heartbeatRef.current = null;
        }
        if (active && !openedOnce) {
          setPhase("signaling_unavailable");
        }
      };
    }

    void boot();
    return () => {
      active = false;
      releaseResources();
    };
  }, [
    serverBase,
    roomId,
    participantRole,
    displayName,
    startWithCameraOn,
    startWithMicOn,
    releaseResources,
  ]);

  /** Toggles local microphone mute state live during the call. */
  function toggleMic() {
    const next = !micOn;
    setMicOn(next);
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getAudioTracks()) t.enabled = next;
    }
  }

  /** Toggles local camera feed live during the call. */
  function toggleCam() {
    const next = !camOn;
    setCamOn(next);
    if (localStreamRef.current) {
      for (const t of localStreamRef.current.getVideoTracks()) t.enabled = next;
    }
  }

  /** Replaces the outgoing video track with screen share for reviewing lab/X-ray reports. */
  async function handleShareScreen() {
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
      if (screenStreamRef.current) {
        for (const t of screenStreamRef.current.getTracks()) t.stop();
      }
      screenStreamRef.current = screen;
      const screenTrack = screen.getVideoTracks()[0];
      const sender = pcRef.current?.getSenders().find((s) => s.track?.kind === "video");
      if (sender && screenTrack) {
        await sender.replaceTrack(screenTrack);
        screenTrack.onended = () => {
          const camTrack = localStreamRef.current?.getVideoTracks()[0];
          if (camTrack) void sender.replaceTrack(camTrack);
          screenStreamRef.current = null;
        };
      }
    } catch {
      // User cancelled screen share.
    }
  }

  /** Ends the call cleanly and notifies parent. */
  function handleHangUp() {
    setPhase("ended");
    releaseResources();
    onEndCall?.();
  }

  return (
    <NativeWebRtcCallView
      serverBase={serverBase}
      roomId={roomId}
      participantRole={participantRole}
      phase={phase}
      remoteName={remoteName}
      micOn={micOn}
      camOn={camOn}
      errorMsg={errorMsg}
      localVideoRef={localVideoRef}
      remoteVideoRef={remoteVideoRef}
      onToggleMic={toggleMic}
      onToggleCam={toggleCam}
      onShareScreen={() => void handleShareScreen()}
      onHangUp={handleHangUp}
    />
  );
}
