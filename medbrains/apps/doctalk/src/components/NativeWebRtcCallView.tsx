/**
 * Presentational video stage and control bar for the native P2P WebRTC call surface.
 */
import { ActionIcon, Alert, Badge, Box, Button, Group, Paper, Stack, Text } from "@mantine/core";
import {
  IconMicrophone,
  IconMicrophoneOff,
  IconPhoneOff,
  IconScreenShare,
  IconVideo,
  IconVideoOff,
} from "@tabler/icons-react";
import type { RefObject } from "react";

export type CallPhase =
  "connecting" | "waiting" | "connected" | "signaling_unavailable" | "error" | "ended";

export interface NativeWebRtcCallViewProps {
  serverBase: string;
  roomId: string;
  participantRole: "doctor" | "patient";
  phase: CallPhase;
  remoteName: string;
  micOn: boolean;
  camOn: boolean;
  errorMsg: string;
  localVideoRef: RefObject<HTMLVideoElement | null>;
  remoteVideoRef: RefObject<HTMLVideoElement | null>;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onShareScreen: () => void;
  onHangUp: () => void;
}

/** Renders remote/local video feeds, connection status alerts, and call controls. */
export function NativeWebRtcCallView({
  serverBase,
  roomId,
  participantRole,
  phase,
  remoteName,
  micOn,
  camOn,
  errorMsg,
  localVideoRef,
  remoteVideoRef,
  onToggleMic,
  onToggleCam,
  onShareScreen,
  onHangUp,
}: NativeWebRtcCallViewProps) {
  return (
    <Stack gap="xs">
      {errorMsg && (
        <Alert color="red" variant="light">
          {errorMsg}
        </Alert>
      )}
      {phase === "signaling_unavailable" && (
        <Alert color="blue" variant="light">
          Native P2P signaling on <strong>{serverBase}</strong> is unavailable right now. Your local
          camera preview is ready — you can also switch to <strong>Google Meet (Live)</strong> above
          immediately.
        </Alert>
      )}

      <Paper
        withBorder
        radius="md"
        style={{
          position: "relative",
          background: "var(--mantine-color-dark-9)",
          minHeight: 320,
          overflow: "hidden",
        }}
      >
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          style={{
            width: "100%",
            height: 320,
            objectFit: "cover",
            display: phase === "connected" ? "block" : "none",
          }}
        >
          <track kind="captions" />
        </video>
        {phase !== "connected" && (
          <Stack
            align="center"
            justify="center"
            h={320}
            gap="xs"
            p="md"
            style={{ color: "var(--mantine-color-gray-1)" }}
          >
            <Badge
              color={phase === "waiting" ? "green" : phase === "error" ? "red" : "blue"}
              variant="light"
              size="sm"
            >
              {phase === "waiting"
                ? "Room Ready · Waiting for Other Side"
                : phase === "signaling_unavailable"
                  ? "Camera Ready · Signaling Unavailable"
                  : phase === "error"
                    ? "Call Could Not Start"
                    : "Connecting Encrypted P2P Room..."}
            </Badge>
            <Text size="sm" c="dimmed" ta="center" maw={380}>
              {participantRole === "doctor"
                ? "Share the patient call link via WhatsApp. As soon as they tap Join, video connects directly P2P."
                : "Your doctor will appear here as soon as they join the consultation room."}
            </Text>
          </Stack>
        )}

        <Box
          style={{
            position: "absolute",
            right: 12,
            bottom: 56,
            width: 148,
            height: 100,
            borderRadius: 6,
            overflow: "hidden",
            border: "2px solid var(--mantine-color-dark-4)",
            background: "var(--mantine-color-dark-7)",
          }}
        >
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </Box>

        <Group
          justify="space-between"
          px="sm"
          py={8}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            background: "var(--mantine-color-dark-8)",
          }}
        >
          <Badge size="xs" color={phase === "connected" ? "green" : "gray"} variant="dot">
            {phase === "connected" ? `Connected: ${remoteName || "Peer"}` : `Room: ${roomId}`}
          </Badge>
          <Group gap="xs">
            <ActionIcon
              variant="filled"
              color={micOn ? "gray" : "red"}
              onClick={onToggleMic}
              aria-label={micOn ? "Mute microphone" : "Unmute microphone"}
            >
              {micOn ? <IconMicrophone size={16} /> : <IconMicrophoneOff size={16} />}
            </ActionIcon>
            <ActionIcon
              variant="filled"
              color={camOn ? "gray" : "red"}
              onClick={onToggleCam}
              aria-label={camOn ? "Turn off camera" : "Turn on camera"}
            >
              {camOn ? <IconVideo size={16} /> : <IconVideoOff size={16} />}
            </ActionIcon>
            <ActionIcon
              variant="filled"
              color="blue"
              onClick={onShareScreen}
              aria-label="Share screen"
            >
              <IconScreenShare size={16} />
            </ActionIcon>
            <Button
              size="xs"
              color="red"
              leftSection={<IconPhoneOff size={14} />}
              onClick={onHangUp}
            >
              End
            </Button>
          </Group>
        </Group>
      </Paper>
    </Stack>
  );
}
