/**
 * Step 1: Clean Video Consult & Recording Launchpad (Google Meet, In-Screen Native WebRTC,
 * BYO Teams/Zoom, and Google Meet Add-on) with a dedicated Meet Settings Modal so the main
 * screen stays focused and clutter-free.
 */
import { useDisclosure } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useEffect, useRef, useState } from "react";
import { buildWhatsAppUrl } from "../data/clinicalHelpers";
import {
  type CapturedAudioSession,
  startBothSidesAudioCapture,
  startMicOnlyCapture,
} from "../services/recorder.service";
import {
  type MedBrainsVoiceDraft,
  provisionLiveGoogleMeetRoom,
  syncGoogleMeetTranscript,
} from "../services/sync.service";
import { useClinicStore } from "../store/clinicStore";
import {
  type ClinicProfile,
  DEFAULT_TELEHEALTH_SETTINGS,
  type TelehealthSettings,
  type VisitItem,
} from "../store/clinicTypes";
import { VideoConsultLaunchCard } from "./VideoConsultLaunchCard";
import { VideoConsultSettingsModal } from "./VideoConsultSettingsModal";
import {
  isRealVideoMeetingUrl,
  processRecordedClip,
  resolveRtcRoomId,
} from "./videoConsultRecorder";

export interface VideoConsultPaneProps {
  clinic: ClinicProfile;
  visit: VisitItem;
  speechLang: string;
  onVoiceDraftReady: (draft: MedBrainsVoiceDraft) => void;
  onRecordingSaved?: () => void;
}

