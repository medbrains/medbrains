/**
 * Helper utilities for VideoConsultPane: URL validation, room ID generation,
 * and uploading captured consultation audio for AWS Transcribe or local fallback.
 */
import { notifications } from "@mantine/notifications";
import { blobToPlayableUrl } from "../services/recorder.service";
import { type MedBrainsVoiceDraft, submitMedBrainsVoiceDictation } from "../services/sync.service";
import type { ClinicProfile, VisitItem } from "../store/clinicTypes";

/** Checks whether a URL is a valid external video meeting URL (Google Meet, MS Teams, or Zoom). */
export function isRealVideoMeetingUrl(url: string): boolean {
  const clean = url.trim();
  return (
    /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(clean) ||
    /^https:\/\/(teams\.microsoft\.com|teams\.live\.com)\//i.test(clean) ||
    /^https:\/\/([a-z0-9-]+\.)?zoom\.us\/j\//i.test(clean)
  );
}

/** Builds a clean, unguessable native WebRTC room ID for the visit. */
export function resolveRtcRoomId(clinic: ClinicProfile, visit: VisitItem): string {
  if (visit.rtcRoomId && visit.rtcRoomId.length >= 12) return visit.rtcRoomId;
  const slug = (clinic.code || "clinic").toLowerCase().replace(/[^a-z0-9]/g, "");
  const cleanId = visit.id.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return `dt-${slug.slice(0, 10)}-${cleanId}-call`;
}

export interface ProcessRecordedClipArgs {
  clinic: ClinicProfile;
  visit: VisitItem;
  blob: Blob;
  durationMs: number;
  source: "meet_and_mic" | "doctor_mic";
  captionLang: string;
  speechLang: string;
  fallbackTranscript: string;
  remoteEncounterId: string | undefined;
  setUploading: (v: boolean) => void;
  setRemoteEncounterId: (id: string) => void;
  onVoiceDraftReady: (draft: MedBrainsVoiceDraft) => void;
  addVisitRecording: (
    visitId: string,
    rec: {
      durationSec: number;
      source: "meet_and_mic" | "doctor_mic";
      audioUrl: string;
      transcript?: string;
    },
  ) => void;
  onRecordingSaved?: () => void;
}

/** Saves a recorded audio clip locally and transcribes via AWS when cloud sync is active. */
export async function processRecordedClip({
  clinic,
  visit,
  blob,
  durationMs,
  source,
  captionLang,
  speechLang,
  fallbackTranscript,
  remoteEncounterId,
  setUploading,
  setRemoteEncounterId,
  onVoiceDraftReady,
  addVisitRecording,
  onRecordingSaved,
}: ProcessRecordedClipArgs): Promise<void> {
  const durationSec = Math.round(durationMs / 1000);
  const audioUrl = await blobToPlayableUrl(blob);
  let transcriptText = fallbackTranscript;

  if (clinic.liveConnectedServer) {
    setUploading(true);
    try {
      const baseLang = captionLang || speechLang;
      const langPair = baseLang.includes("en-IN") ? baseLang : `${baseLang},en-IN`; // world-ok: default dictation locale pair
      const draft = await submitMedBrainsVoiceDictation(
        clinic.liveConnectedServer,
        visit,
        blob,
        durationMs,
        langPair,
        remoteEncounterId,
      );
      setRemoteEncounterId(draft.encounterId);
      if (draft.transcript) transcriptText = draft.transcript;
      onVoiceDraftReady(draft);
      if (draft.status === "no_speech") {
        notifications.show({
          title: "Audio Saved — No Speech Heard by AWS",
          message:
            draft.statusMessage ||
            "Speak clearly into your microphone (or use Record Meet + Mic) and retry.",
          color: "orange",
        });
      } else {
        notifications.show({
          title: "Recording & Transcript Ready",
          message: `${durationSec}s consult saved — review your raw transcript in Step 2.`,
          color: "green",
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Upload failed";
      if (transcriptText) {
        onVoiceDraftReady({
          transcript: transcriptText,
          assessment: "",
          plan: "",
          meds: [],
          labs: [],
          sttAdapter: "browser_live",
          encounterId: remoteEncounterId ?? "",
          status: "transcribed",
        });
      }
      notifications.show({
        title: "Audio Saved Locally",
        message: `${msg}. Open Step 2 to replay or retry AWS transcription.`,
        color: "orange",
      });
    } finally {
      setUploading(false);
    }
  } else {
    if (transcriptText) {
      onVoiceDraftReady({
        transcript: transcriptText,
        assessment: "",
        plan: "",
        meds: [],
        labs: [],
        sttAdapter: "browser_live",
        encounterId: "",
        status: "transcribed",
      });
    }
    notifications.show({
      title: "Recording Saved",
      message: `${durationSec}s audio saved in Step 2 · Recordings & Raw Transcript.`,
      color: "green",
    });
  }

  addVisitRecording(visit.id, {
    durationSec,
    source,
    audioUrl,
    transcript: transcriptText || undefined,
  });
  onRecordingSaved?.();
}
