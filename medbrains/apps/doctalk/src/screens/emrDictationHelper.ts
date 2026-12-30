/**
 * Dictation and AWS Transcribe clip-upload helpers for DocTalk EMR (Workspace 2).
 */
import { notifications } from "@mantine/notifications";
import { type MedBrainsVoiceDraft, submitMedBrainsVoiceDictation } from "../services/sync.service";
import type { ClinicProfile, ConsultRecording, VisitItem } from "../store/clinicTypes";

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/** Starts browser Web Speech live dictation and appends finalized lines via callback. */
export function startLiveDictation(
  speechLang: string,
  onLines: (text: string) => void,
  onStop: () => void,
): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) {
    notifications.show({
      title: "Browser voice dictation unavailable",
      message: "Use Chrome/Edge for live mic dictation, or transcribe saved clips via AWS.",
      color: "orange",
    });
    return null;
  }
  const rec = new Ctor();
  rec.lang = speechLang;
  rec.continuous = true;
  rec.interimResults = false;
  rec.onresult = (ev) => {
    const chunks: string[] = [];
    for (let i = 0; i < ev.results.length; i += 1) {
      const line = ev.results[i]?.[0]?.transcript?.trim();
      if (line) chunks.push(line);
    }
    if (chunks.length > 0) onLines(chunks.join(" "));
  };
  rec.onerror = onStop;
  rec.onend = onStop;
  rec.start();
  return rec;
}

export interface TranscribeClipArgs {
  clinic: ClinicProfile;
  visit: VisitItem;
  rec: ConsultRecording;
  speechLang: string;
  remoteEncounterId: string | undefined;
  isCloudActive: boolean;
  onRequireAuth?: () => void;
  setTranscribingRecId: (id: string | null) => void;
  setRemoteEncounterId: (id: string) => void;
  updateVisitRecordingTranscript: (visitId: string, recId: string, text: string) => void;
  onDraftReady: (draft: MedBrainsVoiceDraft) => void;
}

/** Transcribes a saved consult audio clip through MedBrains AWS Transcribe + Bedrock. */
export async function transcribeSavedClip({
  clinic,
  visit,
  rec,
  speechLang,
  remoteEncounterId,
  isCloudActive,
  onRequireAuth,
  setTranscribingRecId,
  setRemoteEncounterId,
  updateVisitRecordingTranscript,
  onDraftReady,
}: TranscribeClipArgs): Promise<void> {
  if (!rec.audioUrl) return;
  if (!isCloudActive || !clinic.liveConnectedServer) {
    onRequireAuth?.();
    notifications.show({
      title: "Sign in to transcribe via AWS",
      message: "Sign in to your clinic in the modal — your audio clip is kept safe here.",
      color: "blue",
    });
    return;
  }
  setTranscribingRecId(rec.id);
  try {
    const blob = await (await fetch(rec.audioUrl)).blob();
    const langPair = speechLang.includes("en-IN") ? speechLang : `${speechLang},en-IN`; // world-ok: default dictation locale pair
    const draft = await submitMedBrainsVoiceDictation(
      clinic.liveConnectedServer,
      visit,
      blob,
      Math.max(1000, (rec.durationSec || 5) * 1000),
      langPair,
      remoteEncounterId,
    );
    setRemoteEncounterId(draft.encounterId);
    if (draft.status === "no_speech") {
      notifications.show({
        title: "No Speech Detected in This Clip",
        message:
          draft.statusMessage ||
          "AWS Transcribe heard silence in this recording. Check mic input or speak closer.",
        color: "orange",
      });
      return;
    }
    if (draft.transcript) {
      updateVisitRecordingTranscript(visit.id, rec.id, draft.transcript);
    }
    onDraftReady(draft);
    notifications.show({
      title: "Raw Transcript Ready (AWS)",
      message: draft.statusMessage || "Transcript loaded on the right — click AI Draft Case Sheet.",
      color: "green",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Transcription failed";
    if (msg.toLowerCase().includes("expired") || msg.includes("401")) {
      onRequireAuth?.();
    }
    notifications.show({ title: "AWS Transcription Error", message: msg, color: "red" });
  } finally {
    setTranscribingRecId(null);
  }
}