/** Focused Step-1 Telehealth Launchpad with modalized Meet Settings and auto-save recording. */
export function VideoConsultPane({
  clinic,
  visit,
  speechLang,
  onVoiceDraftReady,
  onRecordingSaved,
}: VideoConsultPaneProps) {
  const setVisitMeetUrl = useClinicStore((s) => s.setVisitMeetUrl);
  const addVisitRecording = useClinicStore((s) => s.addVisitRecording);
  const updateClinic = useClinicStore((s) => s.updateClinic);

  const tele: TelehealthSettings = {
    ...DEFAULT_TELEHEALTH_SETTINGS,
    ...(clinic.telehealth ?? {}),
  };

  const hasLiveRoom = isRealVideoMeetingUrl(visit.meetUrl);
  const [mode, setMode] = useState<TelehealthSettings["defaultMode"]>(tele.defaultMode);
  const [settingsOpened, { open: openSettings, close: closeSettings }] = useDisclosure(false);
  const [byoDraftUrl, setByoDraftUrl] = useState(visit.meetUrl || tele.byoMeetingUrl || "");
  const [nativeActive, setNativeActive] = useState(false);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordModeLabel, setRecordModeLabel] = useState<"meet_and_mic" | "mic_only">("mic_only");
  const [uploading, setUploading] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [meetWindowOpen, setMeetWindowOpen] = useState(false);
  const [remoteEncounterId, setRemoteEncounterId] = useState<string | undefined>(undefined);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const captureRef = useRef<CapturedAudioSession | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const meetWindowRef = useRef<Window | null>(null);
  const liveSpeechLinesRef = useRef<string[]>([]);
  const liveSpeechRef = useRef<{ stop: () => void } | null>(null);

  const providerLabel =
    tele.videoProvider === "byo_teams"
      ? "Microsoft Teams"
      : tele.videoProvider === "byo_zoom"
        ? "Zoom"
        : tele.videoProvider === "byo_google_meet"
          ? "Google Meet (BYO)"
          : "Google Meet";
  const effectiveMeetingUrl = hasLiveRoom
    ? visit.meetUrl
    : tele.byoMeetingUrl?.trim() && isRealVideoMeetingUrl(tele.byoMeetingUrl)
      ? tele.byoMeetingUrl.trim()
      : "https://meet.google.com/new";
  const rtcRoomId = resolveRtcRoomId(clinic, visit);
  const origin =
    typeof window !== "undefined" && window.location.origin.startsWith("http")
      ? window.location.origin
      : "https://docta.lk";
  const nativePatientUrl = `https://docta.lk/call/${encodeURIComponent(rtcRoomId)}?clinic=${encodeURIComponent(clinic.name)}&doctor=${encodeURIComponent(clinic.doctor)}&patient=${encodeURIComponent(visit.patient)}`;
  const meetAddonUrl = `${origin}/meet-addon`;

  /** Persists telehealth preferences cleanly to the clinic profile. */
  function patchTele(patch: Partial<TelehealthSettings>) {
    updateClinic({ telehealth: { ...tele, ...patch } });
  }

  /** Captures live browser speech in parallel while recording as an instant raw transcript. */
  function startParallelLiveSpeech() {
    liveSpeechLinesRef.current = [];
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = tele.captionLang || speechLang || "en-IN";
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (ev) => {
        const lines: string[] = [];
        for (let i = 0; i < ev.results.length; i += 1) {
          const line = ev.results[i]?.[0]?.transcript?.trim();
          if (line) lines.push(line);
        }
        liveSpeechLinesRef.current = lines;
      };
      rec.start();
      liveSpeechRef.current = rec;
    } catch {
      // browser speech API unavailable
    }
  }

  /** Stops active recording so onstop saves audio and triggers transcription. */
  function stopActiveRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setRecording(false);
  }

  /** Pulls a Google Meet cloud transcript when available on Workspace Business Standard+. */
  async function handleSyncCloudTranscript() {
    if (!clinic.liveConnectedServer || !visit.consultationId) {
      notifications.show({
        title: "Start a live Google Meet room first",
        message: "Use Record Meet + Mic for instant both-sides recording on any Google plan.",
        color: "blue",
      });
      return;
    }
    setSyncingCloud(true);
    try {
      const res = await syncGoogleMeetTranscript(clinic.liveConnectedServer, visit.consultationId);
      if (res.status === "synced" && res.transcript) {
        addVisitRecording(visit.id, {
          durationSec: 0,
          source: "google_meet_cloud",
          transcript: res.transcript,
        });
        onVoiceDraftReady({
          transcript: res.transcript,
          assessment: "",
          plan: "",
          meds: [],
          labs: [],
          sttAdapter: "google_meet",
          encounterId: remoteEncounterId ?? "",
          status: "transcribed",
        });
        onRecordingSaved?.();
      } else {
        notifications.show({
          title: "Google Meet Cloud Transcript",
          message: res.message || "Not ready yet — use Record Meet + Mic for instant recording.",
          color: "blue",
        });
      }
    } finally {
      setSyncingCloud(false);
    }
  }

  /** Detects when the docked Google Meet window closes and automatically saves the recording. */
  useEffect(() => {
    if (!meetWindowOpen) return;
    const timer = window.setInterval(() => {
      const win = meetWindowRef.current;
      if (!win || win.closed) {
        meetWindowRef.current = null;
        setMeetWindowOpen(false);
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          recorderRef.current.stop();
          setRecording(false);
        }
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [meetWindowOpen]);

  /** Opens the external video call window (docked beside EMR or in a new tab). */
  function openExternalMeeting(targetUrl: string) {
    const win =
      tele.meetOpenStyle === "tab"
        ? window.open(targetUrl, "doctalk-google-meet")
        : window.open(
            targetUrl,
            "doctalk-google-meet",
            `width=520,height=780,left=${Math.max(0, window.screen.availWidth - 540)},top=40`,
          );
    if (win) {
      meetWindowRef.current = win;
      setMeetWindowOpen(true);
    }
  }

  /** Starts recording Both Sides (tab + mic) or Mic-Only, saves clip, and transcribes via AWS. */
  async function startConsultRecording(bothSides: boolean) {
    try {
      const captured = bothSides ? await startBothSidesAudioCapture() : await startMicOnlyCapture();
      captureRef.current = captured;
      setRecordModeLabel(captured.source);

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : "audio/webm";
      const rec = new MediaRecorder(captured.stream, { mimeType });
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        try {
          liveSpeechRef.current?.stop();
        } catch {
          // ignore
        }
        liveSpeechRef.current = null;
        captureRef.current?.cleanup();
        captureRef.current = null;

        const blob = new Blob(chunksRef.current, { type: mimeType });
        const durationMs = Math.max(1000, Date.now() - startedAtRef.current);
        await processRecordedClip({
          clinic,
          visit,
          blob,
          durationMs,
          source: captured.source,
          captionLang: tele.captionLang,
          speechLang,
          fallbackTranscript: liveSpeechLinesRef.current.join(" ").trim(),
          remoteEncounterId,
          setUploading,
          setRemoteEncounterId,
          onVoiceDraftReady,
          addVisitRecording,
          onRecordingSaved,
        });
      };

      recorderRef.current = rec;
      rec.start();
      startParallelLiveSpeech();
      setRecording(true);
    } catch {
      notifications.show({
        title: "Microphone permission required",
        message: "Allow microphone access in Chrome so DocTalk can record your consultation.",
        color: "orange",
      });
    }
  }

  /** Launches BYO Teams/Zoom/Meet or provisions a live DocTalk Google Meet room. */
  async function handleStartMeeting() {
    if (tele.videoProvider !== "doctalk_meet") {
      const target = byoDraftUrl.trim() || tele.byoMeetingUrl?.trim() || "";
      if (isRealVideoMeetingUrl(target)) {
        setVisitMeetUrl(visit.id, target);
        patchTele({ byoMeetingUrl: target });
        openExternalMeeting(target);
        if (tele.autoStartVoiceAws && !recording) void startConsultRecording(false);
        return;
      }
      const launchUrl =
        tele.videoProvider === "byo_teams"
          ? "https://teams.microsoft.com/l/meeting/new"
          : tele.videoProvider === "byo_zoom"
            ? "https://zoom.us/start/videomeeting"
            : "https://meet.google.com/new";
      openExternalMeeting(launchUrl);
      if (tele.autoStartVoiceAws && !recording) void startConsultRecording(false);
      return;
    }

    if (hasLiveRoom) {
      openExternalMeeting(visit.meetUrl);
      if (tele.autoStartVoiceAws && !recording) void startConsultRecording(false);
      return;
    }
    if (!clinic.liveConnectedServer) {
      openExternalMeeting("https://meet.google.com/new");
      if (tele.autoStartVoiceAws && !recording) void startConsultRecording(false);
      return;
    }
    setCreatingRoom(true);
    try {
      const room = await provisionLiveGoogleMeetRoom(clinic.liveConnectedServer, visit);
      if (room) {
        setVisitMeetUrl(visit.id, room.meetingUrl, room.consultationId);
        openExternalMeeting(room.meetingUrl);
        if (tele.autoStartVoiceAws && !recording) void startConsultRecording(false);
        if (tele.autoOpenWhatsAppInvite && visit.phone && visit.phone !== "—") {
          window.open(
            buildWhatsAppUrl(
              visit.phone,
              `Hello ${visit.patient}, your Google Meet consultation with ${clinic.doctor} at ${clinic.name} (${visit.token}) is ready: ${room.meetingUrl}`,
            ),
            "_blank",
            "noopener,noreferrer",
          );
        }
      } else {
        openExternalMeeting("https://meet.google.com/new");
        if (tele.autoStartVoiceAws && !recording) void startConsultRecording(false);
      }
    } finally {
      setCreatingRoom(false);
    }
  }

  return (
    <>
      <VideoConsultLaunchCard
        clinic={clinic}
        visit={visit}
        tele={tele}
        patchTele={patchTele}
        mode={mode}
        setMode={setMode}
        providerLabel={providerLabel}
        hasLiveRoom={hasLiveRoom}
        effectiveMeetingUrl={effectiveMeetingUrl}
        nativeActive={nativeActive}
        setNativeActive={setNativeActive}
        nativePatientUrl={nativePatientUrl}
        rtcRoomId={rtcRoomId}
        meetAddonUrl={meetAddonUrl}
        recording={recording}
        recordModeLabel={recordModeLabel}
        uploading={uploading}
        syncingCloud={syncingCloud}
        creatingRoom={creatingRoom}
        onOpenSettings={openSettings}
        onStartMeeting={() => void handleStartMeeting()}
        onStartRecording={(bothSides) => void startConsultRecording(bothSides)}
        onStopRecording={stopActiveRecording}
        onSyncCloudTranscript={() => void handleSyncCloudTranscript()}
      />
      <VideoConsultSettingsModal
        opened={settingsOpened}
        onClose={closeSettings}
        tele={tele}
        patchTele={patchTele}
        providerLabel={providerLabel}
        byoDraftUrl={byoDraftUrl}
        setByoDraftUrl={setByoDraftUrl}
        visitId={visit.id}
        setVisitMeetUrl={setVisitMeetUrl}
        isRealVideoMeetingUrl={isRealVideoMeetingUrl}
      />
    </>
  );
}
